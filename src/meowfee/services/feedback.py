"""Feedback tickets: anyone sends a bug, idea or question; admins see and answer them all."""

from __future__ import annotations

from typing import Any

from sqlalchemy import func, select

from meowfee.core.errors import NotFound, TooMany
from meowfee.core.time import epoch, utcnow
from meowfee.db import Feedback, User

from .admin import require_admin
from .context import Ctx

CATEGORIES = ("bug", "idea", "question", "other")
STATUSES = ("open", "in_progress", "done", "closed")


def _out(f: Feedback, who: User | None = None) -> dict[str, Any]:
    d = {
        "id": f.id,
        "category": f.category,
        "subject": f.subject,
        "body": f.body,
        "status": f.status,
        "reply": f.reply,
        "created_at": epoch(f.created_at),
        "updated_at": epoch(f.updated_at),
    }
    if who is not None:  # admin view: who sent it and where from
        d["user"] = {"id": who.id, "username": who.username, "display_name": who.display_name}
        d["context"] = f.context or {}
    return d


async def create(ctx: Ctx, user: User, category: str, subject: str, body: str, context: dict) -> dict:
    if not await ctx.limiter.hit(f"feedback:{user.id}", limit=10, window_s=3600):
        raise TooMany("That's a lot of feedback at once. Try again in a little while.")
    keep = ("screen", "device", "lang")
    clean = {k: str(v)[:200] for k, v in (context or {}).items() if k in keep}
    f = Feedback(
        user_id=user.id,
        category=category if category in CATEGORIES else "other",
        subject=subject.strip()[:120],
        body=body.strip()[:4000],
        context=clean,
    )
    ctx.db.add(f)
    await ctx.db.commit()
    return _out(f)


async def mine(ctx: Ctx, user: User) -> list[dict]:
    rows = await ctx.db.scalars(
        select(Feedback).where(Feedback.user_id == user.id).order_by(Feedback.created_at.desc()).limit(100)
    )
    return [_out(f) for f in rows]


async def all_tickets(ctx: Ctx, admin: User, status: str = "", limit: int = 200) -> dict:
    require_admin(admin)
    q = select(Feedback, User).join(User, User.id == Feedback.user_id)
    if status in STATUSES:
        q = q.where(Feedback.status == status)
    rows = (await ctx.db.execute(q.order_by(Feedback.created_at.desc()).limit(min(limit, 500)))).all()
    by_status = select(Feedback.status, func.count()).group_by(Feedback.status)
    counts = dict((await ctx.db.execute(by_status)).all())
    return {"tickets": [_out(f, u) for f, u in rows], "counts": {s: counts.get(s, 0) for s in STATUSES}}


async def update(ctx: Ctx, admin: User, ticket_id: int, status: str | None, reply: str | None) -> dict:
    require_admin(admin)
    f = await ctx.db.get(Feedback, ticket_id)
    if not f:
        raise NotFound("No such ticket")
    if status in STATUSES:
        f.status = status
    if reply is not None:
        f.reply = reply.strip()[:4000] or None
    f.updated_at = utcnow()
    await ctx.db.commit()
    return _out(f, await ctx.db.get(User, f.user_id))
