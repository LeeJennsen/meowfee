"""GIF and sticker search through KLIPY or GIPHY (Tenor's public API closed on
30 June 2026).

The phones never talk to the provider: searches and thumbnails go through
this server, and a GIF you send is downloaded once and stored with your other
chat media, so it keeps working even if the provider removes it.

Set MEOWFEE_GIF_KEY (and MEOWFEE_GIF_PROVIDER=klipy|giphy). Without a key, search is
off, but saved GIFs and GIFs from your phone still work.
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any
from urllib.parse import quote, urlencode

from meowfee.core.errors import BadRequest

from .context import Ctx
from .preview import PreviewError, safe_get

HOSTS = {
    "klipy": ("klipy.com",),
    "giphy": ("giphy.com",),
}
MAX_GIF = 8 * 1024 * 1024
MAX_THUMB = 1024 * 1024
_cache: dict[str, tuple[float, Any]] = {}
_thumbs: dict[str, tuple[float, str, bytes]] = {}
_thumb_bytes = 0


def enabled(ctx: Ctx) -> bool:
    return bool(ctx.settings.gif_key)


def _host_ok(provider: str):
    suffixes = HOSTS[provider]
    return lambda host: any(host == s or host.endswith("." + s) for s in suffixes)


def _get_json(ctx: Ctx, url: str) -> Any:
    _, _ctype, body = safe_get(
        url,
        max_bytes=2 * 1024 * 1024,
        accept="application/json",
        allow_host=_host_ok(ctx.settings.gif_provider),
    )
    return json.loads(body)


def _pick(d: dict[str, Any], *path: str) -> Any:
    for p in path:
        if not isinstance(d, dict):
            return None
        d = d.get(p)
    return d


def _klipy_items(data: Any) -> list[dict[str, Any]]:
    rows = _pick(data, "data", "data") or []
    out = []
    for r in rows:
        f = r.get("file") or {}

        def fmt(size: str, kind: str = "gif", f: dict[str, Any] = f) -> dict[str, Any] | None:
            v = _pick(f, size, kind)
            return v if isinstance(v, dict) and v.get("url") else None

        full = fmt("md") or fmt("hd") or fmt("sm") or fmt("md", "webp")
        thumb = fmt("sm") or fmt("xs") or fmt("sm", "webp") or full
        if not full:
            continue
        out.append(
            {
                "id": str(r.get("slug") or r.get("id")),
                "title": (r.get("title") or "")[:100],
                "url": full["url"],
                "thumb": thumb["url"],
                "w": int(full.get("width") or 0) or None,
                "h": int(full.get("height") or 0) or None,
            }
        )
    return out


def _giphy_items(data: Any) -> list[dict[str, Any]]:
    out = []
    for r in data.get("data") or []:
        im = r.get("images") or {}
        full = im.get("fixed_width") or im.get("downsized") or im.get("original") or {}
        thumb = im.get("fixed_width_small") or im.get("preview_gif") or full
        if not full.get("url"):
            continue
        out.append(
            {
                "id": str(r.get("id")),
                "title": (r.get("title") or "")[:100],
                "url": full["url"],
                "thumb": thumb.get("url") or full["url"],
                "w": int(full.get("width") or 0) or None,
                "h": int(full.get("height") or 0) or None,
            }
        )
    return out


def _search_url(ctx: Ctx, kind: str, q: str, page: int) -> str:
    key = ctx.settings.gif_key or ""
    if ctx.settings.gif_provider == "giphy":
        endpoint = "search" if q else "trending"
        params = {"api_key": key, "limit": 24, "offset": (page - 1) * 24, "rating": "pg-13"}
        if q:
            params["q"] = q
        return f"https://api.giphy.com/v1/{kind}/{endpoint}?{urlencode(params)}"
    endpoint = "search" if q else "trending"
    params = {"page": page, "per_page": 24, "rating": "pg-13", "customer_id": "meowfee"}
    if q:
        params["q"] = q
    return f"https://api.klipy.com/api/v1/{quote(key)}/{kind}/{endpoint}?{urlencode(params)}"


async def search(ctx: Ctx, kind: str, q: str, page: int = 1) -> list[dict[str, Any]]:
    if not enabled(ctx):
        return []
    if kind not in ("gifs", "stickers"):
        raise BadRequest("Unknown kind")
    q = q.strip()[:80]
    page = max(1, min(page, 20))
    key = f"{ctx.settings.gif_provider}:{kind}:{q.lower()}:{page}"
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < 600:
        return hit[1]
    try:
        data = await asyncio.to_thread(_get_json, ctx, _search_url(ctx, kind, q, page))
    except (PreviewError, ValueError, OSError) as e:
        raise BadRequest(f"GIF search isn't available right now ({e})") from None
    items = _giphy_items(data) if ctx.settings.gif_provider == "giphy" else _klipy_items(data)
    if len(_cache) > 500:
        _cache.clear()
    _cache[key] = (time.time(), items)
    return items


async def thumb(ctx: Ctx, url: str) -> tuple[str, bytes]:
    """A small preview image, fetched by the server (cached in memory)."""
    global _thumb_bytes
    hit = _thumbs.get(url)
    if hit and time.time() - hit[0] < 3600:
        return hit[1], hit[2]
    try:
        _, ctype, body = await asyncio.to_thread(
            safe_get,
            url,
            max_bytes=MAX_THUMB,
            accept="image/*",
            allow_host=_host_ok(ctx.settings.gif_provider),
        )
    except PreviewError as e:
        raise BadRequest(str(e)) from None
    if not ctype.startswith("image/"):
        raise BadRequest("Not an image")
    if _thumb_bytes > 64 * 1024 * 1024:
        _thumbs.clear()
        _thumb_bytes = 0
    _thumbs[url] = (time.time(), ctype, body)
    _thumb_bytes += len(body)
    return ctype, body


async def download(ctx: Ctx, url: str) -> tuple[str, bytes]:
    try:
        _, ctype, body = await asyncio.to_thread(
            safe_get, url, max_bytes=MAX_GIF, accept="image/*", allow_host=_host_ok(ctx.settings.gif_provider)
        )
    except PreviewError as e:
        raise BadRequest(f"Couldn't get that GIF ({e})") from None
    if ctype not in ("image/gif", "image/webp", "image/png"):
        raise BadRequest("Not a GIF")
    return ctype, body
