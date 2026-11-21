"""TomTom routing with live traffic, traffic flow and incidents, fetched by this server.

The key (MEOWFEE_TOMTOM_KEY) never leaves the server: it is only put into URLs for the
fixed host api.tomtom.com, never logged and never returned. Routes come back in the same
shape as the OSRM ones in navigation.py, plus traffic: the delay, traffic-coloured
segments (point index ranges of the geometry) and speed limits.
"""

from __future__ import annotations

import asyncio
import itertools
import json
import math
import time
import urllib.parse
import urllib.request
from collections import OrderedDict
from typing import Any

HOST = "https://api.tomtom.com"
MODES = {"driving": "car", "foot": "pedestrian", "cycling": "bicycle"}
AVOID = {"toll": "tollRoads", "motorway": "motorways", "ferry": "ferries"}
SECTIONS = ("traffic", "speedLimit", "tollRoad", "motorway", "ferry")
TTL = 60  # traffic changes: routes are cached only briefly
FLOW_TTL = 120
MAX_BYTES = 4 * 1024 * 1024
MAX_BBOX_KM2 = 9000  # TomTom refuses incident boxes over 10 000 km²

_cache: OrderedDict[tuple, tuple[float, Any]] = OrderedDict()


class TomTomError(Exception):
    """TomTom couldn't be reached or refused; the message never contains the key."""


def _get(url: str) -> Any:
    if not url.startswith(HOST + "/"):
        raise TomTomError("Unexpected host")
    req = urllib.request.Request(url, headers={"User-Agent": "Meowfee/1.x", "Accept": "application/json"})  # noqa: S310
    try:
        with urllib.request.urlopen(req, timeout=10) as r:  # noqa: S310 (fixed https host)
            return json.loads(r.read(MAX_BYTES))
    except Exception as e:  # HTTPError, URLError, timeouts, bad JSON: no URL (or key) in the message
        raise TomTomError(type(e).__name__) from None


async def _fetch(key: tuple, url: str, ttl: float) -> Any:
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    data = await asyncio.to_thread(_get, url)
    _cache[key] = (time.time(), data)
    _cache.move_to_end(key)
    while len(_cache) > 300:
        _cache.popitem(last=False)
    return data


def _hav(a: tuple[float, float], b: tuple[float, float]) -> float:
    r = math.radians
    dlat, dlng = r(b[0] - a[0]), r(b[1] - a[1])
    s = math.sin(dlat / 2) ** 2 + math.cos(r(a[0])) * math.cos(r(b[0])) * math.sin(dlng / 2) ** 2
    return 2 * 6371000 * math.asin(min(1.0, math.sqrt(s)))


# ── routing ─────────────────────────────────────────────────────────────────
def route_url(
    api_key: str,
    profile: str,
    pts: list[tuple[float, float]],
    avoid: tuple[str, ...] = (),
    alternatives: bool = True,
) -> str:
    locs = ":".join(f"{lat:.6f},{lng:.6f}" for lat, lng in pts)
    q: list[tuple[str, str]] = [
        ("key", api_key), ("traffic", "true"), ("travelMode", MODES[profile]), ("routeType", "fastest"),
        ("instructionsType", "text"), ("language", "en-GB"), ("computeTravelTimeFor", "all"),
    ]  # fmt: skip
    if alternatives and len(pts) == 2:  # TomTom: no alternatives with waypoints
        q.append(("maxAlternatives", "2"))
    q += [("sectionType", s) for s in SECTIONS]
    if profile == "driving":
        q += [("avoid", AVOID[a]) for a in avoid if a in AVOID]
    return f"{HOST}/routing/1/calculateRoute/{urllib.parse.quote(locs, safe=':,.-')}/json?{urllib.parse.urlencode(q)}"


# TomTom maneuver -> the OSRM-style (type, modifier) the app's turn icons know
_TURN = {
    "DEPART": ("depart", None), "ARRIVE": ("arrive", None), "ARRIVE_LEFT": ("arrive", "left"),
    "ARRIVE_RIGHT": ("arrive", "right"), "STRAIGHT": ("continue", "straight"),
    "KEEP_LEFT": ("fork", "slight left"), "KEEP_RIGHT": ("fork", "slight right"),
    "BEAR_LEFT": ("turn", "slight left"), "BEAR_RIGHT": ("turn", "slight right"),
    "TURN_LEFT": ("turn", "left"), "TURN_RIGHT": ("turn", "right"),
    "SHARP_LEFT": ("turn", "sharp left"), "SHARP_RIGHT": ("turn", "sharp right"),
    "MAKE_UTURN": ("turn", "uturn"), "TRY_MAKE_UTURN": ("turn", "uturn"),
    "MOTORWAY_EXIT_LEFT": ("off ramp", "slight left"), "MOTORWAY_EXIT_RIGHT": ("off ramp", "slight right"),
    "TAKE_EXIT": ("off ramp", "slight right"), "ENTER_MOTORWAY": ("on ramp", "slight right"),
    "ENTER_FREEWAY": ("on ramp", "slight right"), "ENTER_HIGHWAY": ("on ramp", "slight right"),
    "TAKE_FERRY": ("notification", None), "FOLLOW": ("continue", "straight"),
}  # fmt: skip


def _level(sec: dict[str, Any]) -> str:
    if sec.get("simpleCategory") == "ROAD_CLOSURE":
        return "closed"
    mag = int(sec.get("magnitudeOfDelay") or 0)
    return "jam" if mag >= 3 else "slow"


def shape(r: dict[str, Any]) -> dict[str, Any]:
    """One TomTom route in navigation.py's route shape, with traffic added."""
    summ = r.get("summary") or {}
    pts: list[tuple[float, float]] = []
    leg_ends: list[int] = []
    raw_legs = r.get("legs") or []
    for leg in raw_legs:
        for p in leg.get("points") or []:
            pts.append((round(float(p["latitude"]), 6), round(float(p["longitude"]), 6)))
        leg_ends.append(len(pts) - 1)
    cum = [0.0]
    for a, b in itertools.pairwise(pts):
        cum.append(cum[-1] + _hav(a, b))

    def span(sec: dict[str, Any]) -> float:
        i = min(int(sec.get("startPointIndex") or 0), len(cum) - 1)
        j = min(int(sec.get("endPointIndex") or 0), len(cum) - 1)
        return max(0.0, cum[j] - cum[i]) if cum else 0.0

    toll_m = highway_m = ferry_m = 0.0
    segments: list[dict[str, Any]] = []
    limits: list[dict[str, Any]] = []
    for sec in r.get("sections") or []:
        t = sec.get("sectionType")
        a, b = int(sec.get("startPointIndex") or 0), int(sec.get("endPointIndex") or 0)
        if t == "TOLL_ROAD":
            toll_m += span(sec)
        elif t == "MOTORWAY":
            highway_m += span(sec)
        elif t == "FERRY":
            ferry_m += span(sec)
        elif t == "TRAFFIC":
            segments.append({
                "from": a, "to": b, "level": _level(sec), "delay": round(sec.get("delayInSeconds") or 0),
                "speed": sec.get("effectiveSpeedInKmh"),
            })  # fmt: skip
        elif t == "SPEED_LIMIT" and sec.get("maxSpeedLimitInKmh"):
            limits.append({"from": a, "to": b, "kmh": round(float(sec["maxSpeedLimitInKmh"]))})

    def leg_of(idx: int) -> int:
        return next((i for i, end in enumerate(leg_ends) if idx <= end), max(0, len(leg_ends) - 1))

    ins = (r.get("guidance") or {}).get("instructions") or []
    steps: list[dict[str, Any]] = []
    for n, it in enumerate(ins):
        nxt = ins[n + 1] if n + 1 < len(ins) else None
        off, tt = it.get("routeOffsetInMeters") or 0, it.get("travelTimeInSeconds") or 0
        typ, mod = _TURN.get(str(it.get("maneuver") or ""), ("continue", None))
        if str(it.get("maneuver", "")).startswith("ROUNDABOUT"):
            typ, mod = "roundabout", None
        if str(it.get("maneuver", "")).startswith("WAYPOINT"):
            typ = "arrive"
        p = it.get("point") or {}
        idx = int(it.get("pointIndex") or 0)
        steps.append({
            "text": str(it.get("combinedMessage") or it.get("message") or "")[:300],
            "type": typ, "modifier": mod, "road": str(it.get("street") or ""),
            "distance": round((nxt.get("routeOffsetInMeters") or off) - off) if nxt else 0,
            "duration": round((nxt.get("travelTimeInSeconds") or tt) - tt) if nxt else 0,
            "lat": p.get("latitude", pts[idx][0] if idx < len(pts) else 0),
            "lng": p.get("longitude", pts[idx][1] if idx < len(pts) else 0),
            "leg": leg_of(idx),
        })  # fmt: skip
    legs = []
    for li, leg in enumerate(raw_legs):
        mine = [i for i, s in enumerate(steps) if s["leg"] == li]
        ls = leg.get("summary") or {}
        legs.append({
            "distance": round(ls.get("lengthInMeters") or 0), "duration": round(ls.get("travelTimeInSeconds") or 0),
            "first": mine[0] if mine else 0, "last": mine[-1] if mine else 0,
        })  # fmt: skip
    return {
        "distance": round(summ.get("lengthInMeters") or 0),
        "duration": round(summ.get("travelTimeInSeconds") or 0),
        "traffic_delay": round(summ.get("trafficDelayInSeconds") or 0),
        "no_traffic_duration": round(summ.get("noTrafficTravelTimeInSeconds") or summ.get("travelTimeInSeconds") or 0),
        "arrival": summ.get("arrivalTime"),
        "geometry": [[a, b] for a, b in pts],
        "steps": steps, "legs": legs, "classes_known": True,
        "segments": segments, "limits": limits,
        "roads": {
            "toll_m": round(toll_m), "highway_m": round(highway_m), "ferry_m": round(ferry_m),
            "toll_roads": [], "expressways": [],
        },
    }  # fmt: skip


async def route(
    api_key: str, profile: str, pts: list[tuple[float, float]], avoid: tuple[str, ...] = ()
) -> list[dict[str, Any]] | None:
    """Shaped routes (maybe empty: no route), or None when TomTom can't be used right now."""
    if not api_key or profile not in MODES:
        return None
    key = ("route", profile, tuple((round(a, 4), round(b, 4)) for a, b in pts), avoid)
    try:
        raw = await _fetch(key, route_url(api_key, profile, pts, avoid), TTL)
    except TomTomError:
        return None
    if not isinstance(raw, dict) or not isinstance(raw.get("routes"), list):
        return None
    out = []
    for r in raw["routes"][:3]:
        try:
            out.append(shape(r))
        except (KeyError, TypeError, ValueError, IndexError):
            continue
    return out


# ── traffic flow & incidents ────────────────────────────────────────────────
async def flow(api_key: str, lat: float, lng: float) -> dict[str, Any] | None:
    """Speeds on the road nearest a point: current vs free flow (km/h)."""
    q = urllib.parse.urlencode({"point": f"{lat:.5f},{lng:.5f}", "unit": "KMPH", "key": api_key})
    url = f"{HOST}/traffic/services/4/flowSegmentData/absolute/10/json?{q}"
    try:
        raw = await _fetch(("flow", round(lat, 3), round(lng, 3)), url, FLOW_TTL)
    except TomTomError:
        return None
    f = (raw or {}).get("flowSegmentData") or {}
    if not f:
        return None
    cur, free = f.get("currentSpeed"), f.get("freeFlowSpeed")
    return {
        "speed": cur, "free_speed": free, "closed": bool(f.get("roadClosure")),
        "ratio": round(cur / free, 2) if cur and free else None,
        "delay": max(0, (f.get("currentTravelTime") or 0) - (f.get("freeFlowTravelTime") or 0)),
        "line": [[c.get("latitude"), c.get("longitude")] for c in ((f.get("coordinates") or {}).get("coordinate") or [])][:500],
    }  # fmt: skip


INCIDENT_FIELDS = (
    "{incidents{type,geometry{type,coordinates},properties{iconCategory,magnitudeOfDelay,"
    "events{description},from,to,delay,roadNumbers}}}"
)
ICONS = {
    1: "accident", 2: "fog", 3: "danger", 4: "rain", 5: "ice", 6: "jam", 7: "lane_closed",
    8: "road_closed", 9: "road_works", 10: "wind", 11: "flooding", 14: "broken_down",
}  # fmt: skip


def bbox_ok(w: float, s: float, e: float, n: float) -> bool:
    if not (-180 <= w < e <= 180 and -90 <= s < n <= 90):
        return False
    km2 = (n - s) * 111 * (e - w) * 111 * max(0.1, math.cos(math.radians((n + s) / 2)))
    return km2 <= MAX_BBOX_KM2


async def incidents(api_key: str, w: float, s: float, e: float, n: float) -> list[dict[str, Any]] | None:
    q = urllib.parse.urlencode({
        "bbox": f"{w:.4f},{s:.4f},{e:.4f},{n:.4f}", "fields": INCIDENT_FIELDS, "language": "en-GB",
        "timeValidityFilter": "present", "key": api_key,
    })  # fmt: skip
    url = f"{HOST}/traffic/services/5/incidentDetails?{q}"
    try:
        raw = await _fetch(("inc", round(w, 2), round(s, 2), round(e, 2), round(n, 2)), url, FLOW_TTL)
    except TomTomError:
        return None
    out = []
    for inc in ((raw or {}).get("incidents") or [])[:200]:
        g, p = inc.get("geometry") or {}, inc.get("properties") or {}
        coords = g.get("coordinates") or []
        first = coords[0] if g.get("type") == "LineString" and coords else coords
        if not (isinstance(first, list) and len(first) >= 2):
            continue
        out.append({
            "lat": first[1], "lng": first[0], "kind": ICONS.get(p.get("iconCategory"), "other"),
            "text": "; ".join(str(ev.get("description") or "") for ev in (p.get("events") or [])[:3])[:200],
            "from": str(p.get("from") or "")[:100], "to": str(p.get("to") or "")[:100],
            "delay": p.get("delay") or 0, "magnitude": p.get("magnitudeOfDelay") or 0,
        })  # fmt: skip
    return out
