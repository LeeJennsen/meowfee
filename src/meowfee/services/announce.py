"""Announcements (the Updates page): what's new, improved, fixed and planned. Everyone
reads them; admins write them."""

from __future__ import annotations

from typing import Any

from sqlalchemy import select

from meowfee.core.errors import NotFound
from meowfee.core.time import epoch, utcnow
from meowfee.db import Announcement, User

from .context import Ctx

KINDS = ("feature", "update", "fix", "plan", "notice")


def out(a: Announcement) -> dict[str, Any]:
    return {
        "id": a.id,
        "title": a.title,
        "body": a.body,
        "kind": a.kind,
        "pinned": a.pinned,
        "at": epoch(a.created_at),
        "edited": epoch(a.updated_at) if a.updated_at and a.updated_at != a.created_at else None,
    }


async def listing(ctx: Ctx, limit: int = 100) -> list[dict[str, Any]]:
    rows = await ctx.db.scalars(
        select(Announcement).order_by(Announcement.pinned.desc(), Announcement.created_at.desc()).limit(limit)
    )
    return [out(a) for a in rows]


async def create(ctx: Ctx, user: User, title: str, body: str, kind: str, pinned: bool) -> dict[str, Any]:
    a = Announcement(
        title=title.strip()[:120], body=body.strip()[:5000], kind=kind, pinned=pinned, created_by=user.id
    )
    ctx.db.add(a)
    await ctx.db.commit()
    return out(a)


async def update(ctx: Ctx, aid: int, fields: dict[str, Any]) -> dict[str, Any]:
    a = await ctx.db.get(Announcement, aid)
    if not a:
        raise NotFound("No such announcement")
    for k in ("title", "body", "kind", "pinned"):
        if fields.get(k) is not None:
            setattr(
                a,
                k,
                fields[k].strip()[: 120 if k == "title" else 5000]
                if isinstance(fields[k], str)
                else fields[k],
            )
    a.updated_at = utcnow()
    await ctx.db.commit()
    return out(a)


async def remove(ctx: Ctx, aid: int) -> None:
    a = await ctx.db.get(Announcement, aid)
    if not a:
        raise NotFound("No such announcement")
    await ctx.db.delete(a)
    await ctx.db.commit()
