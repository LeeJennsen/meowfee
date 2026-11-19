"""End-to-end tests of the meowfee API: accounts, pairing, sharing, items, chat, photos, socket."""

from .conftest import H, _seq, user

PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000100e221bc330000000049454e44ae426082"
)


def test_register_login_and_bad_password(new_client):
    c = user("solo1")
    name = c.get("/api/me").json()["user"]["username"]
    anon = new_client()
    assert (
        anon.post("/api/login", json={"username": name, "password": "nope-nope"}, headers=H).status_code
        == 401
    )
    # usernames are case-insensitive
    assert (
        anon.post(
            "/api/login", json={"username": name.upper(), "password": "tulip-garden-42"}, headers=H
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


def test_static_app_served(new_client):
    c = new_client()
    assert "Meowfee" in c.get("/").text
    assert c.get("/healthz").json() == {"ok": True}
    assert c.get("/readyz").json()["database"] == "ok"
    assert "Content-Security-Policy" in c.get("/").headers
    assert c.get("/static/js/app.js").status_code == 200


def test_legal_pages_in_both_languages(new_client):
    c = new_client()
    for path, lang, other in (
        ("/terms", "en", "/terma"),
        ("/privacy", "en", "/privasi"),
        ("/terma", "ms", "/terms"),
        ("/privasi", "ms", "/privacy"),
    ):
        r = c.get(path)
        assert r.status_code == 200, path
        assert f'<html lang="{lang}"' in r.text
        assert "2026-11-19" in r.text and "leejennsen@gmail.com" in r.text
        assert f'href="{other}"' in r.text  # the EN | BM switch
        assert "fonts.googleapis.com" not in r.text  # no outside requests
    assert c.get("/static/legal/legal.js").status_code == 200


def test_moment_kind_and_search(pair):
    a, b = pair
    r = a.post(
        "/api/items/moment",
        json={"title": "First date at Café Mochi", "date": "2025-02-14", "emoji": "☕"},
        headers=H,
    )
    assert r.status_code == 200, r.text
    a.post("/api/items/diary", json={"text": "secret mochi thoughts", "private": True}, headers=H)
    a.post("/api/messages", json={"body": "let's get mochi 100% tonight"}, headers=H)
    # Partner finds the shared moment and the message, but not the private diary.
    found = b.get("/api/search", params={"q": "mochi"}).json()
    kinds = [i["kind"] for i in found["items"]]
    assert kinds == ["moment"] and "Café Mochi" in found["items"][0]["match"]
    assert len(found["messages"]) == 1
    assert len(a.get("/api/search", params={"q": "mochi"}).json()["items"]) == 2
    # LIKE wildcards are literal.
    assert len(b.get("/api/search", params={"q": "0%"}).json()["messages"]) == 1
    assert len(b.get("/api/search", params={"q": "_%"}).json()["messages"]) == 0
    assert b.get("/api/search", params={"q": "m"}).status_code == 400


def test_activity_feed_shows_partner_shared_items(pair):
    a, b = pair
    a.post("/api/items/event", json={"title": "Dinner", "date": "2026-12-01"}, headers=H)
    a.post("/api/items/diary", json={"text": "hidden", "private": True}, headers=H)
    feed = b.get("/api/activity").json()
    assert [x["kind"] for x in feed] == ["event"] and feed[0]["action"] == "added"
    assert a.get("/api/activity").json() == []


def test_insights(pair):
    from datetime import date

    a, b = pair
    today = date.today().isoformat()
    a.post("/api/items/mood", json={"day": today, "emoji": "😊", "score": 4}, headers=H)
    b.post("/api/items/mood", json={"day": today, "emoji": "😌", "score": 2}, headers=H)
    a.post("/api/items/sleep", json={"day": today, "hours": 7.5}, headers=H)
    a.post("/api/items/expense", json={"amount": 12.5, "date": today}, headers=H)
    a.post("/api/messages", json={"body": "hi"}, headers=H)
    r = a.get("/api/insights", params={"days": 7})
    assert r.status_code == 200, r.text
    data = r.json()
    me = a.get("/api/me").json()["user"]["id"]
    mine = data["people"][str(me)]
    assert (
        mine["mood_avg"] == 4 and mine["sleep_avg"] == 7.5 and mine["spent"] == 12.5 and mine["messages"] == 1
    )
    assert data["together_streak"] == 1 and len(data["series"]) == 7
    assert a.get("/api/insights", params={"days": 5}).status_code == 400


def test_csv_export_neutralises_formulas(pair):
    a, _ = pair
    a.post("/api/items/expense", json={"amount": 3, "title": "=HYPERLINK(1)"}, headers=H)
    r = a.get("/api/export/expense.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert "'=HYPERLINK(1)" in r.text and "title" in r.text.splitlines()[0]


def test_sessions_list_and_revoke(new_client):
    name = f"dev{next(_seq)}"
    phone, laptop = new_client(), new_client()
    body = {"username": name, "password": "tulip-garden-42", "accept_terms": True}
    phone.post("/api/register", json=body, headers={**H, "user-agent": "Phone"})
    laptop.post("/api/login", json=body, headers={**H, "user-agent": "Laptop"})
    sessions = phone.get("/api/sessions").json()
    assert len(sessions) == 2
    current = next(s for s in sessions if s["current"])
    assert current["user_agent"] == "Phone"
    other = next(s for s in sessions if not s["current"])
    assert phone.delete(f"/api/sessions/{other['id']}", headers=H).status_code == 200
    assert laptop.get("/api/me").status_code == 401
    assert phone.get("/api/me").status_code == 200
    assert phone.delete("/api/sessions/zz", headers=H).status_code == 400
    # Changing the password signs out every other device.
    laptop.post("/api/login", json=body, headers=H)
    phone.patch("/api/me", json={"old_password": "tulip-garden-42", "password": "password456"}, headers=H)
    assert laptop.get("/api/me").status_code == 401
    assert phone.get("/api/me").status_code == 200


def test_mail_test_command_explains_missing_settings(capsys):
    from types import SimpleNamespace

    from meowfee.cli import mail_test

    s = SimpleNamespace(smtp_host=None, smtp_port=587, smtp_user=None, smtp_password=None, smtp_from=None)
    assert mail_test(s, "a@example.com") == 1
    out = capsys.readouterr().out
    assert "Not configured" in out and "docker restart doesn't" in out
