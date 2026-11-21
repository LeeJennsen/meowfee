"""Banks, e-wallets and platforms: the account picker's list, their official
logos, and finding them in statement lines.

The list ships with the app (finance/institutions.json). Logos are read live
from each institution's own website by this server (the icon its home page
declares, else /apple-touch-icon.png or /favicon.ico), with DuckDuckGo's and
Google's public icon services as fallbacks (they're only told the bank's
domain), then kept on disk for a month. Phones
only ever load them from this server, so no bank sees who uses it, and only
the fixed sites in the list are ever fetched.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
import urllib.parse
import urllib.request
from functools import cache
from pathlib import Path
from typing import Any

log = logging.getLogger("meowfee.institutions")
LIST = Path(__file__).resolve().parent.parent / "finance" / "institutions.json"
LOGO_TTL = 30 * 86400
FAIL_TTL = 86400
MAX_LOGO = 300_000
MAX_PAGE = 600_000
UA = {
    "User-Agent": "Mozilla/5.0 (compatible; meowfee-logos/1.0)",
    "Accept": "text/html,image/*;q=0.9,*/*;q=0.5",
}
COUNTRY_OF_CURRENCY = {
    "MYR": "MY", "SGD": "SG", "IDR": "ID", "THB": "TH", "PHP": "PH", "VND": "VN", "BND": "BN",
    "HKD": "HK", "INR": "IN", "AUD": "AU", "GBP": "GB", "CNY": "CN",
}  # fmt: skip


@cache
def all_() -> tuple[dict[str, Any], ...]:
    data = json.loads(LIST.read_text())["institutions"]
    for x in data:
        x["_re"] = [re.compile(p, re.I) for p in x.get("match", [])]
        x["_parent_re"] = [re.compile(p, re.I) for p in x.get("parent_match", [])]
    return tuple(data)


def get(inst_id: str | None) -> dict[str, Any] | None:
    return next((x for x in all_() if x["id"] == inst_id), None) if inst_id else None


def public() -> list[dict[str, Any]]:
    """The list as the app shows it."""
    keys = ("id", "name", "type", "country", "parent")
    return [{k: x[k] for k in keys if x.get(k) is not None} for x in all_()]


def mentions(inst: dict[str, Any], text: str) -> bool:
    return any(p.search(text or "") for p in inst["_re"])


def find(text: str, country: str | None = None) -> list[dict[str, Any]]:
    """Institutions named in a piece of text (this country's and worldwide ones)."""
    return [x for x in all_() if (not country or x.get("country") in (country, "")) and mentions(x, text)]


def of_account(acc: dict[str, Any], country: str | None = None) -> dict[str, Any] | None:
    """The institution an account is with: the one picked, else one its name or provider names."""
    if inst := get(acc.get("inst")):
        return inst
    label = f"{acc.get('name', '')} {acc.get('institution', '')}"
    found = find(label, country)
    # "TNG GO+" names both Touch 'n Go and GO+: the pot inside the app is the better fit.
    return next((x for x in found if x.get("parent")), found[0] if found else None)


def account_patterns(acc: dict[str, Any], country: str | None = None) -> list[re.Pattern[str]]:
    """What a statement line says when money moves to or from this account."""
    inst = of_account(acc, country)
    return list(inst["_re"]) if inst else []


# ── logos ─────────────────────────────────────────────────────────────────────
_locks: dict[str, asyncio.Lock] = {}
_failed: dict[str, float] = {}


def _image_type(body: bytes) -> str | None:
    """Raster images only (an SVG could carry script)."""
    if body.startswith(b"\x89PNG"):
        return "image/png"
    if body.startswith(b"GIF8"):
        return "image/gif"
    if body.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if body.startswith(b"\x00\x00\x01\x00"):
        return "image/x-icon"
    if body.startswith(b"RIFF") and body[8:12] == b"WEBP":
        return "image/webp"
    return None


def _get(url: str, limit: int) -> tuple[str, bytes]:
    if not url.startswith("https://"):
        raise ValueError("https only")
    req = urllib.request.Request(url, headers=UA)  # noqa: S310 (https, sites from the bundled list)
    with urllib.request.urlopen(req, timeout=8) as r:  # noqa: S310
        body = r.read(limit + 1)
        if len(body) > limit:
            raise ValueError("too large")
        return r.geturl(), body


def _declared_icons(page_url: str, html: bytes) -> list[str]:
    """Icons a home page declares, biggest first (apple-touch-icon is usually 180 px)."""
    out = []
    for tag in re.findall(rb"<link\b[^>]*>", html, re.I):
        rel = re.search(rb"""rel\s*=\s*["']([^"']+)""", tag, re.I)
        href = re.search(rb"""href\s*=\s*["']([^"']+)""", tag, re.I)
        if not rel or not href or b"icon" not in rel[1].lower() or b"mask" in rel[1].lower():
            continue
        size = re.search(rb"""sizes\s*=\s*["'](\d+)""", tag, re.I)
        px = int(size[1]) if size else (180 if b"apple" in rel[1].lower() else 32)
        if href[1].lower().endswith(b".svg"):
            continue
        out.append((px if px <= 512 else 0, urllib.parse.urljoin(page_url, href[1].decode(errors="ignore"))))
    return [u for _, u in sorted(out, reverse=True)]


def _fetch_logo(site: str) -> tuple[bytes, str] | None:
    tries: list[str] = []
    try:
        page_url, html = _get(site, MAX_PAGE)
        tries += _declared_icons(page_url, html)[:4]
    except Exception as e:
        log.info("logo page %s: %s", site, e)
    root = "{0.scheme}://{0.netloc}".format(urllib.parse.urlsplit(site))
    host = urllib.parse.urlsplit(site).netloc.removeprefix("www.")
    tries += [
        f"{root}/apple-touch-icon.png",
        f"{root}/favicon.ico",
        f"https://icons.duckduckgo.com/ip3/{host}.ico",
        f"https://www.google.com/s2/favicons?domain={urllib.parse.urlsplit(site).netloc}&sz=128",
    ]
    for url in dict.fromkeys(tries):
        try:
            _, body = _get(url, MAX_LOGO)
        except Exception:  # noqa: S112
            continue
        if len(body) > 100 and (kind := _image_type(body)):
            return body, kind
    return None


def _logo_sync(site: str, path: Path, key: str) -> tuple[bytes, str] | None:
    cached = path.read_bytes() if path.exists() else None
    if cached and time.time() - path.stat().st_mtime < LOGO_TTL:
        return cached, _image_type(cached) or "image/png"
    got = None if time.time() - _failed.get(key, 0) < FAIL_TTL else _fetch_logo(site)
    if got is None:
        _failed.setdefault(key, time.time())
        return (cached, _image_type(cached) or "image/png") if cached else None  # an old copy beats none
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(got[0])
    _failed.pop(key, None)
    return got


async def logo(inst_id: str, cache_dir: Path) -> tuple[bytes, str] | None:
    """The institution's logo (bytes, content type), from the disk cache or its website."""
    x = get(inst_id)
    if x is None or not x.get("site"):  # no official site listed: the app shows initials
        return None
    parts = urllib.parse.urlsplit(x["site"])
    key = re.sub(r"[^a-z0-9]+", "-", parts.netloc + parts.path).strip("-")
    async with _locks.setdefault(key, asyncio.Lock()):
        return await asyncio.to_thread(_logo_sync, x["site"], cache_dir / f"{key}.img", key)
