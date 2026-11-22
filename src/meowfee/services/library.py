"""Entertainment: free and legal books, audiobooks, films, music and radio.

* Books: Project Gutenberg's public-domain books, through the Internet Archive's mirror
  (the "gutenberg" collection), read in the app as plain text.
* Audiobooks: LibriVox volunteer recordings of public-domain books ("librivoxaudio").
* Films: public-domain feature films, silent films, comedies, sci-fi & horror, classic
  cartoons and classic TV from the Internet Archive.
* Music: Creative Commons netlabel releases ("netlabels") and live concerts from bands
  that allow taping and sharing ("etree", the Live Music Archive).
* Radio: internet radio stations from the community Radio Browser directory (only
  stations with https streams, which browsers allow inside the app).

Searches and details are fetched by this server and cached; films and audio stream
straight from archive.org (or the station) to the player.
"""

from __future__ import annotations

import asyncio
import html
import json
import re
import time
import urllib.parse
import urllib.request
from typing import Any

from meowfee.core.errors import BadRequest, NotFound

UA = "meowfee-library/1.0 (https://meowfee.com)"
ARCHIVE = "https://archive.org/"
RADIO_HOSTS = (
    "https://de1.api.radio-browser.info/",
    "https://de2.api.radio-browser.info/",
    "https://fi1.api.radio-browser.info/",
)
MAX_JSON = 4_000_000
MAX_TEXT = 4_000_000

# shelf -> (archive query, media type)
SHELVES: dict[str, tuple[str, str]] = {
    "books": ("collection:gutenberg", "texts"),
    "audiobooks": ("collection:librivoxaudio", "audio"),
    "films": ("collection:feature_films", "movies"),
    "silent": ("collection:silent_films", "movies"),
    "comedy": ("collection:Comedy_Films", "movies"),
    "scifi": ("collection:SciFi_Horror", "movies"),
    "cartoons": ("collection:classic_cartoons", "movies"),
    "tv": ("collection:classic_tv", "movies"),
    "music": ("collection:netlabels", "audio"),
    "live": ("collection:etree", "etree"),
}
SORTS = {"popular": "downloads desc", "new": "publicdate desc", "title": "titleSorter asc"}


def _get(url: str, limit: int) -> bytes:
    if not url.startswith((ARCHIVE, *RADIO_HOSTS)):
        raise ValueError("bad url")
    req = urllib.request.Request(url, headers={"User-Agent": UA})  # noqa: S310
    with urllib.request.urlopen(req, timeout=20) as r:  # noqa: S310 (fixed https hosts)
        data = r.read(limit + 1)
    if len(data) > limit:
        raise ValueError("too large")
    return data


async def _json(url: str) -> Any:
    return json.loads(await asyncio.to_thread(_get, url, MAX_JSON))


_cache: dict[str, tuple[float, Any]] = {}


async def _cached(key: str, ttl: float, make: Any) -> Any:
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    try:
        val = await make()
    except (BadRequest, NotFound):
        raise
    except Exception as e:
        if hit:
            return hit[1]
        raise NotFound("The library can't be reached right now. Try again in a minute.") from e
    _cache[key] = (time.time(), val)
    if len(_cache) > 400:
        for k in sorted(_cache, key=lambda k: _cache[k][0])[:120]:
            del _cache[k]
    return val


_ID = re.compile(r"^[A-Za-z0-9._-]{1,120}$")


def _clean(q: str) -> str:
    """Search words only: no query syntax from outside."""
    words = re.findall(r"[\w'’-]+", q or "", re.UNICODE)[:12]
    return " ".join(w.replace('"', "") for w in words)


def _first(v: Any) -> str:
    if isinstance(v, list):
        v = v[0] if v else ""
    return str(v or "")


def _strip_html(s: str, n: int = 700) -> str:
    s = re.sub(r"<br\s*/?>|</p>", "\n", s or "", flags=re.I)
    s = html.unescape(re.sub(r"<[^>]+>", "", s))
    s = re.sub(r"\n\s*\n+", "\n\n", s).strip()
    return s[:n] + ("…" if len(s) > n else "")


async def search(shelf: str, q: str = "", sort: str = "popular", page: int = 1) -> dict[str, Any]:
    if shelf not in SHELVES:
        raise BadRequest("Unknown shelf")
    base, media = SHELVES[shelf]
    words = _clean(q)
    page = max(1, min(50, page))
    query = f"{base} AND mediatype:{media}"
    if words:
        query += f" AND (title:({words}) OR creator:({words}) OR subject:({words}))"
    params = [
        ("q", query),
        *[("fl[]", f) for f in ("identifier", "title", "creator", "year", "downloads", "date")],
        ("sort[]", SORTS.get(sort, SORTS["popular"])),
        ("rows", "36"),
        ("page", str(page)),
        ("output", "json"),
    ]
    url = f"{ARCHIVE}advancedsearch.php?" + urllib.parse.urlencode(params)

    async def make() -> dict[str, Any]:
        d = await _json(url)
        docs = d.get("response", {}).get("docs", [])
        return {
            "total": d.get("response", {}).get("numFound", 0),
            "items": [
                {
                    "id": x["identifier"],
                    "title": _first(x.get("title"))[:200],
                    "creator": re.sub(r",\s*\d{4}-\d{0,4}$", "", _first(x.get("creator")))[:120],
                    "year": _first(x.get("year") or (_first(x.get("date"))[:4])),
                    "downloads": x.get("downloads") or 0,
                    "thumb": f"{ARCHIVE}services/img/{urllib.parse.quote(x['identifier'])}",
                }
                for x in docs
                if _ID.match(x.get("identifier", ""))
            ],
        }

    return await _cached(f"s:{shelf}:{words}:{sort}:{page}", 3600, make)


def _num(v: Any) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        if isinstance(v, str) and ":" in v:  # "4:05"
            parts = [float(p) for p in v.split(":") if p.replace(".", "", 1).isdigit()]
            secs = 0.0
            for p in parts:
                secs = secs * 60 + p
            return secs
        return 0.0


async def item(ident: str) -> dict[str, Any]:
    if not _ID.match(ident or ""):
        raise BadRequest("Unknown item")

    async def make() -> dict[str, Any]:
        d = await _json(f"{ARCHIVE}metadata/{urllib.parse.quote(ident)}")
        if not d or "metadata" not in d:
            raise NotFound("That isn't in the library")
        md, files = d["metadata"], d.get("files", [])
        url = lambda name: f"{ARCHIVE}download/{urllib.parse.quote(ident)}/{urllib.parse.quote(name)}"  # noqa: E731
        kind = md.get("mediatype")
        out: dict[str, Any] = {
            "id": ident,
            "kind": "audio" if kind == "etree" else kind,
            "title": _first(md.get("title"))[:200],
            "creator": _first(md.get("creator"))[:160],
            "year": _first(md.get("year") or md.get("date"))[:10],
            "description": _strip_html(_first(md.get("description"))),
            "license": _first(md.get("licenseurl")),
            "thumb": f"{ARCHIVE}services/img/{urllib.parse.quote(ident)}",
            "page": f"https://archive.org/details/{ident}",
        }
        if kind == "movies":
            vids = [
                f
                for f in files
                if f.get("format") in ("h.264", "512Kb MPEG4", "MPEG4", "h.264 IA")
                and f["name"].endswith(".mp4")
            ]
            # one entry per film: prefer the lighter 512kb copy for phones
            vids.sort(key=lambda f: (0 if "512kb" in f["name"].lower() else 1, int(f.get("size") or 0)))
            seen, tracks = set(), []
            for f in vids:
                stem = re.sub(r"(_512kb)?\.mp4$", "", f["name"], flags=re.I)
                if stem in seen:
                    continue
                seen.add(stem)
                tracks.append(
                    {
                        "title": _first(f.get("title")) or stem.replace("_", " "),
                        "url": url(f["name"]),
                        "length": _num(f.get("length")),
                    }
                )
            out["tracks"] = tracks[:60]
        elif kind in ("audio", "etree"):
            mp3 = [
                f
                for f in files
                if f["name"].lower().endswith(".mp3") and f.get("source") in ("original", "derivative")
            ]
            # one copy per track: LibriVox has 64kb and 128kb; keep the smaller
            best: dict[str, dict[str, Any]] = {}
            for f in mp3:
                stem = re.sub(r"_(64|128)kb\.mp3$|\.mp3$", "", f["name"], flags=re.I)
                if stem not in best or int(f.get("size") or 0) < int(best[stem].get("size") or 0):
                    best[stem] = f
            ordered = sorted(
                best.values(),
                key=lambda f: (
                    (f.get("track") and _num(_first(f.get("track")).split("/")[0])) or 9999,
                    f["name"],
                ),
            )
            out["tracks"] = [
                {
                    "title": _first(f.get("title")) or re.sub(r"\.mp3$", "", f["name"]).replace("_", " "),
                    "url": url(f["name"]),
                    "length": _num(f.get("length")),
                }
                for f in ordered
            ][:300]
        elif kind == "texts":
            # the Gutenberg plain text, not the OCR of a scan (_djvu.txt)
            txt = [f for f in files if f["name"].endswith(".txt") and not f["name"].endswith("_djvu.txt")]
            txt.sort(key=lambda f: (f.get("format") != "Text", -int(f.get("size") or 0)))
            out["text"] = txt[0]["name"] if txt else None
        return out

    return await _cached(f"i:{ident}", 6 * 3600, make)


_START = re.compile(r"\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG[^\n]*\n", re.I)
_END = re.compile(r"\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG|End of (the )?Project Gutenberg", re.I)
_OLD_START = re.compile(r"\*END\*THE SMALL PRINT![^\n]*\n", re.I)  # older Gutenberg files
_texts: dict[str, tuple[float, str]] = {}


async def book_text(ident: str) -> dict[str, Any]:
    info = await item(ident)
    name = info.get("text")
    if info.get("kind") != "texts" or not name:
        raise NotFound("This book has no text to read here")
    hit = _texts.get(ident)
    if hit:
        return {"id": ident, "title": info["title"], "creator": info["creator"], "text": hit[1]}
    try:
        raw = await asyncio.to_thread(
            _get, f"{ARCHIVE}download/{urllib.parse.quote(ident)}/{urllib.parse.quote(name)}", MAX_TEXT
        )
    except Exception as e:
        raise NotFound("The book can't be downloaded right now. Try again in a minute.") from e
    text = raw.decode("utf-8", "replace").replace("\r\n", "\n")
    m = _START.search(text) or _OLD_START.search(text)
    if m:
        text = text[m.end() :]
    e = _END.search(text)
    if e:
        text = text[: e.start()]
    text = text.strip()
    _texts[ident] = (time.time(), text)
    if len(_texts) > 12:
        del _texts[min(_texts, key=lambda k: _texts[k][0])]
    return {"id": ident, "title": info["title"], "creator": info["creator"], "text": text}


# ── radio ────────────────────────────────────────────────────────────────────
async def radio(country: str = "", q: str = "", tag: str = "") -> list[dict[str, Any]]:
    params: dict[str, str] = {"order": "clickcount", "reverse": "true", "limit": "80", "hidebroken": "true"}
    if re.fullmatch(r"[A-Za-z]{2}", country or ""):
        params["countrycode"] = country.upper()
    if q:
        params["name"] = _clean(q)[:60]
    if tag:
        params["tag"] = _clean(tag)[:30]
    qs = urllib.parse.urlencode(params)

    async def make() -> list[dict[str, Any]]:
        last: Exception | None = None
        for host in RADIO_HOSTS:
            try:
                rows = await _json(f"{host}json/stations/search?{qs}")
                break
            except Exception as e:  # try the next mirror
                last = e
        else:
            raise NotFound("Radio stations can't be reached right now") from last
        out = []
        for x in rows:
            u = x.get("url_resolved") or x.get("url") or ""
            # https streams that browsers play in an <audio> element: not HLS or playlist
            # files (.pls/.m3u), and only ones that passed the directory's last check
            codec = (x.get("codec") or "").upper()
            path = urllib.parse.urlsplit(u).path.lower()
            if (
                not u.startswith("https://")
                or not x.get("lastcheckok", 1)
                or path.endswith((".m3u8", ".m3u", ".pls", ".asx", ".xspf"))
                or ".m3u8" in u
                or codec not in ("MP3", "AAC", "AAC+", "OGG", "OPUS", "")
            ):
                continue
            # the station's own address, as a second try when the resolved one has gone stale
            alt = x.get("url") or ""
            alt = alt if alt.startswith("https://") and alt != u else ""
            out.append(
                {
                    "id": x.get("stationuuid"),
                    "name": (x.get("name") or "").strip()[:80],
                    "url": u,
                    "alt": alt,
                    "country": x.get("countrycode") or "",
                    "tags": ", ".join((x.get("tags") or "").split(",")[:3])[:80],
                    "codec": x.get("codec") or "",
                }
            )
        return out[:60]

    return await _cached(f"r:{qs}", 1800, make)
