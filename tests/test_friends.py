"""Friends without the community: add someone by their exact username, chat with them.
The community itself (posts, stories, follows, explore) is switched off by default."""

from .conftest import H, user
from .test_server import PNG


def me(c):
    return c.get("/api/social/me").json()


def test_community_is_off_but_friends_work(client):
    assert client.app.state.settings.community is False
    a, b = user("frA"), user("frB")
    assert me(a)["joined"] is False and me(a)["community"] is False
    # community parts refuse, even for someone who tries to join
    assert a.get("/api/social/feed").status_code in (404, 409)
    assert a.post("/api/social/join", json={"accept": True}, headers=H).status_code == 404
    assert a.post("/api/social/posts", json={"text": "hi"}, headers=H).status_code == 404
    assert (
        a.post(
            "/api/social/upload?kind=post", content=PNG, headers={**H, "content-type": "image/png"}
        ).status_code
        == 400
    )

    bu = b.get("/api/me").json()["user"]["username"]
    # names don't find anyone; the exact username does
    assert a.get("/api/social/search", params={"q": bu[:-1]}).json() == []
    found = a.get("/api/social/search", params={"q": bu}).json()
    assert [p["username"] for p in found] == [bu]
    bid = found[0]["id"]
    assert a.post(f"/api/social/friends/{bid}/request", headers=H).json()["friend"] == "sent"
    aid = me(a)["me"]["id"]
    # the request waits on b's Friends badge (not on a's, who sent it)
    assert b.get("/api/social/summary").json()["unread"]["friends"] == 1
    assert a.get("/api/social/summary").json()["unread"]["friends"] == 0
    assert b.post(f"/api/social/friends/{aid}/accept", headers=H).json()["friend"] == "friends"
    assert [f["username"] for f in a.get("/api/social/friends").json()["friends"]] == [bu]
    assert b.get("/api/social/summary").json()["unread"]["friends"] == 0

    # a friends-only profile isn't joining the community
    assert me(a)["joined"] is False and me(a)["me"]["searchable"] is False

    chat = a.post(f"/api/social/chats/dm/{bid}", headers=H).json()
    cid = chat["id"]
    r = a.post(f"/api/social/chats/{cid}/messages", json={"body": "hey friend"}, headers=H)
    assert r.status_code == 200, r.text
    got = b.get(f"/api/social/chats/{cid}").json()
    assert "hey friend" in str(got)


def test_friends_profile_starts_with_your_picture(client):
    c = user("frPic")
    c.post("/api/couple", headers=H)  # a space of your own, where profile pictures live
    r = c.post("/api/me/picture/avatar", content=PNG, headers={**H, "content-type": "image/png"})
    assert r.status_code == 200, r.text
    m = me(c)
    assert m["me"]["avatar"] and m["me"]["avatar"].startswith("/social/media/")
    assert c.get(m["me"]["avatar"]).status_code == 200
    # a new main picture is followed
    old = m["me"]["avatar"]
    c.post("/api/me/picture/avatar", content=PNG, headers={**H, "content-type": "image/png"})
    assert me(c)["me"]["avatar"] not in (None, old)
    c.delete("/api/me/picture/avatar", headers=H)
    assert me(c)["me"]["avatar"] is None


def test_friends_see_your_about_me(client):
    a, b = user("frBioA"), user("frBioB")
    a.patch("/api/me", json={"profile": {"bio": "coffee & cats"}}, headers=H)
    bu = b.get("/api/me").json()["user"]["username"]
    au = a.get("/api/me").json()["user"]["username"]
    b.get("/api/social/search", params={"q": au})  # makes a's friends profile
    assert b.get(f"/api/social/people/{au}").json()["person"]["bio"] == "coffee & cats"
    a.patch("/api/me", json={"profile": {"bio": "new line"}}, headers=H)
    assert b.get(f"/api/social/people/{au}").json()["person"]["bio"] == "new line"
    assert bu


def test_version_and_client_errors(client):
    c = user("frVer")
    v = c.get("/api/version").json()["build"]
    assert len(v) == 12
    r = c.post(
        "/api/client-errors", json={"message": "x is not a function", "where": "#/settings/look"}, headers=H
    )
    assert r.status_code == 200 and r.json()["build"] == v
    assert c.post("/api/client-errors", json={"message": "no header"}).status_code == 403


def test_saving_your_settings_doesnt_ping_your_partner(client, pair, monkeypatch):
    from meowfee.services import accounts

    sent = []

    async def spy(ctx, user, payload):
        sent.append(payload)

    monkeypatch.setattr(accounts, "notify_partner", spy)
    a, _ = pair
    a.patch("/api/me", json={"profile": {"prefs": {"meowfee.theme": "{}"}}}, headers=H)
    assert sent == []
    a.patch("/api/me", json={"profile": {"pronouns": "they/them"}}, headers=H)
    assert sent == [{"t": "profile"}]


def _befriend(a, b):
    bu = b.get("/api/me").json()["user"]["username"]
    bid = a.get("/api/social/search", params={"q": bu}).json()[0]["id"]
    a.post(f"/api/social/friends/{bid}/request", headers=H)
    aid = me(a)["me"]["id"]
    b.post(f"/api/social/friends/{aid}/accept", headers=H)
    return aid, bid, a.post(f"/api/social/chats/dm/{bid}", headers=H).json()["id"]


def test_friend_chat_files_and_call_lines(client):
    a, b = user("fcA"), user("fcB")
    _, _, cid = _befriend(a, b)
    pdf = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n"
    up = a.post("/api/social/upload?kind=chat", content=pdf, headers={**H, "content-type": "application/pdf"})
    assert up.status_code == 200, up.text
    fid = up.json()["id"]
    r = a.post(
        f"/api/social/chats/{cid}/messages",
        json={"kind": "file", "file": {"id": fid}, "name": "../plan?.pdf", "size": len(pdf)},
        headers=H,
    )
    assert r.status_code == 200, r.text
    meta = r.json()["meta"]
    assert meta["type"] == "application/pdf" and "/" not in meta["name"] and meta["size"] == len(pdf)
    got = b.get(meta["url"])
    assert got.status_code == 200 and got.headers["content-disposition"] == "attachment"
    # a photo can't pass as a voice note, a fake PDF is refused
    bad = a.post(
        "/api/social/upload?kind=chat", content=b"not a pdf", headers={**H, "content-type": "application/pdf"}
    )
    assert bad.status_code == 415
    c = a.post(
        f"/api/social/chats/{cid}/messages",
        json={"kind": "call", "body": "📞 Voice call · 1m 2s", "seconds": 62},
        headers=H,
    ).json()
    assert c["kind"] == "call" and c["meta"]["seconds"] == 62 and c["meta"]["missed"] is False


def test_friend_calls_only_between_friends(client, monkeypatch):
    from meowfee.api.routes import ws

    a, b, c = user("fkA"), user("fkB"), user("fkC")
    _befriend(a, b)
    friends = {a.get("/api/me").json()["user"]["id"]: b.get("/api/me").json()["user"]["id"]}
    ((aid, bid),) = friends.items()
    cid = c.get("/api/me").json()["user"]["id"]
    ws.PENDING_CALLS.clear()
    sent = []

    async def send(ids, msg):
        sent.append((ids, msg))

    async def noop(*args, **kw):
        return None

    from meowfee.services import push

    monkeypatch.setattr(push, "notify_call", noop)
    monkeypatch.setattr(client.app.state.hub, "send", send)
    import asyncio

    from meowfee.db import User

    async def go(frm, to):
        async with client.app.state.db.session() as s:
            ctx = ws.Ctx(
                db=s,
                hub=client.app.state.hub,
                settings=client.app.state.settings,
                storage=client.app.state.storage,
                limiter=client.app.state.limiter,
            )
            await ws.friend_call(ctx, await s.get(User, frm), {"t": "rtc", "type": "offer", "to": to})

    asyncio.run(go(aid, bid))
    assert sent and sent[0][0] == [bid] and sent[0][1]["friend"] and sent[0][1]["from"] == aid
    assert ws.PENDING_CALLS[bid]["caller"] == aid
    sent.clear()
    asyncio.run(go(aid, cid))  # not friends: nothing is passed on
    assert sent == [] and cid not in ws.PENDING_CALLS
    ws.PENDING_CALLS.clear()
