"""Sign-in / sign-up errors name the field they're about, so the form can show
them under the right input; and sign-up records the age + terms agreement."""

import re

from meowfee.services import accounts, mail

from .conftest import H, _seq, user

PW = "tulip-garden-42"


def _body(**over):
    n = next(_seq)
    return {
        "username": f"field{n}",
        "password": PW,
        "display_name": "Field",
        "accept_terms": True,
        **over,
    }


def _email_on(client, monkeypatch):
    for k, v in {"smtp_host": "smtp.test", "smtp_user": "bot@test", "smtp_password": "x"}.items():
        monkeypatch.setattr(client.app.state.settings, k, v)


def test_signup_needs_the_age_and_terms_agreement(new_client):
    body = _body()
    r = new_client().post("/api/register", json={**body, "accept_terms": False}, headers=H)
    assert r.status_code == 400 and r.json()["field"] == "accept_terms"
    r = new_client().post(
        "/api/register", json={k: v for k, v in body.items() if k != "accept_terms"}, headers=H
    )
    assert r.json()["field"] == "accept_terms"
    # nothing was created: the same username is still free
    c = new_client()
    assert c.post("/api/register", json=body, headers=H).status_code == 200
    acc = c.get("/api/me").json()["account"]
    assert acc["terms_version"] == acc["terms_current"] == "2026-11-19"


def test_signup_field_errors(new_client):
    first = _body(email=f"taken{next(_seq)}@example.com")
    assert new_client().post("/api/register", json=first, headers=H).status_code == 200
    cases = [
        (_body(username=first["username"]), 409, "username"),
        (_body(email=first["email"].upper()), 409, "email"),
        (_body(email="not-an-email"), 400, "email"),
        (_body(password="password123"), 400, "password"),
        (_body(username="samepw9", password="samepw9-is-me"), 400, "password"),
        (_body(password="short"), 422, "password"),  # caught by validation
        (_body(username="no spaces!"), 422, "username"),
    ]
    for body, status, field in cases:
        r = new_client().post("/api/register", json=body, headers=H)
        assert (r.status_code, r.json().get("field")) == (status, field), (body, r.text)
        assert r.json()["detail"]


def test_invite_code_errors_point_at_the_code(client, monkeypatch, new_client):
    s = client.app.state.settings
    monkeypatch.setattr(s, "registration", "code")
    monkeypatch.setattr(s, "registration_code", "let-us-in")
    for code in ("", "wrong"):
        r = new_client().post("/api/register", json=_body(invite_code=code), headers=H)
        assert r.status_code == 403 and r.json()["field"] == "invite_code", r.text
    assert (
        new_client().post("/api/register", json=_body(invite_code="let-us-in"), headers=H).status_code == 200
    )


def test_sign_in_error_never_says_which_part_was_wrong(new_client):
    c = user("signin")
    name = c.get("/api/me").json()["user"]["username"]
    wrong_pw = new_client().post("/api/login", json={"username": name, "password": "nope-nope"}, headers=H)
    no_user = new_client().post(
        "/api/login", json={"username": "nobody-at-all-here", "password": "nope-nope"}, headers=H
    )
    assert wrong_pw.status_code == no_user.status_code == 401
    assert wrong_pw.json() == no_user.json()
    assert wrong_pw.json()["field"] == "password"


def test_validation_errors_name_the_field(new_client):
    r = new_client().post("/api/login", json={"password": "x"}, headers=H)
    assert r.status_code == 422 and r.json()["field"] == "username"


def test_errors_without_a_field_have_no_field(new_client):
    r = new_client().post("/api/register", json=_body(), headers={})  # no app header
    assert r.status_code == 403 and "field" not in r.json()


def test_signup_code_checks_the_form_before_emailing(client, monkeypatch, new_client):
    taken = user("codecheck").get("/api/me").json()["user"]["username"]
    _email_on(client, monkeypatch)
    before = len(mail.SENT)
    email = f"step1-{next(_seq)}@example.com"
    for extra, field in (
        ({"username": taken}, "username"),
        ({"password": "password123"}, "password"),
        ({"accept_terms": False}, "accept_terms"),
        ({"email": "nope"}, "email"),
    ):
        r = new_client().post("/api/signup/code", json={"email": email, **extra}, headers=H)
        assert r.status_code in (400, 409) and r.json()["field"] == field, r.text
    assert len(mail.SENT) == before  # nothing went out

    body = _body(email=email)
    c = new_client()
    step1 = {k: body[k] for k in ("email", "username", "password", "accept_terms")}
    assert c.post("/api/signup/code", json=step1, headers=H).status_code == 200
    code = re.search(r"\b(\d{6})\b", mail.SENT[-1]["text"]).group(1)
    wrong = "000000" if code != "000000" else "111111"
    r = c.post("/api/register", json={**body, "email_code": wrong}, headers=H)
    assert r.status_code == 400 and r.json()["field"] == "email_code"
    r = c.post("/api/register", json=body, headers=H)
    assert r.status_code == 400 and r.json()["field"] == "email_code"  # no code typed
    assert c.post("/api/register", json={**body, "email_code": code}, headers=H).status_code == 200


def test_signup_code_in_invite_mode_needs_the_invite(client, monkeypatch, new_client):
    _email_on(client, monkeypatch)
    s = client.app.state.settings
    monkeypatch.setattr(s, "registration", "code")
    monkeypatch.setattr(s, "registration_code", "let-us-in")
    r = new_client().post("/api/signup/code", json={"email": "inv@example.com"}, headers=H)
    assert r.status_code == 403 and r.json()["field"] == "invite_code"


def test_reset_errors_point_at_the_code_and_password(new_client):
    c = user("resetfield")
    em = f"resetfield{next(_seq)}@example.com"
    c.patch("/api/me", json={"email": em}, headers=H)
    other = new_client()
    other.post("/api/password/forgot", json={"who": em}, headers=H)
    code = re.search(r"\b(\d{6})\b", next(m for m in reversed(mail.SENT) if m["to"] == em)["text"]).group(1)
    wrong = "000000" if code != "000000" else "111111"
    r = other.post(
        "/api/password/reset", json={"who": em, "code": wrong, "password": "new-garden-77"}, headers=H
    )
    assert r.status_code == 400 and r.json()["field"] == "code"
    r = other.post(
        "/api/password/reset", json={"who": em, "code": code, "password": "password123"}, headers=H
    )
    assert r.status_code == 400 and r.json()["field"] == "password"
    r = other.post(
        "/api/password/reset",
        json={"who": "nobody@example.com", "code": code, "password": "new-garden-77"},
        headers=H,
    )
    assert r.status_code == 400 and r.json()["field"] == "code"


def test_accept_new_terms_once(monkeypatch):
    c = user("terms")
    monkeypatch.setattr(accounts, "TERMS_VERSION", "2099-01-01")  # the terms changed
    acc = c.get("/api/me").json()["account"]
    assert acc["terms_version"] == "2026-11-19" and acc["terms_current"] == "2099-01-01"
    r = c.post("/api/me/terms", json={"accept": False}, headers=H)
    assert r.status_code == 400 and r.json()["field"] == "accept"
    assert c.post("/api/me/terms", json={"accept": True}, headers={}).status_code == 403  # app header
    acc = c.post("/api/me/terms", json={"accept": True}, headers=H).json()["account"]
    assert acc["terms_version"] == "2099-01-01"
