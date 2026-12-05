"""Locations on the map with friends: a friends switch, pins sent once, live shares that end
by themselves, and nobody else seeing anything."""

import time

from meowfee.services import mapshare

from .conftest import H, user


def me(c):
    return c.get("/api/me").json()["user"]["id"]


def befriend(a, b):
    ida, idb = me(a), me(b)
    a.get("/api/social/me"), b.get("/api/social/me")  # a friends profile is made on first use
    r0 = a.post(f"/api/social/friends/{idb}/request", headers=H)
    assert r0.status_code == 200, r0.text
    r = b.post(f"/api/social/friends/{ida}/accept", headers=H)
    assert r.json().get("friend") == "friends", r.text
    return ida, idb


def move(c, lat, lng):
    with c.websocket_connect("/ws") as ws:
        ws.send_json({"t": "state", "location": {"lat": lat, "lng": lng, "acc": 12}})
        ws.send_json({"t": "ping"})
        for _ in range(10):  # the state is stored before the pong comes back
            if ws.receive_json().get("t") == "pong":
                break


def seen(c):
    return {p["id"]: p for p in c.get("/api/map/people").json()}


def test_friends_switch_shows_you_to_friends_only():
    a, b, stranger = user("mapa"), user("mapb"), user("mapx")
    ida, _ = befriend(a, b)
    move(a, 3.139, 101.687)
    assert ida not in seen(b)  # nothing shared yet, and nothing stored
    a.patch("/api/me", json={"sharing": {"friends_location": True}}, headers=H)
    move(a, 3.139, 101.687)
    got = seen(b)[ida]
    assert got["live"] and round(got["location"]["lat"], 3) == 3.139
    assert ida not in seen(stranger)
    # pausing everything hides you
    a.patch("/api/me", json={"sharing": {"paused_until": time.time() + 600}}, headers=H)
    assert ida not in seen(b)


def test_one_time_pin_and_live_share():
    a, b, c = user("mapsa"), user("mapsb"), user("mapsc")
    ida, idb = befriend(a, b)
    befriend(a, c)
    # a pin sent once to b only: b sees the point, c doesn't
    r = a.post("/api/map/shares", json={"mode": "once", "to": [idb], "lat": 1.3, "lng": 103.8}, headers=H)
    assert r.status_code == 200, r.text
    pin = seen(b)[ida]
    assert not pin["live"] and pin["location"]["lat"] == 1.3 and pin["until"]
    assert ida not in seen(c)
    # live with all friends: your position is kept while it's on, and both see it
    assert (
        a.post("/api/map/shares", json={"mode": "live", "to": "friends", "minutes": 7}, headers=H).status_code
        == 400
    )
    a.post("/api/map/shares", json={"mode": "live", "to": "friends", "minutes": 15}, headers=H)
    move(a, 1.31, 103.81)
    assert seen(b)[ida]["live"] and seen(c)[ida]["location"]["lat"] == 1.31
    assert {s["mode"] for s in a.get("/api/map/shares").json()} == {"once", "live"}
    # only friends (or your partner) can be picked
    stranger = me(user("mapsx"))
    assert (
        a.post(
            "/api/map/shares", json={"mode": "once", "to": [stranger], "lat": 1, "lng": 1}, headers=H
        ).status_code
        == 400
    )
    # stopping ends it for everyone
    a.delete("/api/map/shares", headers=H)
    assert ida not in seen(b) and ida not in seen(c)


def test_live_share_ends_by_itself(monkeypatch):
    a, b = user("mapea"), user("mapeb")
    ida, _ = befriend(a, b)
    a.post("/api/map/shares", json={"mode": "live", "to": "friends", "minutes": 15}, headers=H)
    move(a, 2.0, 102.0)
    assert ida in seen(b)
    later = mapshare.utcnow() + mapshare.timedelta(minutes=16)
    monkeypatch.setattr(mapshare, "utcnow", lambda: later)
    assert ida not in seen(b)


def test_always_with_friends_is_the_friends_switch_and_stop_turns_it_off():
    a, b = user("mapaa"), user("mapab")
    ida, idb = befriend(a, b)
    r = a.post("/api/map/shares", json={"mode": "live", "to": "friends", "minutes": 0}, headers=H).json()
    assert r["always"] and a.get("/api/me").json()["sharing"]["friends_location"] is True
    move(a, 4.0, 100.0)
    assert seen(b)[ida]["until"] is None  # all the time, like a partner
    assert a.get("/api/map/shares").json()[0]["always"]
    # always with one chosen person
    a.post("/api/map/shares", json={"mode": "live", "to": [idb], "minutes": 0}, headers=H)
    assert any(x["always"] and x["viewer"] == idb for x in a.get("/api/map/shares").json())
    a.delete("/api/map/shares", headers=H)
    assert a.get("/api/me").json()["sharing"]["friends_location"] is False
    assert ida not in seen(b)


def test_friend_pins_carry_their_photo_and_status():
    """A friend's pin shows their own status (emoji and words) and their profile photo address;
    no status, no bubble. Moving twice keeps working (the old-history clean-up runs each time)."""
    a, b = user("mappa"), user("mappb")
    ida, _ = befriend(a, b)
    a.patch("/api/me", json={"sharing": {"friends_location": True}}, headers=H)
    move(a, 3.14, 101.69)
    assert seen(b)[ida]["status"] is None and "avatar" in seen(b)[ida]
    with a.websocket_connect("/ws") as ws:
        ws.send_json({"t": "state", "status": {"emoji": "☕", "text": "Coffee break" + "!" * 100}})
        ws.send_json({"t": "ping"})
        for _ in range(10):
            if ws.receive_json().get("t") == "pong":
                break
    st = seen(b)[ida]["status"]
    assert st["emoji"] == "☕" and st["text"].startswith("Coffee break") and len(st["text"]) <= 60
    # a second and third move (the REST path the Android service uses, too)
    assert (
        a.post(
            "/api/live/state", json={"location": {"lat": 3.15, "lng": 101.70, "acc": 9}}, headers=H
        ).status_code
        == 200
    )
    assert (
        a.post(
            "/api/live/state", json={"location": {"lat": 3.16, "lng": 101.71, "acc": 9}}, headers=H
        ).status_code
        == 200
    )
    assert round(seen(b)[ida]["location"]["lat"], 2) == 3.16
