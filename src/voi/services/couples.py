"""Pairing two accounts."""

from __future__ import annotations

from datetime import date
from typing import Any

from sqlalchemy import delete as sql_delete
from sqlalchemy import func, or_, select
from sqlalchemy import update as sql_update
from sqlalchemy.exc import IntegrityError

from voi.core.errors import Conflict, NotFound, TooMany
from voi.core.security import invite_code
from voi.db import Couple, Item, Media, User
from voi.schemas.api import CouplePatch

from . import accounts, live
from .context import Ctx
from .people import notify_partner, partner_of, require_couple

# A "space" is a Couple row. Someone on their own has a space with one member (and
# a link code); a partner joins it with that code. Personal trackers and private
# things follow a person when they join or leave a space; shared things stay.
PERSONAL_KINDS = (
    "sleep",
    "water",
    "weight",
    "food",
    "exercise",
    "mood",
    "diary",
    "salary",
    "alarm",
    "outfit",
    "garment",
    "gift",
    "answer",
    "medicine",
    "dose",
    "symptom",
)


async def _new_space(ctx: Ctx) -> Couple:
    for _ in range(5):  # retry the (unlikely) code collision
        couple = Couple(invite_code=invite_code())
        ctx.db.add(couple)
        try:
            await ctx.db.flush()
            return couple
        except IntegrityError:
            await ctx.db.rollback()
    raise Conflict("Couldn't create a space, try again")


async def _members(ctx: Ctx, couple_id: int) -> int:
    return await ctx.db.scalar(select(func.count()).where(User.couple_id == couple_id)) or 0


async def create(ctx: Ctx, user: User) -> dict[str, Any]:
    """Start your own space (use voi on your own; link a partner any time)."""
    if user.couple_id:
        raise Conflict("You already have a space")
    user.couple_id = (await _new_space(ctx)).id
    await ctx.db.commit()
    return await accounts.me(ctx, user)


async def join(ctx: Ctx, user: User, code: str) -> dict[str, Any]:
    """Link with a partner using their code. Your own space's data comes along."""
    if not await ctx.limiter.hit(f"join:{user.id}", limit=10, window_s=600):
        raise TooMany("Too many attempts — wait a few minutes.")
    couple = await ctx.db.scalar(
        select(Couple).where(Couple.invite_code == code.strip().upper()).with_for_update()
    )
    if not couple:
        raise NotFound("No one is waiting with that code")
    if couple.id == user.couple_id:
        raise Conflict("That's your own code: give it to your partner")
    if await _members(ctx, couple.id) >= 2:
        raise Conflict("That couple is already complete")
    old = user.couple_id
    if old:
        if await _members(ctx, old) > 1:
            raise Conflict("You're already linked with someone. Uncouple first.")
        # bring everything from your solo space along, then remove the empty space
        await ctx.db.execute(sql_update(Item).where(Item.couple_id == old).values(couple_id=couple.id))
        await ctx.db.execute(sql_update(Media).where(Media.couple_id == old).values(couple_id=couple.id))
        user.couple_id = couple.id
        await ctx.db.flush()
        await ctx.db.execute(sql_delete(Couple).where(Couple.id == old))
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
    """Uncouple: you go back to a space of your own (with a new link code), taking
    your personal trackers and private things; shared history stays with the old
    space, which also gets a new link code for your ex-partner."""
    old_id = require_couple(user)
    if await _members(ctx, old_id) < 2:
        raise Conflict("You're not linked with anyone")
    partner = await partner_of(ctx, user)
    fresh = await _new_space(ctx)
    await ctx.db.execute(
        sql_update(Item)
        .where(
            Item.couple_id == old_id,
            Item.user_id == user.id,
            or_(Item.private.is_(True), Item.kind.in_(PERSONAL_KINDS)),
        )
        .values(couple_id=fresh.id)
    )
    # your private photos, and your profile picture and background (both shared files)
    own_pics = [
        v.removeprefix("/media/")
        for k, v in (user.profile or {}).items()
        if k in ("avatar", "wallpaper") and isinstance(v, str)
    ]
    await ctx.db.execute(
        sql_update(Media)
        .where(
            Media.couple_id == old_id,
            Media.user_id == user.id,
            or_(Media.private.is_(True), Media.id.in_(own_pics)),
        )
        .values(couple_id=fresh.id)
    )
    old = await ctx.db.get(Couple, old_id)
    if old is not None:
        old.invite_code = invite_code()  # they can link with someone again
    user.couple_id = fresh.id
    await live.forget_location(ctx, user.id)
    await ctx.db.commit()
    if partner:  # after the commit, so their app re-reads the new state
        await ctx.hub.send([partner.id], {"t": "unpaired"})
    return await accounts.me(ctx, user)
