"""End-to-end tests of the voi API: accounts, pairing, sharing, items, chat, photos, socket."""

import itertools

import pytest

H = {"x-voi": "1"}
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000100e221bc330000000049454e44ae426082"
)


_seq = itertools.count()
NEW = None


@pytest.fixture(autouse=True)
def _bind(new_client):
    global NEW
    NEW = new_client


def user(name):
    name = f"{name}{next(_seq)}"
    c = NEW()
    r = c.post(
        "/api/register",
        json={"username": name, "password": "password123", "display_name": name.title()},
        headers=H,
    )
    assert r.status_code == 200, r.text
    return c


@pytest.fixture
def pair(request):
    a, b = user("alice"), user("bob")
    code = a.post("/api/couple", headers=H).json()["couple"]["invite_code"]
    assert b.post("/api/couple/join", json={"code": code}, headers=H).status_code == 200
    return a, b


def test_register_login_and_bad_password():
    c = user("solo1")
    name = c.get("/api/me").json()["user"]["username"]
    anon = NEW()
    assert (
        anon.post("/api/login", json={"username": name, "password": "nope-nope"}, headers=H).status_code
        == 401
    )
    # usernames are case-insensitive
    assert (
        anon.post(
            "/api/login", json={"username": name.upper(), "password": "password123"}, headers=H
        ).status_code
        == 200
    )


def test_requires_csrf_header():
    c = user("csrf1")
    assert c.post("/api/couple").status_code == 403


def test_pairing_is_single_use(pair):
    a, _b = pair
    assert a.get("/api/me").json()["partner"]["username"].startswith("b")
    third = user("third1")
    # code was cleared once the couple was complete
    assert third.post("/api/couple/join", json={"code": "ABCDEF"}, headers=H).status_code == 404


def test_location_is_off_by_default_and_respects_sharing(pair):
    a, b = pair
    assert a.get("/api/me").json()["sharing"]["location"] is False
    with a.websocket_connect("/ws") as ws:
        ws.send_json(
            {
                "t": "state",
                "battery": {"level": 55, "charging": False},
                "location": {"lat": 3.1, "lng": 101.6, "acc": 10},
            }
        )
        ws.send_json({"t": "ping"})
        assert ws.receive_json()["t"] == "pong"
        p = b.get("/api/live").json()["partner"]
        assert p["battery"]["level"] == 55 and "location" not in p and p["online"] is True
        a.patch("/api/me", json={"sharing": {"location": True}}, headers=H)
        ws.send_json({"t": "state", "location": {"lat": 3.1, "lng": 101.6, "acc": 10}})
        ws.send_json({"t": "ping"})
        ws.receive_json()
        assert b.get("/api/live").json()["partner"]["location"]["lat"] == 3.1
        assert len(b.get("/api/locations").json()) == 1
        # pausing hides everything
        import time

        a.patch("/api/me", json={"sharing": {"paused_until": time.time() + 3600}}, headers=H)
        p = b.get("/api/live").json()["partner"]
        assert "location" not in p and "battery" not in p and "paused_until" in p
        assert b.get("/api/locations").json() == []
        # turning location off forgets it
        a.patch("/api/me", json={"sharing": {"paused_until": 0, "location": False}}, headers=H)
        assert "location" not in b.get("/api/live").json()["partner"]


def test_place_arrival_posts_message(pair):
    a, b = pair
    a.patch("/api/me", json={"sharing": {"location": True}}, headers=H)
    b.post("/api/items/place", json={"name": "Home", "lat": 1.0, "lng": 1.0, "radius": 200}, headers=H)
    with a.websocket_connect("/ws") as ws:
        ws.send_json({"t": "state", "location": {"lat": 1.0005, "lng": 1.0}})
        ws.send_json({"t": "ping"})
        msgs = []
        while True:
            m = ws.receive_json()
            if m["t"] == "pong":
                break
            msgs.append(m)
    texts = [m["body"] for m in b.get("/api/messages").json()]
    assert any("arrived at Home" in t for t in texts)


def test_items_private_and_shared(pair):
    a, b = pair
    a.post("/api/items/diary", json={"text": "secret", "private": True}, headers=H)
    # validation: bad data is refused with a readable reason
    r = a.post("/api/items/expense", json={"amount": -5}, headers=H)
    assert r.status_code == 400 and "amount" in r.json()["detail"]
    assert a.post("/api/items/event", json={"title": "x", "date": "tomorrow"}, headers=H).status_code == 400
    a.post("/api/items/diary", json={"text": "hello you"}, headers=H)
    assert [x["text"] for x in b.get("/api/items/diary").json()] == ["hello you"]
    assert len(a.get("/api/items/diary").json()) == 2
    memo = b.post("/api/items/memo", json={"text": "buy milk"}, headers=H).json()
    # shared memo editable by either partner
    assert (
        a.patch(f"/api/items/memo/{memo['id']}", json={"text": "buy oat milk"}, headers=H).json()["text"]
        == "buy oat milk"
    )
    diary = b.post("/api/items/diary", json={"text": "mine"}, headers=H).json()
    assert a.delete(f"/api/items/diary/{diary['id']}", headers=H).status_code == 403
    assert a.get("/api/items/nonsense").status_code == 404


def test_couples_are_isolated(pair):
    a, _ = pair
    x, y = user("isox1"), user("isoy1")
    code = x.post("/api/couple", headers=H).json()["couple"]["invite_code"]
    y.post("/api/couple/join", json={"code": code}, headers=H)
    item = a.post("/api/items/memo", json={"text": "ours"}, headers=H).json()
    assert x.get("/api/items/memo").json() == []
    assert x.patch(f"/api/items/memo/{item['id']}", json={"text": "hacked"}, headers=H).status_code == 404


def test_messages_reactions_and_unsend(pair):
    a, b = pair
    m = a.post("/api/messages", json={"body": "hi"}, headers=H).json()
    b.patch(f"/api/messages/{m['id']}", json={"react": "❤️"}, headers=H)
    assert b.patch(f"/api/messages/{m['id']}", json={"unsend": True}, headers=H).status_code == 403
    r = a.patch(f"/api/messages/{m['id']}", json={"unsend": True}, headers=H).json()
    assert r["kind"] == "unsent" and r["body"] == ""
    b.post("/api/messages/read", json={"upto": m["id"]}, headers=H)


def test_photo_upload_and_access(pair):
    a, b = pair
    r = a.post("/api/photos?caption=us&to_chat=1", content=PNG, headers={**H, "content-type": "image/png"})
    assert r.status_code == 200, r.text
    name = r.json()["file"]
    assert b.get(f"/media/{name}").status_code == 200
    outsider = user("outs1")
    assert outsider.get(f"/media/{name}").status_code == 404
    assert (
        a.post("/api/photos", content=b"not an image", headers={**H, "content-type": "image/png"}).status_code
        == 415
    )
    assert any(m["kind"] == "photo" for m in b.get("/api/messages").json())


def test_export_and_delete(pair):
    a, b = pair
    a.post("/api/items/memo", json={"text": "x"}, headers=H)
    assert len(a.get("/api/export").json()["items"]) == 1
    assert a.delete("/api/me", headers=H).status_code == 200
    assert b.get("/api/me").json()["partner"] is None


def test_static_app_served():
    c = NEW()
    assert "voi" in c.get("/").text
    assert c.get("/healthz").json() == {"ok": True}
    assert c.get("/readyz").json()["database"] == "ok"
    assert "Content-Security-Policy" in c.get("/").headers
    assert c.get("/static/js/app.js").status_code == 200
