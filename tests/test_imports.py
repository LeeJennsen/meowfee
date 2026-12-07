"""Touch 'n Go statement import lands exactly on the statement's closing balance: summary
rows are never transactions, GO+ moves aren't income or spending, and lines already
counted in a balance adjustment aren't added twice (the "+RM 300" drift)."""

from datetime import date

from meowfee.services import statements as st

from .conftest import H

# The summary rows carry their label in the Transaction Type column, with the amount where a
# transaction's would be: read as lines, "Opening Balance RM300.00" was +RM300 of income.
TNG = b"""Date,Status,Transaction Type,Reference,Description,Details,Amount (RM),Wallet Balance
01/12/2026 00:00,Success,Opening Balance,,,,RM300.00,
02/12/2026 09:00,Success,Payment,R1,KK MART,SS2,-RM20.00,RM280.00
03/12/2026 10:00,Success,GO+ Auto Sweep,R2,GO+ Cash In,Via eWallet to GO+,-RM100.00,RM180.00
04/12/2026 11:00,Success,Reload,R3,Quick Reload Payment (via GO+ Balance),,+RM50.00,RM230.00
05/12/2026 08:00,Success,DuitNow_Receive,R4,DuitNow received from SITI,,+RM15.00,RM245.00
05/12/2026 23:59,Success,Total Reload,,,,RM50.00,
05/12/2026 23:59,Success,Total Cash In,,,,RM15.00,
05/12/2026 23:59,Success,Total Cash Out,,,,RM100.00,
05/12/2026 23:59,Success,Total Spend,,,,RM20.00,
05/12/2026 23:59,Success,Closing Balance,,,,RM245.00,
"""
OPENING, CLOSING = 300.0, 245.0


def _rows(data=TNG):
    header, rows = st.read(data, "tng.csv")
    return st.normalise(header, rows, st.guess_mapping(header, rows), date(2026, 12, 9))


def test_tng_summary_rows_are_skipped_and_lines_add_up_to_the_closing_balance():
    out = _rows()
    got = [(x["desc"], x["amount"]) for x in out["items"]]
    assert got == [
        ("KK MART SS2", -20.0),
        ("GO+ Cash In Via eWallet to GO+", -100.0),  # wallet -> GO+: out of the wallet
        ("Quick Reload Payment (via GO+ Balance)", 50.0),  # GO+ -> wallet
        ("DuitNow received from SITI", 15.0),
    ]
    assert out["closing_balance"] == {"date": "2026-12-05", "balance": CLOSING}
    assert round(OPENING + sum(x["amount"] for x in out["items"]), 2) == CLOSING  # no phantom +RM300


def test_go_plus_lines_are_never_income_or_spending():
    for desc, amount in [("GO+ Cash In Via eWallet to GO+", -100.0), ("Quick Reload Payment (via GO+ Balance)", 50.0),
                         ("GO+ Auto Sweep", -40.0)]:  # fmt: skip
        s = st.suggest(desc, amount, [], [{"id": 1, "name": "Touch 'n Go"}], 1)
        assert s["cat"] == "Transfer", desc
    # with a GO+ account, they are transfers to and from it
    accounts = [{"id": 1, "name": "Touch 'n Go"}, {"id": 2, "name": "GO+"}]
    assert st.suggest("GO+ Auto Sweep", -40.0, [], accounts, 1)["to_account"] == 2


def _balance(c, acc):
    a = next(x for x in c.get("/api/items/account").json() if x["id"] == acc)
    return round(
        a.get("opening", 0) + sum(st.effect(x, acc) or 0 for x in c.get("/api/items/expense").json()), 2
    )


def _import(c, acc, keep=("new",)):
    pv = c.post(
        f"/api/finance/import/preview?account={acc}&name=tng.csv&today=2026-12-09", content=TNG, headers=H
    ).json()
    rows = [
        {"ref": r["ref"], "date": r["date"], "desc": r["desc"], "amount": r["amount"], "type": r["type"],
         "cat": r["cat"] or "Other", "to_account": r.get("to_account")}
        for r in pv["rows"] if r["status"] in keep
    ]  # fmt: skip
    res = c.post("/api/finance/import/commit", json={"account": acc, "rows": rows, "learn": []}, headers=H)
    assert res.status_code == 200, res.text
    return pv


def test_tng_import_lands_on_the_closing_balance(pair):
    a, _ = pair
    tng = a.post(
        "/api/items/account",
        json={"name": "Touch 'n Go", "type": "ewallet", "inst": "tng", "opening": OPENING},
        headers=H,
    ).json()["id"]
    pv = _import(a, tng)
    assert pv["counts"]["new"] == 4 and pv["anchor"] is None
    assert _balance(a, tng) == CLOSING
    # GO+ lines are kept out of income and spending
    by_title = {x["title"]: x for x in a.get("/api/items/expense").json()}
    assert by_title["GO+ Cash In Via eWallet to GO+"]["cat"] == "Transfer"
    # importing the same statement again adds nothing
    _import(a, tng)
    assert _balance(a, tng) == CLOSING


def test_lines_before_a_balance_adjustment_are_already_counted(pair):
    a, _ = pair
    # The wallet was added on 3 Dec with what the app showed then (RM180), and set to the
    # bank's balance that day (a balance adjustment).
    tng = a.post(
        "/api/items/account",
        json={"name": "Touch 'n Go", "type": "ewallet", "inst": "tng", "opening": 0},
        headers=H,
    ).json()["id"]
    a.post("/api/items/expense", json={"type": "income", "amount": 180, "account": tng, "date": "2026-12-03",
                                        "title": "Balance sync (alert)", "cat": "Other income", "tags": ["adjustment"]}, headers=H)  # fmt: skip
    pv = _import(a, tng)
    # The two lines up to 3 Dec are already in that RM180: shown, not added.
    assert pv["anchor"] == "2026-12-03" and pv["counts"]["covered"] == 2 and pv["counts"]["new"] == 2
    assert {r["desc"] for r in pv["rows"] if r["status"] == "covered"} == {
        "KK MART SS2",
        "GO+ Cash In Via eWallet to GO+",
    }
    assert _balance(a, tng) == CLOSING  # 180 + 50 + 15: exactly the statement, no drift


def test_anchor_from_an_alert_balance_the_book_already_matched():
    acc = {"id": 7, "reconciled_at": "2026-12-04T03:00:00+00:00"}
    existing = [
        {"account": 7, "date": "2026-12-02", "tags": ["adjustment"]},
        {"account": 8, "date": "2026-12-09", "tags": ["adjustment"]},
    ]
    assert st.anchor(existing, acc) == date(2026, 12, 4)
    assert st.anchor([], {"id": 7}) is None
