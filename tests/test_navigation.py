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
    for c in (nav._search_cache, nav._route_cache, nav._hits):
        c.clear()
    nav._lock = None
    nav._last_call = 0.0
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
