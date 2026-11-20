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
from meowfee.services import accounts, live, rooms
from meowfee.services import push as pushes
from meowfee.services.context import Ctx
from meowfee.services.people import partner_of

router = APIRouter()
log = logging.getLogger(__name__)
RELAY = {"rtc", "game", "typing", "draw", "watch"}  # passed straight to the partner
MAX_FRAME = 64_000

# A call that rings while the other phone has meowfee closed: its offer (and the ICE
# candidates that follow) wait here, and a push notification rings the phone. When
# meowfee opens from it, the socket replays them so the call can still be answered.
CALL_TTL = 45  # seconds; the caller gives up after 45 s too
PENDING_CALLS: dict[int, dict] = {}  # callee id -> {"at": time, "msgs": [...]}


async def track_call(ctx: Ctx, caller: User, callee: User, msg: dict) -> None:
    kind = msg.get("type")
    if kind == "offer":
        PENDING_CALLS[callee.id] = {"at": time.time(), "msgs": [msg]}
        await pushes.notify_call(ctx, caller, callee, video=bool(msg.get("video")))
    elif kind == "ice" and callee.id in PENDING_CALLS:
        PENDING_CALLS[callee.id]["msgs"] = [*PENDING_CALLS[callee.id]["msgs"][-60:], msg]
    elif kind in ("hangup", "answer", "decline", "busy"):
        ringing = PENDING_CALLS.pop(callee.id, None)
        PENDING_CALLS.pop(caller.id, None)
        if kind == "hangup" and ringing:  # caller gave up before it was answered
            await pushes.notify_call_ended(ctx, caller, callee)


async def replay_pending_call(hub, user_id: int) -> None:
    await asyncio.sleep(1.5)  # let the app start listening for calls first
    p = PENDING_CALLS.get(user_id)
    if p and time.time() - p["at"] < CALL_TTL:
        for m in p["msgs"]:
            await hub.send([user_id], m)


def _same_origin(origin: str, ws: WebSocket) -> bool:
    from urllib.parse import urlparse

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
    p = await partner_of(ctx, user)
    PENDING_CALLS.pop(user.id, None)
    if p:
        await ctx.hub.send([p.id], {"t": "rtc", "type": "decline", "from": user.id})
    return {"ok": True}
