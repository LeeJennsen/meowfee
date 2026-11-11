"""Chat messages."""

from __future__ import annotations

from typing import Any

from sqlalchemy import select, update

from voi.core.errors import BadRequest, Forbidden, NotFound
from voi.core.time import utcnow
from voi.db import Message, User
from voi.schemas.api import MessageIn, MessagePatch

from .context import Ctx
from .people import notify_couple, notify_partner, require_couple
from .serialize import message_out


async def page(ctx: Ctx, user: User, before: int, limit: int, q: str) -> list[dict[str, Any]]:
    stmt = select(Message).where(Message.couple_id == require_couple(user))
    if before:
        stmt = stmt.where(Message.id < before)
    if q:
        stmt = stmt.where(Message.body.ilike(f"%{q}%"))
    rows = await ctx.db.scalars(stmt.order_by(Message.id.desc()).limit(max(1, min(limit, 200))))
    return [message_out(m) for m in reversed(list(rows))]


async def post(ctx: Ctx, user: User, kind: str, body: str, meta: dict[str, Any]) -> dict[str, Any]:
    msg = Message(couple_id=require_couple(user), user_id=user.id, kind=kind, body=body[:4000], meta=meta)
    ctx.db.add(msg)
    await ctx.db.commit()
    out = message_out(msg)
    await notify_couple(ctx, msg.couple_id, {"t": "msg", "msg": out})
    return out


async def send(ctx: Ctx, user: User, body: MessageIn) -> dict[str, Any]:
    text = body.body.strip()
    if body.kind == "text" and not text:
        raise BadRequest("Empty message")
    meta = dict(body.meta)
    if body.reply_to:
        meta["reply_to"] = {"id": body.reply_to.get("id"), "body": str(body.reply_to.get("body", ""))[:80]}
    return await post(ctx, user, body.kind, text, meta)


async def change(ctx: Ctx, user: User, message_id: int, body: MessagePatch) -> dict[str, Any]:
    """React (either partner), or edit / unsend (sender only)."""
    msg = await ctx.db.scalar(
        select(Message).where(Message.id == message_id, Message.couple_id == require_couple(user))
    )
    if not msg:
        raise NotFound("Message not found")
    meta = dict(msg.meta or {})
    if body.react is not None:
        reactions = dict(meta.get("reactions") or {})
        key = str(user.id)
        if body.react and reactions.get(key) != body.react:
            reactions[key] = body.react
        else:
            reactions.pop(key, None)
        meta["reactions"] = reactions
    if body.unsend or body.body is not None:
        if msg.user_id != user.id:
            raise Forbidden("Only the sender can do that")
        if body.unsend:
            msg.kind, msg.body, meta = "unsent", "", {}
        else:
            msg.body = body.body or ""
            meta["edited"] = True
    msg.meta = meta
    await ctx.db.commit()
    out = message_out(msg)
    await notify_couple(ctx, msg.couple_id, {"t": "msg_update", "msg": out})
    return out


async def mark_read(ctx: Ctx, user: User, upto: int) -> None:
    await ctx.db.execute(
        update(Message)
        .where(
            Message.couple_id == require_couple(user),
            Message.user_id != user.id,
            Message.id <= upto,
            Message.read_at.is_(None),
        )
        .values(read_at=utcnow())
    )
    await ctx.db.commit()
    await notify_partner(ctx, user, {"t": "read", "upto": upto})
