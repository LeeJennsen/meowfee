"""Security regressions: each test pins down a fix from the security review."""

from .conftest import H, user
from .test_server import PNG


def _png(c):
    r = c.post("/api/photos", content=PNG, headers={**H, "content-type": "image/png"})
    assert r.status_code == 200, r.text
    return r.json()


def test_profile_only_takes_plain_values(pair):
    a, _b = pair
    bad = {"profile": {"emoji": {"html": "<img src=x onerror=alert(1)>"}}}
    assert a.patch("/api/me", json=bad, headers=H).status_code in (400, 422)
    assert a.patch("/api/me", json={"profile": {"emoji": "🐻"}}, headers=H).status_code == 200


def test_live_state_is_reduced_to_safe_shapes(client, pair):
    a, b = pair
    a.patch("/api/me", json={"sharing": {"battery": True, "activity": True}}, headers=H)
    with a.websocket_connect("/ws") as ws:
        ws.send_json({"t": "state", "battery": {"level": "<img src=x onerror=alert(1)>", "charging": "yes"},
                      "status": {"text": {"html": "x"}, "emoji": "🙂"}})  # fmt: skip
        ws.send_json({"t": "ping"})
        ws.receive_json()
        p = b.get("/api/live").json()["partner"]
    assert p["battery"] == {"level": 0, "charging": True}
    assert p["status"]["text"] == "" and p["status"]["emoji"] == "🙂"


def test_partner_never_gets_your_private_profile_bits(pair):
    a, b = pair
    a.patch(
        "/api/me", json={"profile": {"wallpaper": "/media/x.jpg", "prefs": {"meowfee.lang": "zh"}}}, headers=H
    )
    seen = b.get("/api/me").json()["partner"]["profile"]
    assert "wallpaper" not in seen and "prefs" not in seen


def test_photo_items_only_point_at_your_own_files(pair):
    a, b = pair
    _png(a)
    name = a.get("/api/items/photo").json()[0]["file"]
    # b can't make an item pointing at a's file (and so can't delete it through one)
    assert b.post("/api/items/photo", json={"file": name}, headers=H).status_code == 400
    assert a.get(f"/media/{name}").status_code == 200


def test_private_photo_makes_the_file_private(pair):
    a, b = pair
    _png(a)
    item = a.get("/api/items/photo").json()[0]
    assert b.get(f"/media/{item['file']}").status_code == 200  # shared: partner can see it
    a.patch(f"/api/items/photo/{item['id']}", json={"private": True}, headers=H)
    assert b.get(f"/media/{item['file']}").status_code == 404  # now private, file too


def test_partner_cannot_rewrite_your_diary_and_letters_stay_sealed(pair):
    a, b = pair
    d = a.post("/api/items/diary", json={"title": "mine", "text": "dear diary"}, headers=H).json()
    assert b.patch(f"/api/items/diary/{d['id']}", json={"text": "hacked"}, headers=H).status_code == 403
    letter = a.post(
        "/api/items/letter",
        json={"prompt": "Open when sad", "text": "secret words", "unlock": "2099-01-01"},
        headers=H,
    ).json()
    seen = next(x for x in b.get("/api/items/letter").json() if x["id"] == letter["id"])
    assert seen["text"] == "" and seen["locked"] is True
    assert (
        next(x for x in a.get("/api/items/letter").json() if x["id"] == letter["id"])["text"]
        == "secret words"
    )
    assert b.patch(f"/api/items/letter/{letter['id']}", json={"opened_at": 1}, headers=H).status_code == 403


def test_private_places_are_never_announced(pair):
    a, b = pair
    b.post(
        "/api/items/place",
        json={"name": "Clinic", "lat": 3.1, "lng": 101.6, "radius": 200, "private": True},
        headers=H,
    )
    a.patch("/api/me", json={"sharing": {"location": True}}, headers=H)
    with a.websocket_connect("/ws") as ws:
        ws.send_json({"t": "state", "location": {"lat": 3.1, "lng": 101.6, "acc": 10}})
        ws.send_json({"t": "ping"})
        ws.receive_json()
    assert b.get("/api/live").json()["partner"].get("place") is None
    assert all("Clinic" not in (m.get("body") or "") for m in b.get("/api/messages").json())


def test_weak_passwords_are_refused(new_client):
    c = new_client()
    r = c.post(
        "/api/register",
        json={"username": "weakpw1", "password": "password123", "accept_terms": True},
        headers=H,
    )
    assert r.status_code == 400 and "guess" in r.text
    r = c.post(
        "/api/register",
        json={"username": "samepw1", "password": "samepw1-is-me", "accept_terms": True},
        headers=H,
    )
    assert r.status_code == 400


def test_google_never_takes_over_an_account_by_email(client, monkeypatch, new_client):
    from meowfee.services import oauth

    s = client.app.state.settings
    for k, v in {
        "public_url": "https://meowfee.test",
        "google_client_id": "cid",
        "google_client_secret": "sec",
    }.items():
        monkeypatch.setattr(s, k, v)
    victim_email = "victim.person@gmail.com"
    attacker = new_client()
    attacker.post(
        "/api/register",
        json={
            "username": "squatter1",
            "email": victim_email,
            "password": "tulip-garden-42",
            "accept_terms": True,
        },
        headers=H,
    )
    monkeypatch.setattr(
        oauth,
        "_exchange_sync",
        lambda *_: {"sub": "g-victim", "email": victim_email, "email_verified": True, "name": "V"},
    )
    client.cookies.clear()
    r = client.get("/api/oauth/google/start", follow_redirects=False)
    import urllib.parse

    state = urllib.parse.parse_qs(urllib.parse.urlparse(r.headers["location"]).query)["state"][0]
    cookie = f"meowfee_oauth={r.cookies['meowfee_oauth']}"
    client.cookies.clear()
    r = client.get(
        f"/api/oauth/google/callback?code=x&state={state}", headers={"cookie": cookie}, follow_redirects=False
    )
    client.cookies.clear()
    assert "signin_error" in r.headers["location"] and "meowfee_session" not in r.cookies


def test_admin_role_and_suspension(client, monkeypatch, new_client):
    from meowfee.services import admin
    from meowfee.services.context import Ctx

    boss, bad = user("boss"), user("spammer")
    boss_name = boss.get("/api/me").json()["user"]["username"]
    assert boss.get("/api/admin/overview").status_code == 403  # not an admin yet
    monkeypatch.setattr(client.app.state.settings, "admins", boss_name)
    st = client.app.state

    async def go():
        async with st.db.session() as s:
            await admin.apply_admins(
                Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter)
            )

    client.portal.call(go)
    assert boss.get("/api/me").json()["account"]["role"] == "admin"
    ov = boss.get("/api/admin/overview").json()
    assert ov["users"] >= 2 and "messages" in ov
    found = boss.get("/api/admin/users", params={"q": "spammer"}).json()
    assert found and "profile" not in found[0]  # accounts and numbers only, no content
    sid = found[0]["id"]
    assert boss.post(
        f"/api/admin/users/{sid}/suspend", json={"suspended": True, "reason": "spam"}, headers=H
    ).json()["disabled"]
    assert bad.get("/api/me").status_code == 401  # signed out everywhere
    name = found[0]["username"]
    r = new_client().post("/api/login", json={"username": name, "password": "tulip-garden-42"}, headers=H)
    assert r.status_code == 403
    assert bad.get("/api/admin/users").status_code == 401
    monkeypatch.setattr(client.app.state.settings, "admins", "")
    client.portal.call(go)


def test_security_headers_and_size_limit(client, pair):
    a, _ = pair
    r = client.get("/")
    for h in (
        "content-security-policy",
        "x-content-type-options",
        "x-frame-options",
        "referrer-policy",
        "cross-origin-opener-policy",
    ):
        assert h in r.headers, h
    big = {"text": "x" * 2_000_000, "title": "big"}
    assert a.post("/api/items/memo", json=big, headers=H).status_code == 413


def test_socket_refuses_other_websites(client, pair):
    a, _ = pair
    import pytest
    from starlette.websockets import WebSocketDisconnect

    client.cookies.clear()
    with (
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect(
            "/ws", headers={"cookie": f"meowfee_session={a.token}", "origin": "https://evil.example"}
        ) as ws,
    ):
        ws.receive_json()
    client.cookies.clear()


def test_sticker_library_refuses_partners_private_files(pair):
    a, b = pair
    r = a.post("/api/me/picture/wallpaper", content=PNG, headers={**H, "content-type": "image/png"})
    name = r.json()["profile"]["wallpaper"].removeprefix("/media/")
    assert b.post("/api/chat/library", json={"file": name, "kind": "sticker"}, headers=H).status_code == 400


def test_app_wide_rate_limit(client, monkeypatch, pair):
    a, _ = pair
    monkeypatch.setattr(client.app.state.settings, "fetches_per_minute", 3)
    for _attempt in range(2):  # the counter's minute can roll over mid-test once; never twice in a row
        for k in [k for k in client.app.state.limiter._counts if k.startswith("fetch:")]:
            del client.app.state.limiter._counts[k]  # earlier tests searched food this minute too
        codes = [a.get("/api/food/search", params={"q": "nasi"}).status_code for _ in range(5)]
        if codes[:3].count(429) == 0 and codes[3:] == [429, 429]:
            break
    assert codes[:3].count(429) == 0 and codes[3:] == [429, 429], codes


def test_sessions_and_headers_from_before_the_rename_still_work(client, pair):
    """Phones signed in as voi stay signed in: the old cookie and header are accepted,
    and the cookie is moved to its new name."""
    a, _ = pair
    client.cookies.clear()
    r = client.get("/api/me", headers={"cookie": f"voi_session={a.token}"})
    assert r.status_code == 200
    assert r.cookies.get("meowfee_session") == a.token
    r = client.patch(
        "/api/me",
        json={"display_name": "Old App"},
        headers={"cookie": f"voi_session={a.token}", "x-voi": "1"},
    )
    assert r.status_code == 200
    client.cookies.clear()
