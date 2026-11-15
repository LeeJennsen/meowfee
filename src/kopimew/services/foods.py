"""Packaged-food search through Open Food Facts (open data, no key), for the food
log. This server asks Open Food Facts and caches answers; phones never contact it.
Malaysian products are listed first."""

from __future__ import annotations

import asyncio
import json
import time
import urllib.parse
import urllib.request
from typing import Any

URL = "https://search.openfoodfacts.org/search?"
FIELDS = "product_name,brands,serving_size,serving_quantity,nutriments,countries_tags"
TTL = 24 * 3600
_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}


def _num(v: Any) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return round(f, 1) if f >= 0 else None


def shape(hits: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Open Food Facts hits -> [{name, brand, kcal100, serving, kcal_serving, protein100, carbs100, fat100, my}]."""
    out = []
    for p in hits:
        n = p.get("nutriments") or {}
        name = (p.get("product_name") or "").strip()
        kcal100 = _num(n.get("energy-kcal_100g"))
        if not name or kcal100 is None:
            continue
        brands = p.get("brands") or []
        brand = (brands[0] if isinstance(brands, list) and brands else str(brands or "")).strip()
        out.append({
            "name": name[:80], "brand": brand[:40],
            "kcal100": kcal100, "serving": (p.get("serving_size") or "")[:40] or None,
            "kcal_serving": _num(n.get("energy-kcal_serving")),
            "protein100": _num(n.get("proteins_100g")) or 0, "carbs100": _num(n.get("carbohydrates_100g")) or 0,
            "fat100": _num(n.get("fat_100g")) or 0,
            "my": "en:malaysia" in (p.get("countries_tags") or []),
        })  # fmt: skip
    out.sort(key=lambda x: not x["my"])  # Malaysian products first, otherwise keep relevance order
    return out


def _fetch(q: str) -> list[dict[str, Any]]:
    url = URL + urllib.parse.urlencode({"q": q, "page_size": 30, "fields": FIELDS})
    req = urllib.request.Request(url, headers={"User-Agent": "kopimew-homelab/1.0"})  # noqa: S310 (fixed https URL)
    with urllib.request.urlopen(req, timeout=8) as r:  # noqa: S310
        return json.loads(r.read(2 * 1024 * 1024)).get("hits") or []


async def search(q: str) -> dict[str, Any]:
    q = " ".join((q or "").split())[:60].lower()
    if len(q) < 2:
        return {"items": []}
    hit = _cache.get(q)
    if hit and time.time() - hit[0] < TTL:
        return {"items": hit[1]}
    try:
        items = shape(await asyncio.to_thread(_fetch, q))
    except Exception:
        return {"items": [], "unavailable": True}
    _cache[q] = (time.time(), items)
    if len(_cache) > 500:  # keep the cache small
        for k in sorted(_cache, key=lambda k: _cache[k][0])[:100]:
            _cache.pop(k, None)
    return {"items": items}
