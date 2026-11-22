"""Photo uploads and access control for media files."""

from __future__ import annotations

import re
import uuid
from pathlib import Path
from typing import Any

from sqlalchemy import select

from meowfee.core.errors import BadRequest, Gone, NotFound, TooLarge, Unsupported
from meowfee.core.time import utcnow
from meowfee.db import Item, Media, User

from . import messages
from .context import Ctx
from .people import notify_partner, require_couple
from .serialize import item_out, own_profile

TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}
# Videos Photos keeps too (remote shutter recordings, clips you upload).
PHOTO_VIDEO = {"video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov"}

# Chat attachments: voice notes, videos and documents. Each type is checked
# against the file's first bytes, so a renamed file can't pretend to be another.
CHAT_TYPES: dict[str, tuple[str, tuple[bytes, ...]]] = {
    "audio/webm": ("weba", (b"\x1aE\xdf\xa3",)),
    "audio/ogg": ("ogg", (b"OggS",)),
    "audio/mp4": ("m4a", (b"ftyp",)),
    "audio/mpeg": ("mp3", (b"ID3", b"\xff\xfb", b"\xff\xf3", b"\xff\xf2")),
    "audio/aac": ("aac", (b"\xff\xf1", b"\xff\xf9")),
    "audio/wav": ("wav", (b"RIFF",)),
    "video/mp4": ("mp4", (b"ftyp",)),
    "video/webm": ("webm", (b"\x1aE\xdf\xa3",)),
    "video/quicktime": ("mov", (b"ftyp", b"moov", b"wide", b"mdat")),
    "application/pdf": ("pdf", (b"%PDF",)),
    "application/zip": ("zip", (b"PK\x03\x04",)),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ("docx", (b"PK\x03\x04",)),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ("xlsx", (b"PK\x03\x04",)),
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": ("pptx", (b"PK\x03\x04",)),
    "application/msword": ("doc", (b"\xd0\xcf\x11\xe0",)),
    "application/vnd.ms-excel": ("xls", (b"\xd0\xcf\x11\xe0",)),
    "application/vnd.ms-powerpoint": ("ppt", (b"\xd0\xcf\x11\xe0",)),
    "text/plain": ("txt", ()),
    "text/csv": ("csv", ()),
    **{k: (v, ()) for k, v in TYPES.items()},
}
SAFE_NAME = re.compile(r"[^\w\s.()\-\[\]]+", re.UNICODE)
# Other names phones and browsers use for the same types (e.g. "audio/mp3" for an
# MP3 on some Android/Windows browsers, "audio/x-m4a" on iPhones and Macs).
TYPE_ALIASES = {
    "audio/mp3": "audio/mpeg",
    "audio/x-mp3": "audio/mpeg",
    "audio/x-mpeg": "audio/mpeg",
    "audio/mpeg3": "audio/mpeg",
    "audio/x-mpeg-3": "audio/mpeg",
    "audio/mpg": "audio/mpeg",
    "audio/x-m4a": "audio/mp4",
    "audio/m4a": "audio/mp4",
    "audio/x-mp4": "audio/mp4",
    "audio/x-wav": "audio/wav",
    "audio/wave": "audio/wav",
    "audio/vnd.wave": "audio/wav",
    "audio/x-pn-wav": "audio/wav",
    "audio/x-aac": "audio/aac",
    "audio/aacp": "audio/aac",
    "audio/vorbis": "audio/ogg",
    "audio/opus": "audio/ogg",
    "application/ogg": "audio/ogg",
    "video/x-m4v": "video/mp4",
    "image/jpg": "image/jpeg",
    "image/pjpeg": "image/jpeg",
    "application/x-zip-compressed": "application/zip",
    "application/x-pdf": "application/pdf",
}
UNKNOWN_TYPES = {"", "application/octet-stream", "binary/octet-stream", "application/unknown"}


def _sniff(head: bytes, filename: str) -> str | None:
    """The type of a file sent without one, from its first bytes (and name for look-alikes)."""
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if head.startswith(b"ID3") or head[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"):
        return "audio/mpeg"
    if head[:2] in (b"\xff\xf1", b"\xff\xf9"):
        return "audio/aac"
    if head.startswith(b"OggS"):
        return "audio/ogg"
    if head.startswith(b"RIFF") and head[8:12] == b"WAVE":
        return "audio/wav"
    if head[4:8] == b"ftyp":
        return {"m4a": "audio/mp4", "mov": "video/quicktime"}.get(ext, "video/mp4")
    if head.startswith(b"\x1aE\xdf\xa3"):
        return "audio/webm" if ext == "weba" else "video/webm"
    if head.startswith(b"%PDF"):
        return "application/pdf"
    if head.startswith(b"PK\x03\x04"):
        return {"docx": CHAT_DOCX, "xlsx": CHAT_XLSX, "pptx": CHAT_PPTX}.get(ext, "application/zip")
    if head.startswith(b"\xd0\xcf\x11\xe0"):  # old Office files
        return {
            "doc": "application/msword",
            "xls": "application/vnd.ms-excel",
            "ppt": "application/vnd.ms-powerpoint",
        }.get(ext)
    if _looks_like_image(head):
        return {b"\x89PNG": "image/png", b"GIF8": "image/gif"}.get(head[:4]) or (
            "image/webp" if head[8:12] == b"WEBP" else "image/jpeg"
        )
    return None


CHAT_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
CHAT_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
CHAT_PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation"


def _matches(content_type: str, head: bytes) -> bool:
    if content_type.startswith("image/"):
        return _looks_like_image(head)
    magics = CHAT_TYPES[content_type][1]
    if not magics:  # plain text: no binary NULs in the first KB
        return b"\x00" not in head
    # MP4/MOV put "ftyp" at byte 4.
    return any(head.startswith(m) or head[4:8] == m for m in magics)


async def upload_chat_file(
    ctx: Ctx, user: User, content_type: str, body: bytes, filename: str, private: bool = False
) -> dict[str, Any]:
    """Store a chat attachment. The message that uses it is sent separately."""
    cid = require_couple(user)
    content_type = content_type.split(";")[0].strip().lower()
    content_type = TYPE_ALIASES.get(content_type, content_type)
    if content_type in UNKNOWN_TYPES:
        content_type = _sniff(body[:1024], filename or "") or content_type
    if content_type not in CHAT_TYPES:
        raise Unsupported(
            "That file type can't be sent. Try PDF, Office documents, ZIP, text, audio, video or images."
        )
    if len(body) > ctx.settings.max_file_mb * 1024 * 1024:
        raise TooLarge(f"Files can be up to {ctx.settings.max_file_mb} MB")
    if not body or not _matches(content_type, body[:1024]):
        raise Unsupported("The file's contents don't match its type")
    ext = CHAT_TYPES[content_type][0]
    name = f"{uuid.uuid4().hex}.{ext}"
    clean = SAFE_NAME.sub("", filename or "").strip()[:150] or f"file.{ext}"
    await ctx.storage.save(name, body)
    try:
        ctx.db.add(
            Media(
                id=name,
                couple_id=cid,
                user_id=user.id,
                content_type=content_type,
                size=len(body),
                private=private,  # e.g. your own ringtones and music: only you
                name=clean,
            )
        )
        await ctx.db.commit()
    except Exception:
        await ctx.storage.delete(name)
        raise
    return {"file": name, "mime": content_type, "size": len(body), "name": clean}


def _looks_like_image(b: bytes) -> bool:
    return b.startswith((b"\xff\xd8", b"\x89PNG", b"GIF8")) or b[8:12] == b"WEBP"


async def upload_photo(
    ctx: Ctx, user: User, content_type: str, body: bytes, *, caption: str, album: str,
    to_chat: bool, private: bool,
) -> dict[str, Any]:  # fmt: skip
    cid = require_couple(user)
    content_type = content_type.split(";")[0].strip()
    video = content_type in PHOTO_VIDEO
    ext = PHOTO_VIDEO.get(content_type) or TYPES.get(content_type)
    if not ext:
        raise Unsupported("Send a photo (JPEG, PNG, WebP, GIF) or a video (MP4, WebM, MOV)")
    if len(body) > ctx.settings.max_upload_mb * 1024 * 1024:
        raise TooLarge(f"{'Video' if video else 'Photo'} is larger than {ctx.settings.max_upload_mb} MB")
    if not _matches(content_type, body[:12]):
        raise Unsupported("That file isn't a video" if video else "That file isn't an image")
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
            data={
                "file": name,
                "caption": caption[:500],
                "album": album[:60],
                "likes": [],
                **({"video": True} if video else {}),
            },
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
        await messages.post(
            ctx,
            user,
            "photo",
            caption[:500],
            {"file": name, "item_id": item.id, "mime": content_type, "size": len(body)},
        )
    return out


async def _partner_id(ctx: Ctx, user: User) -> int | None:
    return await ctx.db.scalar(select(User.id).where(User.couple_id == user.couple_id, User.id != user.id))


async def file_for(ctx: Ctx, user: User, name: str) -> tuple[Path, str, str | None]:
    """(path, content type, original name). View-once files open once, for the recipient only."""
    m = await ctx.db.get(Media, name)
    if m and m.tree_id is not None:  # a file in a family tree: its members only
        from .family import tree_role

        if not await tree_role(ctx, user, m.tree_id):
            raise NotFound("Not found")
    elif not m or m.couple_id != user.couple_id or (m.private and m.user_id != user.id):
        raise NotFound("Not found")
    path = ctx.storage.path(name)
    if not path:
        raise NotFound("Not found")
    if m.once:
        if m.user_id == user.id or m.opened_at:
            raise Gone("This was a view-once message and has been opened")
        m.opened_at = utcnow()
        await ctx.db.commit()
        await _mark_opened(ctx, user, name)
    return path, m.content_type, m.name


async def _mark_opened(ctx: Ctx, user: User, name: str) -> None:
    from meowfee.db import Message

    rows = await ctx.db.scalars(
        select(Message)
        .where(Message.couple_id == user.couple_id, Message.kind.in_(("photo", "video", "voice")))
        .order_by(Message.id.desc())
        .limit(300)
    )
    for msg in rows:
        if (msg.meta or {}).get("file") == name:
            msg.meta = {**(msg.meta or {}), "opened": True}
            await ctx.db.commit()
            await messages.broadcast(ctx, msg, "msg_update")
            return


async def delete_file(ctx: Ctx, name: str | None) -> None:
    if not name:
        return
    m = await ctx.db.get(Media, name)
    if m:
        await ctx.db.delete(m)
    await ctx.storage.delete(name)


# Profile pictures: not album items. avatar is seen by both of you; wallpaper
# (your app background) only by you.
PICTURES = {"avatar": False, "wallpaper": True, "pet_photo": False}  # pet_photo: its portrait


async def set_picture(ctx: Ctx, user: User, kind: str, content_type: str, body: bytes) -> dict[str, Any]:
    if kind not in PICTURES:
        raise BadRequest("Unknown picture")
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
    old = (user.profile or {}).get(kind)
    try:
        ctx.db.add(
            Media(
                id=name,
                couple_id=cid,
                user_id=user.id,
                content_type=content_type,
                size=len(body),
                private=PICTURES[kind],
            )
        )
        user.profile = {**(user.profile or {}), kind: f"/media/{name}"}
        if kind == "wallpaper":
            user.profile["wall_off"] = 0  # a new background photo is the one you want to see
        await ctx.db.commit()
    except Exception:
        await ctx.storage.delete(name)  # no orphan files
        raise
    await _drop_old_picture(ctx, user, old)
    if kind == "avatar":
        await notify_partner(ctx, user, {"t": "profile"})
        from . import social

        await social.sync_avatar(ctx, user)
    return own_profile(user.profile)


async def clear_picture(ctx: Ctx, user: User, kind: str) -> dict[str, Any]:
    if kind not in PICTURES:
        raise BadRequest("Unknown picture")
    prof = dict(user.profile or {})
    old = prof.pop(kind, None)
    user.profile = prof
    await ctx.db.commit()
    await _drop_old_picture(ctx, user, old)
    if kind == "avatar":
        await notify_partner(ctx, user, {"t": "profile"})
        from . import social

        await social.sync_avatar(ctx, user)
    return own_profile(prof)


async def _drop_old_picture(ctx: Ctx, user: User, url: str | None) -> None:
    """Delete a replaced picture, but only one this user uploaded."""
    if not url or not url.startswith("/media/"):
        return
    name = url.rsplit("/", 1)[-1]
    m = await ctx.db.get(Media, name)
    if m and m.user_id == user.id:
        await delete_file(ctx, name)
        await ctx.db.commit()
