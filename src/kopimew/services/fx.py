"""Exchange rates for converting between currencies.

Two sources, both fetched by the server (the browser never talks to a third
party):

* live market rates (Yahoo Finance currency pairs), refreshed every few
  minutes while markets trade; used when `live` is on (the default), and
* the European Central Bank's daily reference rates (via Frankfurter), cached
  for six hours: the fallback when live rates can't be had, and a sanity check
  (a live rate more than 20% away from the ECB's is ignored as bad data).

If nothing can be reached, the last good rates are returned marked as stale;
people can also enter their own rates in Money settings, which always win.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
import urllib.parse
import urllib.request
from typing import Any

log = logging.getLogger("kopimew.fx")
TTL = 6 * 3600
_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_lock = asyncio.Lock()


def _fetch(url: str, base: str) -> dict[str, Any]:
    full = f"{url}?{urllib.parse.urlencode({'base': base})}"
    req = urllib.request.Request(  # noqa: S310 (https only, checked above)
        full, headers={"User-Agent": "kopimew-finance/1.0", "Accept": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=8) as r:  # noqa: S310 (fixed https URL from settings)
        data = json.loads(r.read().decode())
    return {
        "base": data["base"],
        "date": data["date"],
        "rates": {k: float(v) for k, v in data["rates"].items()},
    }


# Currencies the ECB doesn't publish but the app offers; live rates cover them.
EXTRA = ["VND", "TWD", "AED", "SAR", "BND", "PKR", "BDT", "LKR", "KHR", "MMK"]
LIVE_TTL = 120
_live: dict[str, tuple[float, dict[str, Any]]] = {}


async def rates(
    url: str | None,
    base: str,
    fetch=_fetch,
    *,
    live: bool = False,
    market_url: str | None = None,
    market_fetch=None,
) -> dict[str, Any]:
    """Rates for `base`: units of each currency per 1 `base`."""
    ecb = await _ecb(url, base, fetch)
    if not live or not market_url:
        return ecb
    base = base.upper()
    now = time.time()
    hit = _live.get(base)
    if hit and now - hit[0] < LIVE_TTL:
        return hit[1]
    from . import market

    wanted = sorted({*ecb["rates"].keys(), *EXTRA} - {base})
    try:
        kw = {"fetch": market_fetch} if market_fetch else {}
        qs = await market.quotes(market_url, [f"{base}{c}=X" for c in wanted], details=False, **kw)
    except Exception as e:
        log.warning("live exchange rates unavailable for %s: %s", base, e)
        qs = {}
    out_rates = dict(ecb["rates"])
    got, newest = 0, 0
    for c in wanted:
        q = qs.get(f"{base}{c}=X") or {}
        p = q.get("price")
        if not p or p <= 0 or q.get("stale"):
            continue
        ref = ecb["rates"].get(c)
        if ref and not (0.8 <= p / ref <= 1.25):
            log.warning("ignoring live %s%s=%s (ECB %s)", base, c, p, ref)
            continue
        out_rates[c] = p
        got += 1
        newest = max(newest, q.get("time") or 0)
    if not got:
        return ecb
    out = {"base": base, "date": time.strftime("%Y-%m-%d %H:%M", time.gmtime(newest or now)) + " UTC", "rates": {**out_rates, base: 1.0},
           "source": "live market rates (Yahoo Finance), ECB for the rest", "stale": False, "live": got, "ecb_date": ecb.get("date")}  # fmt: skip
    _live[base] = (now, out)
    return out


async def _ecb(url: str | None, base: str, fetch=_fetch) -> dict[str, Any]:
    base = base.upper()
    if not url:
        return {"base": base, "date": None, "rates": {base: 1.0}, "source": "off", "stale": False}
    now = time.time()
    hit = _cache.get(base)
    if hit and now - hit[0] < TTL:
        return hit[1]
    async with _lock:
        hit = _cache.get(base)
        if hit and now - hit[0] < TTL:
            return hit[1]
        try:
            data = await asyncio.to_thread(fetch, url, base)
            out = {
                **data,
                "rates": {**data["rates"], base: 1.0},
                "source": "ECB via Frankfurter",
                "stale": False,
            }
            _cache[base] = (now, out)
            return out
        except Exception as e:  # network down, service changed, unknown currency…
            log.warning("exchange rates unavailable for %s: %s", base, e)
            if hit:
                return {**hit[1], "stale": True}
            return {"base": base, "date": None, "rates": {base: 1.0}, "source": "unavailable", "stale": True}
