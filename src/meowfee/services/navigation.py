"""Navigation: place search (OpenStreetMap Nominatim) and routes (OSRM), fetched and
cached by this server so phones never contact them. Both are free public services with
fair-use rules, so: one identifying User-Agent with no personal data, results cached,
at most one Nominatim request per second for the whole server, and a per-user limit.

Routes can avoid tolls, highways and ferries (OSRM `exclude`) and carry waypoints; search along
a route uses Overpass (OpenStreetMap), one request at a time, cached for an hour.

The public OSRM demo server only knows the car profile, so walking and cycling use the
FOSSGIS OSRM instances (same API, real foot and bike profiles)."""

from __future__ import annotations

import asyncio
import json
import math
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import OrderedDict, defaultdict, deque
from typing import Any

from meowfee.core.errors import BadRequest
from meowfee.services import tomtom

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
LIMITS = {"search": 20, "route": 30, "along": 8, "traffic": 20}  # per user per minute
OVERPASS = "https://overpass-api.de/api/interpreter?"
ALONG_TTL = 3600
ALONG_GAP = 4.0  # seconds between Overpass requests, server-wide (fair use)
ALONG_MAX = 20  # places returned
ALONG_POINTS = 20  # points of the route the client may send
MAX_VIA = 5
AVOID = ("toll", "motorway", "ferry")
EXCLUDE_RETRY = 3600  # after the routing server refuses `exclude`, don't ask again for an hour
CATEGORIES = {
    "petrol": '["amenity"="fuel"]',
    "food": '["amenity"~"^(restaurant|fast_food|food_court)$"]',
    "coffee": '["amenity"="cafe"]',
    "toilets": '["amenity"="toilets"]',
    "atm": '["amenity"="atm"]',
    "parking": '["amenity"="parking"]',
    "ev": '["amenity"="charging_station"]',
}

_search_cache: OrderedDict[tuple, tuple[float, list[dict[str, Any]]]] = OrderedDict()
_route_cache: OrderedDict[tuple, tuple[float, dict[str, Any]]] = OrderedDict()
_along_cache: OrderedDict[tuple, tuple[float, list[dict[str, Any]]]] = OrderedDict()
_exclude_bad_until = 0.0
_along_lock: asyncio.Lock | None = None
_along_last = 0.0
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


_EXPRESSWAY = re.compile(r"lebuhraya|expressway|highway|tollway|motorway|\btol\b|\bplaza tol", re.I)
_EROAD = re.compile(r"^E\d+")


def _expressway(name: str, ref: str) -> bool:
    """Roads that look like expressways by name, for servers that don't send road classes."""
    return bool(_EXPRESSWAY.search(name) or any(_EROAD.match(x.strip()) for x in ref.split(";")))


def _lanes(inter: dict[str, Any]) -> list[dict[str, Any]]:
    out = []
    for ln in inter.get("lanes") or []:
        ind = [str(x) for x in (ln.get("indications") or [])][:4]
        out.append({"indications": ind, "valid": bool(ln.get("valid"))})
    return out[:8] if len(out) >= 2 else []


def shape_route(r: dict[str, Any]) -> dict[str, Any]:
    steps: list[dict[str, Any]] = []
    legs: list[dict[str, Any]] = []
    toll_roads: list[str] = []
    guessed: list[str] = []
    classes_seen = False
    highway_m = toll_m = ferry_m = 0.0
    raw_legs = r.get("legs") or []
    for li, leg in enumerate(raw_legs):
        first = len(steps)
        for s in leg.get("steps") or []:
            m = s.get("maneuver") or {}
            loc = m.get("location") or [0, 0]
            inters = s.get("intersections") or []
            classes = {c for i in inters for c in (i.get("classes") or [])}
            classes_seen = classes_seen or bool(classes)
            name, ref = str(s.get("name") or ""), str(s.get("ref") or "")
            dist = s.get("distance") or 0
            road = " ".join(x for x in (name, f"({ref})" if ref and ref not in name else "") if x)
            if "toll" in classes:
                toll_m += dist
                if road and road not in toll_roads:
                    toll_roads.append(road)
            if "motorway" in classes or (not classes and dist and _expressway(name, ref)):
                highway_m += dist
                if road and road not in guessed:
                    guessed.append(road)
            if "ferry" in classes:
                ferry_m += dist
            text = instruction(s)
            if m.get("type") == "arrive" and li < len(raw_legs) - 1:
                text = f"You have reached stop {li + 1}"
            st = {
                "text": text, "type": m.get("type"), "modifier": m.get("modifier"),
                "road": s.get("name") or "", "distance": round(dist),
                "duration": round(s.get("duration") or 0), "lat": loc[1], "lng": loc[0], "leg": li,
            }  # fmt: skip
            lanes = _lanes(inters[0]) if inters else []
            if lanes:
                st["lanes"] = lanes
            steps.append(st)
        legs.append({
            "distance": round(leg.get("distance") or 0), "duration": round(leg.get("duration") or 0),
            "first": first, "last": len(steps) - 1,
        })  # fmt: skip
    coords = (r.get("geometry") or {}).get("coordinates") or []
    return {
        "distance": round(r.get("distance") or 0), "duration": round(r.get("duration") or 0),
        "geometry": [[round(c[1], 6), round(c[0], 6)] for c in coords],  # [lat, lng] for Leaflet
        "steps": steps, "legs": legs, "classes_known": classes_seen,
        "roads": {
            "toll_m": round(toll_m), "highway_m": round(highway_m), "ferry_m": round(ferry_m),
            "toll_roads": toll_roads[:6], "expressways": guessed[:6],
        },
    }  # fmt: skip


def _tolls(route: dict[str, Any]) -> str:
    """yes (the routing data says toll), likely (expressways, can't tell), none."""
    ro = route["roads"]
    if ro["toll_m"] > 0:
        return "yes"
    return "likely" if ro["highway_m"] > 0 and not route["classes_known"] else "none"


def _cells(geom: list[list[float]]) -> set[tuple[int, int]]:
    return {(round(p[0] * 1000), round(p[1] * 1000)) for p in geom}


def _overlap(a: set, b: set) -> float:
    """Share of a's ~100 m cells that lie on (or next to) b."""
    if not a:
        return 0.0
    near = sum(1 for (x, y) in a if any((x + dx, y + dy) in b for dx in (-1, 0, 1) for dy in (-1, 0, 1)))
    return near / len(a)


def dedupe(routes: list[dict[str, Any]], limit: float = 0.9, keep: int = 4) -> list[dict[str, Any]]:
    """Fastest first; drop any route that mostly follows one already kept (both ways round)."""
    out: list[dict[str, Any]] = []
    cells: list[set] = []
    for r in sorted(routes, key=lambda r: r["duration"]):
        c = _cells(r["geometry"])
        if any(_overlap(c, k) > limit and _overlap(k, c) > limit for k in cells):
            continue
        out.append(r)
        cells.append(c)
        if len(out) >= keep:
            break
    return out


def label_routes(routes: list[dict[str, Any]]) -> None:
    """Set label, tolls and the difference to the fastest on each route (in place)."""
    if not routes:
        return
    best = routes[0]
    best_hw = best["roads"]["highway_m"] > 0.1 * max(1, best["distance"])
    for i, r in enumerate(routes):
        r["tolls"] = _tolls(r)
        r["delta_s"] = r["duration"] - best["duration"]
        r["delta_m"] = r["distance"] - best["distance"]
        if i == 0:
            r["label"] = "fastest"
        elif r["tolls"] == "none" and best["tolls"] != "none":
            r["label"] = "toll_free"
        elif best_hw and r["roads"]["highway_m"] < 0.1 * max(1, r["distance"]):
            r["label"] = "no_highways"
        else:
            r["label"] = "alternative"


def _points(text: str | None, lo: int, hi: int, what: str) -> list[tuple[float, float]]:
    """'lat,lng;lat,lng;...' to validated points, between lo and hi of them."""
    parts = [p for p in (text or "").split(";") if p.strip()]
    if not lo <= len(parts) <= hi:
        raise BadRequest(what)
    pts = []
    for p in parts:
        try:
            a, b = p.split(",")
            lat, lng = float(a), float(b)
        except ValueError:
            raise BadRequest("Bad coordinates") from None
        check_point(lat, lng)
        pts.append((lat, lng))
    return pts


def parse_via(via: str | None) -> list[tuple[float, float]]:
    return _points(via, 0, MAX_VIA, f"At most {MAX_VIA} stops")


def parse_avoid(avoid: str | None) -> tuple[str, ...]:
    items = sorted({x.strip() for x in (avoid or "").split(",") if x.strip()})
    if any(x not in AVOID for x in items):
        raise BadRequest("Avoid can be toll, motorway or ferry")
    return tuple(items)


def _route_url(
    profile: str, pts: list[tuple[float, float]], exclude: tuple[str, ...] = (), alternatives: bool = True
) -> str:
    coords = ";".join(f"{lng:.6f},{lat:.6f}" for lat, lng in pts)
    qs = "overview=full&geometries=geojson&steps=true&alternatives=" + ("true" if alternatives else "false")
    if exclude:
        qs += "&exclude=" + ",".join(exclude)
    return f"{OSRM[profile]}{coords}?{qs}"


async def _osrm(url: str) -> dict[str, Any] | None:
    """OSRM's JSON (code Ok or an error code), None when the server can't be reached."""
    try:
        raw = await asyncio.to_thread(_get, url)
    except urllib.error.HTTPError as e:  # OSRM answers 400 with a JSON error body
        try:
            raw = json.loads(e.read(65536))
        except Exception:
            return None
    except Exception:
        return None
    return raw if isinstance(raw, dict) else None


def _ok(raw: dict[str, Any] | None) -> bool:
    return bool(raw) and raw.get("code") in ("Ok", "NoRoute")


async def route(
    profile: str,
    flat: float,
    flng: float,
    tlat: float,
    tlng: float,
    via: str | None = None,
    avoid: str | None = None,
    tomtom_key: str = "",
) -> dict[str, Any]:
    global _exclude_bad_until
    if profile not in OSRM:
        raise BadRequest("Pick driving, foot or cycling")
    check_point(flat, flng)
    check_point(tlat, tlng)
    stops = parse_via(via)
    excl = parse_avoid(avoid) if profile == "driving" else ()
    pts = [(flat, flng), *stops, (tlat, tlng)]
    key = (profile, tuple((round(a, 4), round(b, 5)) for a, b in pts), excl)
    hit = _route_cache.get(key)
    if hit and time.time() - hit[0] < ROUTE_TTL:
        return hit[1]
    if tomtom_key:  # live traffic; the free OSRM servers below when TomTom can't answer
        tt = await tomtom.route(tomtom_key, profile, pts, excl)
        if tt is not None:
            tt = dedupe(tt)
            label_routes(tt)
            data = {"profile": profile, "routes": tt, "notes": [], "source": "tomtom", "traffic": True}
            _remember(_route_cache, key, data)
            return data
    notes: list[str] = []
    raw = None
    if excl and time.time() >= _exclude_bad_until:
        raw = await _osrm(_route_url(profile, pts, excl, not stops))
        if not _ok(raw):
            if raw is not None:  # the server answered, but doesn't do `exclude`
                _exclude_bad_until = time.time() + EXCLUDE_RETRY
            raw = None
    if excl and raw is None:
        notes.append("exclude_unsupported")
    if raw is None:
        raw = await _osrm(_route_url(profile, pts, (), not stops))
    if raw is None:
        return {"unavailable": True}
    if raw.get("code") != "Ok" or not raw.get("routes"):
        return {"profile": profile, "routes": [], "notes": notes}
    routes = [shape_route(r) for r in raw["routes"][:3]]
    # extra candidates (toll-free, no highways) when the fastest ones use expressways
    if profile == "driving" and not excl and any(r["roads"]["highway_m"] for r in routes):
        for ex in (("toll",), ("motorway",)):
            if time.time() < _exclude_bad_until:
                break
            more = await _osrm(_route_url(profile, pts, ex, False))
            if not _ok(more):
                if more is not None:
                    _exclude_bad_until = time.time() + EXCLUDE_RETRY
                break
            routes += [shape_route(r) for r in (more.get("routes") or [])[:1]]
    routes = dedupe(routes)
    label_routes(routes)
    data = {"profile": profile, "routes": routes, "notes": notes}
    _remember(_route_cache, key, data)
    return data


# ── search along the route (Overpass) ────────────────────────────────────────
def overpass_query(category: str, pts: list[tuple[float, float]], radius: int) -> str:
    if category not in CATEGORIES:
        raise BadRequest("Unknown category")
    line = ",".join(f"{lat:.5f},{lng:.5f}" for lat, lng in pts)
    return f"[out:json][timeout:12];nwr{CATEGORIES[category]}(around:{radius},{line});out center {ALONG_MAX * 2};"


def _off_route(lat: float, lng: float, pts: list[tuple[float, float]]) -> tuple[float, int]:
    """Metres to the nearest sampled route point, and its index (how far along)."""
    best, bi = float("inf"), 0
    kx = 111320 * math.cos(math.radians(lat))
    for i, (a, b) in enumerate(pts):
        d = math.hypot((b - lng) * kx, (a - lat) * 110540)
        if d < best:
            best, bi = d, i
    return best, bi


def shape_along(raw: dict[str, Any], pts: list[tuple[float, float]]) -> list[dict[str, Any]]:
    out = []
    for e in raw.get("elements") or []:
        t = e.get("tags") or {}
        c = e.get("center") or e
        try:
            lat, lng = float(c["lat"]), float(c["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        name = str(t.get("name") or t.get("brand") or t.get("operator") or "")[:80]
        d, i = _off_route(lat, lng, pts)
        out.append({
            "name": name, "lat": lat, "lng": lng, "off": round(d), "idx": i,
            "hours": str(t.get("opening_hours") or "")[:80],
        })  # fmt: skip
    out.sort(key=lambda p: (p["off"] // 250, p["idx"]))  # nearest the route first, then along it
    return out[:ALONG_MAX]


async def along(category: str, points: str | None, radius: int = 800) -> dict[str, Any]:
    """Places of a kind near a route (Overpass: cached, one request at a time, spaced out)."""
    global _along_last, _along_lock
    if category not in CATEGORIES:
        raise BadRequest("Unknown category")
    pts = _points(points, 2, ALONG_POINTS, f"Send 2 to {ALONG_POINTS} points along the route")
    radius = max(200, min(2000, int(radius)))
    key = (category, radius, tuple((round(a, 3), round(b, 3)) for a, b in pts))
    hit = _along_cache.get(key)
    if hit and time.time() - hit[0] < ALONG_TTL:
        return {"places": hit[1]}
    url = OVERPASS + urllib.parse.urlencode({"data": overpass_query(category, pts, radius)})
    if _along_lock is None:
        _along_lock = asyncio.Lock()
    async with _along_lock:
        wait = _along_last + ALONG_GAP - time.monotonic()
        if wait > 0:
            await asyncio.sleep(wait)
        try:
            raw = await asyncio.to_thread(_get, url)
        except Exception:
            return {"unavailable": True}
        finally:
            _along_last = time.monotonic()
    places = shape_along(raw if isinstance(raw, dict) else {}, pts)
    _remember(_along_cache, key, places, cap=100)
    return {"places": places}
