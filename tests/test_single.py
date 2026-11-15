"""Using voi on your own: a solo space, linking a partner later, and uncoupling."""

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
    assert a_me["partner"] is None and a_me["couple"]["invite_code"]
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
