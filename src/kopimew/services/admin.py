"""The admin role: run the server, handle abuse. Admins see accounts and numbers,
never anyone's messages, photos, notes or locations."""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, func, or_, select, update

from kopimew.core.errors import BadRequest, Forbidden, NotFound
from kopimew.core.time import epoch, utcnow
from kopimew.db import Couple, Item, Media, Message, Session, User

from .context import Ctx

audit = logging.getLogger("kopimew.audit")


def require_admin(user: User) -> None:
    if (user.role or "user") != "admin":
        raise Forbidden("Admins only")


async def apply_admins(ctx: Ctx) -> None:
    """Give the admin role to the usernames in KOPIMEW_ADMINS (and take it from others)."""
    names = {n.strip().lower() for n in (ctx.settings.admins or "").split(",") if n.strip()}
    await ctx.db.execute(
        update(User).where(User.role == "admin", User.username.not_in(names or {""})).values(role="user")
    )
    if names:
        await ctx.db.execute(update(User).where(User.username.in_(names)).values(role="admin"))
    await ctx.db.commit()


async def overview(ctx: Ctx) -> dict[str, Any]:
    now = utcnow()
    scalar = lambda q: ctx.db.scalar(q)  # noqa: E731
    week = now - timedelta(days=7)
    active = await scalar(
        select(func.count(func.distinct(Session.user_id))).where(Session.last_used_at >= week)
    )
    days = []
    for i in range(13, -1, -1):
        d0 = (now - timedelta(days=i)).replace(hour=0, minute=0, second=0, microsecond=0)
        n = await scalar(
            select(func.count())
            .select_from(User)
            .where(User.created_at >= d0, User.created_at < d0 + timedelta(days=1))
        )
        days.append({"day": d0.date().isoformat(), "signups": n or 0})
    return {
        "users": await scalar(select(func.count()).select_from(User)) or 0,
        "suspended": await scalar(select(func.count()).select_from(User).where(User.disabled.is_(True))) or 0,
        "couples": await scalar(select(func.count()).select_from(Couple)) or 0,
        "active_7d": active or 0,
        "messages": await scalar(select(func.count()).select_from(Message)) or 0,
        "items": await scalar(select(func.count()).select_from(Item)) or 0,
        "media_mb": round((await scalar(select(func.coalesce(func.sum(Media.size), 0))) or 0) / 1e6, 1),
        "signups": days,
    }


async def users(ctx: Ctx, q: str = "", limit: int = 100) -> list[dict[str, Any]]:
    stmt = select(User).order_by(User.id.desc()).limit(min(limit, 500))
    if q:
        like = f"%{q.lower()}%"  # bound parameter, not string-built SQL
        stmt = stmt.where(
            or_(User.username.like(like), func.lower(User.display_name).like(like), User.email.like(like))
        )
    rows = (await ctx.db.scalars(stmt)).all()
    seen = dict(
        (
            await ctx.db.execute(
                select(Session.user_id, func.max(Session.last_used_at))
                .where(Session.user_id.in_([u.id for u in rows] or [0]))
                .group_by(Session.user_id)
            )
        ).all()
    )
    return [{
        "id": u.id, "username": u.username, "display_name": u.display_name, "email": u.email or "",
        "role": u.role or "user", "disabled": bool(u.disabled), "created_at": epoch(u.created_at),
        "last_seen": epoch(seen.get(u.id)) if seen.get(u.id) else None, "linked": bool(u.couple_id),
    } for u in rows]  # fmt: skip


async def set_suspended(
    ctx: Ctx, admin: User, user_id: int, suspended: bool, reason: str = ""
) -> dict[str, Any]:
    target = await ctx.db.get(User, user_id)
    if not target:
        raise NotFound("No such account")
    if target.id == admin.id:
        raise BadRequest("You can't suspend yourself")
    if (target.role or "user") == "admin":
        raise Forbidden("Admins can't be suspended here: remove them from KOPIMEW_ADMINS first")
    target.disabled = suspended
    if suspended:  # signed out everywhere, right away
        await ctx.db.execute(delete(Session).where(Session.user_id == target.id))
        await ctx.hub.send([target.id], {"t": "signedout"})
    await ctx.db.commit()
    audit.warning(
        "admin %s %s user=%s reason=%r",
        admin.id,
        "suspended" if suspended else "restored",
        target.id,
        reason[:200],
    )
    return {"ok": True, "disabled": suspended}
