"""Find something to play in a room without leaving it: YouTube, Spotify and SoundCloud
search, asked by this server (phones never talk to the search APIs) and cached a while.

* YouTube: the YouTube Data API when MEOWFEE_YOUTUBE_API_KEY is set (a free key); otherwise
  public Invidious / Piped instances (no key at all), tried in the order of
  MEOWFEE_YOUTUBE_SEARCH_INSTANCES. One that fails is skipped for a few minutes.
* Spotify: the Web API with an app's client credentials (MEOWFEE_SPOTIFY_CLIENT_ID/SECRET).
* SoundCloud: its API with an app's client credentials (MEOWFEE_SOUNDCLOUD_CLIENT_ID/SECRET).
A source without what it needs isn't offered (sources() leaves it out).

Only fixed https hosts are fetched: the API hosts below and the instances the admin
configured; what people type only fills query parameters, and redirects are not followed.

A result is {source, id, url, title, by, duration (seconds or null), thumb (or null)}, where
url is a normal YouTube / Spotify / SoundCloud link the room's players understand.
"""

from __future__ import annotations

import asyncio
import base64
import json
import re
import time
import urllib.parse
import urllib.request
from typing import Any

from meowfee.config import Settings
from meowfee.core.errors import BadRequest, NotFound

UA = "meowfee-rooms/1.0 (https://meowfee.com)"
TIMEOUT = 8
MAX_BYTES = 2_000_000
TTL = 10 * 60
LIMIT = 15
SKIP_FOR = 5 * 60  # a YouTube instance that failed is left alone this long
SOURCES = ("youtube", "spotify", "soundcloud")

YT_API = "https://www.googleapis.com/youtube/v3/"
SPOTIFY_AUTH = "https://accounts.spotify.com/api/token"
SPOTIFY_API = "https://api.spotify.com/v1/"
SC_AUTH = "https://secure.soundcloud.com/oauth/token"
SC_API = "https://api.soundcloud.com/"
# pictures the app may show (the page's CSP allows these hosts)
THUMB_HOSTS = ("https://i.ytimg.com/", "https://i.scdn.co/", "https://i1.sndcdn.com/")
_YT_ID = re.compile(r"^[\w-]{11}$")
_SP_ID = re.compile(r"^[A-Za-z0-9]{10,40}$")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a: Any, **k: Any) -> None:  # a redirect is an error here
        return None


_opener = urllib.request.build_opener(_NoRedirect)


def _fetch(url: str, *, allow: tuple[str, ...], headers: dict[str, str] | None = None,
           data: bytes | None = None) -> Any:  # fmt: skip
    """GET (or POST `data`) a JSON URL on one of the `allow`ed https hosts."""
    if not url.startswith(allow) or not all(a.startswith("https://") for a in allow):
        raise ValueError("bad url")
    req = urllib.request.Request(  # noqa: S310 (fixed https hosts, checked above)
        url, data=data, headers={"User-Agent": UA, "Accept": "application/json", **(headers or {})}
    )
    with _opener.open(req, timeout=TIMEOUT) as r:
        body = r.read(MAX_BYTES + 1)
    if len(body) > MAX_BYTES:
        raise ValueError("response too large")
    return json.loads(body)


async def _get(url: str, **kw: Any) -> Any:
    return await asyncio.to_thread(_fetch, url, **kw)


def _thumb(url: Any) -> str | None:
    return url if isinstance(url, str) and url.startswith(THUMB_HOSTS) else None


def _secs(v: Any) -> int | None:
    try:
        n = int(v)
    except (TypeError, ValueError):
        return None
    return n if n > 0 else None


def _iso_secs(v: str) -> int | None:
    """PT1H2M3S -> 3723."""
    m = re.fullmatch(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", v or "")
    if not m:
        return None
    d, h, mi, s = (int(x or 0) for x in m.groups())
    return (d * 86400 + h * 3600 + mi * 60 + s) or None


def _yt(vid: str, title: Any, by: Any, duration: int | None) -> dict[str, Any] | None:
    if not isinstance(vid, str) or not _YT_ID.match(vid) or not title:
        return None
    return {
        "source": "youtube",
        "id": vid,
        "url": f"https://www.youtube.com/watch?v={vid}",
        "title": str(title)[:200],
        "by": str(by or "")[:120],
        "duration": duration,
        "thumb": f"https://i.ytimg.com/vi/{vid}/mqdefault.jpg",
    }


# ── which sources this server offers ─────────────────────────────────────────
def _instances(s: Settings) -> list[tuple[str, str]]:
    """[(kind, base url)] from the setting: "https://inv.example,piped:https://api.piped.example"."""
    out = []
    for raw in (s.youtube_search_instances or "").split(","):
        raw = raw.strip().rstrip("/")
        kind = "invidious"
        if raw.startswith(("piped:", "invidious:")):
            kind, raw = raw.split(":", 1)
        if raw.startswith("https://") and "/" not in raw[8:] and "@" not in raw:
            out.append((kind, raw))
    return out


def sources(s: Settings) -> list[str]:
    out = []
    if s.youtube_api_key or _instances(s):
        out.append("youtube")
    if s.spotify_client_id and s.spotify_client_secret:
        out.append("spotify")
    if s.soundcloud_client_id and s.soundcloud_client_secret:
        out.append("soundcloud")
    return out


# ── YouTube ──────────────────────────────────────────────────────────────────
_down: dict[str, float] = {}  # instance -> skip until


async def _youtube_api(key: str, q: str) -> list[dict[str, Any]]:
    qs = urllib.parse.urlencode(
        {
            "part": "snippet",
            "type": "video",
            "videoEmbeddable": "true",
            "maxResults": LIMIT,
            "q": q,
            "key": key,
        }
    )
    found = await _get(f"{YT_API}search?{qs}", allow=(YT_API,))
    items = [x for x in found.get("items") or [] if isinstance(x, dict)]
    ids = [(x.get("id") or {}).get("videoId") for x in items]
    ids = [i for i in ids if isinstance(i, str) and _YT_ID.match(i)]
    lengths: dict[str, int | None] = {}
    if ids:
        qs = urllib.parse.urlencode({"part": "contentDetails", "id": ",".join(ids), "key": key})
        try:
            more = await _get(f"{YT_API}videos?{qs}", allow=(YT_API,))
            for v in more.get("items") or []:
                lengths[v.get("id")] = _iso_secs((v.get("contentDetails") or {}).get("duration") or "")
        except Exception:  # noqa: S110 (lengths are a nice extra)
            pass
    out = []
    for x in items:
        sn = x.get("snippet") or {}
        vid = (x.get("id") or {}).get("videoId")
        r = _yt(vid, sn.get("title"), sn.get("channelTitle"), lengths.get(vid))
        if r:
            out.append(r)
    return out


async def _youtube_instance(kind: str, base: str, q: str) -> list[dict[str, Any]]:
    if kind == "piped":
        qs = urllib.parse.urlencode({"q": q, "filter": "videos"})
        found = await _get(f"{base}/search?{qs}", allow=(base + "/",))
        out = []
        for x in (found or {}).get("items") or []:
            if not isinstance(x, dict) or x.get("type") not in (None, "stream"):
                continue
            vid = str(x.get("url") or "").rsplit("v=", 1)[-1]
            r = _yt(vid, x.get("title"), x.get("uploaderName"), _secs(x.get("duration")))
            if r:
                out.append(r)
        return out
    qs = urllib.parse.urlencode({"q": q, "type": "video", "page": 1})
    found = await _get(f"{base}/api/v1/search?{qs}", allow=(base + "/",))
    out = []
    for x in found if isinstance(found, list) else []:
        if not isinstance(x, dict) or x.get("type") not in (None, "video"):
            continue
        r = _yt(x.get("videoId"), x.get("title"), x.get("author"), _secs(x.get("lengthSeconds")))
        if r:
            out.append(r)
    return out


async def _youtube(s: Settings, q: str) -> list[dict[str, Any]]:
    if s.youtube_api_key:
        try:
            return await _youtube_api(s.youtube_api_key, q)
        except Exception:  # noqa: S110 (fall back to the instances, if any)
            pass
    now = time.time()
    tried = 0
    for kind, base in _instances(s):
        if _down.get(base, 0) > now:
            continue
        tried += 1
        try:
            return await _youtube_instance(kind, base, q)
        except Exception:
            _down[base] = now + SKIP_FOR
        if tried >= 3:  # don't keep someone waiting on every instance
            break
    raise NotFound("YouTube search can't be reached right now. Try again in a minute, or paste a link.")


# ── Spotify & SoundCloud (client credentials) ────────────────────────────────
_tokens: dict[str, tuple[float, str]] = {}


async def _token(name: str, url: str, cid: str, secret: str) -> str:
    hit = _tokens.get(name)
    if hit and hit[0] > time.time():
        return hit[1]
    basic = base64.b64encode(f"{cid}:{secret}".encode()).decode()
    got = await _get(
        url,
        allow=(url,),
        data=b"grant_type=client_credentials",
        headers={"Authorization": f"Basic {basic}", "Content-Type": "application/x-www-form-urlencoded"},
    )
    tok = got.get("access_token") if isinstance(got, dict) else None
    if not isinstance(tok, str) or not tok:
        raise ValueError("no token")
    _tokens[name] = (time.time() + max(60, int(got.get("expires_in") or 3600) - 120), tok)
    return tok


async def _spotify(s: Settings, q: str) -> list[dict[str, Any]]:
    tok = await _token("spotify", SPOTIFY_AUTH, s.spotify_client_id or "", s.spotify_client_secret or "")
    qs = urllib.parse.urlencode({"q": q, "type": "track", "limit": LIMIT})
    found = await _get(
        f"{SPOTIFY_API}search?{qs}", allow=(SPOTIFY_API,), headers={"Authorization": f"Bearer {tok}"}
    )
    out = []
    for x in ((found or {}).get("tracks") or {}).get("items") or []:
        if not isinstance(x, dict) or not _SP_ID.match(str(x.get("id") or "")) or not x.get("name"):
            continue
        images = (x.get("album") or {}).get("images") or []
        pic = images[-2] if len(images) > 1 else (images[0] if images else {})
        out.append(
            {
                "source": "spotify",
                "id": x["id"],
                "url": f"https://open.spotify.com/track/{x['id']}",
                "title": str(x["name"])[:200],
                "by": ", ".join(str(a.get("name")) for a in x.get("artists") or [] if a.get("name"))[:120],
                "duration": _secs((x.get("duration_ms") or 0) // 1000),
                "thumb": _thumb((pic or {}).get("url")),
            }
        )
    return out


async def _soundcloud(s: Settings, q: str) -> list[dict[str, Any]]:
    tok = await _token("soundcloud", SC_AUTH, s.soundcloud_client_id or "", s.soundcloud_client_secret or "")
    qs = urllib.parse.urlencode({"q": q, "limit": LIMIT, "access": "playable"})
    found = await _get(f"{SC_API}tracks?{qs}", allow=(SC_API,), headers={"Authorization": f"OAuth {tok}"})
    rows = found.get("collection") if isinstance(found, dict) else found
    out = []
    for x in rows if isinstance(rows, list) else []:
        if not isinstance(x, dict) or x.get("embeddable_by") == "none":
            continue
        link = str(x.get("permalink_url") or "")
        if not re.fullmatch(r"https://soundcloud\.com/[\w-]+/[\w-]+", link) or not x.get("title"):
            continue
        out.append(
            {
                "source": "soundcloud",
                "id": str(x.get("id") or link),
                "url": link,
                "title": str(x["title"])[:200],
                "by": str((x.get("user") or {}).get("username") or "")[:120],
                "duration": _secs((x.get("duration") or 0) // 1000),
                "thumb": _thumb(x.get("artwork_url") or (x.get("user") or {}).get("avatar_url")),
            }
        )
    return out


# ── search ───────────────────────────────────────────────────────────────────
_cache: dict[tuple[str, str], tuple[float, list[dict[str, Any]]]] = {}


async def search(s: Settings, source: str, q: str) -> dict[str, Any]:
    q = " ".join((q or "").split())[:100]
    if len(q) < 2:
        raise BadRequest("Type at least two letters", field="q")
    if source not in SOURCES:
        raise BadRequest("Pick YouTube, Spotify or SoundCloud")
    if source not in sources(s):
        raise NotFound("That search isn't set up on this server")
    key = (source, q.lower())
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < TTL:
        return {"source": source, "items": hit[1]}
    try:
        if source == "youtube":
            items = await _youtube(s, q)
        elif source == "spotify":
            items = await _spotify(s, q)
        else:
            items = await _soundcloud(s, q)
    except NotFound:
        raise
    except Exception as e:
        if hit:  # stale beats nothing
            return {"source": source, "items": hit[1]}
        raise NotFound("That search can't be reached right now. Try again in a minute.") from e
    _cache[key] = (time.time(), items)
    if len(_cache) > 500:
        for k in sorted(_cache, key=lambda k: _cache[k][0])[:150]:
            del _cache[k]
    return {"source": source, "items": items}
