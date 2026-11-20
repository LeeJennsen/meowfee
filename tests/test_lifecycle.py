"""Welcome, tip and "we miss you" emails, and turning them off."""

import re
from datetime import timedelta

from sqlalchemy import update

from meowfee.core.time import utcnow
from meowfee.db import User
from meowfee.services import lifecycle, mail

from .conftest import H, user


def _run(client, now=None):
    from meowfee.services.context import Ctx

    st = client.app.state

    async def go():
        async with st.db.session() as s:
            return await lifecycle.run(
                Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter), now
            )

    return client.portal.call(go)


def _db(client, fn):
    st = client.app.state

    async def go():
        async with st.db.session() as s:
            await fn(s)
            await s.commit()

    client.portal.call(go)


def _verified(client, name):
    c = user(name)
    email = f"{name}{id(c)}@example.com"
    c.patch("/api/me", json={"email": email}, headers=H)
    _db(client, lambda s: s.execute(update(User).where(User.email == email).values(email_verified=True)))
    return c, email


def _mails(to):
    return [m["subject"] for m in mail.SENT if m["to"] == to]


def test_welcome_then_tips_then_nothing_unverified(client):
    _, email = _verified(client, "welc")
    nobody = user("unver")
    nobody.patch("/api/me", json={"email": "unver@example.com"}, headers=H)  # not verified
    _run(client)
    assert any("Welcome" in s for s in _mails(email))
    assert not _mails("unver@example.com")
    n = len(_mails(email))
    _run(client)
    assert len(_mails(email)) == n  # once
    _run(client, utcnow() + timedelta(days=3))
    assert any("Share where you are" in s for s in _mails(email))


def test_inactive_for_a_week_and_opt_out(client):
    _, email = _verified(client, "away")
    _run(client)
    later = utcnow() + timedelta(days=8)
    _run(client, later)
    assert any("miss you" in s for s in _mails(email))
    n = len(_mails(email))
    _run(client, later + timedelta(days=1))
    assert len(_mails(email)) == n  # one nudge per absence
    d, email2 = _verified(client, "quiet")
    assert d.patch("/api/me", json={"profile": {"emails_off": True}}, headers=H).status_code == 200
    _run(client)
    assert not _mails(email2)


def test_unsubscribe_link_and_server_only_log(client):
    c, email = _verified(client, "unsub")
    client.app.state.settings.public_url = "https://meow.example"
    try:
        _run(client)
    finally:
        client.app.state.settings.public_url = None
    text = next(m["text"] for m in mail.SENT if m["to"] == email)
    link = re.search(r"https://meow\.example(/api/emails/off\?\S+)", text).group(1)
    assert client.get(link.replace("t=", "t=x")).status_code == 400
    assert client.get(link).status_code == 200
    assert c.get("/api/me").json()["user"]["profile"].get("emails_off") is True
    c.patch("/api/me", json={"profile": {"mail_log": {"welcome": 0}}}, headers=H)  # ignored
    assert c.get("/api/me").json()["user"]["profile"]["mail_log"].get("welcome")
