"""News headlines from Google News RSS (no key). Fetched by this server and cached
for a few minutes, so phones never contact Google. Only fixed Google News URLs are
ever fetched; the user's input only fills query parameters.

An item is {title, source, url, published (ISO, UTC), summary}.
"""

from __future__ import annotations

import asyncio
import html
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import UTC
from email.utils import parsedate_to_datetime
from typing import Any

from meowfee.core.errors import BadRequest

BASE = "https://news.google.com/rss"
TOPICS = ("WORLD", "NATION", "BUSINESS", "TECHNOLOGY", "ENTERTAINMENT", "SPORTS", "SCIENCE", "HEALTH")
# app language -> (hl, ceid language)
LANGS = {"en": ("en", "en"), "ms": ("ms", "ms"), "zh": ("zh-CN", "zh-Hans")}
TTL = 15 * 60
MAX_BYTES = 2 * 1024 * 1024
MAX_ITEMS = 40
_cache: dict[tuple[str, str, str], tuple[float, list[dict[str, Any]]]] = {}
_TAG = re.compile(r"<[^>]*>")


def build_url(region: str, lang: str, topic: str = "", q: str = "") -> str:
    """The Google News feed URL. region: ISO-2 country or "WORLD" (US English edition)."""
    if region == "WORLD":
        gl, lang = "US", "en"
    else:
        gl = region
    hl, ceid_lang = LANGS[lang]
    qs = {"hl": hl, "gl": gl, "ceid": f"{gl}:{ceid_lang}"}
    if q:
        return f"{BASE}/search?" + urllib.parse.urlencode({"q": q, **qs})
    if topic:
        return f"{BASE}/headlines/section/topic/{topic}?" + urllib.parse.urlencode(qs)
    return f"{BASE}?" + urllib.parse.urlencode(qs)


def _strip(s: str) -> str:
    return " ".join(html.unescape(_TAG.sub(" ", s or "")).split())


def parse_rss(text: str) -> list[dict[str, Any]]:
    root = ET.fromstring(text)  # noqa: S314
    out = []
    for it in root.iter("item"):
        title = _strip(it.findtext("title") or "")
        url = (it.findtext("link") or "").strip()
        if not title or not url.startswith(("https://", "http://")):
            continue
        src_el = it.find("source")
        source = _strip(src_el.text or "") if src_el is not None else ""
        if " - " in title:  # Google appends " - Source"
            head, _, tail = title.rpartition(" - ")
            if head and (not source or tail == source):
                title, source = head, source or tail
        summary = _strip(it.findtext("description") or "")
        if summary.startswith(title):  # Google repeats the headline and source here
            summary = ""
        if source and summary.endswith(source):
            summary = summary[: -len(source)].strip()
        pub = ""
        try:
            d = parsedate_to_datetime(it.findtext("pubDate") or "")
            pub = (d if d.tzinfo else d.replace(tzinfo=UTC)).astimezone(UTC).isoformat()
        except (TypeError, ValueError):
            pass
        out.append({"title": title, "source": source, "url": url, "published": pub, "summary": summary})
        if len(out) >= MAX_ITEMS:
            break
    return out


def _fetch(url: str) -> str:
    if not url.startswith(BASE):  # never fetch anything but Google News
        raise ValueError("bad url")
    req = urllib.request.Request(url, headers={"User-Agent": "meowfee-news"})  # noqa: S310
    with urllib.request.urlopen(req, timeout=10) as r:  # noqa: S310 (fixed https host)
        data = r.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("feed too large")
    return data.decode("utf-8", "replace")


async def news(region: str = "MY", lang: str = "en", topic: str = "", q: str = "") -> dict[str, Any]:
    region = (region or "MY").strip().upper()
    if region != "WORLD" and not re.fullmatch(r"[A-Z]{2}", region):
        raise BadRequest("Unknown country")
    lang = (lang or "en").lower()
    if lang not in LANGS:
        raise BadRequest("Unknown language")
    topic = (topic or "").strip().upper()
    if topic and topic not in TOPICS:
        raise BadRequest("Unknown topic")
    q = " ".join((q or "").split())
    if len(q) > 100:
        raise BadRequest("Search is too long")
    if q:
        topic = ""
    key = (region, lang, f"q:{q.lower()}" if q else topic)
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < TTL:
        return {"items": hit[1], "stale": False, "error": None}
    try:
        items = parse_rss(await asyncio.to_thread(_fetch, build_url(region, lang, topic, q)))
    except Exception:
        if hit:  # last good copy
            return {"items": hit[1], "stale": True, "error": None}
        return {"items": [], "stale": True, "error": "News is unavailable right now. Try again in a moment."}
    _cache[key] = (time.time(), items)
    if len(_cache) > 300:
        for k in sorted(_cache, key=lambda k: _cache[k][0])[:100]:
            del _cache[k]
    return {"items": items, "stale": False, "error": None}
