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
    assert b.post(f"/api/social/friends/{aid}/accept", headers=H).json()["friend"] == "friends"
    assert [f["username"] for f in a.get("/api/social/friends").json()["friends"]] == [bu]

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
