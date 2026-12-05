"""The community: joining, finding people, friends, follows, privacy, posts, stories,
comments, likes, reposts, media access, chats, blocks, reports and leaving."""

from datetime import timedelta

import pytest

from meowfee.services import social

from .conftest import H, user
from .test_feedback import _make_admin
from .test_server import PNG

IMG = {**H, "content-type": "image/png"}
WEBM = b"\x1aE\xdf\xa3" + b"\x00" * 300


@pytest.fixture(autouse=True)
def community_on(client):
    """These tests are about the community itself, so it's switched on for them."""
    settings = client.app.state.settings
    was, settings.community = settings.community, True
    yield
    settings.community = was


def member(name, *, bio="", **settings):
    """A signed-in person who joined the community: (client, id, username)."""
    c = user(name)
    assert c.post("/api/social/join", json={"accept": True, "bio": bio}, headers=H).status_code == 200
    if settings:
        assert c.patch("/api/social/me", json=settings, headers=H).status_code == 200
    me = c.get("/api/social/me").json()["me"]
    return c, me["id"], me["username"]


def befriend(a, b):
    (ca, ida, _), (cb, idb, _) = a, b
    assert ca.post(f"/api/social/friends/{idb}/request", headers=H).json()["friend"] == "sent"
    assert cb.post(f"/api/social/friends/{ida}/accept", headers=H).json()["friend"] == "friends"


def post(c, text="hello", **kw):
    r = c.post("/api/social/posts", json={"text": text, **kw}, headers=H)
    assert r.status_code == 200, r.text
    return r.json()


def upload(c, kind="post", body=PNG, headers=IMG):
    r = c.post(f"/api/social/upload?kind={kind}", content=body, headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


def test_joining_is_opt_in_and_needs_the_rules():
    c = user("sjoin")
    assert c.get("/api/social/me").json()["joined"] is False
    assert c.get("/api/social/feed").status_code == 409  # not a member yet
    assert c.post("/api/social/join", json={"accept": False}, headers=H).status_code == 400
    r = c.post("/api/social/join", json={"accept": True, "bio": "hi"}, headers=H).json()
    assert (
        r["joined"]
        and r["me"]["bio"] == "hi"
        and r["me"]["dm"] == "friends"
        and r["me"]["searchable"] is True
    )
    assert c.patch("/api/social/me", json={"dm": "anyone"}, headers=H).status_code == 400


def test_search_respects_privacy_settings_and_blocks():
    a = member("sfind")
    b = member("sfindable", bio="cats")
    hidden = member("shidden", searchable=False)
    names = {p["username"] for p in a[0].get("/api/social/search?q=sfind").json()}
    assert b[2] in names and hidden[2] not in names
    # An exact username always finds them; a block hides them both ways.
    assert [p["username"] for p in a[0].get(f"/api/social/search?q={hidden[2]}").json()] == [hidden[2]]
    b[0].post(f"/api/social/block/{a[1]}", headers=H)
    assert b[2] not in {p["username"] for p in a[0].get("/api/social/search?q=sfind").json()}
    assert a[0].get(f"/api/social/people/{b[2]}").status_code == 404
    assert a[0].get("/api/social/search?q=a").json() == []  # too short


def test_friend_requests_accept_decline_and_crossing_requests():
    a, b, c = member("sfra"), member("sfrb"), member("sfrc")
    befriend(a, b)
    assert [p["id"] for p in a[0].get("/api/social/friends").json()["friends"]] == [b[1]]
    kinds = [n["kind"] for n in a[0].get("/api/social/notifications").json()]
    assert "friend_accept" in kinds
    # Declining removes the request; asking each other at once makes you friends.
    a[0].post(f"/api/social/friends/{c[1]}/request", headers=H)
    assert c[0].get("/api/social/friends").json()["incoming"][0]["id"] == a[1]
    c[0].post(f"/api/social/friends/{a[1]}/decline", headers=H)
    assert c[0].get("/api/social/friends").json()["incoming"] == []
    a[0].post(f"/api/social/friends/{c[1]}/request", headers=H)
    assert c[0].post(f"/api/social/friends/{a[1]}/request", headers=H).json()["friend"] == "friends"
    assert a[0].post(f"/api/social/friends/{a[1]}/request", headers=H).status_code == 400  # yourself


def test_private_accounts_approve_followers_and_hide_posts():
    star, fan, other = member("sstar", private=True), member("sfan"), member("sother")
    p = post(star[0], "only for followers")
    assert fan[0].post(f"/api/social/follow/{star[1]}/follow", headers=H).json()["following"] == "pending"
    assert fan[0].get(f"/api/social/people/{star[1]}/posts").json()["private"] is True
    assert fan[0].get(f"/api/social/posts/{p['id']}").status_code == 404
    assert [x["id"] for x in star[0].get(f"/api/social/people/{star[1]}/requests").json()] == [fan[1]]
    star[0].post(f"/api/social/follow/{fan[1]}/approve", headers=H)
    assert fan[0].get(f"/api/social/posts/{p['id']}").status_code == 200
    assert p["id"] in [x["id"] for x in fan[0].get("/api/social/feed").json()["posts"]]
    assert other[0].get(f"/api/social/posts/{p['id']}").status_code == 404
    # Going public accepts whoever is waiting.
    other[0].post(f"/api/social/follow/{star[1]}/follow", headers=H)
    star[0].patch("/api/social/me", json={"private": False}, headers=H)
    assert other[0].get(f"/api/social/people/{star[2]}").json()["relation"]["following"] == "accepted"


def test_community_posts_reach_everyone_or_followers():
    """The visibility bug: public posts only reached friends and followers. Now every public
    post is in the hub for everyone, and followers-only posts reach followers."""
    a, follower, stranger = member("svisa"), member("svisfo"), member("svisx")
    follower[0].post(f"/api/social/follow/{a[1]}/follow", headers=H)
    pub = post(a[0], "pub")
    fol = post(a[0], "fol", visibility="followers")
    old = post(a[0], "old friends-only", visibility="friends")  # an old client: means followers now
    assert old["visibility"] == "followers"

    def sees(c):
        return {x["id"] for x in c.get(f"/api/social/people/{a[1]}/posts").json()["posts"]}

    def hub(c, tab="latest"):
        return {x["id"] for x in c.get(f"/api/social/community?tab={tab}").json()["posts"]}

    assert sees(follower[0]) == {pub["id"], fol["id"], old["id"]}
    assert sees(stranger[0]) == {pub["id"]}
    assert {pub["id"], fol["id"]} <= hub(follower[0]) and {pub["id"], fol["id"]} <= hub(
        follower[0], "trending"
    )
    assert pub["id"] in hub(stranger[0]) and fol["id"] not in hub(stranger[0])
    # Change who can see a post afterwards.
    a[0].patch(f"/api/social/posts/{fol['id']}", json={"visibility": "public"}, headers=H)
    assert fol["id"] in hub(stranger[0])
    assert (
        a[0].patch(f"/api/social/posts/{fol['id']}", json={"visibility": "secret"}, headers=H).status_code
        == 400
    )
    assert (
        stranger[0]
        .post("/api/social/posts", json={"text": "x", "visibility": "secret"}, headers=H)
        .status_code
        == 400
    )
    assert stranger[0].post("/api/social/posts", json={"text": ""}, headers=H).status_code == 400


def test_archiving_hides_a_post_from_everyone_but_you():
    a, b = member("sarca"), member("sarcb")
    p = post(a[0], "a memory", files=[{"id": upload(a[0])["id"]}])
    url = p["files"][0]["url"]
    assert a[0].patch(f"/api/social/posts/{p['id']}", json={"archived": True}, headers=H).json()["archived"]
    assert b[0].get(f"/api/social/posts/{p['id']}").status_code == 404
    assert b[0].get(url).status_code == 404
    assert p["id"] not in {x["id"] for x in b[0].get("/api/social/community?tab=latest").json()["posts"]}
    assert p["id"] not in {x["id"] for x in a[0].get(f"/api/social/people/{a[1]}/posts").json()["posts"]}
    archive = a[0].get(f"/api/social/people/{a[1]}/posts?archived=true").json()["posts"]
    assert [x["id"] for x in archive] == [p["id"]]
    assert b[0].get(f"/api/social/people/{a[1]}/posts?archived=true").status_code == 403
    a[0].patch(f"/api/social/posts/{p['id']}", json={"archived": False}, headers=H)
    assert b[0].get(f"/api/social/posts/{p['id']}").status_code == 200


def test_highlights_keep_stories_after_a_day(monkeypatch):
    a, fan, other = member("shla"), member("shlb"), member("shlc")
    fan[0].post(f"/api/social/follow/{a[1]}/follow", headers=H)
    s1 = post(a[0], "beach", kind="story", files=[{"id": upload(a[0], "story")["id"]}], visibility="public")
    s2 = post(a[0], "sunset", kind="story", files=[{"id": upload(a[0], "story")["id"]}], visibility="public")
    assert [x["id"] for x in a[0].get("/api/social/stories/archive").json()] == [s2["id"], s1["id"]]
    assert (
        a[0].post("/api/social/highlights", json={"title": "", "stories": [s1["id"]]}, headers=H).status_code
        == 400
    )
    assert (
        other[0]
        .post("/api/social/highlights", json={"title": "x", "stories": [s1["id"]]}, headers=H)
        .status_code
        == 400
    )
    hl = (
        a[0]
        .post(
            "/api/social/highlights",
            json={"title": "Langkawi", "stories": [s1["id"], s2["id"]], "cover": s2["id"]},
            headers=H,
        )
        .json()
    )
    assert (
        hl["title"] == "Langkawi" and [x["id"] for x in hl["stories"]] == [s1["id"], s2["id"]] and hl["cover"]
    )
    # A day later: the stories are gone from the rings but stay in the highlight.
    later = social.utcnow() + timedelta(hours=25)
    monkeypatch.setattr(social, "utcnow", lambda: later)
    assert fan[0].get("/api/social/stories").json() == []
    got = fan[0].get(f"/api/social/people/{a[1]}/highlights").json()
    assert [x["id"] for x in got[0]["stories"]] == [s1["id"], s2["id"]]
    assert fan[0].get(got[0]["stories"][0]["files"][0]["url"]).status_code == 200
    # Taking a story out of every highlight lets it expire again.
    a[0].patch(f"/api/social/highlights/{hl['id']}", json={"stories": [s2["id"]]}, headers=H)
    assert fan[0].get(f"/api/social/posts/{s1['id']}").status_code == 404
    assert fan[0].get(f"/api/social/posts/{s2['id']}").status_code == 200
    assert fan[0].delete(f"/api/social/highlights/{hl['id']}", headers=H).status_code == 404
    a[0].delete(f"/api/social/highlights/{hl['id']}", headers=H)
    assert fan[0].get(f"/api/social/people/{a[1]}/highlights").json() == []
    assert fan[0].get(f"/api/social/posts/{s2['id']}").status_code == 404


def test_post_engine_reactions_saves_polls_flairs_search_and_threads():
    a, b, c = member("speng_a"), member("speng_b"), member("speng_c")
    p = post(a[0], "Ramen night #noodles https://example.com/recipes/ramen", flair="food")
    assert p["flair"] == "food" and p["link"]["host"] == "example.com" and "noodles" in p["topics"]
    assert a[0].post("/api/social/posts", json={"text": "x", "flair": "nope"}, headers=H).status_code == 400
    # One reaction each; picking another swaps it; None takes it back.
    url = f"/api/social/posts/{p['id']}/react"
    assert b[0].post(url, json={"emoji": "🔥"}, headers=H).json()["reactions"] == {"🔥": 1}
    assert c[0].post(url, json={"emoji": "🔥"}, headers=H).json()["reactions"] == {"🔥": 2}
    r = b[0].post(url, json={"emoji": "😂"}, headers=H).json()
    assert r["reactions"] == {"🔥": 1, "😂": 1} and r["likes"] == 2
    assert c[0].post(url, json={"emoji": None}, headers=H).json() == {
        "reaction": None,
        "reactions": {"😂": 1},
        "likes": 1,
    }
    assert b[0].post(url, json={"emoji": "👎"}, headers=H).status_code == 400
    assert b[0].get(f"/api/social/posts/{p['id']}").json()["post"]["reaction"] == "😂"
    # Saved posts.
    assert b[0].post(f"/api/social/posts/{p['id']}/save", headers=H).json() == {"saved": True}
    saved = b[0].get("/api/social/community?tab=saved").json()["posts"]
    assert [x["id"] for x in saved] == [p["id"]] and saved[0]["saved"]
    assert c[0].get("/api/social/community?tab=saved").json()["posts"] == []
    # Polls: one vote each, changeable.
    q = post(a[0], "Best snack?", poll={"options": ["Kaya toast", "Kuih"]})
    assert q["poll"]["votes"] == 0 and q["poll"]["mine"] is None
    v = f"/api/social/posts/{q['id']}/vote"
    b[0].post(v, json={"option": 0}, headers=H)
    r = c[0].post(v, json={"option": 0}, headers=H).json()["poll"]
    assert [o["n"] for o in r["options"]] == [2, 0] and r["mine"] == 0
    r = c[0].post(v, json={"option": 1}, headers=H).json()["poll"]
    assert [o["n"] for o in r["options"]] == [1, 1] and r["votes"] == 2
    assert (
        a[0]
        .post("/api/social/posts", json={"text": "?", "poll": {"options": ["a", "a"]}}, headers=H)
        .status_code
        == 400
    )
    # Flair filter and search (words, #tag, @author, flair name).
    food = {x["id"] for x in c[0].get("/api/social/community?tab=latest&flair=food").json()["posts"]}
    assert p["id"] in food and q["id"] not in food
    for term in ("ramen", "%23noodles", f"%40{a[2]}", "Food"):
        found = {x["id"] for x in c[0].get(f"/api/social/community?tab=latest&q={term}").json()["posts"]}
        assert p["id"] in found, term
    tags = c[0].get("/api/social/community/tags").json()
    assert "noodles" in {t["topic"] for t in tags["tags"]} and {f["key"] for f in tags["flairs"]} >= {
        "food",
        "ask",
    }
    # Threads nest a few levels deep.
    cm = f"/api/social/posts/{p['id']}/comments"
    parent = None
    for i in range(6):
        out = b[0].post(cm, json={"text": f"level {i}", "parent": parent}, headers=H).json()["comments"]
        parent = out[-1]["id"]
    by_id = {x["id"]: x for x in out}

    def depth(x):
        return 0 if not x["parent"] else 1 + depth(by_id[x["parent"]])

    assert max(depth(x) for x in out) == social.MAX_COMMENT_DEPTH - 1
    # Leaving takes your reactions and votes off the counts.
    c[0].post("/api/social/leave", headers=H)
    assert a[0].get(f"/api/social/posts/{q['id']}").json()["post"]["poll"]["votes"] == 1


def test_likes_comments_replies_mentions_and_deleting():
    a, b, c = member("slka"), member("slkb"), member("slkc")
    p = post(a[0], "look at this")
    assert b[0].post(f"/api/social/posts/{p['id']}/like", headers=H).json() == {"liked": True, "likes": 1}
    b[0].post(f"/api/social/posts/{p['id']}/like", headers=H)  # liking twice counts once
    assert a[0].get(f"/api/social/posts/{p['id']}").json()["post"]["likes"] == 1
    assert [x["id"] for x in a[0].get(f"/api/social/posts/{p['id']}/likes").json()] == [b[1]]
    r = b[0].post(f"/api/social/posts/{p['id']}/comments", json={"text": f"nice @{c[2]}"}, headers=H).json()
    top = r["comments"][0]
    c[0].post(
        f"/api/social/posts/{p['id']}/comments", json={"text": "agreed", "parent": top["id"]}, headers=H
    )
    full = a[0].get(f"/api/social/posts/{p['id']}").json()
    assert full["post"]["comments"] == 2 and full["comments"][1]["parent"] == top["id"]
    assert {n["kind"] for n in a[0].get("/api/social/notifications").json()} >= {"like", "comment"}
    assert "mention" in {n["kind"] for n in c[0].get("/api/social/notifications").json()}
    assert "reply" in {n["kind"] for n in b[0].get("/api/social/notifications").json()}
    # The post's owner can remove any comment on it; others can't.
    assert c[0].delete(f"/api/social/comments/{top['id']}", headers=H).status_code == 403
    assert a[0].delete(f"/api/social/comments/{top['id']}", headers=H).status_code == 200
    assert a[0].get(f"/api/social/posts/{p['id']}").json()["post"]["comments"] == 1
    # Liking a comment; unliking.
    reply = a[0].get(f"/api/social/posts/{p['id']}").json()["comments"][1]
    assert a[0].post(f"/api/social/comments/{reply['id']}/like", headers=H).json()["likes"] == 1
    assert a[0].delete(f"/api/social/comments/{reply['id']}/like", headers=H).json()["likes"] == 0
    # Edit and delete your own post.
    assert a[0].patch(f"/api/social/posts/{p['id']}", json={"text": "edited"}, headers=H).json()["edited"]
    assert b[0].patch(f"/api/social/posts/{p['id']}", json={"text": "mine now"}, headers=H).status_code == 404
    a[0].delete(f"/api/social/posts/{p['id']}", headers=H)
    assert b[0].get(f"/api/social/posts/{p['id']}").status_code == 404


def test_reposts_point_at_the_original_and_only_public_ones():
    a, b, c = member("srpa"), member("srpb"), member("srpc")
    befriend(a, b)
    orig = post(a[0], "original")
    rp = post(b[0], "", repost_of=orig["id"])
    assert rp["original"]["id"] == orig["id"]
    again = post(c[0], "via b", repost_of=rp["id"])  # a repost of a repost points at the original
    assert again["original"]["id"] == orig["id"]
    assert a[0].get(f"/api/social/posts/{orig['id']}").json()["post"]["reposts"] == 2
    a[0].patch("/api/social/me", json={"private": True}, headers=H)  # an old private account
    secret = post(a[0], "followers only")
    assert b[0].post("/api/social/posts", json={"repost_of": secret["id"]}, headers=H).status_code in (
        403,
        404,
    )
    a[0].delete(f"/api/social/posts/{orig['id']}", headers=H)
    assert (
        b[0].get(f"/api/social/posts/{rp['id']}").json()["post"]["original"] is None
    )  # "no longer available"


def test_stories_last_a_day_and_show_who_watched():
    a, b, c = member("ssta"), member("sstb"), member("sstc")
    befriend(a, b)
    f = upload(a[0], "story")
    assert (
        a[0].post("/api/social/posts", json={"kind": "story", "text": "x"}, headers=H).status_code == 400
    )  # needs a photo
    st = post(a[0], "my day", kind="story", files=[{"id": f["id"]}], visibility="friends")
    ring = b[0].get("/api/social/stories").json()
    assert ring[0]["person"]["id"] == a[1] and ring[0]["unseen"] == 1
    assert c[0].get("/api/social/stories").json() == []  # not a friend
    b[0].post(f"/api/social/stories/{st['id']}/view", headers=H)
    assert b[0].get("/api/social/stories").json()[0]["unseen"] == 0
    assert [v["id"] for v in a[0].get(f"/api/social/stories/{st['id']}/viewers").json()] == [b[1]]
    assert b[0].get(f"/api/social/stories/{st['id']}/viewers").status_code == 404  # only the owner
    assert b[0].get(f"/social/media/{f['id']}").status_code == 200
    assert c[0].get(f"/social/media/{f['id']}").status_code == 404
    assert st["id"] not in {x["id"] for x in b[0].get("/api/social/feed").json()["posts"]}  # not in the feed


def test_media_is_only_served_to_people_who_may_see_it():
    a, b, c = member("smda"), member("smdb"), member("smdc")
    befriend(a, b)
    loose = upload(a[0])
    assert a[0].get(f"/social/media/{loose['id']}").status_code == 200
    assert b[0].get(f"/social/media/{loose['id']}").status_code == 404  # not attached to anything yet
    p = post(a[0], "pic", files=[{"id": loose["id"]}])  # posts are public: every member may see it
    assert b[0].get(p["files"][0]["url"]).status_code == 200
    assert c[0].get(p["files"][0]["url"]).status_code == 200
    assert user("snonmember").get(p["files"][0]["url"]).status_code == 404
    # Someone else's upload can't be attached; a fake image is refused; wrong kinds too.
    assert (
        b[0]
        .post("/api/social/posts", json={"text": "x", "files": [{"id": loose["id"]}]}, headers=H)
        .status_code
        == 400
    )
    assert (
        b[0].post("/api/social/upload?kind=post", content=b"not an image at all", headers=IMG).status_code
        == 415
    )
    assert (
        b[0]
        .post("/api/social/upload?kind=avatar", content=WEBM, headers={**H, "content-type": "video/webm"})
        .status_code
        == 415
    )
    # Profile pictures are seen by every member.
    av = upload(c[0], "avatar")
    assert (
        c[0].patch("/api/social/me", json={"avatar": av["id"]}, headers=H).json()["me"]["avatar"] == av["url"]
    )
    assert a[0].get(av["url"]).status_code == 200


def test_couple_space_files_are_not_reachable_from_the_community(pair):
    a, _ = pair
    a.post("/api/social/join", json={"accept": True}, headers=H)
    photo = a.post("/api/photos?caption=private", content=PNG, headers=IMG).json()
    assert a.get(f"/social/media/{photo['file']}").status_code == 404
    assert "file" not in str(a.get("/api/social/feed").json())


def test_chats_between_friends_requests_from_strangers_and_blocks():
    a, b, stranger, open_ = member("scha"), member("schb"), member("schs"), member("scho", dm="everyone")
    befriend(a, b)
    dm = a[0].post(f"/api/social/chats/dm/{b[1]}", headers=H).json()
    assert dm["kind"] == "dm" and dm["title"]
    assert (
        a[0].post(f"/api/social/chats/dm/{b[1]}", headers=H).json()["id"] == dm["id"]
    )  # the same chat again
    m = a[0].post(f"/api/social/chats/{dm['id']}/messages", json={"body": "hi b"}, headers=H).json()
    assert b[0].get("/api/social/summary").json()["unread"]["chats"] == 1
    b[0].post(f"/api/social/chats/{dm['id']}/read?last={m['id']}", headers=H)
    assert b[0].get("/api/social/summary").json()["unread"]["chats"] == 0
    # A stranger's message waits as a request; a person who allows everyone gets it directly.
    req = stranger[0].post(f"/api/social/chats/dm/{a[1]}", headers=H).json()
    stranger[0].post(f"/api/social/chats/{req['id']}/messages", json={"body": "hello?"}, headers=H)
    listing = a[0].get("/api/social/chats").json()
    assert [x["id"] for x in listing["requests"]] == [req["id"]] and req["id"] not in [
        x["id"] for x in listing["chats"]
    ]
    assert (
        a[0].post(f"/api/social/chats/{req['id']}/messages", json={"body": "?"}, headers=H).status_code == 403
    )
    a[0].post(f"/api/social/chats/{req['id']}", json={"action": "accept"}, headers=H)
    assert req["id"] in [x["id"] for x in a[0].get("/api/social/chats").json()["chats"]]
    direct = stranger[0].post(f"/api/social/chats/dm/{open_[1]}", headers=H).json()
    stranger[0].post(f"/api/social/chats/{direct['id']}/messages", json={"body": "hey"}, headers=H)
    assert direct["id"] in [x["id"] for x in open_[0].get("/api/social/chats").json()["chats"]]
    # A block stops messages, removes the friendship, hides the request.
    b[0].post(f"/api/social/block/{a[1]}", headers=H)
    assert (
        a[0].post(f"/api/social/chats/{dm['id']}/messages", json={"body": "still?"}, headers=H).status_code
        == 403
    )
    assert a[0].get("/api/social/friends").json()["friends"] == []
    assert a[0].post(f"/api/social/chats/dm/{b[1]}", headers=H).status_code == 404


def test_messages_reply_react_edit_unsend_voice_and_deleted_chat_coming_back():
    a, b = member("smsa"), member("smsb")
    befriend(a, b)
    chat = a[0].post(f"/api/social/chats/dm/{b[1]}", headers=H).json()["id"]
    send = lambda c, **kw: c.post(f"/api/social/chats/{chat}/messages", json=kw, headers=H)  # noqa: E731
    first = send(a[0], body="first").json()
    reply = send(b[0], body="answer", reply_to=first["id"]).json()
    assert reply["meta"]["reply_to"]["body"] == "first"
    assert b[0].post(f"/api/social/messages/{first['id']}/react", json={"emoji": "❤️"}, headers=H).json()[
        "reactions"
    ] == {"❤️": [b[1]]}
    assert b[0].post(f"/api/social/messages/{first['id']}/react", json={"emoji": "😂"}, headers=H).json()[
        "reactions"
    ] == {"😂": [b[1]]}
    assert (
        b[0]
        .post(f"/api/social/messages/{first['id']}/react", json={"emoji": "😂"}, headers=H)
        .json()["reactions"]
        == {}
    )
    assert (
        a[0].patch(f"/api/social/messages/{first['id']}", json={"body": "first!"}, headers=H).json()["edited"]
    )
    assert (
        b[0].patch(f"/api/social/messages/{first['id']}", json={"body": "no"}, headers=H).status_code == 404
    )
    voice = upload(a[0], "chat", WEBM, {**H, "content-type": "audio/webm"})
    v = send(a[0], kind="voice", file={"id": voice["id"]}, duration=2.5, peaks=[10, 40, 20]).json()
    assert v["meta"]["url"] and b[0].get(v["meta"]["url"]).status_code == 200
    assert send(a[0], kind="photo", file={"id": voice["id"]}).status_code == 400  # not a photo
    gone = a[0].delete(f"/api/social/messages/{v['id']}", headers=H).json()
    assert gone["deleted"] and gone["meta"] == {} and b[0].get(v["meta"]["url"]).status_code == 404
    # Deleting a one-to-one chat hides it until the next message.
    b[0].post(f"/api/social/chats/{chat}", json={"action": "delete"}, headers=H)
    assert b[0].get("/api/social/chats").json()["chats"] == []
    send(a[0], body="you there?")
    assert [x["id"] for x in b[0].get("/api/social/chats").json()["chats"]] == [chat]
    page = a[0].get(f"/api/social/chats/{chat}").json()
    assert [m["body"] for m in page["messages"]][-1] == "you there?" and page["chat"]["members"]


def test_groups_friends_only_admins_and_leaving():
    a, b, c, d = member("sgra"), member("sgrb"), member("sgrc"), member("sgrd")
    befriend(a, b)
    befriend(a, c)
    assert (
        a[0]
        .post("/api/social/chats/group", json={"title": "Trip", "users": [b[1], d[1]]}, headers=H)
        .status_code
        == 403
    )
    g = a[0].post("/api/social/chats/group", json={"title": "Trip", "users": [b[1]]}, headers=H).json()
    assert g["role"] == "admin" and len(g["members"]) == 2
    act = lambda c, **kw: c.post(f"/api/social/chats/{g['id']}", json=kw, headers=H)  # noqa: E731
    assert act(b[0], action="rename", title="Mine").status_code == 403  # not an admin
    act(a[0], action="add", users=[c[1]])
    act(a[0], action="rename", title="Beach trip")
    page = c[0].get(f"/api/social/chats/{g['id']}").json()
    assert page["chat"]["title"] == "Beach trip" and any("added" in m["body"] for m in page["messages"])
    act(a[0], action="remove", user=c[1])
    assert (
        c[0].post(f"/api/social/chats/{g['id']}/messages", json={"body": "hi"}, headers=H).status_code == 404
    )  # removed: the group is gone for them
    # The last admin leaving hands the group to someone else.
    act(a[0], action="leave")
    assert b[0].get(f"/api/social/chats/{g['id']}").json()["chat"]["role"] == "admin"


def test_reports_go_to_admins_who_can_remove_and_suspend(client, monkeypatch):
    a, b = member("srpta"), member("srptb")
    boss = member("srptboss")
    _make_admin(client, monkeypatch, boss[2])
    p = post(a[0], "spammy spam")
    assert (
        b[0]
        .post(
            "/api/social/reports", json={"target": "post", "target_id": p["id"], "reason": "spam"}, headers=H
        )
        .status_code
        == 200
    )
    assert (
        a[0]
        .post(
            "/api/social/reports", json={"target": "post", "target_id": p["id"], "reason": "spam"}, headers=H
        )
        .status_code
        == 400
    )
    assert (
        b[0]
        .post(
            "/api/social/reports", json={"target": "post", "target_id": p["id"], "reason": "meh"}, headers=H
        )
        .status_code
        == 400
    )
    assert b[0].get("/api/social/reports").status_code == 403  # admins only
    open_ = boss[0].get("/api/social/reports").json()
    rep = next(r for r in open_ if r["target_id"] == p["id"])
    assert rep["snapshot"]["text"] == "spammy spam" and rep["owner"]["id"] == a[1]
    boss[0].post(f"/api/social/reports/{rep['id']}/suspend", headers=H)
    assert b[0].get(f"/api/social/posts/{p['id']}").status_code == 404
    assert a[0].get("/api/social/me").status_code == 401  # suspended: signed out
    assert a[2] not in {x["username"] for x in b[0].get(f"/api/social/search?q={a[2]}").json()}


def test_leaving_deletes_everything_and_fixes_counts():
    a, b = member("sleva"), member("slevb")
    befriend(a, b)
    theirs = post(b[0], "b's post")
    a[0].post(f"/api/social/posts/{theirs['id']}/like", headers=H)
    a[0].post(f"/api/social/posts/{theirs['id']}/comments", json={"text": "hi"}, headers=H)
    f = upload(a[0])
    mine = post(a[0], "a's post", files=[{"id": f["id"]}])
    assert a[0].post("/api/social/leave", headers=H).json()["joined"] is False
    after = b[0].get(f"/api/social/posts/{theirs['id']}").json()
    assert after["post"]["likes"] == 0 and after["post"]["comments"] == 0 and after["comments"] == []
    assert b[0].get(f"/api/social/posts/{mine['id']}").status_code == 404
    assert b[0].get("/api/social/friends").json()["friends"] == []
    assert b[0].get(mine["files"][0]["url"]).status_code == 404
    assert a[0].get("/api/social/me").json()["joined"] is False


def test_stories_expire(monkeypatch):
    a, b = member("sexpa"), member("sexpb")
    befriend(a, b)
    f = upload(a[0], "story")
    st = post(a[0], "", kind="story", files=[{"id": f["id"]}])
    assert b[0].get("/api/social/stories").json()
    # A day and an hour later, by the service's clock.
    real = social.utcnow
    monkeypatch.setattr(social, "utcnow", lambda: real() + timedelta(hours=25))
    assert b[0].get("/api/social/stories").json() == []
    assert b[0].get(f"/api/social/posts/{st['id']}").status_code == 404


# ── reels and topics ──
MP4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 300


def test_reels_need_one_video_and_show_in_reels_feed():
    a = member("reela")
    img = upload(a[0])
    r = a[0].post("/api/social/posts", json={"kind": "reel", "files": [{"id": img["id"]}]}, headers=H)
    assert r.status_code == 400  # a photo isn't a reel
    assert a[0].post("/api/social/posts", json={"kind": "reel", "files": []}, headers=H).status_code == 400
    vid = upload(a[0], "post", WEBM, {**H, "content-type": "video/webm"})
    reel = post(a[0], "my reel #Cats", kind="reel", files=[{"id": vid["id"]}], topics=["travel"])
    assert reel["kind"] == "reel" and reel["topics"] == ["travel", "cats"]
    viewer = member("reelb")
    assert [p["id"] for p in viewer[0].get("/api/social/reels").json()["posts"]] == [reel["id"]]
    assert viewer[0].get(reel["files"][0]["url"]).status_code == 200


def test_topics_validated_and_topic_pages():
    a = member("topica")
    bad = a[0].post("/api/social/posts", json={"text": "x", "topics": ["no spaces!"]}, headers=H)
    assert bad.status_code == 400
    p = post(a[0], "hello", topics=["#Food", "food", "kl_eats"])
    assert p["topics"] == ["food", "kl_eats"]
    b = member("topicb")
    got = b[0].get("/api/social/explore?topic=kl_eats").json()["posts"]
    assert [x["id"] for x in got] == [p["id"]]
    assert b[0].get("/api/social/explore?topic=bad%20topic").status_code == 400
    assert any(t["topic"] == "kl_eats" for t in b[0].get("/api/social/topics").json())


def test_partner_dm_is_the_partner_chat_and_likers_show_reactions():
    a, b = member("spda"), member("spdb")
    code = a[0].post("/api/couple", headers=H).json()["couple"]["invite_code"]
    assert b[0].post("/api/couple/join", json={"code": code}, headers=H).status_code == 200
    befriend(a, b)
    r = a[0].post(f"/api/social/chats/dm/{b[1]}", headers=H).json()
    assert r["partner"] is True and r["href"] == "#/chat/partner"
    assert all(
        len(ch.get("members", [])) != 2 or b[1] not in {m["id"] for m in ch["members"]}
        for ch in a[0].get("/api/social/chats").json()["chats"]
    )
    p = post(a[0], "hi")
    b[0].post(f"/api/social/posts/{p['id']}/react", json={"emoji": "🔥"}, headers=H)
    likers = a[0].get(f"/api/social/posts/{p['id']}/likes").json()
    assert [(x["id"], x["emoji"]) for x in likers] == [(b[1], "🔥")]


def test_friends_see_online_and_last_seen_if_shared():
    import time

    a, b, stranger = member("sprea"), member("spreb"), member("sprex")
    befriend(a, b)
    with a[0].websocket_connect("/ws"):  # a is online now
        got = b[0].get(f"/api/social/presence?ids={a[1]}").json()
        assert got[str(a[1])]["online"] is True
        mine = {f["id"]: f for f in b[0].get("/api/social/friends").json()["friends"]}
        assert mine[a[1]]["presence"]["online"] is True
        assert stranger[0].get(f"/api/social/presence?ids={a[1]}").json() == {}  # friends only
        dm = b[0].post(f"/api/social/chats/dm/{a[1]}", headers=H).json()
        assert dm["presence"]["online"] is True
        # switched off, or paused: hidden
        a[0].patch("/api/me", json={"sharing": {"last_seen": False}}, headers=H)
        assert b[0].get(f"/api/social/presence?ids={a[1]}").json() == {}
        a[0].patch(
            "/api/me", json={"sharing": {"last_seen": True, "paused_until": time.time() + 600}}, headers=H
        )
        assert b[0].get(f"/api/social/presence?ids={a[1]}").json() == {}


def test_community_photos_and_videos_play_in_the_app_and_in_browsers(client):
    """Photos and videos render: the right type, a Range request for a video gets 206 (players
    seek with it), and the /api/ copy of the address (the Android app passes only /api/… on to
    the server) serves the same file under the same rules."""
    a, b = member("smva"), member("smvb")
    befriend(a, b)
    photo = upload(a[0])
    video = upload(a[0], body=WEBM, headers={**H, "content-type": "video/webm"})
    assert photo["url"] == f"/social/media/{photo['id']}" and video["type"] == "video/webm"
    p = post(a[0], "clip", files=[{"id": photo["id"]}, {"id": video["id"]}])
    img_url, vid_url = (f["url"] for f in p["files"])

    for url in (img_url, "/api" + img_url):
        r = b[0].get(url)
        assert r.status_code == 200 and r.headers["content-type"] == "image/png" and r.content == PNG
        assert "attachment" not in r.headers.get("content-disposition", "")
    for url in (vid_url, "/api" + vid_url):
        r = b[0].get(url, headers={"range": "bytes=0-99"})
        assert r.status_code == 206 and r.headers["content-type"] == "video/webm"
        assert r.headers["content-range"].startswith("bytes 0-99/") and len(r.content) == 100
        assert r.headers.get("accept-ranges") == "bytes"
    # the /api/ copy keeps the rules: signed out, or a file nobody shared, is not found
    client.cookies.clear()
    assert client.get("/api" + img_url).status_code == 404
    loose = upload(a[0])
    assert b[0].get(f"/api/social/media/{loose['id']}").status_code == 404
