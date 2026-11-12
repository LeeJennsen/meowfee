"""Exchange rates for converting between currencies.

Rates come from the European Central Bank's daily reference rates through the
free Frankfurter API, fetched by the server (so the browser never talks to a
third party) and cached for six hours per base currency. If the service can't
be reached, the last good rates are returned marked as stale; people can also
enter their own rates in Money settings, which always win.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
import urllib.parse
import urllib.request
from typing import Any

log = logging.getLogger("voi.fx")
TTL = 6 * 3600
_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_lock = asyncio.Lock()


def _fetch(url: str, base: str) -> dict[str, Any]:
    full = f"{url}?{urllib.parse.urlencode({'base': base})}"
    req = urllib.request.Request(  # noqa: S310 (https only, checked above)
        full, headers={"User-Agent": "voi-finance/1.0", "Accept": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=8) as r:  # noqa: S310 (fixed https URL from settings)
        data = json.loads(r.read().decode())
    return {
        "base": data["base"],
        "date": data["date"],
        "rates": {k: float(v) for k, v in data["rates"].items()},
    }


async def rates(url: str | None, base: str, fetch=_fetch) -> dict[str, Any]:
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
