"""Welcome, tip and "we miss you" emails, and turning them off."""

import itertools
import re
from datetime import timedelta

import pytest
from sqlalchemy import delete, select, update

from meowfee.core.time import utcnow
from meowfee.db import ActivityDay, Session, User
from meowfee.services import lifecycle, mail

from .conftest import H, user


@pytest.fixture
def outbox(monkeypatch):
    """Every email sent, with its headers, without the 20-message cap of `mail.SENT`."""
    box: list[dict] = []

    async def fake(settings, to, subject, text, html_body, headers=None):
        box.append({"to": to, "subject": subject, "text": text, "headers": headers or {}})

    monkeypatch.setattr(mail, "deliver", fake)
    monkeypatch.setattr(lifecycle, "BATCH", 100_000)  # other tests' people must not crowd ours out
    return box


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
            out = await fn(s)
            await s.commit()
            return out

    return client.portal.call(go)


def _account(client, name, *, age_days=0, verified=True):
    """A person with an email address, made `age_days` ago."""
    c = user(name)
    uid = c.get("/api/me").json()["user"]["id"]
    email = f"{name}{uid}@example.com"
    assert c.patch("/api/me", json={"email": email}, headers=H).status_code == 200
    made = utcnow() - timedelta(days=age_days)
    _db(
        client,
        lambda s: s.execute(
            update(User).where(User.id == uid).values(email_verified=verified, created_at=made)
        ),
    )
    return c, uid, email


def _verify(client, uid):
    _db(client, lambda s: s.execute(update(User).where(User.id == uid).values(email_verified=True)))


def _active_on(client, uid, when):
    async def go(s):
        day = when.date().isoformat()
        if not await s.get(ActivityDay, (uid, day)):
            s.add(ActivityDay(user_id=uid, day=day, platform="web"))

    _db(client, go)


def _last_active(client, uid, when):
    """Make `when` their last activity, as if they signed out then (sessions are deleted on logout)."""

    async def go(s):
        await s.execute(delete(Session).where(Session.user_id == uid))
        await s.execute(delete(ActivityDay).where(ActivityDay.user_id == uid))
        s.add(ActivityDay(user_id=uid, day=when.date().isoformat(), platform="web"))

    _db(client, go)


def _log(client, uid):
    async def go(s):
        return dict(
            ((await s.scalar(select(User.profile).where(User.id == uid))) or {}).get("mail_log") or {}
        )

    return _db(client, go)


NAMES = {
    "Welcome to": "welcome",
    "Share where": "tip1",
    "Chat, call": "tip2",
    "Plan your life": "tip3",
    "miss you": "inactive",
}


def _kinds(box, email):
    """Which lifecycle emails this address got, in order (codes and alerts left out)."""
    return [v for m in box if m["to"] == email for k, v in NAMES.items() if k in m["subject"]]


def test_new_accounts_get_spaced_tips_and_old_ones_no_burst(client, outbox, monkeypatch):
    t0 = utcnow()
    monkeypatch.setattr(lifecycle, "LIVE_FROM", (t0 - timedelta(days=15)).replace(tzinfo=None))
    _, new_id, new = _account(client, "fresh")
    _, _, recent_old = _account(client, "before", age_days=20)  # in the window, but made before launch
    _, _, old = _account(client, "aged", age_days=45)
    _, late_id, late = _account(client, "late", age_days=10, verified=False)
    _, _, unver = _account(client, "unver", verified=False)

    # deploy: several runs in a row, ten minutes apart
    for i in range(4):
        _run(client, t0 + timedelta(minutes=10 * i))
    assert _kinds(outbox, new) == ["welcome"]
    assert _kinds(outbox, recent_old) == []
    assert _kinds(outbox, old) == []
    assert _kinds(outbox, late) == []
    assert _kinds(outbox, unver) == []

    _verify(client, late_id)  # a late verifier: one welcome, no tips straight after
    for i in range(4):
        _run(client, t0 + timedelta(hours=1, minutes=10 * i))
    assert _kinds(outbox, late) == ["welcome"]
    assert _kinds(outbox, new) == ["welcome"]

    # the new person keeps using Meowfee; each tip waits for its gap after the previous email
    for d in range(16):
        _active_on(client, new_id, t0 + timedelta(days=d))
        _active_on(client, late_id, t0 + timedelta(days=d))
    expected = {
        1: ["welcome"],
        2: ["welcome", "tip1"],  # 2 days after the welcome
        4: ["welcome", "tip1"],
        5: ["welcome", "tip1", "tip2"],  # 3 days after tip 1
        8: ["welcome", "tip1", "tip2"],
        9: ["welcome", "tip1", "tip2", "tip3"],  # 4 days after tip 2
        15: ["welcome", "tip1", "tip2", "tip3"],
    }
    for d in range(1, 16):
        for i in range(3):  # several runs a day never send more than one
            _run(client, t0 + timedelta(days=d, minutes=1 + 10 * i))
        if d in expected:
            assert _kinds(outbox, new) == expected[d], d
    # never two emails within a day
    stamps = sorted(v for k, v in _log(client, new_id).items() if k != "unsub")
    assert all(b - a >= 86_400 for a, b in itertools.pairwise(stamps))

    # the late verifier (made 10 days before deploy) gets tips until the 30-day window closes
    assert _kinds(outbox, late) == ["welcome", "tip1", "tip2", "tip3"]
    # accounts from before the launch never get a welcome or tips; only the one "we miss you"
    # once they've been away a week (they stopped using Meowfee on deploy day)
    assert _kinds(outbox, recent_old) == ["inactive"]
    assert _kinds(outbox, old) == ["inactive"]
    assert _kinds(outbox, unver) == []


def test_accounts_before_launch_get_no_welcome_or_tips(client, outbox, monkeypatch):
    t0 = utcnow()
    monkeypatch.setattr(lifecycle, "LIVE_FROM", (t0 + timedelta(hours=1)).replace(tzinfo=None))
    _, _, email = _account(client, "prelaunch")
    for d in range(12):
        _run(client, t0 + timedelta(days=d % 3, minutes=d))
    assert _kinds(outbox, email) == []


def test_inactive_any_age_once_per_absence_even_after_signing_out(client, outbox):
    t0 = utcnow()
    _, uid, email = _account(client, "away", age_days=200)  # old accounts count too
    _last_active(client, uid, t0 - timedelta(days=10))  # signed out (no sessions) 10 days ago
    _, gone_id, gone = _account(client, "gone", age_days=300)
    _last_active(client, gone_id, t0 - timedelta(days=70))  # gave up on them
    _, here_id, here = _account(client, "here", age_days=300)
    _last_active(client, here_id, t0 - timedelta(days=2))

    _run(client, t0)
    assert _kinds(outbox, email) == ["inactive"]
    assert _kinds(outbox, gone) == []
    assert _kinds(outbox, here) == []
    for d in (1, 3, 6):
        _run(client, t0 + timedelta(days=d))
    assert _kinds(outbox, email) == ["inactive"]  # one nudge per absence
    assert _kinds(outbox, gone) == []

    _active_on(client, uid, t0 + timedelta(days=7))  # came back, then left again
    _run(client, t0 + timedelta(days=10))
    assert _kinds(outbox, email) == ["inactive"]
    _run(client, t0 + timedelta(days=16))
    assert _kinds(outbox, email) == ["inactive", "inactive"]
    assert _kinds(outbox, here) == ["inactive"]  # quiet for a week by now, nudged once


def test_opt_out(client, outbox):
    d, _, email = _account(client, "quiet")
    assert d.patch("/api/me", json={"profile": {"emails_off": True}}, headers=H).status_code == 200
    _run(client)
    assert _kinds(outbox, email) == []


def test_mail_log_and_token_stay_on_the_server(client, outbox, pair):
    a, b = pair
    uid = a.get("/api/me").json()["user"]["id"]
    email = f"pairmail{uid}@example.com"
    a.patch("/api/me", json={"email": email}, headers=H)
    _db(client, lambda s: s.execute(update(User).where(User.id == uid).values(email_verified=True)))
    client.app.state.settings.public_url = "https://meow.example"
    try:
        _run(client)
    finally:
        client.app.state.settings.public_url = None
    log = _log(client, uid)
    assert log.get("welcome") and log.get("unsub")
    mine = a.get("/api/me").json()
    assert "unsub" not in mine["user"]["profile"].get("mail_log", {})
    assert log["unsub"] not in str(mine)
    theirs = b.get("/api/me").json()
    assert "mail_log" not in theirs["partner"]["profile"]
    assert log["unsub"] not in str(theirs)
    a.patch("/api/me", json={"profile": {"mail_log": {"welcome": 0}}}, headers=H)  # ignored
    assert _log(client, uid)["welcome"] == log["welcome"]


def test_unsubscribe_needs_a_confirmed_post(client, outbox):
    c, uid, email = _account(client, "unsub")
    client.app.state.settings.public_url = "https://meow.example"
    try:
        _run(client)
    finally:
        client.app.state.settings.public_url = None
    msg = next(m for m in outbox if m["to"] == email and "Welcome" in m["subject"])
    link = re.search(r"https://meow\.example(/api/emails/off\?\S+)", msg["text"]).group(1)
    assert msg["headers"]["List-Unsubscribe"] == f"<https://meow.example{link}>"
    assert msg["headers"]["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"

    bad = re.sub(r"t=[^&]+", "t=wrong", link)
    assert client.get(bad).status_code == 400
    assert client.post(bad).status_code == 400
    page = client.get(link)  # a link scanner opening it changes nothing
    assert page.status_code == 200 and 'method="post"' in page.text
    assert not c.get("/api/me").json()["user"]["profile"].get("emails_off")
    r = client.post(link, data={"List-Unsubscribe": "One-Click"})
    assert r.status_code == 200
    assert c.get("/api/me").json()["user"]["profile"].get("emails_off") is True
    assert uid
