"""Navigation: place search and routes, with the outside services mocked."""

import asyncio
import time

import pytest

from meowfee.core.errors import BadRequest
from meowfee.services import navigation as nav

PLACES = [
    {
        "lat": "3.1579",
        "lon": "101.7116",
        "name": "KLCC",
        "display_name": "KLCC, Jalan Ampang, Kuala Lumpur",
        "type": "attraction",
    },
    {"lat": "bad", "lon": "1", "display_name": "broken"},
    {"lat": "3.1", "lon": "101.6", "display_name": "Some Cafe, Street, Town"},
]

ROUTE = {
    "code": "Ok",
    "routes": [
        {
            "distance": 1234.4, "duration": 300.2,
            "geometry": {"coordinates": [[101.68, 3.13], [101.69, 3.14]]},
            "legs": [{"steps": [
                {"name": "Jalan A", "distance": 800, "duration": 100, "maneuver": {"type": "depart", "bearing_after": 90, "location": [101.68, 3.13]}},
                {"name": "Jalan B", "distance": 400, "duration": 80, "maneuver": {"type": "turn", "modifier": "left", "location": [101.69, 3.13]}},
                {"name": "", "distance": 0, "duration": 0, "maneuver": {"type": "arrive", "location": [101.69, 3.14]}},
            ]}],
        }
    ],
}  # fmt: skip


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    for c in (nav._search_cache, nav._route_cache, nav._hits, nav._along_cache):
        c.clear()
    nav._lock = None
    nav._along_lock = None
    nav._last_call = nav._along_last = nav._exclude_bad_until = 0.0
    monkeypatch.setattr(nav, "MIN_GAP", 0.0)


def test_shape_places_skips_bad_rows():
    out = nav.shape_places(PLACES)
    assert [p["name"] for p in out] == ["KLCC", "Some Cafe"]
    assert out[1]["address"] == "Street, Town" and out[0]["lat"] == 3.1579


def test_instructions():
    r = nav.shape_route(ROUTE["routes"][0])
    assert [s["text"] for s in r["steps"]] == [
        "Head east on Jalan A",
        "Turn left onto Jalan B",
        "You have arrived",
    ]
    assert r["distance"] == 1234 and r["geometry"][0] == [3.13, 101.68]
    assert (
        nav.instruction({"maneuver": {"type": "roundabout", "exit": 2}, "name": "X"})
        == "At the roundabout, take exit 2 onto X"
    )
    assert nav.instruction({"maneuver": {"type": "turn", "modifier": "uturn"}}) == "Make a U-turn"


def test_search_cached_and_biased(monkeypatch):
    urls = []
    monkeypatch.setattr(nav, "_get", lambda u: urls.append(u) or PLACES)
    a = asyncio.run(nav.search("KLCC", 3.139, 101.687))
    b = asyncio.run(nav.search("klcc ", 3.141, 101.689))
    assert a == b and len(a) == 2 and len(urls) == 1
    assert "viewbox=" in urls[0] and "format=jsonv2" in urls[0]


def test_search_spaced_out(monkeypatch):
    monkeypatch.setattr(nav, "MIN_GAP", 0.3)
    times = []
    monkeypatch.setattr(nav, "_get", lambda u: times.append(time.monotonic()) or [])

    async def both():
        await asyncio.gather(nav.search("one"), nav.search("two"))

    asyncio.run(both())
    assert len(times) == 2 and times[1] - times[0] >= 0.25


def test_search_outage(monkeypatch):
    def boom(u):
        raise OSError

    monkeypatch.setattr(nav, "_get", boom)
    assert asyncio.run(nav.search("KLCC")) is None
    assert asyncio.run(nav.search("a")) == []


def test_route_cached_and_validated(monkeypatch):
    urls = []
    monkeypatch.setattr(nav, "_get", lambda u: urls.append(u) or ROUTE)
    d = asyncio.run(nav.route("foot", 3.13, 101.68, 3.14, 101.69))
    asyncio.run(nav.route("foot", 3.13, 101.68, 3.14, 101.69))
    assert (
        len(urls) == 1 and "routed-foot" in urls[0] and "101.680000,3.130000;101.690000,3.140000" in urls[0]
    )
    assert d["routes"][0]["steps"][1]["text"] == "Turn left onto Jalan B"
    asyncio.run(nav.route("driving", 3.13, 101.68, 3.14, 101.69))
    assert "router.project-osrm.org" in urls[1]
    for bad in [("driving", 91, 0, 0, 0), ("driving", 0, 0, 0, 181), ("boat", 0, 0, 1, 1)]:
        with pytest.raises(BadRequest):
            asyncio.run(nav.route(*bad))


def test_route_no_route_and_outage(monkeypatch):
    monkeypatch.setattr(nav, "_get", lambda u: {"code": "NoRoute"})
    assert asyncio.run(nav.route("driving", 1, 1, 2, 2))["routes"] == []

    def boom(u):
        raise OSError

    monkeypatch.setattr(nav, "_get", boom)
    assert asyncio.run(nav.route("driving", 1, 1, 3, 3)) == {"unavailable": True}


def test_endpoints(monkeypatch, pair):
    a, _b = pair
    monkeypatch.setattr(nav, "_get", lambda u: ROUTE if "route/v1" in u else PLACES)
    assert a.get("/api/nav/search?q=KLCC&lat=3.1&lng=101.6").json()["places"][0]["name"] == "KLCC"
    assert a.get("/api/nav/search?q=").json() == {"places": []}
    r = a.get("/api/nav/route?profile=cycling&from_lat=3.13&from_lng=101.68&to_lat=3.14&to_lng=101.69")
    assert r.json()["routes"][0]["duration"] == 300
    assert a.get("/api/nav/route?profile=driving&from_lat=99&from_lng=0&to_lat=1&to_lng=1").status_code == 400
    assert a.get("/api/nav/route?profile=driving&from_lat=1&from_lng=0").status_code == 422


def test_per_user_limit():
    for _ in range(nav.LIMITS["route"]):
        nav.allow("u1", "route")
    with pytest.raises(BadRequest):
        nav.allow("u1", "route")
    nav.allow("u2", "route")


# ── avoid, tolls, alternatives, stops, search along ─────────────────────────
def _osrm_route(coords, names, classes=(), dur=1000, lanes=None):
    inter = {"location": coords[0]}
    if classes:
        inter["classes"] = list(classes)
    steps = [
        {"name": n, "ref": r, "distance": 10000, "duration": dur / 2, "intersections": [dict(inter)],
         "maneuver": {"type": "depart" if i == 0 else "turn", "modifier": "left", "location": coords[0]}}
        for i, (n, r) in enumerate(names)
    ]  # fmt: skip
    if lanes:
        steps[0]["intersections"][0]["lanes"] = lanes
    steps.append({"name": "", "distance": 0, "duration": 0, "intersections": [], "maneuver": {"type": "arrive", "location": coords[-1]}})  # fmt: skip
    return {"distance": 20000, "duration": dur, "geometry": {"coordinates": coords}, "legs": [{"distance": 20000, "duration": dur, "steps": steps}]}  # fmt: skip


def line(lng0, n=60, dlat=0.0):
    return [[lng0 + i * 0.002, 3.1 + dlat + i * 0.001] for i in range(n)]


def test_toll_detection_from_classes_and_lanes():
    lanes = [{"indications": ["left"], "valid": False}, {"indications": ["straight", "right"], "valid": True}]
    r = nav.shape_route(
        _osrm_route(line(101.0), [("Lebuhraya X", "E2"), ("Jalan Y", "")], ["toll", "motorway"], lanes=lanes)
    )
    assert r["roads"]["toll_m"] == 20000 and r["roads"]["toll_roads"][0] == "Lebuhraya X (E2)"
    assert r["roads"]["highway_m"] == 20000 and r["classes_known"]
    assert r["steps"][0]["lanes"][1] == {"indications": ["straight", "right"], "valid": True}
    assert nav._tolls(r) == "yes"


def test_expressway_guess_without_classes_is_only_likely():
    r = nav.shape_route(_osrm_route(line(101.0), [("Lebuhraya Utara–Selatan", "E2"), ("Jalan Y", "")]))
    assert not r["classes_known"] and r["roads"]["highway_m"] == 10000 and r["roads"]["toll_m"] == 0
    assert nav._tolls(r) == "likely"
    plain = nav.shape_route(_osrm_route(line(101.0), [("Jalan A", ""), ("Jalan Y", "")]))
    assert nav._tolls(plain) == "none"


def test_dedupe_and_labels():
    fast = nav.shape_route(_osrm_route(line(101.0), [("Lebuhraya X", "E2")], ["toll", "motorway"], dur=900))
    twin = nav.shape_route(_osrm_route(line(101.0), [("Lebuhraya X", "E2")], ["toll", "motorway"], dur=950))
    free = nav.shape_route(_osrm_route(line(101.3, dlat=0.2), [("Jalan Lama", "1")], [], dur=1500))
    out = nav.dedupe([free, twin, fast])
    assert [r["duration"] for r in out] == [900, 1500]
    nav.label_routes(out)
    assert out[0]["label"] == "fastest" and out[0]["tolls"] == "yes"
    assert out[1]["label"] == "toll_free" and out[1]["delta_s"] == 600


def test_avoid_validation_and_exclude_param(monkeypatch):
    urls = []
    monkeypatch.setattr(nav, "_get", lambda u: urls.append(u) or ROUTE)
    asyncio.run(nav.route("driving", 3.13, 101.68, 3.14, 101.69, avoid="motorway,toll"))
    assert "exclude=motorway,toll" in urls[0]
    asyncio.run(nav.route("foot", 3.13, 101.68, 3.14, 101.69, avoid="toll"))
    assert "exclude" not in urls[1]
    for bad in ("toll,bridge", "toll;ferry", "TOLL"):
        with pytest.raises(BadRequest):
            asyncio.run(nav.route("driving", 3, 101, 3.1, 101.1, avoid=bad))


def test_exclude_unsupported_falls_back_with_note(monkeypatch):
    urls = []

    def get(u):
        urls.append(u)
        if "exclude=" in u:
            return {"code": "InvalidValue", "message": "Exclude flag combination is not supported."}
        return ROUTE

    monkeypatch.setattr(nav, "_get", get)
    d = asyncio.run(nav.route("driving", 3.13, 101.68, 3.14, 101.69, avoid="toll"))
    assert d["routes"] and d["notes"] == ["exclude_unsupported"]
    assert len(urls) == 2 and "exclude=" in urls[0] and "exclude=" not in urls[1]
    # remembered: the next avoid request doesn't ask the server again
    asyncio.run(nav.route("driving", 3.2, 101.68, 3.14, 101.69, avoid="toll"))
    assert len(urls) == 3 and "exclude=" not in urls[2]


def test_alternatives_extra_queries(monkeypatch):
    urls = []
    fast = _osrm_route(line(101.0), [("Lebuhraya X", "E2")], ["toll", "motorway"], dur=900)
    free = _osrm_route(line(101.3, dlat=0.2), [("Jalan Lama", "1")], [], dur=1500)

    def get(u):
        urls.append(u)
        return {"code": "Ok", "routes": [free if "exclude=toll" in u else fast]}

    monkeypatch.setattr(nav, "_get", get)
    d = asyncio.run(nav.route("driving", 3.1, 101.0, 3.2, 101.1))
    assert len(urls) == 3 and "exclude=toll" in urls[1] and "exclude=motorway" in urls[2]
    assert [r["label"] for r in d["routes"]] == ["fastest", "toll_free"]
    assert d["routes"][0]["tolls"] == "yes" and d["routes"][1]["tolls"] == "none"


def test_waypoints(monkeypatch):
    urls = []
    monkeypatch.setattr(nav, "_get", lambda u: urls.append(u) or ROUTE)
    asyncio.run(nav.route("driving", 3.1, 101.0, 3.2, 101.1, via="3.12,101.02;3.15,101.05"))
    assert "101.000000,3.100000;101.020000,3.120000;101.050000,3.150000;101.100000,3.200000" in urls[0]
    assert "alternatives=false" in urls[0]
    six = ";".join(f"3.{i},101.{i}" for i in range(6))
    for bad in (six, "3.1;4", "99,1", "a,b"):
        with pytest.raises(BadRequest):
            asyncio.run(nav.route("driving", 3.1, 101.0, 3.2, 101.1, via=bad))
    r = nav.shape_route({"distance": 2, "duration": 2, "geometry": {"coordinates": []}, "legs": [
        {"distance": 1, "duration": 1, "steps": [{"name": "A", "maneuver": {"type": "arrive", "location": [1, 2]}}]},
        {"distance": 1, "duration": 1, "steps": [{"name": "B", "maneuver": {"type": "depart", "location": [1, 2]}}, {"name": "", "maneuver": {"type": "arrive", "location": [1, 3]}}]},
    ]})  # fmt: skip
    assert r["steps"][0]["text"] == "You have reached stop 1" and r["steps"][2]["text"] == "You have arrived"
    assert [leg["first"] for leg in r["legs"]] == [0, 1] and r["steps"][2]["leg"] == 1


def test_overpass_query_and_limits(monkeypatch):
    pts = [(3.1, 101.6), (3.2, 101.7)]
    q = nav.overpass_query("petrol", pts, 800)
    assert '["amenity"="fuel"]' in q and "around:800,3.10000,101.60000,3.20000,101.70000" in q
    assert q.endswith(f"out center {nav.ALONG_MAX * 2};")
    with pytest.raises(BadRequest):
        nav.overpass_query("casino", pts, 800)
    calls = []
    els = [{"lat": 3.1 + i * 0.001, "lon": 101.6, "tags": {"name": f"P{i}"}} for i in range(50)]
    monkeypatch.setattr(nav, "ALONG_GAP", 0.0)
    monkeypatch.setattr(nav, "_get", lambda u: calls.append(u) or {"elements": els})
    out = asyncio.run(nav.along("petrol", "3.1,101.6;3.2,101.7"))
    assert len(out["places"]) == nav.ALONG_MAX and "overpass-api.de" in calls[0]
    asyncio.run(nav.along("petrol", "3.1,101.6;3.2,101.7"))
    assert len(calls) == 1  # cached
    for bad in ("3.1,101.6", ";".join(["3.1,101.6"] * 21), "3.1,101.6;x", "3.1,101.6;95,1"):
        with pytest.raises(BadRequest):
            asyncio.run(nav.along("petrol", bad))

    def boom(u):
        raise OSError

    monkeypatch.setattr(nav, "_get", boom)
    assert asyncio.run(nav.along("atm", "3.1,101.6;3.2,101.7")) == {"unavailable": True}


def test_along_endpoint(monkeypatch, pair):
    a, _b = pair
    monkeypatch.setattr(nav, "ALONG_GAP", 0.0)
    monkeypatch.setattr(
        nav, "_get", lambda u: {"elements": [{"lat": 3.1, "lon": 101.6, "tags": {"name": "Shell"}}]}
    )
    r = a.get("/api/nav/along?category=petrol&points=3.1,101.6;3.2,101.7").json()
    assert r["places"][0]["name"] == "Shell"
    assert a.get("/api/nav/along?category=x&points=3.1,101.6;3.2,101.7").status_code == 400
    assert (
        a.get("/api/nav/route?profile=driving&from_lat=1&from_lng=1&to_lat=2&to_lng=2&avoid=zzz").status_code
        == 400
    )
