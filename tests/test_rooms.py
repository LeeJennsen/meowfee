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


def test_partner_rooms_are_only_for_the_partner(client, pair):
    a, b = pair
    friend = person("roF")
    befriend((a, a.get("/api/social/me").json()["me"]["id"]), friend)
    r = a.post("/api/rooms/partner", headers=H).json()
    assert r["visibility"] == "partner" and r["joined"]
    # asking again (from either side) gives the same room
    assert b.post("/api/rooms/partner", headers=H).json()["id"] == r["id"]
    assert a.post("/api/rooms/partner", headers=H).json()["id"] == r["id"]
    # a friend never sees it, can't join it by id or by code
    assert friend[0].get("/api/rooms").json() == {"mine": [], "friends": []}
    assert friend[0].post("/api/rooms/join", json={"room": r["id"]}, headers=H).status_code == 404
    assert friend[0].post("/api/rooms/join", json={"code": r["code"]}, headers=H).status_code == 404
    # nor can someone without a partner make one
    assert (
        friend[0].post("/api/rooms", json={"name": "x", "visibility": "partner"}, headers=H).status_code
        == 400
    )
    assert friend[0].post("/api/rooms/partner", headers=H).status_code in (400, 409)


def test_partner_sees_a_partner_room_in_the_list(client, pair):
    a, b = pair
    room = a.post("/api/rooms", json={"name": "Us", "visibility": "partner"}, headers=H).json()
    assert [x["id"] for x in b.get("/api/rooms").json()["friends"]] == [room["id"]]
    assert b.post("/api/rooms/join", json={"room": room["id"]}, headers=H).json()["joined"] is True


def test_empty_rooms_close_by_themselves(client):
    from datetime import timedelta

    from sqlalchemy import select

    from meowfee.core.time import utcnow
    from meowfee.db import WatchRoom, WatchRoomMember

    owner = person("roE")[0]
    old = owner.post("/api/rooms", json={"name": "Old"}, headers=H).json()
    live = owner.post("/api/rooms", json={"name": "Live"}, headers=H).json()
    fresh = owner.post("/api/rooms", json={"name": "Fresh"}, headers=H).json()

    owner_id = owner.get("/api/social/me").json()["me"]["id"]
    st = client.app.state

    async def age():
        async with st.db.session() as db:
            long_ago = utcnow() - timedelta(minutes=30)
            for r in await db.scalars(select(WatchRoom).where(WatchRoom.id.in_([old["id"], live["id"]]))):
                r.created_at = r.active_at = long_ago
            m = await db.get(WatchRoomMember, (live["id"], owner_id))
            m.seen_at = utcnow()
            m2 = await db.get(WatchRoomMember, (old["id"], owner_id))
            m2.seen_at = long_ago
            await db.commit()

    client.portal.call(age)
    names = {r["name"] for r in owner.get("/api/rooms").json()["mine"]}
    assert names == {"Live", "Fresh"}
    assert owner.get(f"/api/rooms/{old['id']}").status_code == 404
    assert fresh["id"]


def _uid(c):
    return c.get("/api/social/me").json()["me"]["id"]


def _repair(a, b):
    """b leaves a; a links with someone new (c), who is returned."""
    assert b.post("/api/couple/leave", headers=H).status_code == 200
    code = a.post("/api/couple/code", headers=H).json()["couple"]["invite_code"]
    c = user("newmate")
    c.post("/api/couple", headers=H)
    assert c.post("/api/couple/join", json={"code": code}, headers=H).status_code == 200
    return c


def test_partner_room_is_not_shared_with_an_ex(client, pair):
    a, b = pair
    old = a.post("/api/rooms/partner", headers=H).json()
    assert b.post("/api/rooms/partner", headers=H).json()["id"] == old["id"]
    c = _repair(a, b)
    # splitting up closes the old room: the ex can't see or open it any more
    assert b.get(f"/api/rooms/{old['id']}").status_code == 404
    assert b.get("/api/rooms").json() == {"mine": [], "friends": []}
    new = a.post("/api/rooms/partner", headers=H).json()
    assert new["code"] != old["code"]  # a fresh room (its id may be reused once the old one is gone)
    assert c.post("/api/rooms/partner", headers=H).json()["id"] == new["id"]
    assert b.post("/api/rooms/join", json={"code": new["code"]}, headers=H).status_code == 404
    people = {p["id"] for p in a.get(f"/api/rooms/{new['id']}").json()["people"]}
    assert people == {_uid(a), _uid(c)}


def test_partner_room_with_a_stranger_in_it_is_never_reused(client, pair):
    from meowfee.db import WatchRoomMember

    a, b = pair
    ex = person("roX")
    room = a.post("/api/rooms/partner", headers=H).json()

    async def sneak_in():  # e.g. an ex left on the member list from before a re-pair
        async with client.app.state.db.session() as db:
            db.add(WatchRoomMember(room_id=room["id"], user_id=ex[1]))
            await db.commit()

    client.portal.call(sneak_in)
    # the stale member gets nothing from the room
    assert ex[0].get(f"/api/rooms/{room['id']}").status_code == 404
    assert ex[0].get("/api/rooms").json() == {"mine": [], "friends": []}
    # and the couple get a fresh room rather than one someone else is in
    fresh = b.post("/api/rooms/partner", headers=H).json()
    assert fresh["id"] != room["id"]
    assert a.post("/api/rooms/partner", headers=H).json()["id"] == fresh["id"]


def test_opening_our_room_tells_the_partner(client, pair):
    a, b = pair
    with b.websocket_connect("/ws") as bws:
        room = a.post("/api/rooms/partner", headers=H).json()
        while True:
            m = bws.receive_json()
            if m.get("t") == "room":
                assert m["type"] == "invite" and m["room"] == room["id"] and m["partner"] is True
                break


def test_watching_with_a_friend_reuses_your_room(client):
    me, friend, other = person("rwA"), person("rwB"), person("rwC")
    befriend(me, friend)
    befriend(me, other)
    first = me[0].post(f"/api/rooms/friend/{friend[1]}", headers=H).json()
    for _ in range(12):  # many quick taps never run into the room limit
        r = me[0].post(f"/api/rooms/friend/{friend[1]}", headers=H)
        assert r.status_code == 200 and r.json()["id"] == first["id"]
    # the friend tapping from their side lands in the same room
    assert friend[0].post(f"/api/rooms/friend/{me[1]}", headers=H).json()["id"] == first["id"]
    assert len(me[0].get("/api/rooms").json()["mine"]) == 1
    # someone else gets a room of their own
    assert me[0].post(f"/api/rooms/friend/{other[1]}", headers=H).json()["id"] != first["id"]
    # once a third person is in it, it's no longer "the two of you"
    other[0].post("/api/rooms/join", json={"code": first["code"]}, headers=H)
    assert me[0].post(f"/api/rooms/friend/{friend[1]}", headers=H).json()["id"] != first["id"]


def test_leaving_a_room(client):
    owner, friend, third = person("rlA"), person("rlB"), person("rlC")
    befriend(owner, friend)
    befriend(owner, third)
    oc, fc, tc = owner[0], friend[0], third[0]
    room = oc.post("/api/rooms", json={"name": "Hangout", "visibility": "public"}, headers=H).json()
    fc.post("/api/rooms/join", json={"room": room["id"]}, headers=H)
    tc.post("/api/rooms/join", json={"room": room["id"]}, headers=H)

    # a member leaves: off the member list, the room carries on
    r = tc.post(f"/api/rooms/{room['id']}/leave", headers=H)
    assert r.status_code == 200 and r.json()["closed"] is False
    assert tc.get(f"/api/rooms/{room['id']}").status_code == 403
    assert {p["id"] for p in oc.get(f"/api/rooms/{room['id']}").json()["people"]} == {owner[1], friend[1]}
    # leaving twice: you're not in it
    assert tc.post(f"/api/rooms/{room['id']}/leave", headers=H).status_code == 404

    # the owner leaves: the room is handed to the one still in it
    with fc.websocket_connect("/ws") as fws:
        r = oc.post(f"/api/rooms/{room['id']}/leave", headers=H).json()
        assert r == {"ok": True, "closed": False, "owner": friend[1]}
        while True:
            m = fws.receive_json()
            if m.get("t") == "room":
                assert m["type"] == "members" and m["owner"] == friend[1]
                break
    d = fc.get(f"/api/rooms/{room['id']}").json()
    assert d["mine"] is True and d["owner"] == friend[1] and [p["id"] for p in d["people"]] == [friend[1]]
    assert oc.get(f"/api/rooms/{room['id']}").status_code == 403
    assert (
        fc.patch(f"/api/rooms/{room['id']}", json={"name": "Mine now"}, headers=H).json()["name"]
        == "Mine now"
    )

    # the last one out closes the room
    assert fc.post(f"/api/rooms/{room['id']}/leave", headers=H).json()["closed"] is True
    assert fc.get(f"/api/rooms/{room['id']}").status_code == 404
    assert fc.get("/api/rooms").json()["mine"] == []


def test_owner_leaving_hands_the_room_to_someone_here(client):
    from meowfee.core.time import utcnow
    from meowfee.db import WatchRoomMember

    owner, early, late = person("rhA"), person("rhB"), person("rhC")
    room = owner[0].post("/api/rooms", json={"name": "Den", "visibility": "invisible"}, headers=H).json()
    early[0].post("/api/rooms/join", json={"code": room["code"]}, headers=H)
    late[0].post("/api/rooms/join", json={"code": room["code"]}, headers=H)

    async def late_is_here():
        async with client.app.state.db.session() as db:
            (await db.get(WatchRoomMember, (room["id"], late[1]))).seen_at = utcnow()
            await db.commit()

    client.portal.call(late_is_here)
    assert owner[0].post(f"/api/rooms/{room['id']}/leave", headers=H).json()["owner"] == late[1]


def test_leaving_the_partner_room_just_steps_out(client, pair):
    a, b = pair
    room = a.post("/api/rooms/partner", headers=H).json()
    b.post("/api/rooms/partner", headers=H)
    for c in (a, b):
        r = c.post(f"/api/rooms/{room['id']}/leave", headers=H).json()
        assert r["closed"] is False and r["owner"] == room["owner"]
    # still your room together: either of you opens it again
    assert a.get(f"/api/rooms/{room['id']}").status_code == 200
    assert b.post("/api/rooms/partner", headers=H).json()["id"] == room["id"]
    people = a.get(f"/api/rooms/{room['id']}").json()["people"]
    assert len(people) == 2


# ── search inside a room (the network is mocked) ─────────────────────────────
def _fake_net(monkeypatch, routes):
    from meowfee.services import mediasearch

    seen = []

    def fake(url, *, allow, headers=None, data=None):
        assert url.startswith(allow)
        seen.append(url)
        for prefix, answer in routes.items():
            if url.startswith(prefix):
                if isinstance(answer, Exception):
                    raise answer
                return answer
        raise OSError("no route")

    monkeypatch.setattr(mediasearch, "_fetch", fake)
    mediasearch._cache.clear()
    mediasearch._down.clear()
    mediasearch._tokens.clear()
    return seen


def test_room_search_youtube_without_a_key(client, monkeypatch):
    st = client.app.state.settings
    monkeypatch.setattr(st, "youtube_api_key", None)
    monkeypatch.setattr(
        st, "youtube_search_instances", "https://down.example,https://inv.example,piped:https://piped.example"
    )
    seen = _fake_net(
        monkeypatch,
        {
            "https://down.example/": OSError("down"),
            "https://inv.example/api/v1/search": [
                {
                    "type": "video",
                    "videoId": "dQw4w9WgXcQ",
                    "title": "Song",
                    "author": "Rick",
                    "lengthSeconds": 213,
                },
                {"type": "channel", "author": "Not a video"},
                {"type": "video", "videoId": "bad id", "title": "Broken"},
            ],
        },
    )
    me = person("rsA")[0]
    room = me.post("/api/rooms", json={"name": "Search"}, headers=H).json()
    assert me.get(f"/api/rooms/{room['id']}").json()["search"] == ["youtube"]  # no Spotify/SoundCloud keys
    r = me.get("/api/rooms/search", params={"q": "never gonna", "source": "youtube"})
    assert r.status_code == 200
    items = r.json()["items"]
    assert items == [
        {
            "source": "youtube",
            "id": "dQw4w9WgXcQ",
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "title": "Song",
            "by": "Rick",
            "duration": 213,
            "thumb": "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg",
        }
    ]
    assert seen[0].startswith("https://down.example/") and "q=never+gonna" in seen[1]
    # the broken instance is skipped for a while; a second search is served from the cache
    me.get("/api/rooms/search", params={"q": "Never  Gonna", "source": "youtube"})
    assert len(seen) == 2
    # sources without keys aren't offered; bad input is refused
    assert me.get("/api/rooms/search", params={"q": "x y", "source": "spotify"}).status_code == 404
    assert me.get("/api/rooms/search", params={"q": "a", "source": "youtube"}).status_code == 400
    assert me.get("/api/rooms/search", params={"q": "abc", "source": "napster"}).status_code == 400


def test_room_search_piped_and_all_down(client, monkeypatch):
    st = client.app.state.settings
    monkeypatch.setattr(st, "youtube_api_key", None)
    monkeypatch.setattr(st, "youtube_search_instances", "piped:https://piped.example")
    _fake_net(
        monkeypatch,
        {
            "https://piped.example/search": {
                "items": [
                    {
                        "type": "stream",
                        "url": "/watch?v=abcdefghijk",
                        "title": "Live",
                        "uploaderName": "Ch",
                        "duration": -1,
                    }
                ]
            }
        },
    )
    me = person("rsP")[0]
    got = me.get("/api/rooms/search", params={"q": "lofi", "source": "youtube"}).json()["items"]
    assert got[0]["url"].endswith("v=abcdefghijk") and got[0]["duration"] is None and got[0]["by"] == "Ch"
    _fake_net(monkeypatch, {})
    assert me.get("/api/rooms/search", params={"q": "other", "source": "youtube"}).status_code == 404


def test_room_search_spotify_and_soundcloud_with_keys(client, monkeypatch):
    st = client.app.state.settings
    for k in (
        "spotify_client_id",
        "spotify_client_secret",
        "soundcloud_client_id",
        "soundcloud_client_secret",
    ):
        monkeypatch.setattr(st, k, "x")
    seen = _fake_net(
        monkeypatch,
        {
            "https://accounts.spotify.com/api/token": {"access_token": "sp", "expires_in": 3600},
            "https://api.spotify.com/v1/search": {
                "tracks": {
                    "items": [
                        {
                            "id": "4uLU6hMCjMI75M1A2tKUQC",
                            "name": "Track",
                            "artists": [{"name": "A"}, {"name": "B"}],
                            "duration_ms": 200500,
                            "album": {
                                "images": [{"url": "https://i.scdn.co/big"}, {"url": "https://i.scdn.co/mid"}]
                            },
                        }
                    ]
                }
            },
            "https://secure.soundcloud.com/oauth/token": {"access_token": "sc", "expires_in": 3600},
            "https://api.soundcloud.com/tracks": {
                "collection": [
                    {
                        "id": 1,
                        "title": "Mix",
                        "permalink_url": "https://soundcloud.com/dj/mix",
                        "duration": 61000,
                        "user": {"username": "dj"},
                        "artwork_url": "https://evil.example/x.jpg",
                    },
                    {"id": 2, "title": "Elsewhere", "permalink_url": "https://evil.example/a/b"},
                    {
                        "id": 3,
                        "title": "Private",
                        "permalink_url": "https://soundcloud.com/a/b",
                        "embeddable_by": "none",
                    },
                ]
            },
        },
    )
    me = person("rsS")[0]
    room = me.post("/api/rooms", json={"name": "Keys"}, headers=H).json()
    assert set(me.get(f"/api/rooms/{room['id']}").json()["search"]) >= {"spotify", "soundcloud"}
    sp = me.get("/api/rooms/search", params={"q": "track", "source": "spotify"}).json()["items"]
    assert sp == [
        {
            "source": "spotify",
            "id": "4uLU6hMCjMI75M1A2tKUQC",
            "url": "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC",
            "title": "Track",
            "by": "A, B",
            "duration": 200,
            "thumb": "https://i.scdn.co/big",
        }
    ]
    sc = me.get("/api/rooms/search", params={"q": "mix", "source": "soundcloud"}).json()["items"]
    assert [x["url"] for x in sc] == ["https://soundcloud.com/dj/mix"]
    assert sc[0]["thumb"] is None and sc[0]["duration"] == 61 and sc[0]["by"] == "dj"
    # the token is asked for once and reused
    me.get("/api/rooms/search", params={"q": "another", "source": "spotify"})
    assert sum(u.startswith("https://accounts.spotify.com/") for u in seen) == 1
