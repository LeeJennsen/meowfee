"""Devices: a remote shutter. Your partner's or a friend's phone can take a photo or record a
video with your camera, but only with your consent each time: they ask, you allow (one photo,
or one video: a press to start and a press to stop), then they press the button. Nothing is
armed without that tap on your phone."""

from __future__ import annotations

import time
from typing import Any

from meowfee.core.errors import BadRequest, Forbidden
from meowfee.db import SocialBlock, SocialFriend, User
from meowfee.services.context import Ctx
from meowfee.services.people import partner_of

CONSENT_SECONDS = 60
VIDEO_SECONDS = 600  # after a video starts, the same consent can stop it within 10 minutes
MODES = ("photo", "video")
ASK_GAP = 5  # seconds between requests from the same person (no spamming the camera owner)

_asks: dict[tuple[int, int], tuple[float, str]] = {}  # (owner, controller) -> (when they asked, mode)
_armed: dict[
    tuple[int, int], tuple[float, int, str]
] = {}  # (owner, controller) -> (expires, presses left, mode)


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


async def ask(ctx: Ctx, user: User, owner: int, mode: str = "photo") -> dict[str, Any]:
    """`user` asks to take a photo (or record a video) with `owner`'s camera: the owner is asked to allow it."""
    if mode not in MODES:
        raise BadRequest("photo or video")
    if not await related(ctx, user, owner):
        raise Forbidden("Only your partner or friends can ask")
    now = time.time()
    if now - _asks.get((owner, user.id), (0, ""))[0] < ASK_GAP:
        raise BadRequest("Wait a moment before asking again")
    _asks[(owner, user.id)] = (now, mode)
    await ctx.hub.send(
        [owner], {"t": "shutter", "what": "ask", "from": user.id, "name": user.display_name, "mode": mode}
    )
    return {"asked": True}


async def consent(ctx: Ctx, user: User, controller: int, allow: bool) -> dict[str, Any]:
    """The camera owner answers. Only a pending request can be allowed: one photo, for a minute."""
    asked = _asks.pop((user.id, controller), None)
    if asked is None or time.time() - asked[0] > CONSENT_SECONDS:
        raise BadRequest("No request to answer")
    mode = asked[1]
    if allow:
        _armed[(user.id, controller)] = (time.time() + CONSENT_SECONDS, 2 if mode == "video" else 1, mode)
    await ctx.hub.send(
        [controller],
        {"t": "shutter", "what": "ready" if allow else "declined", "from": user.id, "mode": mode},
    )
    return {"armed": bool(allow), "seconds": CONSENT_SECONDS if allow else 0}


async def fire(ctx: Ctx, user: User, owner: int) -> dict[str, Any]:
    """Take the photo, or start / stop the video: only with an unexpired consent that has
    presses left (a photo has one; a video has two: start, then stop)."""
    until, left, mode = _armed.pop((owner, user.id), (0, 0, "photo"))
    if until < time.time() or left < 1:
        raise Forbidden("Ask first: they need to allow it each time")
    if not await related(ctx, user, owner):
        raise Forbidden("Only your partner or friends can do that")
    if left > 1:  # a video was started: keep the stop press for a while
        _armed[(owner, user.id)] = (time.time() + VIDEO_SECONDS, left - 1, mode)
    await ctx.hub.send([owner], {"t": "shutter", "what": "fire", "from": user.id, "mode": mode})
    return {"fired": True, **({"more": left - 1} if mode == "video" else {})}
