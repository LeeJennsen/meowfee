"""Pairing two accounts."""

from __future__ import annotations

from datetime import date
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from voi.core.errors import Conflict, NotFound, TooMany
from voi.core.security import invite_code
from voi.db import Couple, User
from voi.schemas.api import CouplePatch

from . import accounts, live
from .context import Ctx
from .people import notify_partner, require_couple


async def create(ctx: Ctx, user: User) -> dict[str, Any]:
    if user.couple_id:
        raise Conflict("You're already paired")
    for _ in range(5):  # retry the (unlikely) code collision
        couple = Couple(invite_code=invite_code())
        ctx.db.add(couple)
        try:
            await ctx.db.flush()
            break
        except IntegrityError:
            await ctx.db.rollback()
    user.couple_id = couple.id
    await ctx.db.commit()
    return await accounts.me(ctx, user)


async def join(ctx: Ctx, user: User, code: str) -> dict[str, Any]:
    if not await ctx.limiter.hit(f"join:{user.id}", limit=10, window_s=600):
        raise TooMany("Too many attempts — wait a few minutes.")
    if user.couple_id:
        raise Conflict("You're already paired")
    couple = await ctx.db.scalar(
        select(Couple).where(Couple.invite_code == code.strip().upper()).with_for_update()
    )
    if not couple:
        raise NotFound("No one is waiting with that code")
    members = await ctx.db.scalar(select(func.count()).where(User.couple_id == couple.id))
    if members >= 2:
        raise Conflict("That couple is already complete")
    user.couple_id = couple.id
    couple.invite_code = None  # single use
    await ctx.db.commit()
    await notify_partner(ctx, user, {"t": "paired"})
    return await accounts.me(ctx, user)


async def update(ctx: Ctx, user: User, body: CouplePatch) -> dict[str, Any]:
    couple = await ctx.db.get(Couple, require_couple(user))
    if body.name is not None:
        couple.name = body.name
    if body.anniversary is not None:
        couple.anniversary = date.fromisoformat(body.anniversary) if body.anniversary else None
    await ctx.db.commit()
    await notify_partner(ctx, user, {"t": "profile"})
    return await accounts.me(ctx, user)


async def leave(ctx: Ctx, user: User) -> dict[str, Any]:
    """Unpair. Live sharing stops at once; shared history stays with the couple."""
    require_couple(user)
    await notify_partner(ctx, user, {"t": "unpaired"})
    user.couple_id = None
    await live.forget_location(ctx, user.id)
    await ctx.db.commit()
    return await accounts.me(ctx, user)
