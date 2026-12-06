"""Over-the-air updates for the Android app: which web bundle is current, and the bundle itself.

Open to everyone (the app asks before anyone signs in): it is the same code meowfee.com serves.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
import time
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse

from meowfee import appbundle

router = APIRouter(prefix="/api/app-bundle", tags=["app"])

# Fingerprinted once at startup: static/ only changes with a deploy (a restart).
VERSION = appbundle.static_hash()
_zip: tuple[bytes, str] | None = None
_lock = asyncio.Lock()


async def _bundle() -> tuple[bytes, str]:
    """The zip and its SHA-256, built on first use (a second or so, off the event loop)."""
    global _zip
    if _zip is None:
        async with _lock:
            if _zip is None:
                data = await asyncio.to_thread(appbundle.build_zip, appbundle.STATIC, VERSION)
                _zip = (data, hashlib.sha256(data).hexdigest())
    return _zip


_latest: tuple[float, str, dict[str, Any] | None] = (0.0, "", None)


def latest_native(path: str, download_url: str) -> dict[str, Any] | None:
    """The newest Android release: {version, tag, url}, from the latest.json the deploy
    script keeps next to the APK (read at most once a minute), or None if there isn't one."""
    global _latest
    at, was, cached = _latest
    if was == path and time.monotonic() - at < 60:
        return cached
    out = None
    try:
        raw = json.loads(Path(path).read_text("utf-8")) if path else {}
        version = str(raw.get("version") or "").lstrip("vV")
        if re.fullmatch(r"\d+(\.\d+){1,3}", version):
            url = str(raw.get("url") or "")
            if url.startswith("/"):
                url = re.sub(r"(https?://[^/]+).*", r"\1", download_url) + url
            out = {"version": version, "tag": f"v{version}", "url": url or download_url,
                   "published": raw.get("published")}  # fmt: skip
    except (OSError, ValueError, AttributeError):
        out = None
    _latest = (time.monotonic(), path, out)
    return out


def _base(request: Request) -> str:
    public = request.app.state.settings.public_url
    return (public or str(request.base_url)).rstrip("/")


@router.get("")
async def current(request: Request):
    settings = request.app.state.settings
    _, checksum = await _bundle()
    return JSONResponse(
        {
            "version": VERSION,
            "bundle_url": f"{_base(request)}/api/app-bundle/download.zip?v={VERSION}",
            "checksum": checksum,
            "min_native_version": settings.min_native_version,
            "download_url": settings.native_download_url,
            # The newest Android app: an installed one older than it offers the update.
            "latest_native": latest_native(settings.native_latest_file, settings.native_download_url),
        },
        headers={"Cache-Control": "no-cache"},
    )


@router.get("/download.zip")
async def download(v: str = ""):
    data, checksum = await _bundle()
    # The versioned address never changes what it serves: cache it for good. Without ?v=, always ask.
    cache = "public, max-age=31536000, immutable" if v == VERSION else "no-cache"
    return Response(
        data,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="meowfee-web-{VERSION}.zip"',
            "Cache-Control": cache,
            "ETag": f'"{checksum}"',
        },
    )
