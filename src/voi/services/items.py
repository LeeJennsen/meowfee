"""Tracker items (calendar, budget, food, …) for a couple."""

from __future__ import annotations

from typing import Any

from sqlalchemy import or_, select

from voi.core.errors import BadRequest, Forbidden, NotFound, TooLarge
from voi.core.time import from_epoch, utcnow
from voi.db import Item, User
from voi.schemas.items import ALWAYS_PRIVATE, AUTHOR_ONLY_DELETE, KINDS, ItemValidationError, validate_item

from .context import Ctx
from .people import notify_couple, notify_partner, require_couple
from .serialize import item_out


def _kind(kind: str) -> str:
    if kind not in KINDS:
        raise NotFound("Unknown kind")
    return kind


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
    if not item or (item.private and item.user_id != user.id):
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
    else:
        await notify_couple(ctx, item.couple_id, {**msg, "item": item_out(item)})


async def list_(ctx: Ctx, user: User, kind: str, since: float, limit: int) -> list[dict[str, Any]]:
    stmt = (
        select(Item)
        .where(
            Item.couple_id == require_couple(user),
            Item.kind == _kind(kind),
            or_(Item.private.is_(False), Item.user_id == user.id),
        )
        .order_by(Item.created_at.desc())
        .limit(max(1, min(limit, 5000)))
    )
    if since:
        stmt = stmt.where(Item.updated_at >= from_epoch(since))
    return [item_out(i) for i in await ctx.db.scalars(stmt)]


async def create(ctx: Ctx, user: User, kind: str, body: dict[str, Any]) -> dict[str, Any]:
    cid = require_couple(user)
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
    ctx.db.add(item)
    await ctx.db.commit()
    await _broadcast(ctx, user, item, "create")
    return item_out(item)


async def update(ctx: Ctx, user: User, item_id: int, body: dict[str, Any]) -> dict[str, Any]:
    """Shared items can be edited by either partner; private ones only by the author."""
    item = await _visible(ctx, user, item_id)
    item.data = _check(ctx, item.kind, {**(item.data or {}), **body})
    if "private" in body and item.user_id == user.id and item.kind not in ALWAYS_PRIVATE:
        item.private = bool(body["private"])
    item.updated_at = utcnow()
    await ctx.db.commit()
    await _broadcast(ctx, user, item, "update")
    return item_out(item)


async def remove(ctx: Ctx, user: User, item_id: int) -> None:
    item = await _visible(ctx, user, item_id)
    if item.kind in AUTHOR_ONLY_DELETE and item.user_id != user.id:
        raise Forbidden("Only the author can delete this")
    if item.kind == "photo":
        from . import media

        await media.delete_file(ctx, (item.data or {}).get("file"))
    await ctx.db.delete(item)
    await ctx.db.commit()
    payload = {"t": "items", "kind": item.kind, "by": user.id, "action": "delete", "id": item_id}
    await notify_couple(ctx, item.couple_id, payload)
