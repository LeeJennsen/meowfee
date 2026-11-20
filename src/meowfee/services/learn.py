"""Fun facts and Education from free, open sources, fetched by this server and cached
(the app never talks to them directly):

* Wikipedia (Wikimedia REST API, CC BY-SA): "On this day" events, births and holidays
  for any date, and random article summaries ("Discover").
* Open Trivia Database (opentdb.com, CC BY-SA 4.0): multiple-choice quiz questions in
  two dozen categories. It allows one request per 5 seconds per IP address, so
  questions are fetched in batches of 50 and served from a pool.
"""

from __future__ import annotations

import asyncio
import json
import random
import time
import urllib.parse
import urllib.request
from typing import Any

from meowfee.core.errors import BadRequest, NotFound

UA = "meowfee-learn/1.0 (https://meowfee.com)"
MAX_BYTES = 3_000_000
HOSTS = ("https://api.wikimedia.org/", "https://en.wikipedia.org/", "https://opentdb.com/")

# Open Trivia DB category ids
TRIVIA_CATS: dict[int, str] = {
    9: "General knowledge", 17: "Science & nature", 18: "Computers", 19: "Mathematics",
    22: "Geography", 23: "History", 20: "Mythology", 25: "Art", 10: "Books",
    11: "Film", 12: "Music", 14: "Television", 15: "Video games", 21: "Sports",
    27: "Animals", 28: "Vehicles", 24: "Politics", 26: "Celebrities", 30: "Gadgets",
    31: "Anime & manga", 32: "Cartoons", 16: "Board games",
}  # fmt: skip


def _fetch_json(url: str) -> Any:
    if not url.startswith(HOSTS):
        raise ValueError("bad url")
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})  # noqa: S310
    with urllib.request.urlopen(req, timeout=12) as r:  # noqa: S310 (fixed https hosts)
        data = r.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("response too large")
    return json.loads(data)


async def _json(url: str) -> Any:
    return await asyncio.to_thread(_fetch_json, url)


_cache: dict[str, tuple[float, Any]] = {}


async def _cached(key: str, ttl: float, make: Any) -> Any:
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    try:
        val = await make()
    except Exception as e:
        if hit:  # stale beats nothing
            return hit[1]
        raise NotFound("That source can't be reached right now. Try again in a minute.") from e
    _cache[key] = (time.time(), val)
    if len(_cache) > 500:
        for k in sorted(_cache, key=lambda k: _cache[k][0])[:150]:
            del _cache[k]
    return val


def _page(p: dict[str, Any]) -> dict[str, Any]:
    thumb = (p.get("thumbnail") or {}).get("source")
    return {
        "title": p.get("normalizedtitle") or p.get("title") or "",
        "text": (p.get("extract") or "")[:900],
        "image": thumb
        if isinstance(thumb, str) and thumb.startswith("https://upload.wikimedia.org/")
        else None,
        "url": ((p.get("content_urls") or {}).get("desktop") or {}).get("page"),
    }


# ── On this day ──────────────────────────────────────────────────────────────
async def on_this_day(month: int, day: int) -> dict[str, Any]:
    if not (1 <= month <= 12 and 1 <= day <= 31):
        raise BadRequest("Pick a real date")

    async def make() -> dict[str, Any]:
        d = await _json(f"https://api.wikimedia.org/feed/v1/wikipedia/en/onthisday/all/{month:02d}/{day:02d}")
        out: dict[str, list[dict[str, Any]]] = {}
        for kind in ("selected", "events", "births", "deaths", "holidays"):
            rows = []
            for e in d.get(kind) or []:
                pages = e.get("pages") or []
                rows.append(
                    {
                        "year": e.get("year"),
                        "text": (e.get("text") or "")[:400],
                        "page": _page(pages[0]) if pages else None,
                    }
                )
            out[kind] = rows[:120]
        return out

    return await _cached(f"otd:{month}:{day}", 12 * 3600, make)


# ── Discover: random Wikipedia articles ──────────────────────────────────────
async def discover(n: int = 6) -> list[dict[str, Any]]:
    n = max(1, min(10, n))

    async def one() -> dict[str, Any] | None:
        try:
            p = await _json("https://en.wikipedia.org/api/rest_v1/page/random/summary")
        except Exception:
            return None
        if p.get("type") == "disambiguation" or len(p.get("extract") or "") < 80:
            return None
        return _page(p)

    got = [x for x in await asyncio.gather(*(one() for _ in range(n + 3))) if x]
    if not got:
        raise NotFound("Wikipedia can't be reached right now. Try again in a minute.")
    return got[:n]


# ── Quiz (Open Trivia DB) ────────────────────────────────────────────────────
_pools: dict[str, list[dict[str, Any]]] = {}
_last_call = 0.0
_lock = asyncio.Lock()


def _q(x: dict[str, Any]) -> dict[str, Any]:
    u = urllib.parse.unquote
    answers = [u(a) for a in x["incorrect_answers"]] + [u(x["correct_answer"])]
    random.shuffle(answers)
    return {
        "question": u(x["question"]),
        "answers": answers,
        "correct": u(x["correct_answer"]),
        "category": u(x["category"]),
        "difficulty": x["difficulty"],
    }


async def quiz(category: int = 0, difficulty: str = "", amount: int = 10) -> list[dict[str, Any]]:
    global _last_call
    if category and category not in TRIVIA_CATS:
        raise BadRequest("Unknown category")
    if difficulty not in ("", "easy", "medium", "hard"):
        raise BadRequest("Unknown difficulty")
    amount = max(1, min(20, amount))
    key = f"{category}:{difficulty}"
    async with _lock:
        pool = _pools.get(key, [])
        if len(pool) < amount:
            wait = 5.2 - (time.time() - _last_call)
            if wait > 0:
                await asyncio.sleep(wait)
            qs = {"amount": 50, "type": "multiple", "encode": "url3986"}
            if category:
                qs["category"] = category
            if difficulty:
                qs["difficulty"] = difficulty
            try:
                d = await _json("https://opentdb.com/api.php?" + urllib.parse.urlencode(qs))
            except Exception as e:
                raise NotFound("The quiz questions can't be reached right now. Try again in a minute.") from e
            finally:
                _last_call = time.time()
            if d.get("response_code") == 1 and qs["amount"] == 50:  # fewer than 50 in that category
                await asyncio.sleep(5.2)
                d = await _json("https://opentdb.com/api.php?" + urllib.parse.urlencode({**qs, "amount": 20}))
                _last_call = time.time()
            pool = pool + [_q(x) for x in d.get("results") or []]
            random.shuffle(pool)
        out, _pools[key] = pool[:amount], pool[amount:]
    if not out:
        raise NotFound("No questions for that choice. Try another category.")
    return out


def categories() -> list[dict[str, Any]]:
    return [{"id": k, "name": v} for k, v in TRIVIA_CATS.items()]
