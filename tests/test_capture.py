"""Automatic transactions from bank, card and e-wallet alerts: the reader, the capture
link (Android notifications, iPhone Wallet shortcut), email forwarding and pasting."""

from datetime import date

import pytest

from meowfee.finance.alerts import parse, reported_balance

from .conftest import H

T = date(2026, 11, 20)


@pytest.mark.parametrize(
    ("text", "app", "amount", "cur", "who", "card"),
    [
        ("RM12.30 was charged to your card ending 1234 at STARBUCKS KLCC on 20/11/2026", "", -12.3, "MYR", "STARBUCKS KLCC", "1234"),
        ("CIMB: Card ending 5678 was used for RM45.90 at GRABFOOD on 19-11-2026", "", -45.9, "MYR", "GRABFOOD", "5678"),
        ("You've paid RM5.00 to KEDAI MAJU", "my.com.tngdigital.ewallet", -5.0, "MYR", "KEDAI MAJU", None),
        ("Amount: SGD12.30\nFrom: DBS/POSB card ending 4321\nTo: STARBUCKS", "", -12.3, "SGD", "STARBUCKS", "4321"),
        ("A transaction of SGD 88.00 was made with your UOB Card ending 1111 on 18/11/26 at FAIRPRICE FINEST.", "", -88.0, "SGD", "FAIRPRICE FINEST", "1111"),
        ("Transaksi Rp50.000 di INDOMARET dgn Kartu Kredit BCA 1234", "", -50000.0, "IDR", "INDOMARET", "1234"),
        ("Pembayaran Rp25.000 ke Kopi Kenangan berhasil", "com.gojek.app", -25000.0, "IDR", "Kopi Kenangan", None),
        ("You have received RM100.00 from ALI BIN ABU via DuitNow", "", 100.0, "MYR", "ALI BIN ABU", None),
        ("m-BCA: Dana masuk Rp 1.000.000,00 dari BUDI SANTOSO", "", 1000000.0, "IDR", "BUDI SANTOSO", None),
        ("Reload of RM50.00 successful. Balance RM120.00", "my.com.tngdigital.ewallet", 50.0, "MYR", "", None),
        ("Your OCBC card ending 9999 has been charged SGD 1,234.50 at SINGAPORE AIRLINES on 15/11/2026.", "", -1234.5, "SGD", "SINGAPORE AIRLINES", "9999"),
    ],
)  # fmt: skip
def test_reads_alerts(text, app, amount, cur, who, card):
    r = parse(text, app=app, today=T)
    assert r is not None
    assert (r["amount"], r["currency"], r["merchant"], r["card"]) == (amount, cur, who, card)


@pytest.mark.parametrize(
    "text",
    [
        "Your OTP for RM12.00 payment is 123456. Do not share.",
        "Your card ending 1234 transaction of RM50 was declined",
        "Get up to 50% cashback on RM10 reloads! T&C apply",
        "Your statement is ready. Minimum payment RM50.00 due 25/11",
        "See you at 8!",
    ],
)
def test_ignores_what_isnt_a_payment(text):
    assert parse(text, today=T) is None


def test_alert_dates():
    assert parse("RM5.00 spent at A on 18/11/2026", today=T)["date"] == date(2026, 11, 18)
    assert parse("RM5.00 spent at A on 18 Nov", today=T)["date"] == date(2026, 11, 18)
    assert parse("RM5.00 spent at A on 01/01/2020", today=T)["date"] == T  # too old: today


def _setup(c):
    c.post("/api/items/fincfg", json={"base_currency": "MYR"}, headers=H)
    card = c.post(
        "/api/items/account",
        json={"name": "Visa", "type": "card", "institution": "Maybank", "cards": ["1234"]},
        headers=H,
    ).json()
    tng = c.post(
        "/api/items/account", json={"name": "Touch 'n Go", "type": "ewallet", "inst": "tng"}, headers=H
    ).json()
    bank = c.post(
        "/api/items/account", json={"name": "Savings", "type": "bank", "inst": "cimb"}, headers=H
    ).json()
    return card["id"], tng["id"], bank["id"]


def _tx(c):
    return {x["id"]: x for x in c.get("/api/items/expense").json()}


def test_capture_link_end_to_end(pair, client):
    a, b = pair
    card, _tng, bank = _setup(a)
    assert a.get("/api/capture").json()["on"] is False
    link = a.post("/api/capture/link", json={"account": bank}, headers=H).json()
    assert link["on"] and link["url"].endswith(f"/hooks/capture/{link['token']}")
    url = "/hooks/capture/" + link["token"]

    # Android: a card notification -> the card account, categorised, no session needed
    r = client.post(
        url,
        json={
            "app": "com.maybank2u.m2umobile",
            "title": "Maybank",
            "text": "RM12.30 was charged to your card ending 1234 at STARBUCKS",
        },
    )
    assert r.status_code == 200, r.text
    assert r.json()["added"] is True
    tx = _tx(a)
    got = next(x for x in tx.values() if x.get("title") == "STARBUCKS")
    assert (got["type"], got["amount"], got["account"], got["cat"], got["captured"]) == (
        "expense",
        12.3,
        card,
        "Food",
        "notification",
    )
    # the partner sees it like any other transaction
    assert any(x.get("title") == "STARBUCKS" for x in b.get("/api/items/expense").json())

    # the same purchase again from email: added once
    r = client.post(
        url,
        content="Your card ending 1234: RM12.30 was charged at STARBUCKS",
        headers={"content-type": "text/plain"},
    )
    assert r.json()["added"] is False and r.json()["duplicate"] is True

    # an e-wallet notification -> the e-wallet, from the app that sent it
    r = client.post(
        url, json={"app": "my.com.tngdigital.ewallet", "text": "You've paid RM5.00 to KEDAI MAJU"}
    ).json()
    assert r["added"] and r["account_name"] == "Touch 'n Go"

    # iPhone Shortcut (Wallet transaction): nothing names the account -> your usual one
    r = client.post(url, json={"merchant": "Jaya Grocer", "amount": "RM23.50", "card": "Apple Card"}).json()
    assert r["added"] and r["account_name"] == "Savings" and r["cat"] == "Groceries"

    # a code or a promotion adds nothing
    r = client.post(url, json={"text": "Your TAC is 123456 for RM100 transfer. Do not share"}).json()
    assert r["added"] is False
    events = a.get("/api/capture").json()["events"]
    assert [e["result"] for e in events][:2] == ["ignored", "added"]

    # a transaction you typed in yourself is linked, not added twice
    typed = a.post(
        "/api/items/expense",
        json={"type": "expense", "amount": 30, "title": "lunch", "account": bank, "date": "2026-11-20"},
        headers=H,
    ).json()
    n = len(_tx(a))
    r = client.post(
        url,
        json={"text": "CIMB: RM30.00 was debited from your account for payment to NASI KANDAR on 20/11/2026"},
    ).json()
    assert r["linked"] == typed["id"] and len(_tx(a)) == n

    # a wrong or old link does nothing
    assert (
        client.post("/hooks/capture/notarealtokenatall", json={"text": "RM1 spent at X"}).status_code == 404
    )
    old = link["token"]
    a.post("/api/capture/link", json={}, headers=H)
    assert client.post(f"/hooks/capture/{old}", json={"text": "RM1 spent at X"}).status_code == 404
    a.delete("/api/capture/link", headers=H)
    assert a.get("/api/capture").json()["on"] is False


def test_paste_an_alert(pair):
    a, _ = pair
    _, tng, _ = _setup(a)
    dry = a.post(
        "/api/capture/paste", json={"text": "You've paid RM8.00 to MAMAK ALI", "dry": True}, headers=H
    ).json()
    assert dry["parsed"]["amount"] == -8.0 and dry["parsed"]["merchant"] == "MAMAK ALI"
    r = a.post(
        "/api/capture/paste", json={"text": "You've paid RM8.00 to MAMAK ALI", "account": tng}, headers=H
    ).json()
    assert r["added"] and r["account"] == tng and r["cat"] == "Food"
    assert a.post("/api/capture/paste", json={"text": "hello"}, headers=H).json()["added"] is False


@pytest.mark.parametrize(
    ("text", "bal"),
    [
        ("Reload of RM50.00 successful. Balance RM120.00", 120.0),
        ("You've paid RM5.00 to KEDAI MAJU. Bal: RM1,234.56", 1234.56),
        ("Pembayaran RM12.00 berjaya. Baki RM88.10", 88.1),
        ("RM12.30 was charged to your card ending 1234. Available limit RM5,000.00", None),
        ("You've paid RM5.00 to KEDAI MAJU", None),
    ],
)
def test_reported_balance(text, bal):
    assert reported_balance(text) == bal


def test_alerts_stamp_sync_time_and_follow_the_bank(pair):
    a, _ = pair
    _, tng, bank = _setup(a)
    a.patch(f"/api/items/account/{tng}", json={"auto_balance": True}, headers=H).raise_for_status()
    a.post(
        "/api/capture/paste",
        json={"text": "You've paid RM5.00 to KEDAI MAJU. Balance RM95.00", "account": tng},
        headers=H,
    )
    a.post(
        "/api/capture/paste",
        json={"text": "You've paid RM7.00 to KOPI. Balance RM300.00", "account": bank},
        headers=H,
    )
    accs = {x["id"]: x for x in a.get("/api/items/account").json()}
    assert accs[tng]["synced_at"] and accs[tng]["reported_balance"] == 95.0 and accs[tng]["reported_at"]
    # a wallet that doesn't follow the bank only records when it last synced
    assert accs[bank]["synced_at"] and "reported_balance" not in accs[bank]


EMAIL = b"""From: DBS Alerts <ibanking.alert@dbs.com>
To: someone@gmail.com
Subject: Card Transaction Alert
Content-Type: text/html; charset=utf-8

<html><body><table><tr><td>Amount:</td><td>SGD12.30</td></tr>
<tr><td>From:</td><td>DBS/POSB card ending 4321</td></tr>
<tr><td>To:</td><td>TOAST BOX</td></tr></table></body></html>
"""

CONFIRM = b"""From: Gmail Team <forwarding-noreply@google.com>
Subject: (#123456789) Gmail Forwarding Confirmation - Receive Mail from someone@gmail.com
Content-Type: text/plain

Confirmation code: 123456789
To allow, click https://mail-settings.google.com/mail/vf-abc
"""


def test_email_forwarding(pair, client):
    a, _ = pair
    a.post("/api/items/fincfg", json={"base_currency": "SGD"}, headers=H)
    a.post(
        "/api/items/account",
        json={"name": "DBS card", "type": "card", "inst": "dbs", "cards": ["4321"]},
        headers=H,
    )
    s = client.app.state.settings
    s.email_capture_domain, s.email_hook_secret = "in.example.com", "s3cret"
    try:
        link = a.post("/api/capture/link", json={}, headers=H).json()
        assert link["email"] == f"{link['token']}@in.example.com"
        hdr = {"x-meowfee-hook": "s3cret", "x-meowfee-to": link["email"], "content-type": "message/rfc822"}
        assert (
            client.post("/hooks/email", content=EMAIL, headers={**hdr, "x-meowfee-hook": "wrong"}).status_code
            == 404
        )
        r = client.post("/hooks/email", content=EMAIL, headers=hdr)
        assert r.status_code == 200, r.text
        assert r.json()["added"] is True
        got = next(x for x in a.get("/api/items/expense").json() if x.get("title") == "TOAST BOX")
        assert got["amount"] == 12.3 and got["currency"] == "SGD" and got["captured"] == "email"
        # Gmail's forwarding confirmation is passed on, with its code
        assert client.post("/hooks/email", content=CONFIRM, headers=hdr).json()["confirm"] is True
        ev = a.get("/api/capture").json()["events"][0]
        assert ev["result"] == "confirm" and ev["code"] == "123456789"
    finally:
        s.email_capture_domain, s.email_hook_secret = "", ""


def test_capture_registration_test_alert_and_status(pair, client):
    """The setup flow the app walks through: make the link, the phone (or the page) sends a test
    alert, status reports it, a real notification marks the phone as seen, turning off stops it."""
    a, _b = pair
    _card, _tng, bank = _setup(a)
    off = a.get("/api/capture").json()
    assert off["on"] is False
    # test before there's a link: a clear error, not a crash
    assert a.post("/api/capture/test", headers=H).status_code == 404

    link = a.post("/api/capture/link", json={"account": bank}, headers=H).json()
    assert link["on"] and len(link["token"]) == 24 and link["tested_at"] is None and link["phone_at"] is None
    url = "/hooks/capture/" + link["token"]

    # the phone's "Send a test alert": recorded, nothing added
    n = len(_tx(a))
    r = client.post(url, json={"test": True, "source": "phone", "app": "com.meowfee.app"})
    assert r.status_code == 200 and r.json()["test"] is True and r.json()["ok"] is True
    st = a.get("/api/capture").json()
    assert st["tested_from"] == "phone" and st["tested_at"] and st["phone_at"]
    assert st["events"][0]["result"] == "test" and st["events"][0]["source"] == "phone"
    assert len(_tx(a)) == n and st["count"] == 0

    # the page's own test (a browser can't reach the phone's listener)
    r = a.post("/api/capture/test", headers=H).json()
    assert r["test"] and r["source"] == "web"
    st = a.get("/api/capture").json()
    assert st["tested_from"] == "web" and st["phone_at"]  # the phone's time is kept

    # an unknown source is never trusted as the phone
    client.post(url, json={"test": "1", "source": "anything"})
    assert a.get("/api/capture").json()["tested_from"] == "link"

    # a real notification: added, and the events kept alongside the test times
    r = client.post(url, json={"app": "com.maybank2u.m2umobile", "source": "notification",
                               "text": "RM8.00 was charged to your card ending 1234 at KOPI"}).json()  # fmt: skip
    assert r["added"] is True
    st = a.get("/api/capture").json()
    assert st["count"] == 1 and st["events"][0]["result"] == "added" and st["tested_at"]

    # a new link: the old token stops working at once
    new = a.post("/api/capture/link", json={}, headers=H).json()
    assert new["token"] != link["token"]
    assert client.post(url, json={"test": True}).status_code == 404
    # turned off: the new one stops too
    assert a.delete("/api/capture/link", headers=H).json() == {"on": False}
    assert client.post("/hooks/capture/" + new["token"], json={"test": True}).status_code == 404
    assert a.get("/api/capture").json()["on"] is False


def test_capture_hook_rejects_bad_tokens(client):
    for bad in ("short", "UPPERCASE" * 3, "a" * 41, "abc-def-ghi-jkl-mno-pqr"):
        assert client.post(f"/hooks/capture/{bad}", json={"test": True}).status_code == 404


# ── DuitNow transfers and moves between your own wallets ─────────────────────
TNG_APP, RYT_APP = "my.com.tngdigital.ewallet", "com.ytldigitalbank.ryt"


def test_reads_duitnow_and_ryt_transfers():
    out = parse(
        "DuitNow Transfer is successful! You have successfully transferred RM 1.00 to LEE JENNSEN.",
        app=TNG_APP,
        today=T,
    )
    assert out is not None
    assert (out["amount"], out["merchant"], out["inst"], out["transfer"]) == (
        -1.0,
        "LEE JENNSEN",
        "tng",
        True,
    )
    got = parse("You've received money! LEE JENNSEN has transferred RM 5.00 to you.", app=TNG_APP, today=T)
    assert (got["amount"], got["merchant"], got["at"]) == (5.0, "LEE JENNSEN", None)
    ryt = parse(
        "Nice! Transfer settled! Hi LEE JENNSEN, You've sent RM5.00 to LEE JENNSEN on 19/11/2026, "
        "12:51 PM (GMT+8) using your Main Account.",
        app=RYT_APP,
        today=T,
    )
    assert (ryt["amount"], ryt["merchant"], ryt["inst"], ryt["date"]) == (
        -5.0,
        "LEE JENNSEN",
        "ryt",
        date(2026, 11, 19),
    )
    assert ryt["at"].isoformat() == "2026-11-19T04:51:00+00:00"
    # a DuitNow QR payment is still spending, not a transfer
    qr = parse("DuitNow QR payment of RM12.00 to KEDAI ABC successful", today=T)
    assert (qr["amount"], qr["merchant"], qr["transfer"]) == (-12.0, "KEDAI ABC", False)


def _wallets(c):
    c.post("/api/items/fincfg", json={"base_currency": "MYR", "own_names": ["Lee Jennsen"]}, headers=H)
    ryt = c.post(
        "/api/items/account", json={"name": "Ryt Main", "type": "bank", "opening": 100}, headers=H
    ).json()
    tng = c.post(
        "/api/items/account",
        json={"name": "Touch 'n Go", "type": "ewallet", "inst": "tng", "opening": 10},
        headers=H,
    ).json()
    link = c.post("/api/capture/link", json={}, headers=H).json()
    return ryt["id"], tng["id"], "/hooks/capture/" + link["token"]


def _balance(c, acc):
    a = next(x for x in c.get("/api/items/account").json() if x["id"] == acc)
    b = a.get("opening", 0)
    for x in c.get("/api/items/expense").json():
        if x.get("account") == acc:
            b += x["amount"] if x["type"] == "income" else -x["amount"]
        if x["type"] == "transfer" and x.get("to_account") == acc:
            b += x["amount"]
    return round(b, 2)


def test_tng_duitnow_transfer_out_is_recorded(pair, client):
    a, _ = pair
    ryt, tng, url = _wallets(a)
    r = client.post(
        url,
        json={
            "app": TNG_APP,
            "title": "DuitNow Transfer is successful!",
            "text": "You have successfully transferred RM 1.00 to LEE JENNSEN.",
        },
    ).json()
    assert r["added"] is True and r["type"] == "transfer"
    (x,) = _tx(a).values()
    assert (x["type"], x["account"], x.get("to_account"), x["amount"]) == ("transfer", tng, None, 1.0)
    assert _balance(a, tng) == 9.0 and _balance(a, ryt) == 100.0
    # the source wallet shows it synced straight away
    accs = {x["id"]: x for x in a.get("/api/items/account").json()}
    assert accs[tng]["synced_at"]
    events = a.get("/api/capture").json()["events"]
    assert events[0]["result"] == "added"


def test_own_transfer_pairs_across_banks_15_minutes_apart(pair, client):
    a, _ = pair
    ryt, tng, url = _wallets(a)
    day = date.today()
    sent = (
        f"Nice! Transfer settled! Hi LEE JENNSEN, You've sent RM5.00 to LEE JENNSEN on "
        f"{day.day}/{day.month}/{day.year}, 12:51 PM (GMT+8) using your Main Account."
    )
    first = client.post(url, json={"app": RYT_APP, "title": "Ryt Bank", "text": sent}).json()
    assert first["added"] is True and first["type"] == "transfer"
    (pending,) = _tx(a).values()
    assert (pending["account"], pending.get("to_account")) == (ryt, None)
    # Touch 'n Go's notification turns up 15 minutes later, at 1:06 PM (GMT+8)
    from datetime import datetime, timedelta, timezone

    late = datetime(day.year, day.month, day.day, 13, 6, tzinfo=timezone(timedelta(hours=8))).timestamp()
    second = client.post(
        url,
        json={
            "app": TNG_APP,
            "title": "You've received money!",
            "text": "LEE JENNSEN has transferred RM 5.00 to you.",
            "when": late,
        },
    ).json()
    assert second["paired"] == pending["id"]
    tx = list(_tx(a).values())
    assert len(tx) == 1  # one transfer: no income or spending added
    x = tx[0]
    assert (x["type"], x["account"], x["to_account"], x["amount"]) == ("transfer", ryt, tng, 5.0)
    assert _balance(a, ryt) == 95.0 and _balance(a, tng) == 15.0
    # the same alert again does not add a second one
    again = client.post(
        url, json={"app": TNG_APP, "text": "LEE JENNSEN has transferred RM 5.00 to you.", "when": late}
    )
    assert again.json()["duplicate"] is True and len(_tx(a)) == 1
    # both wallets synced; the Ryt one found by its name keeps the bank
    accs = {x["id"]: x for x in a.get("/api/items/account").json()}
    assert accs[ryt]["synced_at"] and accs[tng]["synced_at"] and accs[ryt]["inst"] == "ryt"


def test_own_transfers_too_far_apart_stay_separate(pair, client):
    a, _ = pair
    _ryt, tng, url = _wallets(a)
    now = date.today()
    from datetime import datetime, timedelta, timezone

    t0 = datetime(now.year, now.month, now.day, 9, 0, tzinfo=timezone(timedelta(hours=8))).timestamp()
    client.post(url, json={"app": RYT_APP, "text": "You've sent RM7.00 to LEE JENNSEN", "when": t0})
    r = client.post(
        url, json={"app": TNG_APP, "text": "LEE JENNSEN has transferred RM 7.00 to you.", "when": t0 + 3600}
    )
    assert r.json()["added"] is True
    assert len(_tx(a)) == 2 and _balance(a, tng) == 17.0
    # someone else's name is still income, not a transfer
    other = client.post(
        url, json={"app": TNG_APP, "text": "ALI BIN ABU has transferred RM 3.00 to you."}
    ).json()
    assert other["type"] == "income"


def test_partner_alerts_never_touch_your_account(pair):
    """Lee's alerts can't land on, or move the balance of, Jen's own wallet."""
    a, b = pair
    tng = a.post(
        "/api/items/account",
        json={"name": "Jen TNG", "type": "ewallet", "opening": 100, "private": False, "auto_balance": True},
        headers=H,
    ).json()["id"]
    alert = "You've paid RM5.00 to KEDAI MAJU. Balance RM95.00"
    r = b.post("/api/capture/paste", json={"text": alert, "account": tng}, headers=H)
    assert r.status_code != 200 or r.json().get("account") != tng
    r = b.post("/api/capture/paste", json={"text": alert, "app": "my.com.tngdigital.ewallet"}, headers=H)
    assert r.status_code != 200 or r.json().get("account") != tng
    acc = next(x for x in a.get("/api/items/account").json() if x["id"] == tng)
    assert not acc.get("synced_at") and acc.get("reported_balance") is None
    assert all(x.get("account") != tng for x in b.get("/api/items/expense").json())


# ── Ryt Bank's real package (my.rytbank.app) ─────────────────────────────────
RYT_PKG = "my.rytbank.app"


def _myt(day, h, m):
    from datetime import datetime, timedelta, timezone

    return datetime(day.year, day.month, day.day, h, m, tzinfo=timezone(timedelta(hours=8))).timestamp()


def _ryt_sent(day, amount="5.00", at="12:51 PM"):
    return (
        f"Nice! Transfer settled! Hi LEE JENNSEN, You've sent RM{amount} to LEE JENNSEN on "
        f"{day.day}/{day.month}/{day.year}, {at} (GMT+8) using your Main Account."
    )


def test_rytbank_package_is_ryt():
    from meowfee.finance.alerts import app_inst

    assert app_inst(RYT_PKG) == "ryt"
    got = parse(
        "You've received RM5.00 from LEE JENNSEN on 20/11/2026, 1:02 PM (GMT+8).", app=RYT_PKG, today=T
    )
    assert (got["amount"], got["merchant"], got["inst"]) == (5.0, "LEE JENNSEN", "ryt")
    assert got["at"].isoformat() == "2026-11-20T05:02:00+00:00"


def test_rytbank_app_transfer_pairs_with_tng_incoming(pair, client):
    a, _ = pair
    ryt, tng, url = _wallets(a)
    day = date.today()
    first = client.post(url, json={"app": RYT_PKG, "title": "Ryt Bank", "text": _ryt_sent(day)}).json()
    assert first["added"] is True and first["type"] == "transfer"
    (pending,) = _tx(a).values()
    second = client.post(
        url,
        json={
            "app": TNG_APP,
            "title": "You've received money!",
            "text": "LEE JENNSEN has transferred RM 5.00 to you.",
            "when": _myt(day, 12, 58),
        },
    ).json()
    assert second["paired"] == pending["id"]
    (x,) = _tx(a).values()
    assert (x["type"], x["account"], x["to_account"], x["amount"]) == ("transfer", ryt, tng, 5.0)
    assert _balance(a, ryt) == 95.0 and _balance(a, tng) == 15.0


def test_rytbank_app_transfer_alone_is_recorded(pair, client):
    a, _ = pair
    ryt, tng, url = _wallets(a)
    day = date.today()
    r = client.post(url, json={"app": RYT_PKG, "title": "Ryt Bank", "text": _ryt_sent(day)}).json()
    assert r["added"] is True and r["type"] == "transfer" and r["account_name"] == "Ryt Main"
    (x,) = _tx(a).values()
    assert (x["type"], x["account"], x.get("to_account"), x["amount"]) == ("transfer", ryt, None, 5.0)
    assert x["occurred_at"].startswith(f"{day.isoformat()}T04:51")
    assert _balance(a, ryt) == 95.0 and _balance(a, tng) == 10.0
    accs = {x["id"]: x for x in a.get("/api/items/account").json()}
    assert accs[ryt]["synced_at"] and accs[ryt]["inst"] == "ryt"


def test_tng_transfer_pairs_with_rytbank_app_incoming(pair, client):
    a, _ = pair
    ryt, tng, url = _wallets(a)
    day = date.today()
    out = client.post(
        url,
        json={
            "app": TNG_APP,
            "title": "DuitNow Transfer is successful!",
            "text": "You have successfully transferred RM 5.00 to LEE JENNSEN.",
            "when": _myt(day, 12, 50),
        },
    ).json()
    assert out["added"] is True and out["type"] == "transfer"
    (pending,) = _tx(a).values()
    got = client.post(
        url,
        json={
            "app": RYT_PKG,
            "text": f"You've received RM5.00 from LEE JENNSEN on {day.day}/{day.month}/{day.year}, 12:51 PM (GMT+8).",
        },
    ).json()
    assert got["paired"] == pending["id"]
    (x,) = _tx(a).values()
    assert (x["type"], x["account"], x["to_account"], x["amount"]) == ("transfer", tng, ryt, 5.0)
    assert _balance(a, tng) == 5.0 and _balance(a, ryt) == 105.0


# ── Maybank → Ryt Bank: the money lands where it went, never negative ─────────────────
MAE_APP = "com.maybank2u.life"
FUNDS_IN = "You’ve just received RM 3,060.73 in your account ending ***6382"
TO_RYT = "You've transferred RM 3,060.00 to LEE JENNSEN's Ryt Bank account ending ****6751"


def test_parse_keeps_the_other_sides_digits_apart():
    r = parse(TO_RYT, title="Transfer", app=MAE_APP, today=T)
    assert (r["amount"], r["card"], r["other_card"], r["transfer"]) == (-3060.0, None, "6751", True)
    r = parse(FUNDS_IN, title="Funds Received", app=MAE_APP, today=T)
    assert (r["amount"], r["card"], r["other_card"]) == (3060.73, "6382", None)


def _maybank_ryt(c, *, ryt_cards=(), names=("Lee Jennsen",)):
    c.post("/api/items/fincfg", json={"base_currency": "MYR", "own_names": list(names)}, headers=H)
    acc = lambda body: c.post("/api/items/account", json=body, headers=H).json()["id"]  # noqa: E731
    # A plain "Maybank" account: the Maybank app's alerts say "MAE", the account says Maybank.
    mbb = acc({"name": "Maybank Savings", "type": "bank", "inst": "maybank", "opening": 100})
    ryt = acc(
        {"name": "Ryt Bank", "type": "bank", "inst": "ryt", "opening": 212.35, "cards": list(ryt_cards)}
    )
    tng = acc({"name": "Touch 'n Go", "type": "ewallet", "inst": "tng", "opening": 10})
    link = c.post("/api/capture/link", json={"account": tng}, headers=H).json()  # usual account: TNG
    return mbb, ryt, tng, "/hooks/capture/" + link["token"]


def test_maybank_funds_received_then_transfer_to_ryt(pair, client):
    a, _ = pair
    mbb, ryt, tng, url = _maybank_ryt(a)
    got = client.post(url, json={"app": MAE_APP, "title": "Funds Received", "text": FUNDS_IN}).json()
    assert got["added"] is True and got["account_name"] == "Maybank Savings"  # not the usual account (TNG)
    (x,) = _tx(a).values()
    assert (x["type"], x["account"], x["amount"]) == ("income", mbb, 3060.73)
    assert len(x["date"]) == 10 and date.fromisoformat(x["date"])  # a plain local YYYY-MM-DD
    assert _balance(a, mbb) == 3160.73

    out = client.post(url, json={"app": MAE_APP, "title": "Transfer", "text": TO_RYT}).json()
    assert out["added"] is True and out["type"] == "transfer"
    (t,) = [y for y in _tx(a).values() if y["type"] == "transfer"]
    # Out of Maybank, into Ryt: the "ending 6751" is Ryt's, not the account it left from.
    assert (t["account"], t["to_account"], t["amount"]) == (mbb, ryt, 3060.0)
    assert _balance(a, mbb) == 100.73  # +RM0.73 on what it had
    assert _balance(a, ryt) == 3272.35  # +RM3,060.00 on what it had: never −RM2,847.65
    assert _balance(a, tng) == 10.0

    # Ryt's own "received" alert for the same money: the same transfer, nothing added.
    again = client.post(
        url, json={"app": RYT_APP, "text": "You've received RM 3,060.00 from LEE JENNSEN"}
    ).json()
    assert again.get("paired") == t["id"] and len(_tx(a)) == 2
    assert _balance(a, mbb) == 100.73 and _balance(a, ryt) == 3272.35


def test_transfer_to_own_account_found_by_its_digits(pair, client):
    a, _ = pair
    # No own names set: the destination's digits alone say it's the person's own account.
    mbb, ryt, _tng, url = _maybank_ryt(a, ryt_cards=["6751"], names=())
    client.post(url, json={"app": MAE_APP, "title": "Transfer", "text": TO_RYT})
    (t,) = _tx(a).values()
    assert (t["type"], t["account"], t["to_account"]) == ("transfer", mbb, ryt)
    assert _balance(a, mbb) == -2960.0 and _balance(a, ryt) == 3272.35


def test_alert_day_is_the_local_day_not_utc():
    from datetime import UTC, datetime
    from types import SimpleNamespace

    from meowfee.services.capture import local_today

    ctx = SimpleNamespace(settings=SimpleNamespace(tz_offset_hours=8))
    # 6 Dec, 8:30 pm UTC is already 7 Dec, 4:30 am in Kuala Lumpur
    assert local_today(ctx, datetime(2026, 12, 6, 20, 30, tzinfo=UTC)) == date(2026, 12, 7)
    assert local_today(ctx, datetime(2026, 12, 6, 15, 59, tzinfo=UTC)) == date(2026, 12, 6)


# ── the captured-alert log stays small ───────────────────────────────────────
def test_alert_log_keeps_30_days_and_at_most_100():
    import asyncio
    from types import SimpleNamespace

    from meowfee.core.time import utcnow
    from meowfee.services.capture import KEEP_EVENTS, _remember

    now = utcnow().timestamp()
    old = [{"result": "added", "text": f"old {i}", "at": now - 31 * 86400} for i in range(5)]
    recent = [{"result": "added", "text": f"recent {i}", "at": now - i * 60} for i in range(150)]
    link = SimpleNamespace(recent={"events": recent + old, "tested_at": 123})
    asyncio.run(_remember(link, {"result": "added", "text": "newest"}))
    ev = link.recent["events"]
    assert len(ev) == KEEP_EVENTS == 100 and ev[0]["text"] == "newest"
    assert not any(e["text"].startswith("old") for e in ev)
    assert link.recent["tested_at"] == 123  # the rest is kept


def test_clear_the_alert_log(pair, client):
    a, _ = pair
    _ryt, _tng, url = _wallets(a)
    client.post(url, json={"app": TNG_APP, "text": "You have paid RM 4.00 to KOPI KAT"})
    assert a.get("/api/capture").json()["events"]
    r = a.delete("/api/capture/alerts", headers=H)
    assert r.status_code == 200 and r.json()["events"] == [] and r.json()["on"] is True
    assert len(_tx(a)) == 1  # the transaction it added stays
