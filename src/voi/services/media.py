"""Photo uploads and access control for media files."""

from __future__ import annotations

import uuid
from pathlib import Path
from typing import Any

from sqlalchemy import select

from voi.core.errors import NotFound, TooLarge, Unsupported
from voi.db import Item, Media, User

from . import messages
from .context import Ctx
from .people import require_couple
from .serialize import item_out

TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}


def _looks_like_image(b: bytes) -> bool:
    return b.startswith((b"\xff\xd8", b"\x89PNG", b"GIF8")) or b[8:12] == b"WEBP"


async def upload_photo(
    ctx: Ctx, user: User, content_type: str, body: bytes, *, caption: str, album: str,
    to_chat: bool, private: bool,
) -> dict[str, Any]:  # fmt: skip
    cid = require_couple(user)
    ext = TYPES.get(content_type.split(";")[0].strip())
    if not ext:
        raise Unsupported("Send a JPEG, PNG, WebP or GIF")
    if len(body) > ctx.settings.max_upload_mb * 1024 * 1024:
        raise TooLarge(f"Photo is larger than {ctx.settings.max_upload_mb} MB")
    if not _looks_like_image(body[:12]):
        raise Unsupported("That file isn't an image")
    name = f"{uuid.uuid4().hex}.{ext}"
    await ctx.storage.save(name, body)
    try:
        ctx.db.add(
            Media(
                id=name,
                couple_id=cid,
                user_id=user.id,
                content_type=content_type,
                size=len(body),
                private=private,
            )
        )
        item = Item(
            couple_id=cid,
            user_id=user.id,
            kind="photo",
            private=private,
            data={"file": name, "caption": caption[:500], "album": album[:60], "likes": []},
        )
        ctx.db.add(item)
        await ctx.db.commit()
    except Exception:
        await ctx.storage.delete(name)  # no orphan files
        raise
    out = item_out(item)
    if not private:
        await ctx.hub.send(
            [u for u in [user.id, await _partner_id(ctx, user)] if u],
            {"t": "items", "kind": "photo", "by": user.id, "action": "create", "item": out},
        )
    if to_chat and not private:
        await messages.post(ctx, user, "photo", caption[:500], {"file": name, "item_id": item.id})
    return out


async def _partner_id(ctx: Ctx, user: User) -> int | None:
    return await ctx.db.scalar(select(User.id).where(User.couple_id == user.couple_id, User.id != user.id))


async def file_for(ctx: Ctx, user: User, name: str) -> tuple[Path, str]:
    m = await ctx.db.get(Media, name)
    if not m or m.couple_id != user.couple_id or (m.private and m.user_id != user.id):
        raise NotFound("Not found")
    path = ctx.storage.path(name)
    if not path:
        raise NotFound("Not found")
    return path, m.content_type


async def delete_file(ctx: Ctx, name: str | None) -> None:
    if not name:
        return
    m = await ctx.db.get(Media, name)
    if m:
        await ctx.db.delete(m)
    await ctx.storage.delete(name)
