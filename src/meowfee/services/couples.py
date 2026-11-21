"""Pairing two accounts."""

from __future__ import annotations

from datetime import date
from typing import Any

from sqlalchemy import delete as sql_delete
from sqlalchemy import func, or_, select
from sqlalchemy import update as sql_update
from sqlalchemy.exc import IntegrityError

from meowfee.core.errors import Conflict, NotFound, TooMany
from meowfee.core.security import invite_code
from meowfee.core.time import utcnow
from meowfee.db import Couple, FamilyTree, Item, Media, Message, User
from meowfee.schemas.api import CouplePatch

from . import accounts, live, rooms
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
    "sound",
    "cycle",
    "cycle_share",
    "calm",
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


async def _former_content(ctx: Ctx, couple_id: int) -> bool:
    """Has this space had a partner who left (so it holds a shared history)?"""
    c = await ctx.db.get(Couple, couple_id)
    if c and (c.settings or {}).get("former_partner"):
        return True
    members = select(User.id).where(User.couple_id == couple_id)
    for model in (Item, Message, Media):
        if await ctx.db.scalar(
            select(model.id).where(model.couple_id == couple_id, model.user_id.not_in(members)).limit(1)
        ):
            return True
    return False


# ── notes to self ──────────────────────────────────────────────────────────
# On your own, the chat is your private notes. When you link with someone they
# stay yours: each note is marked `note` and hidden from the other person (the
# same "hidden" list "delete for me" uses, so every chat query already skips
# it). When you leave or move to a fresh space, your notes go with you.
async def _keep_notes_private(ctx: Ctx, couple_id: int, owner_id: int, hide_from: int) -> None:
    rows = await ctx.db.scalars(
        select(Message).where(Message.couple_id == couple_id, Message.user_id == owner_id)
    )
    now = utcnow()
    for m in rows:
        meta = dict(m.meta or {})
        meta["note"] = True
        meta["hidden"] = sorted({*(meta.get("hidden") or []), hide_from})
        m.meta = meta
        m.delivered_at = m.delivered_at or now  # never counted as unread by anyone
        m.read_at = m.read_at or now


async def _take_notes(ctx: Ctx, from_couple: int, owner_id: int, to_couple: int) -> None:
    rows = await ctx.db.scalars(
        select(Message).where(Message.couple_id == from_couple, Message.user_id == owner_id)
    )
    for m in rows:
        meta = dict(m.meta or {})
        if not meta.get("note"):
            continue
        meta["hidden"] = [uid for uid in (meta.get("hidden") or []) if uid == owner_id]
        if not meta["hidden"]:
            meta.pop("hidden")
        m.meta = meta
        m.couple_id = to_couple


async def link_code(ctx: Ctx, user: User) -> dict[str, Any]:
    """Your code for linking a partner. If your space still holds history with a
    previous partner, you move to a fresh space first (taking everything you made;
    the old chat stays behind), so a new partner never sees it."""
    cid = require_couple(user)
    if await _members(ctx, cid) > 1:
        raise Conflict("You're already linked with someone")
    couple = await ctx.db.get(Couple, cid)
    if await _former_content(ctx, cid):
        fresh = await _new_space(ctx)
        await ctx.db.execute(
            sql_update(Item).where(Item.couple_id == cid, Item.user_id == user.id).values(couple_id=fresh.id)
        )
        await ctx.db.execute(
            sql_update(Media)
            .where(Media.couple_id == cid, Media.user_id == user.id)
            .values(couple_id=fresh.id)
        )
        await _take_notes(ctx, cid, user.id, fresh.id)
        user.couple_id = fresh.id
        couple = fresh
    elif not couple.invite_code:
        couple.invite_code = invite_code()
    await ctx.db.commit()
    return await accounts.me(ctx, user)


async def create(ctx: Ctx, user: User) -> dict[str, Any]:
    """Start your own space (use meowfee on your own; link a partner any time)."""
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
    if await _former_content(ctx, couple.id):
        raise Conflict("That code has expired. Ask for a new one.")
    old = user.couple_id
    host = await ctx.db.scalar(select(User).where(User.couple_id == couple.id))
    if old and await _members(ctx, old) > 1:
        raise Conflict("You're already linked with someone. Uncouple first.")
    # notes to self written on your own stay private to each of you
    if host:
        await _keep_notes_private(ctx, couple.id, host.id, user.id)
    if old:
        if host:
            await _keep_notes_private(ctx, old, user.id, host.id)
        # bring everything from your solo space along (notes too), then remove the empty space
        await ctx.db.execute(sql_update(Item).where(Item.couple_id == old).values(couple_id=couple.id))
        await ctx.db.execute(sql_update(Media).where(Media.couple_id == old).values(couple_id=couple.id))
        # family trees shared with your solo space are shared with the two of you now
        await ctx.db.execute(
            sql_update(FamilyTree).where(FamilyTree.couple_id == old).values(couple_id=couple.id)
        )
        await ctx.db.execute(
            sql_update(Message)
            .where(Message.couple_id == old, Message.user_id == user.id)
            .values(couple_id=couple.id)
        )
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
    your personal trackers and private things. Shared history stays with your
    ex-partner's space, which gets no open code: if they link someone new, they
    start a fresh space first (see link_code), so nobody new sees your history."""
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
    await _take_notes(ctx, old_id, user.id, fresh.id)  # your notes to self come with you
    old = await ctx.db.get(Couple, old_id)
    if old is not None:
        old.invite_code = None  # holds history with the leaver: linking someone new starts a fresh space
        old.settings = {**(old.settings or {}), "former_partner": True}
    user.couple_id = fresh.id
    await live.forget_location(ctx, user.id)
    await ctx.db.commit()
    if partner:  # after the commit, so their app re-reads the new state
        await rooms.close_partner_rooms(ctx, [user.id, partner.id])  # "Our room" isn't theirs any more
        await ctx.hub.send([partner.id], {"t": "unpaired"})
    return await accounts.me(ctx, user)
