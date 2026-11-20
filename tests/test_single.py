"""Using meowfee on your own: a solo space, linking a partner later, and uncoupling."""

from .conftest import H, user


def _code(c):
    return c.get("/api/me").json()["couple"]["invite_code"]


def test_solo_space_then_link_brings_data_along():
    a, b = user("sola"), user("solb")
    a.post("/api/couple", headers=H)
    b.post("/api/couple", headers=H)  # both start on their own
    me = b.get("/api/me").json()
    assert me["couple"] and me["partner"] is None
    b.post("/api/items/water", json={"day": "2026-11-15", "glasses": 3}, headers=H)
    b.post("/api/items/memo", json={"title": "b's memo", "text": "hi"}, headers=H)
    # own code is refused
    assert b.post("/api/couple/join", json={"code": _code(b)}, headers=H).status_code == 409
    r = b.post("/api/couple/join", json={"code": _code(a)}, headers=H)
    assert r.status_code == 200, r.text
    assert a.get("/api/me").json()["partner"]["username"].startswith("solb")
    # b's solo items came along into the shared space
    assert any(m.get("title") == "b's memo" for m in a.get("/api/items/memo").json())
    assert b.get("/api/items/water").json()


def test_uncouple_returns_to_solo_with_personal_things(pair):
    a, b = pair
    b.post("/api/items/water", json={"day": "2026-11-15", "glasses": 5}, headers=H)
    b.post("/api/items/memo", json={"title": "ours", "text": "shared"}, headers=H)
    r = b.post("/api/couple/leave", headers=H)
    assert r.status_code == 200, r.text
    me = b.get("/api/me").json()
    assert me["partner"] is None and me["couple"]["invite_code"]
    assert b.get("/api/items/water").json()  # personal tracker went with b
    assert not b.get("/api/items/memo").json()  # shared memo stayed
    assert a.get("/api/items/memo").json()
    a_me = a.get("/api/me").json()
    assert (
        a_me["partner"] is None and not a_me["couple"]["invite_code"]
    )  # no open code on a space with history
    a_me = a.post("/api/couple/code", headers=H).json()  # asking for one starts a fresh space
    assert a_me["couple"]["invite_code"]
    # and they can link again
    assert (
        b.post("/api/couple/join", json={"code": a_me["couple"]["invite_code"]}, headers=H).status_code == 200
    )


def test_cannot_join_while_linked(pair):
    a, _b = pair
    c = user("solc")
    c.post("/api/couple", headers=H)
    assert a.post("/api/couple/join", json={"code": _code(c)}, headers=H).status_code == 409


def test_profile_picture_follows_you_when_you_uncouple(pair):
    from .test_server import PNG

    _a, b = pair
    r = b.post("/api/me/picture/avatar", content=PNG, headers={**H, "content-type": "image/png"})
    assert r.status_code == 200, r.text
    url = r.json()["profile"]["avatar"]
    assert b.get(url).status_code == 200
    assert b.post("/api/couple/leave", headers=H).status_code == 200
    assert b.get(url).status_code == 200  # still yours after uncoupling


def test_new_partner_never_sees_the_old_chat(pair):
    a, b = pair
    a.post("/api/messages", json={"body": "our old secret"}, headers=H)
    a.post("/api/items/memo", json={"title": "mine", "text": "keep"}, headers=H)
    b.post("/api/couple/leave", headers=H)
    old_code = a.post("/api/couple/code", headers=H).json()["couple"]["invite_code"]
    newbie = user("newbie")
    newbie.post("/api/couple", headers=H)
    assert newbie.post("/api/couple/join", json={"code": old_code}, headers=H).status_code == 200
    assert not newbie.get("/api/messages").json() or all(
        m["body"] != "our old secret" for m in newbie.get("/api/messages").json()
    )
    assert any(
        m.get("title") == "mine" for m in newbie.get("/api/items/memo").json()
    )  # what a made came along


def _bodies(c):
    return [m["body"] for m in c.get("/api/messages").json()]


def test_notes_to_self_work_on_your_own():
    a = user("notesolo")
    a.post("/api/couple", headers=H)
    r = a.post("/api/messages", json={"body": "buy oat milk"}, headers=H)
    assert r.status_code == 200, r.text
    assert _bodies(a) == ["buy oat milk"]
    assert a.get("/api/chat/unread").json()["unread"] == 0
    assert any(m["body"] == "buy oat milk" for m in a.get("/api/search?q=oat").json()["messages"])


def _notes(c):
    return [m["body"] for m in c.get("/api/messages?thread=notes").json()]


def test_notes_stay_private_when_you_link_and_leave():
    host, joiner = user("notehost"), user("notejoin")
    host.post("/api/couple", headers=H)
    joiner.post("/api/couple", headers=H)
    host.post("/api/messages", json={"body": "host secret note"}, headers=H)
    joiner.post("/api/messages", json={"body": "joiner secret note"}, headers=H)
    assert joiner.post("/api/couple/join", json={"code": _code(host)}, headers=H).status_code == 200
    # each keeps their notes in their own Notes, never the other's; the shared chat starts empty
    assert _notes(host) == ["host secret note"] and _bodies(host) == []
    assert _notes(joiner) == ["joiner secret note"] and _bodies(joiner) == []
    assert not host.get("/api/search?q=joiner").json()["messages"]
    assert not joiner.get("/api/search?q=host").json()["messages"]
    assert host.get("/api/chat/unread").json()["unread"] == 0
    assert joiner.get("/api/chat/unread").json()["unread"] == 0
    assert host.get("/api/messages?thread=notes").json()[0]["meta"].get("note") is True
    # the shared chat works as usual, and notes stay out of it
    joiner.post("/api/messages", json={"body": "hi you"}, headers=H)
    assert _bodies(host) == ["hi you"] and "hi you" not in _notes(host)
    assert host.get("/api/chat/unread").json()["unread"] == 1
    # leaving takes your notes with you; the shared chat stays
    assert joiner.post("/api/couple/leave", headers=H).status_code == 200
    assert _notes(joiner) == ["joiner secret note"]
    assert "joiner secret note" not in _bodies(host) + _notes(host)
    assert "hi you" in _bodies(host)


def test_notes_while_linked_are_yours_alone():
    a, b = user("lnotea"), user("lnoteb")
    a.post("/api/couple", headers=H)
    assert b.post("/api/couple/join", json={"code": _code(a)}, headers=H).status_code == 200
    r = a.post("/api/messages", json={"body": "gift idea: scarf", "meta": {"note": True}}, headers=H).json()
    assert r["meta"]["note"] is True and r["read_at"]
    a.post("/api/messages", json={"body": "hello b"}, headers=H)
    assert _notes(a) == ["gift idea: scarf"] and _bodies(a) == ["hello b"]
    # the partner never sees it: not in the chat, notes, search, or unread count
    assert _bodies(b) == ["hello b"] and _notes(b) == []
    assert not b.get("/api/search?q=scarf").json()["messages"]
    assert b.get("/api/chat/unread").json()["unread"] == 1  # just "hello b"
    # notes don't disappear with disappearing messages, and calls or polls can't be notes
    assert (
        a.post(
            "/api/messages",
            json={"kind": "poll", "body": "?", "meta": {"note": True, "options": ["a", "b"]}},
            headers=H,
        ).status_code
        == 400
    )
    assert a.get(f"/api/messages/around/{r['id']}?thread=notes").json()[0]["body"] == "gift idea: scarf"
