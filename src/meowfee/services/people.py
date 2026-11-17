"""Lookups shared by every service: partner, couple members, and who to notify."""

from __future__ import annotations

from typing import Any

from sqlalchemy import select

from meowfee.core.errors import Conflict
from meowfee.db import User

from .context import Ctx


def require_couple(user: User) -> int:
    if not user.couple_id:
        raise Conflict("Pair with your partner first")
    return user.couple_id


async def partner_of(ctx: Ctx, user: User) -> User | None:
    if not user.couple_id:
        return None
    return await ctx.db.scalar(select(User).where(User.couple_id == user.couple_id, User.id != user.id))


async def member_ids(ctx: Ctx, couple_id: int) -> list[int]:
    return list(await ctx.db.scalars(select(User.id).where(User.couple_id == couple_id)))


async def notify_partner(ctx: Ctx, user: User, payload: dict[str, Any]) -> None:
    p = await partner_of(ctx, user)
    if p:
        await ctx.hub.send([p.id], payload)


async def notify_couple(ctx: Ctx, couple_id: int, payload: dict[str, Any]) -> None:
    await ctx.hub.send(await member_ids(ctx, couple_id), payload)
