"""Upload size limits, the same everywhere: photos, videos and other files each have one,
set in the config (and sent to the app in /api/me features, so it checks the same numbers).
A file that's too big is refused with both sizes: "Video (34.2 MB) exceeds 40 MB limit"."""

from __future__ import annotations

from typing import Any

from fastapi import Request

from meowfee.core.errors import TooLarge

MB = 1024 * 1024


def limit_mb(settings: Any, content_type: str = "", kind: str = "photo") -> int:
    """The limit for this upload: videos have their own; chat attachments the file limit."""
    if (content_type or "").split(";")[0].strip().startswith("video/"):
        return max(settings.max_video_mb, settings.max_upload_mb)
    return settings.max_file_mb if kind == "file" else settings.max_upload_mb


def what_of(content_type: str) -> str:
    ct = (content_type or "").split(";")[0].strip()
    return "Video" if ct.startswith("video/") else "Photo" if ct.startswith("image/") else "File"


def too_large(size: int, limit: int, what: str = "File", *, at_least: bool = False) -> TooLarge:
    return TooLarge(f"{what} ({size / MB:.1f}{'+' if at_least else ''} MB) exceeds {limit} MB limit")


def check_size(size: int, limit: int, content_type: str = "") -> None:
    if size > limit * MB:
        raise too_large(size, limit, what_of(content_type))


async def read_body(request: Request, limit: int) -> bytes:
    """The raw upload, refused (with its size) as soon as it's over `limit` MB."""
    ct = request.headers.get("content-type", "")
    declared = int(request.headers.get("content-length") or 0)
    if declared > limit * MB:
        raise too_large(declared, limit, what_of(ct))
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > limit * MB:
            raise too_large(size, limit, what_of(ct), at_least=True)
        chunks.append(chunk)
    return b"".join(chunks)


def limits(settings: Any) -> dict[str, int]:
    """What the app checks before uploading (kept in step with the server)."""
    return {
        "photo_mb": settings.max_upload_mb,
        "video_mb": max(settings.max_video_mb, settings.max_upload_mb),
        "file_mb": settings.max_file_mb,
    }
