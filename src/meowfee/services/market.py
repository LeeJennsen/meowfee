"""Live market prices: shares, ETFs, indices, currencies, gold, oil and crypto.

Prices come from Yahoo Finance's public chart endpoints (no key), fetched by
the server so phones never talk to a third party, and cached briefly so both
of you and every open screen share one request. Prices on some exchanges are
delayed (about 15 minutes); each quote says when it was last traded. When the
service can't be reached, the last good price is returned marked as stale.

    quotes(["1155.KL", "USDMYR=X", "BTC-USD"]) -> {symbol: quote}
    chart("1155.KL", "1mo") -> {"points": [[epoch, close], ...], ...}
    search("maybank") -> [{"symbol": "1155.KL", "name": ..., "exchange": ...}]
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
import urllib.parse
import urllib.request
from typing import Any

log = logging.getLogger("meowfee.market")

SYMBOL = re.compile(r"^[A-Za-z0-9.\-=^]{1,24}$")
QUOTE_TTL = 60  # seconds: one fetch a minute however many screens are open
META_TTL = 3600  # names, currencies and trading hours rarely change
SEARCH_TTL = 3600
MAX_SYMBOLS = 60
BATCH = 20  # symbols per request
# range -> (interval, cache seconds)
RANGES = {
    "1d": ("5m", 60), "5d": ("30m", 300), "1mo": ("1d", 1800), "6mo": ("1d", 3600),
    "1y": ("1d", 3600), "5y": ("1wk", 6 * 3600), "max": ("1mo", 12 * 3600),
}  # fmt: skip

_quotes: dict[str, tuple[float, dict[str, Any]]] = {}
_meta: dict[str, tuple[float, dict[str, Any]]] = {}
_charts: dict[tuple[str, str], tuple[float, dict[str, Any]]] = {}
_searches: dict[str, tuple[float, list[dict[str, Any]]]] = {}
_lock = asyncio.Lock()
_sem = asyncio.Semaphore(4)


class MarketError(ValueError):
    pass


def clean(symbols: list[str]) -> list[str]:
    out: list[str] = []
    for s in symbols:
        s = (s or "").strip().upper()
        if not s:
            continue
        if not SYMBOL.match(s):
            raise MarketError(f"Not a market symbol: {s[:24]}")
        if s not in out:
            out.append(s)
    if len(out) > MAX_SYMBOLS:
        raise MarketError(f"At most {MAX_SYMBOLS} symbols at a time")
    return out


def _get(url: str) -> Any:
    req = urllib.request.Request(  # noqa: S310 (fixed https base from settings)
        url, headers={"User-Agent": "Mozilla/5.0 (Meowfee)", "Accept": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=8) as r:  # noqa: S310
        return json.loads(r.read().decode())


async def _fetch(fetch, url: str) -> Any:
    async with _sem:
        return await asyncio.to_thread(fetch, url)


def _last(values: list[Any]) -> float | None:
    for v in reversed(values or []):
        if v is not None:
            return float(v)
    return None


def _downsample(values: list[Any], n: int = 48) -> list[float]:
    vals = [float(v) for v in values or [] if v is not None]
    if len(vals) <= n:
        return [round(v, 6) for v in vals]
    step = len(vals) / n
    return [round(vals[int(i * step)], 6) for i in range(n - 1)] + [round(vals[-1], 6)]


def _market_open(meta: dict[str, Any], now: float) -> bool | None:
    """Is the exchange in its regular session right now? (Crypto never closes.)"""
    if meta.get("type") == "CRYPTOCURRENCY":
        return True
    reg = (meta.get("period") or {}).get("regular") or {}
    start, end = reg.get("start"), reg.get("end")
    if not start or not end:
        return None
    # The cached session is a day old at most; shift it to today's.
    day = 86400
    while end < now - day:
        start, end = start + day, end + day
    return start <= now <= end


async def _metas(base: str, symbols: list[str], fetch) -> dict[str, dict[str, Any]]:
    now = time.time()
    need = [s for s in symbols if not (s in _meta and now - _meta[s][0] < META_TTL)]

    async def one(sym: str) -> None:
        try:
            data = await _fetch(
                fetch, f"{base}/v8/finance/chart/{urllib.parse.quote(sym)}?range=1d&interval=1d"
            )
            m = data["chart"]["result"][0]["meta"]
            _meta[sym] = (now, {
                "name": m.get("longName") or m.get("shortName") or sym, "short": m.get("shortName") or sym,
                "currency": m.get("currency"), "exchange": m.get("fullExchangeName") or m.get("exchangeName"),
                "type": m.get("instrumentType"), "tz": m.get("exchangeTimezoneName"), "period": m.get("currentTradingPeriod"),
            })  # fmt: skip
        except Exception as e:  # unknown symbol, network…
            log.info("no market details for %s: %s", sym, e)
            if sym not in _meta:
                _meta[sym] = (now - META_TTL + 300, {"name": sym, "short": sym, "unknown": True})

    await asyncio.gather(*(one(s) for s in need))
    return {s: _meta[s][1] for s in symbols if s in _meta}


async def quotes(
    base: str | None, symbols: list[str], fetch=_get, *, details: bool = True
) -> dict[str, dict[str, Any]]:
    """Latest price, change since the previous close and today's line, per symbol.
    details=False skips names and trading hours (one extra request per new
    symbol): exchange rates only need the price."""
    symbols = clean(symbols)
    if not base or not symbols:
        return {}
    now = time.time()
    fresh = {s: _quotes[s][1] for s in symbols if s in _quotes and now - _quotes[s][0] < QUOTE_TTL}
    need = [s for s in symbols if s not in fresh]
    if need:
        async with _lock:
            now = time.time()
            need = [s for s in need if not (s in _quotes and now - _quotes[s][0] < QUOTE_TTL)]
            metas = (
                await _metas(base, need, fetch)
                if need and details
                else {s: _meta[s][1] for s in need if s in _meta}
            )
            for i in range(0, len(need), BATCH):
                part = need[i : i + BATCH]
                url = f"{base}/v8/finance/spark?{urllib.parse.urlencode({'symbols': ','.join(part), 'range': '1d', 'interval': '5m'})}"
                try:
                    data = await _fetch(fetch, url)
                except Exception as e:
                    log.warning("market prices unavailable: %s", e)
                    data = {}
                for sym in part:
                    d, meta = data.get(sym) or {}, metas.get(sym, {})
                    price = _last(d.get("close")) if d else None
                    if price is None:
                        old = _quotes.get(sym)
                        if old:  # keep the last good price, say it's old
                            _quotes[sym] = (now - QUOTE_TTL + 30, {**old[1], "stale": True})
                        else:
                            _quotes[sym] = (now - QUOTE_TTL + 30, {"symbol": sym, "name": meta.get("name", sym), "price": None, "stale": True,
                                                                   "unknown": bool(meta.get("unknown"))})  # fmt: skip
                        continue
                    prev = d.get("previousClose") or d.get("chartPreviousClose")
                    stamps = [
                        t
                        for t, c in zip(d.get("timestamp") or [], d.get("close") or [], strict=False)
                        if c is not None
                    ]
                    _quotes[sym] = (now, {
                        "symbol": sym, "name": meta.get("name", sym), "short": meta.get("short", sym),
                        "currency": meta.get("currency"), "exchange": meta.get("exchange"), "type": meta.get("type"),
                        "price": round(price, 6), "prev_close": prev,
                        "change": round(price - prev, 6) if prev else None,
                        "change_pct": round((price / prev - 1) * 100, 3) if prev else None,
                        "time": stamps[-1] if stamps else None, "spark": _downsample(d.get("close")),
                        "open": _market_open(meta, now), "stale": False,
                    })  # fmt: skip
    return {s: _quotes[s][1] for s in symbols if s in _quotes}


async def chart(base: str | None, symbol: str, rng: str = "1mo", fetch=_get) -> dict[str, Any]:
    """Price history for a range: 1d 5d 1mo 6mo 1y 5y max."""
    (symbol,) = clean([symbol]) or [""]
    if rng not in RANGES:
        raise MarketError("Pick a range: 1d, 5d, 1mo, 6mo, 1y, 5y or max")
    if not base:
        return {"symbol": symbol, "range": rng, "points": [], "stale": True}
    interval, ttl = RANGES[rng]
    key, now = (symbol, rng), time.time()
    hit = _charts.get(key)
    if hit and now - hit[0] < ttl:
        return hit[1]
    try:
        data = await _fetch(
            fetch,
            f"{base}/v8/finance/chart/{urllib.parse.quote(symbol)}?{urllib.parse.urlencode({'range': rng, 'interval': interval})}",
        )
        res = data["chart"]["result"][0]
        closes = (res.get("indicators", {}).get("quote") or [{}])[0].get("close") or []
        points = [
            [t, round(float(c), 6)]
            for t, c in zip(res.get("timestamp") or [], closes, strict=False)
            if c is not None
        ]
        m = res.get("meta", {})
        out = {"symbol": symbol, "range": rng, "points": points, "currency": m.get("currency"),
               "prev_close": m.get("chartPreviousClose"), "high": max((p[1] for p in points), default=None),
               "low": min((p[1] for p in points), default=None), "stale": False}  # fmt: skip
        _charts[key] = (now, out)
        return out
    except Exception as e:
        log.warning("chart unavailable for %s %s: %s", symbol, rng, e)
        if hit:
            return {**hit[1], "stale": True}
        return {"symbol": symbol, "range": rng, "points": [], "stale": True}


async def search(base: str | None, q: str, fetch=_get) -> list[dict[str, Any]]:
    """Find symbols by name or ticker: "maybank" -> 1155.KL, BNII.JK…"""
    q = (q or "").strip()[:60]
    if not base or len(q) < 1:
        return []
    key, now = q.lower(), time.time()
    hit = _searches.get(key)
    if hit and now - hit[0] < SEARCH_TTL:
        return hit[1]
    try:
        data = await _fetch(
            fetch,
            f"{base}/v1/finance/search?{urllib.parse.urlencode({'q': q, 'quotesCount': 12, 'newsCount': 0})}",
        )
        out = [{"symbol": x["symbol"], "name": x.get("longname") or x.get("shortname") or x["symbol"],
                "exchange": x.get("exchDisp") or x.get("exchange"), "type": x.get("typeDisp") or x.get("quoteType")}
               for x in data.get("quotes", []) if x.get("symbol") and SYMBOL.match(x["symbol"])]  # fmt: skip
        _searches[key] = (now, out)
        return out
    except Exception as e:
        log.warning("symbol search unavailable: %s", e)
        return hit[1] if hit else []


def reset() -> None:
    """Forget every cached price (tests)."""
    for c in (_quotes, _meta, _charts, _searches):
        c.clear()
