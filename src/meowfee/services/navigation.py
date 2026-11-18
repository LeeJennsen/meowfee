"""Navigation: place search (OpenStreetMap Nominatim) and routes (OSRM), fetched and
cached by this server so phones never contact them. Both are free public services with
fair-use rules, so: one identifying User-Agent with no personal data, results cached,
at most one Nominatim request per second for the whole server, and a per-user limit.

The public OSRM demo server only knows the car profile, so walking and cycling use the
FOSSGIS OSRM instances (same API, real foot and bike profiles)."""

from __future__ import annotations

import asyncio
import json
import time
import urllib.parse
import urllib.request
from collections import OrderedDict, defaultdict, deque
from typing import Any

from meowfee.core.errors import BadRequest

USER_AGENT = "Meowfee/1.x (self-hosted)"
NOMINATIM = "https://nominatim.openstreetmap.org/search?"
OSRM = {
    "driving": "https://router.project-osrm.org/route/v1/driving/",
    "foot": "https://routing.openstreetmap.de/routed-foot/route/v1/driving/",
    "cycling": "https://routing.openstreetmap.de/routed-bike/route/v1/driving/",
}
SEARCH_TTL = 6 * 3600
ROUTE_TTL = 90
MIN_GAP = 1.1  # seconds between Nominatim requests, server-wide
LIMITS = {"search": 20, "route": 30}  # per user per minute

_search_cache: OrderedDict[tuple, tuple[float, list[dict[str, Any]]]] = OrderedDict()
_route_cache: OrderedDict[tuple, tuple[float, dict[str, Any]]] = OrderedDict()
_hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
_lock: asyncio.Lock | None = None
_last_call = 0.0


def check_point(lat: float, lng: float) -> None:
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):  # also false for NaN
        raise BadRequest("Bad coordinates")


def allow(user_id: Any, kind: str) -> None:
    """Per-user limit for the outside services."""
    now = time.time()
    q = _hits[(str(user_id), kind)]
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= LIMITS[kind]:
        raise BadRequest("Too many directions requests. Try again in a minute.")
    q.append(now)


def _remember(cache: OrderedDict, key: tuple, value: Any, cap: int = 400) -> None:
    cache[key] = (time.time(), value)
    cache.move_to_end(key)
    while len(cache) > cap:
        cache.popitem(last=False)


def _get(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})  # noqa: S310 (fixed https hosts)
    with urllib.request.urlopen(req, timeout=10) as r:  # noqa: S310
        return json.loads(r.read(2 * 1024 * 1024))


# ── search ──────────────────────────────────────────────────────────────────
def shape_places(raw: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for r in raw:
        try:
            lat, lng = float(r["lat"]), float(r["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        full = str(r.get("display_name") or "")
        head, _, rest = full.partition(",")
        name = str(r.get("name") or head).strip() or full
        address = rest.strip() if name == head.strip() else full
        out.append(
            {
                "name": name,
                "address": address,
                "lat": lat,
                "lng": lng,
                "kind": r.get("type") or r.get("category"),
            }
        )
    return out


def _search_url(q: str, lat: float | None, lng: float | None) -> str:
    p: dict[str, Any] = {"format": "jsonv2", "q": q, "limit": 8}
    if lat is not None and lng is not None:  # prefer (not force) results near the user
        d = 0.5
        p["viewbox"] = f"{lng - d:.4f},{lat + d:.4f},{lng + d:.4f},{lat - d:.4f}"
    return NOMINATIM + urllib.parse.urlencode(p)


async def search(q: str, lat: float | None = None, lng: float | None = None) -> list[dict[str, Any]] | None:
    """Matching places, or None when Nominatim can't be reached."""
    global _last_call, _lock
    q = " ".join(q.split())[:200]
    if len(q) < 2:
        return []
    if lat is None or lng is None:
        lat = lng = None
    else:
        check_point(lat, lng)
    key = (q.lower(), None if lat is None else round(lat, 1), None if lng is None else round(lng, 1))
    hit = _search_cache.get(key)
    if hit and time.time() - hit[0] < SEARCH_TTL:
        return hit[1]
    url = _search_url(q, lat, lng)
    if _lock is None:
        _lock = asyncio.Lock()
    async with _lock:  # one Nominatim request at a time, at most one a second
        wait = _last_call + MIN_GAP - time.monotonic()
        if wait > 0:
            await asyncio.sleep(wait)
        try:
            raw = await asyncio.to_thread(_get, url)
        except Exception:
            return hit[1] if hit else None
        finally:
            _last_call = time.monotonic()
    data = shape_places(raw if isinstance(raw, list) else [])
    _remember(_search_cache, key, data)
    return data


# ── routes ──────────────────────────────────────────────────────────────────
def _compass(b: float) -> str:
    names = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"]
    return names[round((b % 360) / 45) % 8]


def instruction(step: dict[str, Any]) -> str:
    """One turn-by-turn sentence from an OSRM step's maneuver and road name."""
    m = step.get("maneuver") or {}
    kind, mod, road = m.get("type", ""), m.get("modifier", ""), (step.get("name") or "").strip()
    onto = f" onto {road}" if road else ""
    bent = bool(mod) and mod != "straight"
    if kind == "depart":
        return f"Head {_compass(m.get('bearing_after', 0))}" + (f" on {road}" if road else "")
    if kind == "arrive":
        return (
            f"You have arrived, your destination is on the {mod}"
            if mod in ("left", "right")
            else "You have arrived"
        )
    if kind in ("roundabout", "rotary", "roundabout turn", "exit roundabout", "exit rotary"):
        n = m.get("exit")
        return (f"At the roundabout, take exit {n}" if n else "Enter the roundabout") + onto
    if mod == "uturn":
        return "Make a U-turn" + onto
    if kind == "fork":
        return (f"Keep {mod} at the fork" if bent else "Continue straight at the fork") + onto
    if kind == "merge":
        return (f"Merge {mod}" if bent else "Merge") + onto
    if kind in ("on ramp", "off ramp"):
        return (f"Take the ramp on the {mod}" if bent else "Take the ramp") + onto
    if kind == "end of road":
        return (f"At the end of the road, turn {mod}" if bent else "Continue") + onto
    if kind in ("new name", "continue") or not bent:
        return "Continue" + onto if road or kind in ("new name", "continue") else "Continue straight"
    return f"Turn {mod}{onto}"


def shape_route(r: dict[str, Any]) -> dict[str, Any]:
    steps = []
    for leg in r.get("legs") or []:
        for s in leg.get("steps") or []:
            m = s.get("maneuver") or {}
            loc = m.get("location") or [0, 0]
            steps.append({
                "text": instruction(s), "type": m.get("type"), "modifier": m.get("modifier"),
                "road": s.get("name") or "", "distance": round(s.get("distance") or 0),
                "duration": round(s.get("duration") or 0), "lat": loc[1], "lng": loc[0],
            })  # fmt: skip
    coords = (r.get("geometry") or {}).get("coordinates") or []
    return {
        "distance": round(r.get("distance") or 0), "duration": round(r.get("duration") or 0),
        "geometry": [[round(c[1], 6), round(c[0], 6)] for c in coords],  # [lat, lng] for Leaflet
        "steps": steps,
    }  # fmt: skip


def _route_url(profile: str, a: tuple[float, float], b: tuple[float, float]) -> str:
    qs = "overview=full&geometries=geojson&steps=true&alternatives=true"
    return f"{OSRM[profile]}{a[1]:.6f},{a[0]:.6f};{b[1]:.6f},{b[0]:.6f}?{qs}"


async def route(profile: str, flat: float, flng: float, tlat: float, tlng: float) -> dict[str, Any]:
    if profile not in OSRM:
        raise BadRequest("Pick driving, foot or cycling")
    check_point(flat, flng)
    check_point(tlat, tlng)
    key = (profile, round(flat, 4), round(flng, 4), round(tlat, 5), round(tlng, 5))
    hit = _route_cache.get(key)
    if hit and time.time() - hit[0] < ROUTE_TTL:
        return hit[1]
    try:
        raw = await asyncio.to_thread(_get, _route_url(profile, (flat, flng), (tlat, tlng)))
    except Exception:
        return {"unavailable": True}
    if not isinstance(raw, dict) or raw.get("code") != "Ok" or not raw.get("routes"):
        return {"profile": profile, "routes": []}
    data = {"profile": profile, "routes": [shape_route(r) for r in raw["routes"][:3]]}
    _remember(_route_cache, key, data)
    return data
