"""The live socket: device state in, everything realtime out.

A database session is opened per message, not held for the socket's lifetime,
so thousands of idle sockets don't pin thousands of connections.
"""

import asyncio
import json
import logging
import time

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from meowfee.api.deps import CtxDep, UserDep, session_token
from meowfee.db import User
from meowfee.services import accounts, games, live, rooms, social
from meowfee.services import push as pushes
from meowfee.services.context import Ctx
from meowfee.services.people import partner_of

router = APIRouter()
log = logging.getLogger(__name__)
RELAY = {"rtc", "game", "typing", "draw"}  # passed straight to the partner
MAX_FRAME = 64_000

# A call that rings while the other phone has meowfee closed: its offer (and the ICE
# candidates that follow) wait here, and a push notification rings the phone. When
# meowfee opens from it, the socket replays them so the call can still be answered.
CALL_TTL = 45  # seconds; the caller gives up after 45 s too
PENDING_CALLS: dict[int, dict] = {}  # callee id -> {"at": time, "msgs": [...]}


async def track_call(ctx: Ctx, caller: User, callee: User, msg: dict, *, url: str | None = None) -> None:
    """Remember a ringing call. `url` is where the notification opens (a friend's chat)."""
    kind = msg.get("type")
    extra = {"url": url} if url else {}
    if kind == "offer":
        PENDING_CALLS[callee.id] = {"at": time.time(), "msgs": [msg], "caller": caller.id, **extra}
        await pushes.notify_call(ctx, caller, callee, video=bool(msg.get("video")), **extra)
    elif kind == "ice" and callee.id in PENDING_CALLS:
        PENDING_CALLS[callee.id]["msgs"] = [*PENDING_CALLS[callee.id]["msgs"][-60:], msg]
    elif kind in ("hangup", "answer", "decline", "busy"):
        ringing = PENDING_CALLS.pop(callee.id, None)
        PENDING_CALLS.pop(caller.id, None)
        if kind == "hangup" and ringing:  # caller gave up before it was answered
            await pushes.notify_call_ended(ctx, caller, callee, **extra)


async def replay_pending_call(hub, user_id: int) -> None:
    await asyncio.sleep(1.5)  # let the app start listening for calls first
    p = PENDING_CALLS.get(user_id)
    if p and time.time() - p["at"] < CALL_TTL:
        for m in p["msgs"]:
            await hub.send([user_id], m)


# Friend calls in progress, by the pair: {"caller", "video", "answered"}. The server writes
# the "call" line in their chat from these, so a member can't post a fake one.
FRIEND_CALLS: dict[frozenset[int], dict] = {}


async def log_friend_call(ctx: Ctx, user: User, other: User, kind: str | None, msg: dict) -> None:
    """Follow a friend call from its signals (`user` sent this one) and log how it went."""
    key = frozenset((user.id, other.id))
    if kind == "offer":
        FRIEND_CALLS[key] = {"caller": user.id, "video": bool(msg.get("video")), "answered": None}
    elif kind == "answer" and key in FRIEND_CALLS:
        FRIEND_CALLS[key]["answered"] = time.time()
    elif kind in ("hangup", "decline", "busy"):
        c = FRIEND_CALLS.pop(key, None)
        if c is None or kind == "busy":
            return
        caller = c["caller"]
        callee = other.id if caller == user.id else user.id
        video = c["video"]
        if c["answered"]:
            s = int(time.time() - c["answered"])
            text = f"{'🎥 Video' if video else '📞 Voice'} call · {s // 60}m {s % 60}s"
            meta = {"video": video, "missed": False, "seconds": s}
        elif kind == "decline":
            text = f"📞 {user.display_name} declined the call"
            meta = {"video": video, "missed": True, "seconds": 0}
        else:  # the caller gave up before it was answered
            text = f"📞 Missed {'video' if video else 'voice'} call"
            meta = {"video": video, "missed": True, "seconds": 0}
        await social.call_line(ctx, caller, callee, text, meta)


async def friend_call(ctx: Ctx, user: User, msg: dict) -> None:
    """Pass call signalling to a friend (never to a stranger or someone who blocked you).
    A call that can't go through is answered "unavailable" so the caller isn't left ringing."""
    try:
        to = int(msg["to"])
    except (TypeError, ValueError):
        return
    v = await social.viewer(ctx, user)
    other = await ctx.db.get(User, to) if to in v.friends and to not in v.blocked else None
    if other is None:
        if msg.get("type") == "offer":
            await ctx.hub.send([user.id], {"t": "rtc", "type": "unavailable", "from": to, "friend": True})
        return
    out = {k: val for k, val in msg.items() if k != "to"}
    out.update({"from": user.id, "friend": True, "peer": {"id": user.id, "name": user.display_name}})
    await ctx.hub.send([to], out)
    await track_call(ctx, user, other, out, url="/#/friends")
    await log_friend_call(ctx, user, other, out.get("type"), out)


def _same_origin(origin: str, ws: WebSocket) -> bool:
    from urllib.parse import urlparse

    if origin.rstrip("/") in ws.app.state.settings.native_origin_list:  # the Android app
        return True
    host = urlparse(origin).netloc.lower()
    allowed = {(ws.headers.get("host") or "").lower(), (ws.headers.get("x-forwarded-host") or "").lower()}
    public = ws.app.state.settings.public_url
    if public:
        allowed.add(urlparse(public).netloc.lower())
    return host in allowed - {""}


@router.websocket("/ws")
async def socket(ws: WebSocket):
    st = ws.app.state

    def ctx_for(session) -> Ctx:
        return Ctx(db=session, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter)

    # Only meowfee's own pages may open the live socket (stops another website from
    # riding a signed-in visitor's cookie).
    origin = ws.headers.get("origin")
    if origin and not _same_origin(origin, ws):
        await ws.close(code=4403)
        return
    async with st.db.session() as s:
        user = await accounts.user_for_token(ctx_for(s), session_token(ws))
        if not user:
            await ws.close(code=4401)
            return
        user_id = user.id
    await ws.accept()
    conn_id = await st.hub.connect(user_id, ws)
    try:
        async with st.db.session() as s:
            ctx = ctx_for(s)
            await live.touch(ctx, await s.get(User, user_id))
            await live.push_to_partner(ctx, await s.get(User, user_id))
        if user_id in PENDING_CALLS:
            asyncio.get_running_loop().create_task(replay_pending_call(st.hub, user_id))
        while True:
            raw = await ws.receive_text()
            if len(raw) > MAX_FRAME:
                continue
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(msg, dict):
                continue
            t = msg.get("t")
            if t == "ping":
                await st.hub.touch(user_id, conn_id)
                await ws.send_json({"t": "pong"})
                continue
            async with st.db.session() as s:
                ctx = ctx_for(s)
                user = await s.get(User, user_id)
                if user is None:
                    break
                if t == "state":
                    await live.update(ctx, user, msg)
                elif t == "room":  # Watch Together rooms with friends
                    await rooms.relay(ctx, user, msg)
                elif t == "rtc" and msg.get("to") is not None:  # a call with a friend
                    await friend_call(ctx, user, msg)
                elif t == "game" and await games.handle(ctx, user, msg):  # a game with a friend
                    pass
                elif t in RELAY and user.couple_id:
                    p = await partner_of(ctx, user)
                    if p:
                        out = {**msg, "from": user_id}
                        await st.hub.send([p.id], out)
                        if t == "rtc":
                            await track_call(ctx, user, p, out)
    except WebSocketDisconnect:
        pass
    except Exception:
        log.exception("socket error for user %s", user_id)
    finally:
        await st.hub.disconnect(user_id, conn_id)
        try:
            async with st.db.session() as s:
                ctx = ctx_for(s)
                user = await s.get(User, user_id)
                if user:
                    await live.touch(ctx, user)
                    await live.push_to_partner(ctx, user)
        except Exception:
            log.exception("socket cleanup failed for user %s", user_id)


@router.post("/api/calls/decline")
async def decline_call(user: UserDep, ctx: CtxDep):
    """'Decline' on the ringing notification (meowfee itself may be closed)."""
    ringing = PENDING_CALLS.pop(user.id, None)
    caller = (ringing or {}).get("caller")
    if caller is None:
        p = await partner_of(ctx, user)
        caller = p.id if p else None
    if caller:
        friend = bool(ringing and ringing.get("url"))
        await ctx.hub.send([caller], {"t": "rtc", "type": "decline", "from": user.id, "friend": friend})
        if friend and (other := await ctx.db.get(User, caller)) is not None:
            await log_friend_call(ctx, user, other, "decline", {})
    return {"ok": True}
