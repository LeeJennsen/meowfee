"""My apps: the site icon (favicon) for a saved link, fetched safely by this server.

Only https pages, through preview.safe_get (public addresses only, pinned, at most 3
redirects, size and time limits). Only small raster images come back, as a data: URL;
SVG is refused (it can carry scripts)."""

from __future__ import annotations

import asyncio
import base64
import time
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urljoin, urlsplit

from meowfee.core.errors import BadRequest
from meowfee.services import preview

MAX_ICON = 64 * 1024
TTL = 24 * 3600
TYPES = {
    "image/png": b"\x89PNG", "image/x-icon": b"\x00\x00\x01\x00", "image/vnd.microsoft.icon": b"\x00\x00\x01\x00",
    "image/jpeg": b"\xff\xd8\xff", "image/gif": b"GIF8", "image/webp": b"RIFF",
}  # fmt: skip
_cache: dict[str, tuple[float, str | None]] = {}


class _Icons(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.found: list[tuple[int, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag != "link":
            return
        a = {k.lower(): (v or "") for k, v in attrs}
        rel, href = a.get("rel", "").lower(), a.get("href", "")
        if not href or "svg" in a.get("type", "") or href.lower().split("?")[0].endswith(".svg"):
            return
        if "apple-touch-icon" in rel:
            self.found.append((0, href))
        elif "icon" in rel.split():
            self.found.append((1, href))


def site_of(url: str) -> str:
    """The https origin of a link, or BadRequest (no other schemes, no odd ports)."""
    parts = urlsplit((url or "").strip())
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.password:
        raise BadRequest("Icons can only be fetched for https:// links")
    if parts.port not in (None, 443):
        raise BadRequest("Unusual port")
    return f"https://{parts.hostname.lower()}"


def _image(url: str) -> str | None:
    try:
        _, ctype, body = preview.safe_get(url, max_bytes=MAX_ICON, accept="image/*")
    except (preview.PreviewError, OSError, ValueError):
        return None
    magic = TYPES.get(ctype)
    if magic is None or not body.startswith(magic) or len(body) > MAX_ICON:
        return None
    return f"data:{ctype};base64,{base64.b64encode(body).decode()}"


def _find(site: str) -> str | None:
    cands: list[str] = []
    try:
        final, ctype, html = preview.safe_get(site + "/", max_bytes=256 * 1024)
        if ctype == "text/html":
            p = _Icons()
            p.feed(html.decode("utf-8", "replace"))
            cands = [urljoin(final, href) for _, href in sorted(p.found)]
    except (preview.PreviewError, OSError, ValueError):
        pass
    for u in [*cands[:3], site + "/favicon.ico"]:
        if urlsplit(u).scheme != "https":
            continue
        got = _image(u)
        if got:
            return got
    return None


async def favicon(url: str) -> dict[str, Any]:
    site = site_of(url)
    hit = _cache.get(site)
    if hit and time.time() - hit[0] < TTL:
        return {"icon": hit[1]}
    icon = await asyncio.to_thread(_find, site)
    _cache[site] = (time.time(), icon)
    if len(_cache) > 2000:
        _cache.pop(next(iter(_cache)))
    return {"icon": icon}
