"""Live games with friends.

A friend game starts with an invite over the socket:

    {"t": "game", "type": "invite", "g": "chess", "to": <friend id>}

The server checks that the two are friends (accepted, no block either way), records a
GameMatch for the pair and hands both sides its id ("gid"). After that every game message
carries the gid; it is passed only to the other player of that match, stamped with the
sender's real id, and only while they are still friends. Client-sent ids ("from", seats,
"to") are never trusted. Partner games keep using the plain partner relay (no gid).
"""

from __future__ import annotations

import re
import secrets
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, func, select

from meowfee.core.time import utcnow
from meowfee.db import GameMatch, SocialBlock, SocialFriend, User

from .context import Ctx

GAME_KEY = re.compile(r"^[a-z0-9]{1,16}$")
# What may pass between the two players of a match.
TYPES = {"hello", "sync", "move", "rematch", "bye", "decline", "chat", "draw"}
MAX_AGE = timedelta(days=2)  # a match older than this is gone
MAX_OPEN = 20  # matches one person may have started in that time
INVITES_PER_10MIN = 40


def _pair(a: int, b: int) -> tuple[int, int]:
    return (a, b) if a < b else (b, a)


async def friends_now(ctx: Ctx, a: int, b: int) -> bool:
    """An accepted friendship and no block between the two, either way."""
    if a == b:
        return False
    f = await ctx.db.get(SocialFriend, _pair(a, b))
    if f is None or f.status != "accepted":
        return False
    if await ctx.db.get(SocialBlock, (a, b)) or await ctx.db.get(SocialBlock, (b, a)):
        return False
    other = await ctx.db.get(User, b)
    return other is not None and not other.disabled


def _peer(u: User) -> dict[str, Any]:
    return {"id": u.id, "name": u.display_name}


async def _sweep(ctx: Ctx) -> None:
    await ctx.db.execute(delete(GameMatch).where(GameMatch.created_at < utcnow() - MAX_AGE))


async def invite(ctx: Ctx, user: User, msg: dict[str, Any]) -> None:
    g = str(msg.get("g") or "")
    try:
        to = int(msg["to"])
    except (KeyError, TypeError, ValueError):
        return
    if not GAME_KEY.match(g):
        return
    no = {"t": "game", "type": "unavailable", "g": g, "to": to}
    if not await ctx.limiter.hit(f"game-invite:{user.id}", limit=INVITES_PER_10MIN, window_s=600):
        await ctx.hub.send([user.id], {**no, "reason": "busy"})
        return
    if not await friends_now(ctx, user.id, to):
        await ctx.hub.send([user.id], no)
        return
    await _sweep(ctx)
    mine = await ctx.db.scalar(select(func.count()).select_from(GameMatch).where(GameMatch.a_id == user.id))
    if (mine or 0) >= MAX_OPEN:
        oldest = await ctx.db.scalar(
            select(GameMatch.id).where(GameMatch.a_id == user.id).order_by(GameMatch.created_at).limit(1)
        )
        await ctx.db.execute(delete(GameMatch).where(GameMatch.id == oldest))
    gid = secrets.token_urlsafe(12)[:16]
    ctx.db.add(GameMatch(id=gid, game=g, a_id=user.id, b_id=to))
    await ctx.db.commit()
    friend = await ctx.db.get(User, to)
    online = await ctx.hub.is_online(to)
    ask = {"t": "game", "type": "invite", "g": g, "gid": gid, "from": user.id, "peer": _peer(user)}
    await ctx.hub.send([to], ask)
    sent = {"t": "game", "type": "invited", "g": g, "gid": gid, "to": to, "online": online}
    await ctx.hub.send([user.id], {**sent, "peer": _peer(friend)})


async def relay(ctx: Ctx, user: User, msg: dict[str, Any]) -> None:
    """Pass one message of a friend match to the other player, and nobody else."""
    gid = msg.get("gid")
    kind = msg.get("type")
    if not isinstance(gid, str) or len(gid) > 24 or kind not in TYPES:
        return
    m = await ctx.db.get(GameMatch, gid)
    if m is None or user.id not in (m.a_id, m.b_id):
        return
    other = m.b_id if user.id == m.a_id else m.a_id
    if not await friends_now(ctx, user.id, other):
        await ctx.db.delete(m)
        await ctx.db.commit()
        await ctx.hub.send([user.id], {"t": "game", "type": "ended", "g": m.game, "gid": gid})
        return
    out = {k: v for k, v in msg.items() if k not in ("to", "from", "peer", "gid", "g")}
    out.update({"t": "game", "g": m.game, "gid": gid, "from": user.id, "peer": _peer(user)})
    await ctx.hub.send([other], out)


async def handle(ctx: Ctx, user: User, msg: dict[str, Any]) -> bool:
    """A friend-game message (invite, or anything with a gid)? Handle it and say so."""
    if msg.get("type") == "invite" and msg.get("to") is not None:
        await invite(ctx, user, msg)
        return True
    if msg.get("gid") is not None:
        await relay(ctx, user, msg)
        return True
    return False
