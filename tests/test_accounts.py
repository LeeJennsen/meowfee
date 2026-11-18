"""Sign in with username or email; account details stay private; Google/Microsoft."""

import urllib.parse

from .conftest import H, user


def _reg(new_client, **body):
    c = new_client()
    r = c.post("/api/register", json={"password": "tulip-garden-42", "accept_terms": True, **body}, headers=H)
    return c, r


def test_signup_needs_the_emailed_code_and_login_by_email(client, monkeypatch, new_client):
    import re as _re

    from meowfee.services import mail

    for k, v in {"smtp_host": "smtp.test", "smtp_user": "bot@test", "smtp_password": "x"}.items():
        monkeypatch.setattr(client.app.state.settings, k, v)  # "email is set up"
    body = {
        "username": "meiling",
        "email": "Mei.Ling@Example.com",
        "password": "tulip-garden-42",
        "display_name": "Mei",
        "accept_terms": True,
    }
    c = new_client()
    assert c.post("/api/register", json=body, headers=H).status_code == 400  # no code yet
    assert c.post("/api/signup/code", json={"email": body["email"]}, headers=H).status_code == 200
    code = _re.search(
        r"\b(\d{6})\b", next(m for m in reversed(mail.SENT) if m["to"] == "mei.ling@example.com")["text"]
    ).group(1)
    wrong = "000000" if code != "000000" else "111111"
    assert c.post("/api/register", json={**body, "email_code": wrong}, headers=H).status_code == 400
    r = c.post("/api/register", json={**body, "email_code": code}, headers=H)
    assert r.status_code == 200, r.text
    acc = c.get("/api/me").json()["account"]
    assert acc["email"] == "mei.ling@example.com" and acc["email_verified"] is True and "phone" not in acc
    assert (
        c.post(
            "/api/register", json={**body, "username": "meiling2", "email_code": code}, headers=H
        ).status_code
        == 400
    )  # used up
    assert (
        new_client().post("/api/signup/code", json={"email": "mei.ling@example.com"}, headers=H).status_code
        == 400
    )  # taken
    for who in ("MEI.LING@example.com", "meiling"):
        assert (
            new_client()
            .post("/api/login", json={"username": who, "password": "tulip-garden-42"}, headers=H)
            .status_code
            == 200
        ), who
    assert (
        new_client()
        .post("/api/login", json={"username": "meiling", "password": "nope-nope"}, headers=H)
        .status_code
        == 401
    )


def test_existing_user_adds_details_later_and_partner_cannot_see_them(pair):
    a, b = pair
    r = a.patch("/api/me", json={"email": "alice@example.org"}, headers=H)
    assert r.status_code == 200, r.text
    assert r.json()["account"]["email"] == "alice@example.org"
    seen = b.get("/api/me").json()["partner"]
    assert "email" not in seen
    assert b.patch("/api/me", json={"email": "alice@example.org"}, headers=H).status_code == 409
    assert a.patch("/api/me", json={"email": ""}, headers=H).json()["account"]["email"] == ""


def test_google_sign_in_creates_then_reuses_account(client, monkeypatch, new_client):
    from meowfee.services import oauth

    s = client.app.state.settings
    for k, v in {
        "public_url": "https://meowfee.test",
        "google_client_id": "cid",
        "google_client_secret": "sec",
    }.items():
        monkeypatch.setattr(s, k, v)
    claims = {"sub": "g-123", "email": "Sam@gmail.com", "email_verified": True, "name": "Sam"}
    monkeypatch.setattr(oauth, "_exchange_sync", lambda *_: claims)
    assert client.get("/api/signup").json()["providers"] == [{"key": "google", "name": "Google"}]

    def sign_in(link_token=None):
        client.cookies.clear()
        r = client.get(f"/api/oauth/google/start?link={1 if link_token else 0}", follow_redirects=False)
        assert r.status_code == 303 and r.headers["location"].startswith("https://accounts.google.com/")
        state = urllib.parse.parse_qs(urllib.parse.urlparse(r.headers["location"]).query)["state"][0]
        cookie = f"meowfee_oauth={r.cookies['meowfee_oauth']}" + (
            f"; meowfee_session={link_token}" if link_token else ""
        )
        client.cookies.clear()
        r = client.get(
            f"/api/oauth/google/callback?code=x&state={state}",
            headers={"cookie": cookie},
            follow_redirects=False,
        )
        client.cookies.clear()
        return r

    r = sign_in()
    assert r.status_code == 303 and r.headers["location"] == "/", r.headers
    tok = r.cookies["meowfee_session"]
    me = client.get("/api/me", headers={"cookie": f"meowfee_session={tok}"}).json()
    assert me["account"]["email"] == "sam@gmail.com" and me["account"]["has_password"] is False
    assert me["account"]["linked"][0]["provider"] == "google"
    assert me["account"]["terms_version"] is None  # agrees on a one-time screen in the app
    client.cookies.clear()
    r2 = sign_in()  # same Google account → same meowfee account
    uid2 = client.get(
        "/api/me", headers={"cookie": f"meowfee_session={r2.cookies['meowfee_session']}"}
    ).json()["user"]["id"]
    client.cookies.clear()
    assert uid2 == me["user"]["id"]
    # a bad state is refused
    client.cookies.clear()
    bad = client.get("/api/oauth/google/callback?code=x&state=nope", follow_redirects=False)
    assert "signin_error" in bad.headers["location"]

    # linking Google to an existing account
    claims.update(sub="g-999", email="other@gmail.com")
    c = user("linker")
    r = sign_in(link_token=c.token)
    assert r.headers["location"] == "/#/settings/account", r.headers
    assert c.get("/api/me").json()["account"]["linked"][0]["email"] == "other@gmail.com"
    assert c.delete("/api/oauth/google", headers=H).json()["account"]["linked"] == []


def test_settings_follow_the_account_and_stay_private(pair):
    a, b = pair
    prefs = {"meowfee.sound": '{"music": true, "style": "jazz"}', "meowfee.lang": "zh"}
    assert a.patch("/api/me", json={"profile": {"prefs": prefs}}, headers=H).status_code == 200
    assert a.get("/api/me").json()["account"]["prefs"] == prefs
    assert "prefs" not in a.get("/api/me").json()["user"]["profile"]
    assert "prefs" not in b.get("/api/me").json()["partner"]["profile"]  # your partner never gets them


def test_profile_keeps_holidays_you_skip():
    """Calendar → Holidays: the holidays your work doesn't give you are saved as a list."""
    c = user("hol")
    r = c.patch(
        "/api/me",
        json={
            "profile": {
                "holiday_country": "MY",
                "holiday_region": "Selangor",
                "holiday_skip": ["Diwali", "Thaipusam"],
            }
        },
        headers=H,
    )
    assert r.status_code == 200, r.text
    assert r.json()["user"]["profile"]["holiday_skip"] == ["Diwali", "Thaipusam"]
