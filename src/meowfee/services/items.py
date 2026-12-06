"""Tracker items (calendar, budget, food, …) for a couple."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import and_, or_, select

from meowfee.core.errors import BadRequest, Forbidden, NotFound, TooLarge
from meowfee.core.time import from_epoch, utcnow
from meowfee.db import Item, User
from meowfee.schemas.items import (
    ALWAYS_PRIVATE,
    AUTHOR_ONLY_DELETE,
    KINDS,
    ItemValidationError,
    validate_item,
)

from .context import Ctx
from .daylog import day_of
from .people import notify_couple, notify_partner, require_couple
from .serialize import item_out


def _kind(kind: str) -> str:
    if kind not in KINDS:
        raise NotFound("Unknown kind")
    return kind


def _not_relative(kind: str) -> None:
    """People in the family tree live in their own trees now (services/family.py); the old
    "relative" items are kept as they were, read-only."""
    if kind == "relative":
        raise BadRequest("The family tree has moved: reload the app")


def _check(ctx: Ctx, kind: str, data: dict[str, Any]) -> dict[str, Any]:
    try:
        doc = validate_item(kind, data)
    except ItemValidationError as e:
        raise BadRequest(str(e)) from None
    import json

    if len(json.dumps(doc)) > ctx.settings.max_item_bytes:
        raise TooLarge("Too much data in one item")
    return doc


async def _visible(ctx: Ctx, user: User, item_id: int) -> Item:
    item = await ctx.db.scalar(select(Item).where(Item.id == item_id, Item.couple_id == require_couple(user)))
    if not item or ((item.private or item.kind in ALWAYS_PRIVATE) and item.user_id != user.id):
        raise NotFound("Not found")
    return item


async def _broadcast(ctx: Ctx, user: User, item: Item, action: str) -> None:
    msg = {"t": "items", "kind": item.kind, "by": user.id, "action": action, "id": item.id}
    if item.private:
        # Only the author's own devices hear about private items; the partner
        # is told to drop it in case it was shared before.
        await ctx.hub.send([user.id], {**msg, "item": item_out(item)})
        if action != "create":
            await notify_partner(ctx, user, {**msg, "action": "delete"})
    elif _locked(item):  # a sealed letter: the author's devices get it, the reader gets the envelope
        await ctx.hub.send([item.user_id], {**msg, "item": item_out(item)})
        await notify_partner(ctx, user, {**msg, "item": {**item_out(item), "text": "", "locked": True}})
    else:
        await notify_couple(ctx, item.couple_id, {**msg, "item": item_out(item)})


async def list_(ctx: Ctx, user: User, kind: str, since: float, limit: int) -> list[dict[str, Any]]:
    stmt = (
        select(Item)
        .where(
            Item.couple_id == require_couple(user),
            Item.kind == _kind(kind),
            # rows of always-private kinds stay their author's even if an old row says otherwise
            or_(Item.user_id == user.id, and_(Item.private.is_(False), Item.kind.not_in(ALWAYS_PRIVATE))),
        )
        .order_by(Item.created_at.desc())
        .limit(max(1, min(limit, 5000)))
    )
    if since:
        stmt = stmt.where(Item.updated_at >= from_epoch(since))
    return [_redact(item_out(i), i, user) for i in await ctx.db.scalars(stmt)]


def _locked(item: Item) -> bool:
    from datetime import timedelta

    unlock = (item.data or {}).get("unlock")
    today = (utcnow() + timedelta(hours=14)).date().isoformat()  # generous: the earliest time zone's today
    return item.kind == "letter" and bool(unlock) and unlock > today


def _redact(out: dict[str, Any], item: Item, user: User) -> dict[str, Any]:
    """A letter that hasn't unlocked yet: its reader gets the envelope, not the words."""
    if item.user_id != user.id and _locked(item):
        out = {**out, "text": "", "locked": True}
    return out


FILE_KINDS = ("photo", "diary", "moment", "sound")  # items that point at an uploaded file
# Kinds whose content only the author may change (the partner may still react/see):
AUTHOR_ONLY_EDIT = frozenset(
    {"diary", "letter", "salary", "mood", "answer", "photo", "medicine", "symptom", "dose"}
)


# Money is owned. Each partner may see the other's non-private money, but only
# its owner may change it; accounts, goals, pots and holdings flagged `joint`
# belong to both. Transactions and plans may only move money through the
# user's own (or joint) accounts.
FINANCE_OWNED = frozenset(
    {
        "account",
        "expense",
        "budget",
        "recurring",
        "goal",
        "envelope",
        "holding",
        "itx",
        "asset",
        "watch",
        "salary",
    }
)
JOINT_KINDS = frozenset({"account", "goal", "envelope", "holding", "asset"})
ACCOUNT_REFS = ("account", "to_account", "from_account")


def _can_change_money(item: Item, user: User) -> bool:
    return item.user_id == user.id or (item.kind in JOINT_KINDS and bool((item.data or {}).get("joint")))


def _guard_money(item: Item, user: User, body: dict[str, Any]) -> dict[str, Any]:
    """Refuse changes to the partner's money; on a joint one, keep its sharing the owner's call."""
    if item.kind not in FINANCE_OWNED:
        return body
    if not _can_change_money(item, user):
        raise Forbidden("That belongs to your partner: it's view only")
    if item.user_id != user.id:  # joint: either may edit it, but only its owner un-shares it
        body = {k: v for k, v in body.items() if k != "joint"}
    return body


async def _own_accounts(ctx: Ctx, user: User, kind: str, data: dict[str, Any]) -> None:
    """Every account a money record points at must be the user's own or joint."""
    if kind not in FINANCE_OWNED or kind == "account":
        return
    ids = {data.get(k) for k in ACCOUNT_REFS} | set(data.get("accounts") or [])
    ids = {i for i in ids if isinstance(i, int) and not isinstance(i, bool)}
    if not ids:
        return
    rows = await ctx.db.scalars(
        select(Item).where(Item.id.in_(ids), Item.kind == "account", Item.couple_id == require_couple(user))
    )
    if any(not _can_change_money(a, user) for a in rows):
        raise Forbidden("That account belongs to your partner")


async def _own_file(ctx: Ctx, user: User, name: Any, cid: int) -> None:
    """A file an item points at must be one you uploaded in this space."""
    if not name:
        return
    from meowfee.db import Media

    m = await ctx.db.get(Media, str(name))
    if not m or m.couple_id != cid or m.user_id != user.id:
        raise BadRequest("That file isn't one of yours")


async def _sync_file_privacy(ctx: Ctx, item: Item) -> None:
    """Making a photo private makes its file private too (and back)."""
    name = (item.data or {}).get("file")
    if item.kind in FILE_KINDS and name:
        from meowfee.db import Media

        m = await ctx.db.get(Media, str(name))
        if m and m.user_id == item.user_id and m.couple_id == item.couple_id:
            m.private = item.private


CLIENT_REF_DAYS = 14  # how long a retried offline save is recognised


async def _by_client_ref(ctx: Ctx, user: User, kind: str, ref: str) -> Item | None:
    """An item this person created recently with the same client_ref (offline retries)."""
    since = utcnow() - timedelta(days=CLIENT_REF_DAYS)
    rows = await ctx.db.scalars(
        select(Item).where(Item.user_id == user.id, Item.kind == kind, Item.updated_at >= since)
    )
    return next((i for i in rows if (i.data or {}).get("client_ref") == ref), None)


async def create(ctx: Ctx, user: User, kind: str, body: dict[str, Any]) -> dict[str, Any]:
    cid = require_couple(user)
    if kind == "cycle" and not (user.profile or {}).get("cycle_consent"):
        raise Forbidden("Turn on cycle tracking first")
    if kind in FILE_KINDS:
        await _own_file(ctx, user, body.get("file"), cid)
    _not_relative(kind)
    ref = body.get("client_ref")
    if ref is not None:
        if not isinstance(ref, str) or not 8 <= len(ref) <= 40:
            raise BadRequest("client_ref must be 8–40 characters")
        same = await _by_client_ref(ctx, user, kind, ref)
        if same is not None:  # a retry of a save that already arrived: the same item, not a copy
            return item_out(same)
    await _own_accounts(ctx, user, kind, body)
    created = body.get("created_at")
    now = utcnow()
    item = Item(
        couple_id=cid,
        user_id=user.id,
        kind=_kind(kind),
        data=_check(ctx, kind, body),
        private=kind in ALWAYS_PRIVATE or bool(body.get("private")),
        created_at=from_epoch(float(created)) if isinstance(created, int | float) and created > 0 else now,
        updated_at=now,
    )
    item.day = day_of(item.kind, item.data, item.created_at, ctx.settings.tz_offset_hours)
    ctx.db.add(item)
    await _sync_file_privacy(ctx, item)
    await ctx.db.commit()
    await _broadcast(ctx, user, item, "create")
    return item_out(item)


async def update(ctx: Ctx, user: User, item_id: int, body: dict[str, Any]) -> dict[str, Any]:
    """Shared items can be edited by either partner (money: only its owner, or either for joint); private ones only by the author."""
    item = await _visible(ctx, user, item_id)
    _not_relative(item.kind)
    # the one thing a letter's reader may change: marking it opened (once it unlocks)
    reader_opening = item.kind == "letter" and set(body) <= {"opened_at"} and not _locked(item)
    body = _guard_money(item, user, body)
    if item.kind in AUTHOR_ONLY_EDIT and item.user_id != user.id and not reader_opening:
        raise Forbidden("Only the author can change this")
    if item.kind in FILE_KINDS and "file" in body and body.get("file") != (item.data or {}).get("file"):
        await _own_file(ctx, user, body.get("file"), item.couple_id)
    if any(k in body for k in (*ACCOUNT_REFS, "accounts")):
        await _own_accounts(ctx, user, item.kind, body)
    item.data = _check(ctx, item.kind, {**(item.data or {}), **body})
    if "private" in body and item.user_id == user.id and item.kind not in ALWAYS_PRIVATE:
        item.private = bool(body["private"])
    if item.kind in ALWAYS_PRIVATE:
        item.private = True
    await _sync_file_privacy(ctx, item)
    item.day = day_of(item.kind, item.data, item.created_at, ctx.settings.tz_offset_hours)
    item.updated_at = utcnow()
    await ctx.db.commit()
    await _broadcast(ctx, user, item, "update")
    return item_out(item)


async def remove(ctx: Ctx, user: User, item_id: int) -> None:
    item = await _visible(ctx, user, item_id)
    _not_relative(item.kind)
    if item.kind in AUTHOR_ONLY_DELETE and item.user_id != user.id:
        raise Forbidden("Only the author can delete this")
    if item.kind in FINANCE_OWNED and item.user_id != user.id:  # joint or not: only its owner deletes it
        raise Forbidden("That belongs to your partner: it's view only")
    if item.kind == "photo":  # only ever the item author's own file in this space
        from meowfee.db import Media

        from . import media

        name = (item.data or {}).get("file")
        m = await ctx.db.get(Media, str(name)) if name else None
        if m and m.user_id == item.user_id and m.couple_id == item.couple_id:
            await media.delete_file(ctx, name)
    await ctx.db.delete(item)
    await ctx.db.commit()
    payload = {"t": "items", "kind": item.kind, "by": user.id, "action": "delete", "id": item_id}
    await notify_couple(ctx, item.couple_id, payload)
