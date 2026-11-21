"""TomTom routing with live traffic, flow and incidents: the network is mocked."""

import asyncio

import pytest

from meowfee.services import navigation as nav
from meowfee.services import tomtom

from .conftest import H, user

KEY = "secret-tomtom-key"
RAW = {
    "routes": [
        {
            "summary": {"lengthInMeters": 2000, "travelTimeInSeconds": 600, "trafficDelayInSeconds": 120,
                        "noTrafficTravelTimeInSeconds": 480, "arrivalTime": "2026-11-22T10:10:00+08:00"},
            "legs": [{"summary": {"lengthInMeters": 2000, "travelTimeInSeconds": 600},
                      "points": [{"latitude": 3.13, "longitude": 101.68}, {"latitude": 3.135, "longitude": 101.685},
                                 {"latitude": 3.14, "longitude": 101.69}]}],
            "sections": [
                {"sectionType": "TRAFFIC", "startPointIndex": 0, "endPointIndex": 1, "magnitudeOfDelay": 3,
                 "delayInSeconds": 120, "effectiveSpeedInKmh": 12, "simpleCategory": "JAM"},
                {"sectionType": "SPEED_LIMIT", "startPointIndex": 0, "endPointIndex": 2, "maxSpeedLimitInKmh": 60},
                {"sectionType": "TOLL_ROAD", "startPointIndex": 1, "endPointIndex": 2},
            ],
            "guidance": {"instructions": [
                {"routeOffsetInMeters": 0, "travelTimeInSeconds": 0, "point": {"latitude": 3.13, "longitude": 101.68},
                 "pointIndex": 0, "maneuver": "DEPART", "message": "Leave from Jalan A"},
                {"routeOffsetInMeters": 1200, "travelTimeInSeconds": 400, "pointIndex": 1,
                 "point": {"latitude": 3.135, "longitude": 101.685}, "maneuver": "TURN_LEFT", "message": "Turn left"},
                {"routeOffsetInMeters": 2000, "travelTimeInSeconds": 600, "pointIndex": 2,
                 "point": {"latitude": 3.14, "longitude": 101.69}, "maneuver": "ARRIVE", "message": "You have arrived"},
            ]},
        }
    ]
}  # fmt: skip


@pytest.fixture(autouse=True)
def fresh():
    tomtom._cache.clear()
    nav._route_cache.clear()
    nav._hits.clear()


def test_url_has_traffic_and_avoids_on_fixed_host():
    u = tomtom.route_url(KEY, "driving", [(3.1, 101.6), (3.2, 101.7)], ("toll", "ferry"))
    assert u.startswith(
        "https://api.tomtom.com/routing/1/calculateRoute/3.100000,101.600000:3.200000,101.700000/json?"
    )
    assert "traffic=true" in u and "travelMode=car" in u and "maxAlternatives=2" in u
    assert "avoid=tollRoads" in u and "avoid=ferries" in u and "sectionType=speedLimit" in u
    via = tomtom.route_url(KEY, "foot", [(3.1, 101.6), (3.15, 101.65), (3.2, 101.7)])
    assert "maxAlternatives" not in via and "travelMode=pedestrian" in via and "avoid" not in via


def test_shape_traffic_limits_and_steps():
    r = tomtom.shape(RAW["routes"][0])
    assert r["duration"] == 600 and r["traffic_delay"] == 120 and r["distance"] == 2000
    assert r["segments"] == [{"from": 0, "to": 1, "level": "jam", "delay": 120, "speed": 12}]
    assert r["limits"] == [{"from": 0, "to": 2, "kmh": 60}]
    assert [s["type"] for s in r["steps"]] == ["depart", "turn", "arrive"]
    assert r["steps"][1]["modifier"] == "left" and r["steps"][0]["distance"] == 1200
    assert r["roads"]["toll_m"] > 0 and r["geometry"][0] == [3.13, 101.68]


def test_route_uses_tomtom_and_never_leaks_the_key(monkeypatch):
    urls = []
    monkeypatch.setattr(tomtom, "_get", lambda u: urls.append(u) or RAW)
    monkeypatch.setattr(nav, "_get", lambda u: pytest.fail("OSRM should not be asked"))
    out = asyncio.run(nav.route("driving", 3.13, 101.68, 3.14, 101.69, tomtom_key=KEY))
    assert out["source"] == "tomtom" and out["routes"][0]["label"] == "fastest"
    assert out["routes"][0]["tolls"] == "yes" and len(urls) == 1
    assert KEY not in str(out)


def test_falls_back_to_osrm_when_tomtom_fails(monkeypatch):
    def boom(u):
        raise tomtom.TomTomError("URLError")

    monkeypatch.setattr(tomtom, "_get", boom)
    from .test_navigation import ROUTE

    monkeypatch.setattr(nav, "_get", lambda u: ROUTE)
    out = asyncio.run(nav.route("driving", 3.13, 101.68, 3.14, 101.69, tomtom_key=KEY))
    assert "source" not in out and out["routes"]


def test_get_refuses_other_hosts():
    with pytest.raises(tomtom.TomTomError):
        tomtom._get("https://example.com/x")


def test_flow_and_incidents(monkeypatch):
    flow = {"flowSegmentData": {"currentSpeed": 20, "freeFlowSpeed": 60, "currentTravelTime": 90,
                                "freeFlowTravelTime": 30, "coordinates": {"coordinate": [{"latitude": 1, "longitude": 2}]}}}  # fmt: skip
    monkeypatch.setattr(tomtom, "_get", lambda u: flow)
    f = asyncio.run(tomtom.flow(KEY, 3.1, 101.6))
    assert f["ratio"] == 0.33 and f["delay"] == 60 and f["line"] == [[1, 2]]
    inc = {"incidents": [{"geometry": {"type": "Point", "coordinates": [101.6, 3.1]},
                          "properties": {"iconCategory": 1, "magnitudeOfDelay": 3, "events": [{"description": "Crash"}]}}]}  # fmt: skip
    monkeypatch.setattr(tomtom, "_get", lambda u: inc)
    out = asyncio.run(tomtom.incidents(KEY, 101.5, 3.0, 101.7, 3.2))
    assert out[0]["kind"] == "accident" and out[0]["text"] == "Crash" and out[0]["lat"] == 3.1
    assert tomtom.bbox_ok(101.5, 3.0, 101.7, 3.2) and not tomtom.bbox_ok(90, -10, 120, 20)


def test_endpoints_without_a_key_and_key_not_in_me(client):
    c = user("ttraffic")
    assert c.get("/api/nav/traffic?lat=3.1&lng=101.6").json() == {"unavailable": True}
    assert c.get("/api/nav/incidents?w=90&s=-10&e=120&n=20").status_code == 400
    me = c.get("/api/me", headers=H).json()
    assert me["features"]["traffic"] is False and "tomtom" not in str(me).lower()
