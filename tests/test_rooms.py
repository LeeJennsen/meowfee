"""Watch Together rooms: who can see and join them, and messages passed between members."""

from .conftest import H, user


def person(name):
    c = user(name)
    me = c.get("/api/social/me").json()["me"]
    return c, me["id"]


def befriend(a, b):
    (ca, ida), (cb, idb) = a, b
    assert ca.post(f"/api/social/friends/{idb}/request", headers=H).json()["friend"] == "sent"
    assert cb.post(f"/api/social/friends/{ida}/accept", headers=H).json()["friend"] == "friends"


def test_room_visibility_and_codes(client):
    owner, friend, stranger = person("roA"), person("roB"), person("roC")
    befriend(owner, friend)
    oc, fc, sc = owner[0], friend[0], stranger[0]
    pub = oc.post("/api/rooms", json={"name": "Movie night", "visibility": "public"}, headers=H).json()
    priv = oc.post("/api/rooms", json={"name": "Secret", "visibility": "private"}, headers=H).json()
    inv = oc.post("/api/rooms", json={"name": "Hidden", "visibility": "invisible"}, headers=H).json()
    assert pub["code"] and pub["mine"] and pub["joined"]
    assert oc.post("/api/rooms", json={"name": "x", "visibility": "everyone"}, headers=H).status_code == 422

    # a friend sees public and private rooms (not invisible), without their codes
    seen = {r["name"]: r for r in fc.get("/api/rooms").json()["friends"]}
    assert set(seen) == {"Movie night", "Secret"} and seen["Movie night"]["code"] is None
    # a stranger sees none
    assert sc.get("/api/rooms").json() == {"mine": [], "friends": []}

    # public: a friend walks in; private: needs the code; invisible: code only
    assert fc.post("/api/rooms/join", json={"room": pub["id"]}, headers=H).json()["joined"] is True
    assert fc.post("/api/rooms/join", json={"room": priv["id"]}, headers=H).status_code == 403
    assert fc.post("/api/rooms/join", json={"room": inv["id"]}, headers=H).status_code == 404
    assert fc.post("/api/rooms/join", json={"code": priv["code"].lower()}, headers=H).json()["joined"] is True
    assert sc.post("/api/rooms/join", json={"room": pub["id"]}, headers=H).status_code == 404
    assert sc.post("/api/rooms/join", json={"code": inv["code"]}, headers=H).json()["name"] == "Hidden"
    assert sc.post("/api/rooms/join", json={"code": "ZZZZZZ"}, headers=H).status_code == 404

    # members see the room; only the owner changes it
    d = fc.get(f"/api/rooms/{pub['id']}").json()
    assert {p["id"] for p in d["people"]} == {owner[1], friend[1]}
    assert sc.get(f"/api/rooms/{pub['id']}").status_code == 403
    assert fc.patch(f"/api/rooms/{pub['id']}", json={"name": "Mine now"}, headers=H).status_code == 403
    old = priv["code"]
    assert oc.patch(f"/api/rooms/{priv['id']}", json={"new_code": True}, headers=H).json()["code"] != old

    # kick and leave
    assert oc.post(f"/api/rooms/{inv['id']}/kick/{stranger[1]}", headers=H).status_code == 200
    assert sc.get(f"/api/rooms/{inv['id']}").status_code == 403
    assert fc.post(f"/api/rooms/{priv['id']}/leave", headers=H).status_code == 200
    assert oc.post(f"/api/rooms/{pub['id']}/leave", headers=H).status_code == 400  # owner deletes instead
    assert oc.delete(f"/api/rooms/{pub['id']}", headers=H).status_code == 200
    assert fc.get(f"/api/rooms/{pub['id']}").status_code == 404


def test_room_messages_reach_members_only(client):
    owner, friend, stranger = person("rmA"), person("rmB"), person("rmC")
    befriend(owner, friend)
    oc, fc, sc = owner[0], friend[0], stranger[0]
    room = oc.post("/api/rooms", json={"name": "Jam", "visibility": "public"}, headers=H).json()
    fc.post("/api/rooms/join", json={"room": room["id"]}, headers=H)
    with (
        fc.websocket_connect("/ws") as fws,
        sc.websocket_connect("/ws") as sws,
        oc.websocket_connect("/ws") as ows,
    ):
        # a stranger's message to the room goes nowhere
        sws.send_json({"t": "room", "room": room["id"], "type": "chat", "text": "let me in"})
        ows.send_json(
            {
                "t": "room",
                "room": room["id"],
                "type": "load",
                "src": {"url": "https://youtu.be/dQw4w9WgXcQ", "title": "Song"},
            }
        )
        ows.send_json({"t": "room", "room": room["id"], "type": "chat", "text": "hi " * 400})
        got = []
        while len(got) < 2:
            m = fws.receive_json()
            if m.get("t") == "room":
                got.append(m)
        assert got[0]["type"] == "load" and got[0]["from"] == owner[1]
        assert got[1]["type"] == "chat" and len(got[1]["text"]) == 500
        # signalling only reaches the one it's for
        ows.send_json({"t": "room", "room": room["id"], "type": "sig", "to": friend[1], "sdp": "x"})
        while True:
            m = fws.receive_json()
            if m.get("t") == "room":
                assert m["type"] == "sig" and m["sdp"] == "x"
                break
    st = fc.get(f"/api/rooms/{room['id']}").json()["state"]
    assert st["src"]["title"] == "Song" and [c["text"][:3] for c in st["chat"]] == ["hi "]
