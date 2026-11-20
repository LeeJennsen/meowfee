"""Watch Together rooms: friends watch videos and listen to music in sync, chat, react
and share a screen, like voice/video channels.

Who can get in:
  public     your friends see the room in their list and can walk straight in
  private    your friends see it (with a lock) but need its code
  invisible  nobody sees it; anyone with the code can join
  partner    only the owner's partner sees it and can join (friends never do)

A room closes by itself once nobody has been in it for EMPTY_MINUTES.

Everything live travels over the socket as {"t": "room", "room": id, "type": ...} and is
passed to the other members who are in the room (see relay()); what's playing and the
last chat lines are kept on the room so people joining later catch up.
"""

from __future__ import annotations

import secrets
import time
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.sql import exists

from meowfee.core.errors import BadRequest, Forbidden, NotFound
from meowfee.core.time import epoch, utcnow
from meowfee.db import User, WatchRoom, WatchRoomMember

from . import social
from .context import Ctx
from .people import partner_of

VISIBILITY = ("public", "private", "invisible", "partner")
EMPTY_MINUTES = 10  # a room nobody has been in for this long closes
PARTNER_NAME = "Our room"
MAX_MEMBERS = 30
MAX_ROOMS = 10  # rooms one person may own
HERE_SECONDS = 75  # heartbeats come every 25 s
CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
RELAY_TYPES = {
    "hello",
    "here",
    "load",
    "state",
    "tick",
    "react",
    "chat",
    "sig",
    "share",
    "bye",
    "ping",
    "queue",
    "call",
}
KEEP = {"load", "state", "chat", "share", "queue", "call"}


def _code() -> str:
    return "".join(secrets.choice(CODE_CHARS) for _ in range(6))


async def _member(ctx: Ctx, room_id: int, user_id: int) -> WatchRoomMember | None:
    return await ctx.db.get(WatchRoomMember, (room_id, user_id))


async def _room(ctx: Ctx, room_id: int) -> WatchRoom:
    r = await ctx.db.get(WatchRoom, room_id)
    if not r:
        raise NotFound("This room is gone")
    return r


async def sweep(ctx: Ctx) -> int:
    """Close rooms nobody has been in for EMPTY_MINUTES (checked whenever rooms are listed,
    opened or joined, so no background job is needed)."""
    cutoff = utcnow() - timedelta(minutes=EMPTY_MINUTES)
    someone = exists().where(WatchRoomMember.room_id == WatchRoom.id, WatchRoomMember.seen_at >= cutoff)
    ids = list(
        await ctx.db.scalars(
            select(WatchRoom.id).where(WatchRoom.created_at < cutoff, WatchRoom.active_at < cutoff, ~someone)
        )
    )
    if not ids:
        return 0
    await ctx.db.execute(delete(WatchRoom).where(WatchRoom.id.in_(ids)))
    await ctx.db.commit()
    for i in ids:
        _cache.pop(i, None)
    return len(ids)


async def _may_see(ctx: Ctx, user: User, r: WatchRoom, friends: set[int]) -> bool:
    """Can this person find the room without already being in it?"""
    if r.visibility == "invisible":
        return False
    if r.visibility == "partner":
        p = await partner_of(ctx, user)
        return bool(p) and p.id == r.owner_id
    return r.owner_id in friends


def _here(m: WatchRoomMember) -> bool:
    return bool(m.seen_at) and time.time() - (epoch(m.seen_at) or 0) < HERE_SECONDS


async def _people(ctx: Ctx, ids: list[int]) -> dict[int, dict[str, Any]]:
    found = await social._members(ctx, ids)
    out = {
        uid: {k: v for k, v in social.person_out(u, p).items() if k in ("id", "username", "name", "avatar")}
        for uid, (u, p) in found.items()
    }
    missing = [i for i in ids if i not in out]
    if missing:  # no friends profile yet: their account name
        for u in await ctx.db.scalars(select(User).where(User.id.in_(missing))):
            out[u.id] = {"id": u.id, "username": u.username, "name": u.display_name, "avatar": None}
    return out


async def card(
    ctx: Ctx, r: WatchRoom, me: int, *, members: list[WatchRoomMember] | None = None
) -> dict[str, Any]:
    members = (
        members
        if members is not None
        else list(await ctx.db.scalars(select(WatchRoomMember).where(WatchRoomMember.room_id == r.id)))
    )
    here = [m.user_id for m in members if _here(m)]
    st = r.state or {}
    mine = r.owner_id == me
    joined = any(m.user_id == me for m in members)
    return {
        "id": r.id,
        "name": r.name,
        "emoji": r.emoji,
        "visibility": r.visibility,
        "owner": r.owner_id,
        "mine": mine,
        "joined": joined,
        "code": r.code if (mine or joined) else None,
        "members": len(members),
        "here": len(here),
        "here_ids": here[:8],
        "playing": (st.get("src") or {}).get("title") or (st.get("src") or {}).get("url"),
        "sharing": bool(st.get("sharing")),
        "active": epoch(r.active_at),
    }


async def listing(ctx: Ctx, user: User) -> dict[str, Any]:
    await sweep(ctx)
    v = await social.viewer(ctx, user)
    mate = await partner_of(ctx, user)
    joined_ids = set(
        await ctx.db.scalars(select(WatchRoomMember.room_id).where(WatchRoomMember.user_id == user.id))
    )
    rooms = list(
        await ctx.db.scalars(
            select(WatchRoom).where(
                (WatchRoom.id.in_(joined_ids or {0}))
                | (
                    (WatchRoom.owner_id.in_(v.friends or {0}))
                    & (WatchRoom.visibility.in_(("public", "private")))
                )
                | ((WatchRoom.owner_id == (mate.id if mate else 0)) & (WatchRoom.visibility == "partner"))
            )
        )
    )
    mems = list(
        await ctx.db.scalars(
            select(WatchRoomMember).where(WatchRoomMember.room_id.in_([r.id for r in rooms] or [0]))
        )
    )
    by: dict[int, list[WatchRoomMember]] = {}
    for m in mems:
        by.setdefault(m.room_id, []).append(m)
    owners = await _people(ctx, list({r.owner_id for r in rooms}))
    out = []
    for r in rooms:
        if r.owner_id in v.blocked:
            continue
        c = await card(ctx, r, user.id, members=by.get(r.id, []))
        c["owner_name"] = owners.get(r.owner_id, {}).get("name", "")
        out.append(c)
    out.sort(key=lambda c: (-c["here"], -c["active"]))
    return {"mine": [c for c in out if c["joined"]], "friends": [c for c in out if not c["joined"]]}


async def create(ctx: Ctx, user: User, name: str, visibility: str, emoji: str = "📺") -> dict[str, Any]:
    if visibility not in VISIBILITY:
        raise BadRequest("Pick public, private, invisible or partner")
    if visibility == "partner" and not await partner_of(ctx, user):
        raise BadRequest("Pair with your partner first")
    name = (name or "").strip()[:60]
    if not name:
        raise BadRequest("Give the room a name", field="name")
    n = await ctx.db.scalar(select(func.count()).select_from(WatchRoom).where(WatchRoom.owner_id == user.id))
    if (n or 0) >= MAX_ROOMS:
        raise BadRequest(f"You can have up to {MAX_ROOMS} rooms. Delete one first.")
    for _ in range(5):
        code = _code()
        if not await ctx.db.scalar(select(WatchRoom.id).where(WatchRoom.code == code)):
            break
    r = WatchRoom(
        code=code, name=name, emoji=(emoji or "📺")[:8], owner_id=user.id, visibility=visibility, state={}
    )
    ctx.db.add(r)
    await ctx.db.flush()
    ctx.db.add(WatchRoomMember(room_id=r.id, user_id=user.id))
    await ctx.db.commit()
    return await card(ctx, r, user.id)


async def join(ctx: Ctx, user: User, *, room_id: int | None = None, code: str = "") -> dict[str, Any]:
    await sweep(ctx)
    code = (code or "").strip().upper().replace(" ", "")
    if code:
        r = await ctx.db.scalar(select(WatchRoom).where(WatchRoom.code == code))
        if not r:
            raise NotFound("No room has that code")
    elif room_id:
        r = await _room(ctx, room_id)
        if not await _member(ctx, r.id, user.id):
            v = await social.viewer(ctx, user)
            if not await _may_see(ctx, user, r, v.friends):
                raise NotFound("This room is gone")
            if r.visibility == "private":
                raise Forbidden("This room is private: ask for its code")
    else:
        raise BadRequest("Type the room's code")
    v = await social.viewer(ctx, user)
    if r.owner_id in v.blocked:
        raise NotFound("No room has that code")
    if r.visibility == "partner" and not await _member(ctx, r.id, user.id):
        mate = await partner_of(ctx, user)
        if not mate or mate.id != r.owner_id:
            raise NotFound("No room has that code")
    if not await _member(ctx, r.id, user.id):
        n = await ctx.db.scalar(
            select(func.count()).select_from(WatchRoomMember).where(WatchRoomMember.room_id == r.id)
        )
        if (n or 0) >= MAX_MEMBERS:
            raise Forbidden("This room is full")
        ctx.db.add(WatchRoomMember(room_id=r.id, user_id=user.id))
        await ctx.db.commit()
        _cache.pop(r.id, None)
        await _tell(ctx, r.id, {"type": "members"}, skip=user.id)
    return await card(ctx, r, user.id)


async def detail(ctx: Ctx, user: User, room_id: int) -> dict[str, Any]:
    await sweep(ctx)
    r = await _room(ctx, room_id)
    me = await _member(ctx, r.id, user.id)
    if not me:
        raise Forbidden("Join the room first")
    members = list(await ctx.db.scalars(select(WatchRoomMember).where(WatchRoomMember.room_id == r.id)))
    people = await _people(ctx, [m.user_id for m in members])
    c = await card(ctx, r, user.id, members=members)
    c["people"] = sorted(
        [
            {
                **people.get(m.user_id, {"id": m.user_id, "name": "Someone"}),
                "here": _here(m) or m.user_id == user.id,
                "owner": m.user_id == r.owner_id,
            }
            for m in members
        ],
        key=lambda p: (not p["here"], not p["owner"], p.get("name", "")),
    )
    c["state"] = dict(r.state or {})
    here = {p["id"] for p in c["people"] if p["here"]}
    c["state"]["call"] = [i for i in c["state"].get("call") or [] if i in here]
    return c


async def with_partner(ctx: Ctx, user: User) -> dict[str, Any]:
    """Your room with your partner (made the first time), visible to nobody else."""
    mate = await partner_of(ctx, user)
    if not mate:
        raise BadRequest("Pair with your partner first")
    await sweep(ctx)
    r = await ctx.db.scalar(
        select(WatchRoom)
        .where(WatchRoom.visibility == "partner", WatchRoom.owner_id.in_((user.id, mate.id)))
        .order_by(WatchRoom.id)
    )
    if not r:
        c = await create(ctx, user, PARTNER_NAME, "partner", "💞")
        r = await _room(ctx, c["id"])
    if not await _member(ctx, r.id, user.id):
        ctx.db.add(WatchRoomMember(room_id=r.id, user_id=user.id))
        await ctx.db.commit()
        _cache.pop(r.id, None)
    return await card(ctx, r, user.id)


async def with_friend(ctx: Ctx, user: User, friend_id: int) -> dict[str, Any]:
    """A room for you and one friend: made private, and the friend gets a nudge to join with its code."""
    v = await social.viewer(ctx, user)
    if friend_id not in v.friends:
        raise NotFound("That person isn't your friend")
    c = await create(ctx, user, "Watch together", "private", "🍿")
    r = await _room(ctx, c["id"])
    ctx.db.add(WatchRoomMember(room_id=r.id, user_id=friend_id))
    await ctx.db.commit()
    _cache.pop(r.id, None)
    await ctx.hub.send([friend_id], {"t": "room", "room": r.id, "type": "invite", "name": user.display_name})
    return c


async def update(ctx: Ctx, user: User, room_id: int, fields: dict[str, Any]) -> dict[str, Any]:
    r = await _room(ctx, room_id)
    if r.owner_id != user.id:
        raise Forbidden("Only the room's owner can change it")
    if fields.get("name"):
        r.name = str(fields["name"]).strip()[:60] or r.name
    if fields.get("emoji"):
        r.emoji = str(fields["emoji"])[:8]
    if fields.get("visibility") in VISIBILITY:
        r.visibility = fields["visibility"]
    if fields.get("new_code"):
        r.code = _code()
    await ctx.db.commit()
    await _tell(ctx, r.id, {"type": "members"})
    return await card(ctx, r, user.id)


async def leave(ctx: Ctx, user: User, room_id: int, *, kick: int | None = None) -> None:
    r = await _room(ctx, room_id)
    who = user.id
    if kick is not None:
        if r.owner_id != user.id:
            raise Forbidden("Only the room's owner can remove people")
        if kick == user.id:
            raise BadRequest("That's you")
        who = kick
    if who == r.owner_id:
        raise BadRequest("You own this room: delete it instead")
    await ctx.db.execute(
        delete(WatchRoomMember).where(WatchRoomMember.room_id == r.id, WatchRoomMember.user_id == who)
    )
    await ctx.db.commit()
    _cache.pop(r.id, None)
    await _tell(ctx, r.id, {"type": "members"})
    if kick is not None:
        await ctx.hub.send([who], {"t": "room", "room": r.id, "type": "kicked"})


async def remove(ctx: Ctx, user: User, room_id: int) -> None:
    r = await _room(ctx, room_id)
    if r.owner_id != user.id:
        raise Forbidden("Only the room's owner can delete it")
    ids = list(await ctx.db.scalars(select(WatchRoomMember.user_id).where(WatchRoomMember.room_id == r.id)))
    await ctx.db.delete(r)
    await ctx.db.commit()
    _cache.pop(r.id, None)
    await ctx.hub.send([i for i in ids if i != user.id], {"t": "room", "room": room_id, "type": "closed"})


# ── live messages ────────────────────────────────────────────────────────────
_cache: dict[int, tuple[float, set[int]]] = {}  # room -> (until, member ids)


async def _members_of(ctx: Ctx, room_id: int) -> set[int]:
    hit = _cache.get(room_id)
    if hit and hit[0] > time.time():
        return hit[1]
    ids = set(await ctx.db.scalars(select(WatchRoomMember.user_id).where(WatchRoomMember.room_id == room_id)))
    _cache[room_id] = (time.time() + 15, ids)
    if len(_cache) > 2000:
        _cache.clear()
    return ids


async def _tell(ctx: Ctx, room_id: int, payload: dict[str, Any], skip: int | None = None) -> None:
    ids = await _members_of(ctx, room_id)
    await ctx.hub.send([i for i in ids if i != skip], {"t": "room", "room": room_id, **payload})


def _clip(v: Any, n: int = 300) -> Any:
    return v[:n] if isinstance(v, str) else v


async def relay(ctx: Ctx, user: User, msg: dict[str, Any]) -> None:
    """A live message from a member: pass it on (and keep what late joiners need)."""
    try:
        room_id = int(msg.get("room"))
    except (TypeError, ValueError):
        return
    kind = msg.get("type")
    if kind not in RELAY_TYPES:
        return
    ids = await _members_of(ctx, room_id)
    if user.id not in ids:
        return
    if kind == "bye":  # leaving the room also leaves its call
        r = await ctx.db.get(WatchRoom, room_id)
        if r and user.id in (r.state or {}).get("call", []):
            r.state = {**r.state, "call": [i for i in r.state["call"] if i != user.id]}
            await ctx.db.commit()
            await ctx.hub.send(
                [i for i in ids if i != user.id],
                {"t": "room", "room": room_id, "type": "call", "on": False, "from": user.id},
            )
    if kind in ("ping", "hello", "bye"):
        m = await _member(ctx, room_id, user.id)
        if m:
            m.seen_at = utcnow() if kind != "bye" else utcnow() - timedelta(seconds=HERE_SECONDS + 1)
            await ctx.db.commit()
        if kind == "ping":
            return
    out = {k: v for k, v in msg.items() if k not in ("t", "from", "name")}
    out.update({"t": "room", "room": room_id, "from": user.id, "name": user.display_name})
    if kind == "chat":
        text = str(msg.get("text") or "").strip()[:500]
        if not text:
            return
        out["text"] = text
        out["at"] = int(time.time())
    if kind in KEEP:
        r = await ctx.db.get(WatchRoom, room_id)
        if r:
            st = dict(r.state or {})
            if kind == "load" and isinstance(msg.get("src"), dict):
                src = msg["src"]
                st["src"] = {"url": _clip(src.get("url"), 600), "title": _clip(src.get("title"), 200)}
                st["playing"], st["pos"], st["sent"] = True, 0, int(time.time() * 1000)
            elif kind == "state":
                st["playing"], st["pos"], st["sent"] = (
                    bool(msg.get("playing")),
                    float(msg.get("pos") or 0),
                    int(time.time() * 1000),
                )
            elif kind == "chat":
                st["chat"] = [
                    *(st.get("chat") or [])[-39:],
                    {"from": user.id, "name": user.display_name, "text": out["text"], "at": out["at"]},
                ]
            elif kind == "share":
                st["sharing"] = (
                    user.id
                    if msg.get("on")
                    else (None if st.get("sharing") == user.id else st.get("sharing"))
                )
            elif kind == "call":
                on = [i for i in st.get("call") or [] if i != user.id]
                st["call"] = [*on, user.id] if msg.get("on") else on
            elif kind == "queue" and isinstance(msg.get("items"), list):
                st["queue"] = [
                    {
                        "url": _clip(x.get("url"), 600),
                        "title": _clip(x.get("title"), 200),
                        "by": user.display_name,
                    }
                    for x in msg["items"][:30]
                    if isinstance(x, dict)
                ]
            r.state = st
            r.active_at = utcnow()
            await ctx.db.commit()
    if kind == "sig":  # WebRTC signalling for a screen share: only to the one it's for
        try:
            to = int(msg.get("to"))
        except (TypeError, ValueError):
            return
        if to in ids:
            await ctx.hub.send([to], out)
        return
    await ctx.hub.send([i for i in ids if i != user.id or kind == "chat"], out)
