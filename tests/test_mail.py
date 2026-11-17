"""Email: verify your address, forgot password, and the reset link."""

import re

from meowfee.services import mail

from .conftest import H, user


def _last(to):
    return next(m for m in reversed(mail.SENT) if m["to"] == to)


def test_verify_email_with_a_code(pair):
    a, _ = pair
    a.patch("/api/me", json={"email": "ana.verify@example.com"}, headers=H)
    assert a.get("/api/me").json()["account"]["email_verified"] is False
    assert a.post("/api/me/email/send-code", headers=H).status_code == 200
    code = re.search(r"\b(\d{6})\b", _last("ana.verify@example.com")["text"]).group(1)
    assert (
        a.post(
            "/api/me/email/verify", json={"code": "000000" if code != "000000" else "111111"}, headers=H
        ).status_code
        == 400
    )
    assert a.post("/api/me/email/verify", json={"code": code}, headers=H).json()["verified"] is True
    assert a.get("/api/me").json()["account"]["email_verified"] is True
    # changing the address needs verifying again
    a.patch("/api/me", json={"email": "ana.new@example.com"}, headers=H)
    assert a.get("/api/me").json()["account"]["email_verified"] is False


def test_forgot_and_reset_password_with_a_code(new_client):
    c = user("forgetful")
    c.patch("/api/me", json={"email": "forgetful@example.com"}, headers=H)
    other = new_client()
    before = len(mail.SENT)
    # same answer for a real and a made-up account
    assert other.post("/api/password/forgot", json={"who": "nobody-here@example.com"}, headers=H).json() == {
        "ok": True
    }
    assert len(mail.SENT) == before
    assert other.post("/api/password/forgot", json={"who": "forgetful@example.com"}, headers=H).json() == {
        "ok": True
    }
    code = re.search(r"\b(\d{6})\b", _last("forgetful@example.com")["text"]).group(1)
    who = "forgetful@example.com"
    wrong = "000000" if code != "000000" else "111111"
    assert (
        other.post(
            "/api/password/reset",
            json={"who": who, "code": wrong, "password": "new-garden-path-7"},
            headers=H,
        ).status_code
        == 400
    )
    assert (
        other.post(
            "/api/password/reset", json={"who": who, "code": code, "password": "password123"}, headers=H
        ).status_code
        == 400
    )  # too common
    assert (
        other.post(
            "/api/password/reset", json={"who": who, "code": code, "password": "new-garden-path-7"}, headers=H
        ).status_code
        == 200
    )
    assert c.get("/api/me").status_code == 401  # old sessions are signed out
    assert (
        other.post(
            "/api/password/reset", json={"who": who, "code": code, "password": "another-path-88"}, headers=H
        ).status_code
        == 400
    )  # once only
    assert (
        new_client()
        .post("/api/login", json={"username": who, "password": "new-garden-path-7"}, headers=H)
        .status_code
        == 200
    )
