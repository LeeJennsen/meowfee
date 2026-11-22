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
FRESH_MIN = 60  # Refresh asks Google again, but at most once a minute per feed
MAX_BYTES = 2 * 1024 * 1024
MAX_ITEMS = 40
_cache: dict[tuple[str, str, str], tuple[float, list[dict[str, Any]]]] = {}
_TAG = re.compile(r"<[^>]*>")


# Google News editions, checked against the live feeds (asking for a country or language Google
# has no edition for silently returns the US feed): country -> [(hl, ceid language)]. The first
# is used when neither your app language nor English is offered.
EDITIONS = {
    "AR": [("es-419", "es-419")],
    "AU": [("en-AU", "en")],
    "AT": [("de", "de")],
    "BD": [("bn", "bn")],
    "BE": [("fr", "fr"), ("nl", "nl")],
    "BW": [("en-BW", "en")],
    "BR": [("pt-BR", "pt-419")],
    "BG": [("bg", "bg")],
    "CA": [("en-CA", "en"), ("fr-CA", "fr")],
    "CL": [("es-419", "es-419")],
    "CN": [("zh-CN", "zh-Hans")],
    "CO": [("es-419", "es-419")],
    "CU": [("es-419", "es-419")],
    "CZ": [("cs", "cs")],
    "EG": [("ar", "ar")],
    "ET": [("en-ET", "en")],
    "FR": [("fr", "fr")],
    "DE": [("de", "de")],
    "GH": [("en-GH", "en")],
    "GR": [("el", "el")],
    "HK": [("zh-HK", "zh-Hant")],
    "HU": [("hu", "hu")],
    "IN": [
        ("en-IN", "en"),
        ("hi", "hi"),
        ("bn", "bn"),
        ("ml", "ml"),
        ("mr", "mr"),
        ("ta", "ta"),
        ("te", "te"),
    ],
    "ID": [("id", "id"), ("en-ID", "en")],
    "IE": [("en-IE", "en")],
    "IL": [("he", "he"), ("en-IL", "en")],
    "IT": [("it", "it")],
    "JP": [("ja", "ja")],
    "KE": [("en-KE", "en")],
    "LV": [("lv", "lv"), ("en-LV", "en")],
    "LB": [("ar", "ar")],
    "LT": [("lt", "lt")],
    "MY": [("en-MY", "en"), ("ms", "ms"), ("zh-CN", "zh-Hans")],
    "MX": [("es-419", "es-419")],
    "MA": [("fr", "fr")],
    "NA": [("en-NA", "en")],
    "NL": [("nl", "nl")],
    "NZ": [("en-NZ", "en")],
    "NG": [("en-NG", "en")],
    "NO": [("no", "no")],
    "PK": [("en-PK", "en")],
    "PE": [("es-419", "es-419")],
    "PH": [("en-PH", "en")],
    "PL": [("pl", "pl")],
    "PT": [("pt-PT", "pt-150")],
    "RO": [("ro", "ro")],
    "RU": [("ru", "ru")],
    "SA": [("ar", "ar")],
    "SN": [("fr", "fr")],
    "SG": [("en-SG", "en"), ("zh-CN", "zh-Hans")],
    "SK": [("sk", "sk")],
    "SI": [("sl", "sl")],
    "ZA": [("en-ZA", "en")],
    "KR": [("ko", "ko")],
    "ES": [("es", "es")],
    "SE": [("sv", "sv")],
    "CH": [("de", "de"), ("fr", "fr")],
    "TW": [("zh-TW", "zh-Hant")],
    "TZ": [("en-TZ", "en")],
    "TH": [("th", "th")],
    "TR": [("tr", "tr")],
    "UG": [("en-UG", "en")],
    "UA": [("uk", "uk"), ("ru", "ru")],
    "AE": [("ar", "ar")],
    "GB": [("en-GB", "en")],
    "US": [("en-US", "en"), ("es-419", "es-419")],
    "VE": [("es-419", "es-419")],
    "VN": [("vi", "vi")],
    "ZW": [("en-ZW", "en")],
}
TOPIC_WORDS = {"BUSINESS": "business", "TECHNOLOGY": "technology", "SPORTS": "sport", "ENTERTAINMENT": "entertainment",
               "SCIENCE": "science", "HEALTH": "health", "WORLD": "", "NATION": ""}  # fmt: skip


def edition(region: str, lang: str) -> tuple[str, str, str] | None:
    """(gl, hl, ceid language) for a country in your language, else English, else its own; None
    if Google News has no edition for the country."""
    if region == "WORLD":
        return ("US", "en", "en")
    eds = EDITIONS.get(region)
    if not eds:
        return None
    want = {"zh": "zh"}.get(lang, lang)
    for hl, cl in eds:
        if cl.split("-")[0] == want:
            return (region, hl, cl)
    for hl, cl in eds:
        if cl == "en":
            return (region, hl, cl)
    return (region, *eds[0])


def build_url(region: str, lang: str, topic: str = "", q: str = "", place: str = "") -> str:
    """The Google News feed URL. region: ISO-2 country or "WORLD" (US English edition). A country
    with no edition of its own: a search for stories about it (its name, and the topic)."""
    ed = edition(region, lang)
    if ed is None:
        gl, hl, cl = "US", "en-US", "en"
        if not q:
            q = " ".join(x for x in (place or region, TOPIC_WORDS.get(topic, "")) if x)
    else:
        gl, hl, cl = ed
    qs = {"hl": hl, "gl": gl, "ceid": f"{gl}:{cl}"}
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
    # newest first (Google orders by relevance); undated stories go last
    out.sort(key=lambda x: x["published"] or "", reverse=True)
    return out[:MAX_ITEMS]


def _fetch(url: str) -> str:
    if not url.startswith(BASE):  # never fetch anything but Google News
        raise ValueError("bad url")
    req = urllib.request.Request(url, headers={"User-Agent": "meowfee-news"})  # noqa: S310
    with urllib.request.urlopen(req, timeout=10) as r:  # noqa: S310 (fixed https host)
        data = r.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("feed too large")
    return data.decode("utf-8", "replace")


async def _get(
    region: str, lang: str, topic: str, q: str, fresh: bool, place: str = ""
) -> tuple[list[dict[str, Any]], float, bool, bool]:
    """(items, fetched at, stale, failed) for one feed, from the cache when it's recent enough."""
    key = (region, lang, f"q:{q.lower()}" if q else f"{topic}|{place.lower()}")
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < (FRESH_MIN if fresh else TTL):
        return hit[1], hit[0], False, False
    try:
        items = parse_rss(await asyncio.to_thread(_fetch, build_url(region, lang, topic, q, place)))
    except Exception:
        return (hit[1], hit[0], True, False) if hit else ([], 0.0, True, True)  # the last good copy, if any
    _cache[key] = (time.time(), items)
    if len(_cache) > 300:
        for k in sorted(_cache, key=lambda k: _cache[k][0])[:100]:
            del _cache[k]
    return items, _cache[key][0], False, False


async def news(
    region: str = "MY", lang: str = "en", topic: str = "", q: str = "", fresh: bool = False, place: str = ""
) -> dict[str, Any]:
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
    place = " ".join(re.sub(r"[^\w .'()-]", " ", place or "").split())[
        :60
    ]  # the country's name, for a search
    if q:
        topic = ""
    items, at, stale, failed = await _get(region, lang, topic, q, fresh, place)
    used_lang, used_topic = lang, topic
    # Google has no stories for some topics in some languages (Malay Tech, Chinese Business…):
    # show that topic in English rather than nothing.
    if not items and not failed and lang != "en" and region != "WORLD":
        items, at, stale, failed = await _get(region, "en", topic, q, fresh, place)
        used_lang = "en"
    # A country without a national section: its top stories instead.
    if not items and not failed and topic == "NATION":
        items, at, stale, failed = await _get(region, used_lang, "", "", fresh, place)
        used_topic = ""
    if failed:
        return {
            "items": [],
            "stale": True,
            "error": "News is unavailable right now. Try again in a moment.",
            "fetched": None,
        }
    ed = edition(region, used_lang)
    # lang: the language the stories are in; about: a country with no edition, so these are a
    # search for stories that mention it.
    return {"items": items, "stale": stale, "error": None, "fetched": at or None, "lang": ed[2].split("-")[0] if ed else "en",
            "topic": used_topic, "about": None if ed or q else (place or region)}  # fmt: skip
