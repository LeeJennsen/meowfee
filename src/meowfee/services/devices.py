"""Devices: a remote shutter. Your partner's or a friend's phone can take a photo with your
camera, but only with your consent each time: they ask, you allow (one photo, within a
minute), then they press the button. Nothing is armed without that tap on your phone."""

from __future__ import annotations

import time
from typing import Any

from meowfee.core.errors import BadRequest, Forbidden
from meowfee.db import SocialBlock, SocialFriend, User
from meowfee.services.context import Ctx
from meowfee.services.people import partner_of

CONSENT_SECONDS = 60
ASK_GAP = 5  # seconds between requests from the same person (no spamming the camera owner)

_asks: dict[tuple[int, int], float] = {}  # (owner, controller) -> when they asked
_armed: dict[tuple[int, int], float] = {}  # (owner, controller) -> consent expires


def _reset() -> None:
    _asks.clear()
    _armed.clear()


async def related(ctx: Ctx, user: User, other: int) -> bool:
    """Your partner, or an accepted friend who hasn't blocked you (either way round)."""
    if other == user.id:
        return False
    partner = await partner_of(ctx, user)
    if partner is not None and partner.id == other:
        return True
    a, b = (user.id, other) if user.id < other else (other, user.id)
    f = await ctx.db.get(SocialFriend, (a, b))
    if f is None or f.status != "accepted":
        return False
    blocked = await ctx.db.get(SocialBlock, (user.id, other)) or await ctx.db.get(
        SocialBlock, (other, user.id)
    )
    return blocked is None


async def ask(ctx: Ctx, user: User, owner: int) -> dict[str, Any]:
    """`user` asks to take a photo with `owner`'s camera: the owner is asked to allow it."""
    if not await related(ctx, user, owner):
        raise Forbidden("Only your partner or friends can ask")
    now = time.time()
    if now - _asks.get((owner, user.id), 0) < ASK_GAP:
        raise BadRequest("Wait a moment before asking again")
    _asks[(owner, user.id)] = now
    await ctx.hub.send([owner], {"t": "shutter", "what": "ask", "from": user.id, "name": user.display_name})
    return {"asked": True}


async def consent(ctx: Ctx, user: User, controller: int, allow: bool) -> dict[str, Any]:
    """The camera owner answers. Only a pending request can be allowed: one photo, for a minute."""
    asked = _asks.pop((user.id, controller), None)
    if asked is None or time.time() - asked > CONSENT_SECONDS:
        raise BadRequest("No request to answer")
    if allow:
        _armed[(user.id, controller)] = time.time() + CONSENT_SECONDS
    await ctx.hub.send(
        [controller], {"t": "shutter", "what": "ready" if allow else "declined", "from": user.id}
    )
    return {"armed": bool(allow), "seconds": CONSENT_SECONDS if allow else 0}


async def fire(ctx: Ctx, user: User, owner: int) -> dict[str, Any]:
    """Take the photo: only with an unused, unexpired consent (used up by this)."""
    until = _armed.pop((owner, user.id), 0)
    if until < time.time():
        raise Forbidden("Ask first: they need to allow it each time")
    if not await related(ctx, user, owner):
        raise Forbidden("Only your partner or friends can do that")
    await ctx.hub.send([owner], {"t": "shutter", "what": "fire", "from": user.id})
    return {"fired": True}
