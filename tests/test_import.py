"""Statement import: reading CSV / Excel / PDF, columns, signs, dates,
duplicates, categories and the two endpoints."""

import io
from datetime import date

import pytest

from meowfee.services import statements as st

from .conftest import H

MAYBANK = b"""Account Statement
Account Number,1234-5678
Statement Period,01/10/2026 - 31/10/2026

Date,Description,Debit,Credit,Balance
01/10/2026,OPENING BALANCE,,,"5,000.00"
02/10/2026,SALARY OCT ACME SDN BHD,,"6,000.00","11,000.00"
03/10/2026,GRAB*RIDE KL,12.50,,"10,987.50"
03/10/2026,TNB BILL PAYMENT JOMPAY,180.20,,"10,807.30"
05/10/2026,FUND TRANSFER TO TOUCH N GO RELOAD,100.00,,"10,707.30"
06/10/2026,AEON BIG SHAH ALAM,"1,234.56",,"9,472.74"
"""

TNG = b"""Date,Status,Transaction Type,Reference,Description,Details,Amount (RM),Wallet Balance
13/11/2026 08:12,Success,Payment,AB12,Toll,PLUS Highway,-RM2.50,RM97.50
12/11/2026 19:40,Success,Reload,AB11,Reload,Maybank,+RM100.00,RM100.00
"""

# Unsigned amounts, newest first, with a running balance: signs come from the balance.
UNSIGNED = b"""Tarikh;Keterangan;Amaun;Baki
05-10-2026;KEDAI RUNCIT;20.00;980.00
04-10-2026;PINDAHAN MASUK;500.00;1000.00
03-10-2026;KLINIK SEHAT;100.00;500.00
"""


def rows_of(data, name="s.csv", today=date(2026, 11, 13)):
    header, rows = st.read(data, name)
    return st.normalise(header, rows, st.guess_mapping(header, rows), today)


def test_maybank_debit_credit_columns_and_junk_lines():
    out = rows_of(MAYBANK)
    got = [(x["date"].isoformat(), x["amount"]) for x in out["items"]]
    assert got == [
        ("2026-10-02", 6000.0),
        ("2026-10-03", -12.5),
        ("2026-10-03", -180.2),
        ("2026-10-05", -100.0),
        ("2026-10-06", -1234.56),
    ]
    assert out["skipped"] == 1  # the opening balance line has no amount
    assert out["closing_balance"] == {"date": "2026-10-06", "balance": 9472.74}


def test_tng_signed_amounts_with_times_and_currency():
    header, rows = st.read(TNG, "t.csv")
    mp = st.guess_mapping(header, rows)
    assert (
        header[mp["desc"]] == "Description"
        and header[mp["desc2"]] == "Details"
        and header[mp["sign"]] == "Transaction Type"
    )
    out = rows_of(TNG)
    assert [x["desc"] for x in out["items"]] == ["Reload Maybank", "Toll PLUS Highway"]
    assert [(x["date"].isoformat(), x["amount"], x["balance"]) for x in out["items"]] == [
        ("2026-11-12", 100.0, 100.0),
        ("2026-11-13", -2.5, 97.5),
    ]
    assert out["closing_balance"]["balance"] == 97.5  # newest line, though the file is newest-first


def test_unsigned_amounts_take_their_sign_from_the_balance():
    out = rows_of(UNSIGNED)
    assert out["signs_from_balance"] is True
    assert [x["amount"] for x in out["items"]] == [-100.0, 500.0, -20.0]
    assert [x.get("uncertain", False) for x in out["items"]] == [
        True,
        False,
        False,
    ]  # first line: no earlier balance


# Touch 'n Go history as read from its PDF: unsigned "RM" amounts, newest first, a failed
# payment, a GO+ earnings line that doesn't move the wallet, and two payments in the same
# minute listed the other way round. One odd line must not throw the rest off.
TNG_PDF_LINES = [
    "TNG WALLET TRANSACTION HISTORY",
    "Date Status Transaction Type Reference Description Details Amount (RM) Wallet Balance",
    "15/11/2026 Success Receive from Wallet 9001 ALI BIN ABU RM 30.00 RM 141.20",
    "14/11/2026 Success DuitNow QR 9000 KEDAI MAMAK RM 8.80 RM 111.20",
    "14/11/2026 Success Payment 8999 PLUS TOLL RM 2.50 RM 117.50",  # really before the mamak
    "14/11/2026 Success GO+ Daily Earnings 8998 GO+ RM 0.01 RM 120.00",
    "13/11/2026 Failed Payment 8997 SHOPEE RM 99.00 RM 120.00",
    "13/11/2026 Success Reload 8996 Maybank FPX RM 100.00 RM 120.00",
    "12/11/2026 Success Payment 8995 99 SPEEDMART RM 5.00 RM 20.00",
]


def test_tng_pdf_line_by_line_from_balance():
    header, rows = st.read(_pdf(TNG_PDF_LINES), "tng.pdf")
    out = st.normalise(header, rows, st.guess_mapping(header, rows), date(2026, 11, 19))
    got = [(x["desc"], x["amount"], bool(x.get("uncertain"))) for x in out["items"]]
    assert got == [
        ("Payment 8995 99 SPEEDMART", -5.0, False),  # first line: no earlier balance, "Payment" says out
        ("Reload 8996 Maybank FPX", 100.0, False),
        ("GO+ Daily Earnings 8998 GO+", 0.01, False),  # wallet didn't move; the words say in
        ("Payment 8999 PLUS TOLL", -2.5, False),  # same minute, listed the other way round
        ("DuitNow QR 9000 KEDAI MAMAK", -8.8, False),
        ("Receive from Wallet 9001 ALI BIN ABU", 30.0, False),
    ]
    assert out["skipped"] == 1 and out["signs_from_balance"] and not out["signs_unknown"]
    assert not any(x["desc"].startswith(("Success", "Failed")) for x in out["items"])
    assert out["closing_balance"] == {"date": "2026-11-15", "balance": 141.2}


def test_tng_csv_unsigned_with_status_and_type_words():
    data = b"""Date,Status,Transaction Type,Reference,Description,Details,Amount (RM),Wallet Balance
13/11/2026 08:12,Success,Transfer to Wallet,AB13,Transfer,Siti,RM10.00,RM87.50
13/11/2026 08:10,Failed,Payment,AB12,Toll,PLUS Highway,RM2.50,RM97.50
12/11/2026 19:40,Success,Receive from Wallet,AB11,Transfer,Ali,RM60.00,RM97.50
12/11/2026 19:00,Success,GO+ Daily Earnings,AB10,GO+,,RM0.02,RM37.50
"""
    out = rows_of(data)
    assert [x["amount"] for x in out["items"]] == [0.02, 60.0, -10.0]
    assert out["skipped"] == 1 and not any(x.get("uncertain") for x in out["items"])


def test_no_way_to_tell_in_from_out_counts_as_spending_and_says_so():
    out = rows_of(b"Date,Description,Amount\n01/11/2026,Coffee,5.00\n02/11/2026,Book,30.00\n")
    assert out["signs_unknown"] is True and [x["amount"] for x in out["items"]] == [-5.0, -30.0]


@pytest.mark.parametrize(("text", "value"), [
    ("1,234.56", 1234.56), ("(12.00)", -12.0), ("-12", -12.0), ("12.00 DR", -12.0), ("12.00 CR", 12.0), ("RM 12.00", 12.0),
    ("12.00-", -12.0), ("+RM100.00", 100.0), ("1.234,56", 1234.56), ("", None), ("abc", None)])  # fmt: skip
def test_money(text, value):
    assert st.money(text) == value


def test_dates_day_first_month_names_malay_and_no_year():
    d = st._dates(
        ["03/04/2026", "13 Nov 2026", "5 Mei 2026", "2026-01-31", "Nov 2, 2026", "7/8/26"], date(2026, 11, 13)
    )
    assert [x.isoformat() for x in d] == [
        "2026-04-03",
        "2026-11-13",
        "2026-05-05",
        "2026-01-31",
        "2026-11-02",
        "2026-08-07",
    ]
    # Only month-first makes sense when the second number is above 12.
    assert [x.isoformat() for x in st._dates(["04/13/2026", "04/03/2026"], date(2026, 11, 13))] == [
        "2026-04-13",
        "2026-04-03",
    ]
    # "20 Dec" with no year, read in November: last year's December.
    assert st._dates(["20 Dec"], date(2026, 11, 13))[0] == date(2025, 12, 20)


def test_excel():
    from openpyxl import Workbook

    wb = Workbook()
    ws = wb.active
    ws.append(["Posting Date", "Transaction Description", "Amount", "Running Balance"])
    ws.append([date(2026, 11, 1), "NETFLIX.COM", -55.0, 945.0])
    ws.append([date(2026, 11, 2), "INTEREST PAID", 1.23, 946.23])
    buf = io.BytesIO()
    wb.save(buf)
    out = rows_of(buf.getvalue(), "s.xlsx")
    assert [(x["date"].isoformat(), x["desc"], x["amount"]) for x in out["items"]] == [
        ("2026-11-01", "NETFLIX.COM", -55.0),
        ("2026-11-02", "INTEREST PAID", 1.23),
    ]


def _pdf(lines: list[str]) -> bytes:
    """A minimal one-page text PDF."""
    body = "BT /F1 9 Tf 40 800 Td 12 TL " + " ".join(f"({ln}) '" for ln in lines) + " ET"
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            f"<< /Length {len(body)} >>\nstream\n{body}\nendstream", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]  # fmt: skip
    out, offs = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += f"{i} 0 obj\n{o}\nendobj\n".encode()
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode() + b"".join(
        f"{o:010d} 00000 n \n".encode() for o in offs
    )
    return out + f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF".encode()


def test_pdf_statement_lines_and_wrapped_descriptions():
    pdf = _pdf(["RYT BANK STATEMENT", "Date Description Amount Balance",
                "01/11/2026 DUITNOW TRANSFER FROM", "LEE SALARY 2,500.00 3,000.00",
                "02/11/2026 SHOPEE PAY 45.90 2,954.10", "Page 1 of 2", "Date Description Amount Balance",
                "03/11/2026 GRABFOOD 23.00 2,931.10", "Total 2,568.90"])  # fmt: skip
    header, rows = st.read(pdf, "statement.pdf")
    assert header == ["Date", "Description", "Amount", "Balance"]
    out = st.normalise(header, rows, st.guess_mapping(header, rows), date(2026, 11, 13))
    got = {x["desc"]: x["amount"] for x in out["items"]}
    assert got["SHOPEE PAY"] == -45.9 and got["GRABFOOD"] == -23.0  # signs from the falling balance
    assert (
        got["DUITNOW TRANSFER FROM LEE SALARY"] == 2500.0
    )  # first line: no earlier balance, the words say money in
    assert out["closing_balance"]["balance"] == 2931.10


def test_bad_files():
    with pytest.raises(st.StatementError):
        st.read(b"", "x.csv")
    with pytest.raises(st.StatementError):
        st.read(b"\xd0\xcf\x11\xe0 old excel", "x.xls")
    with pytest.raises(st.StatementError):
        st.read(_pdf(["Hello world, no transactions here"]), "x.pdf")
    with pytest.raises(st.StatementError):
        st.read(b"x" * (st.MAX_BYTES + 1), "big.csv")


def test_suggestions():
    accs = [{"id": 1, "name": "Maybank"}, {"id": 2, "name": "Touch n Go eWallet", "institution": "TNG"}]
    s = lambda d, a, rules=None: st.suggest(d, a, rules or [], accs, 1)  # noqa: E731
    assert s("GRAB*RIDE KL", -12.5)["cat"] == "Transport" and s("GRABFOOD KL", -23)["cat"] == "Food"
    assert s("SALARY OCT ACME", 6000)["type"] == "income" and s("SALARY OCT ACME", 6000)["cat"] == "Salary"
    t = s("FUND TRANSFER TO TOUCH N GO RELOAD", -100)
    assert t["type"] == "transfer" and t["to_account"] == 2
    assert s("INTEREST CHARGED", -30)["type"] == "expense"  # not "income" just because it says interest
    assert s("SHOPEE REFUND", 20)["type"] == "income" and s("SHOPEE REFUND", 20)["cat"] == "Refund"
    assert s("KEDAI PAK ALI", -8, [{"match": "pak ali", "cat": "Food"}])["cat"] == "Food"  # your rule wins
    assert s("SOMETHING ELSE", -8)["cat"] is None


def test_preview_and_commit_endpoints(pair):
    a, b = pair
    mb = a.post(
        "/api/items/account",
        json={"name": "Maybank", "type": "bank", "opening": 5000, "currency": "MYR"},
        headers=H,
    ).json()["id"]
    tng = a.post(
        "/api/items/account",
        json={"name": "Touch n Go eWallet", "type": "ewallet", "institution": "TNG"},
        headers=H,
    ).json()["id"]
    a.post("/api/items/fincfg", json={"base_currency": "MYR"}, headers=H)
    # Typed in by hand already: the TNB bill, a day off from the statement.
    typed = a.post(
        "/api/items/expense",
        json={"amount": 180.20, "title": "Electric", "cat": "Bills", "account": mb, "date": "2026-10-04"},
        headers=H,
    ).json()
    p = a.post(
        f"/api/finance/import/preview?account={mb}&name=m.csv&today=2026-11-13", content=MAYBANK, headers=H
    )
    assert p.status_code == 200, p.text
    pv = p.json()
    assert pv["counts"] == {"new": 4, "match": 1, "imported": 0}
    tnb = next(x for x in pv["rows"] if "TNB" in x["desc"])
    assert tnb["status"] == "match" and tnb["match"]["id"] == typed["id"]
    reload_ = next(x for x in pv["rows"] if "TOUCH" in x["desc"])
    assert reload_["type"] == "transfer" and reload_["to_account"] == tng
    rows = [{**x, "link": x["match"]["id"] if x["match"] else None} for x in pv["rows"]]
    c = a.post(
        "/api/finance/import/commit",
        json={"account": mb, "rows": rows, "learn": [{"match": "AEON BIG", "cat": "Groceries"}]},
        headers=H,
    ).json()
    assert c == {**c, "added": 4, "linked": 1, "skipped": 0}
    ex = a.get("/api/items/expense").json()
    assert len(ex) == 5  # 4 new + the one typed in, not 6
    moved = next(x for x in ex if x.get("type") == "transfer")
    assert moved["account"] == mb and moved["to_account"] == tng and moved["amount"] == 100
    sal = next(x for x in ex if "SALARY" in (x.get("title") or ""))
    assert sal["type"] == "income" and sal["cat"] == "Salary" and sal["currency"] == "MYR"
    # Importing the same file again adds nothing; the partner sees it all too.
    again = a.post(
        f"/api/finance/import/preview?account={mb}&name=m.csv&today=2026-11-13", content=MAYBANK, headers=H
    ).json()
    assert again["counts"]["imported"] == 5 and again["counts"]["new"] == 0
    assert (
        a.post("/api/finance/import/commit", json={"account": mb, "rows": again["rows"]}, headers=H).json()[
            "added"
        ]
        == 0
    )
    assert len(b.get("/api/items/expense").json()) == 5
    # The rule you taught it is remembered.
    cfg = a.get("/api/items/fincfg").json()[0]
    assert any(r["match"] == "AEON BIG" and r["cat"] == "Groceries" for r in cfg["import_rules"])
    # Nonsense is refused: spending can't be money in; someone else's private account can't be imported into.
    bad = a.post(
        "/api/finance/import/commit",
        json={
            "account": mb,
            "rows": [{"ref": "x1", "date": "2026-10-09", "amount": 50, "type": "expense", "desc": "?"}],
        },
        headers=H,
    )
    assert bad.status_code == 400
    lee = b.post(
        "/api/items/account", json={"name": "Lee secret", "type": "bank", "private": True}, headers=H
    ).json()["id"]
    assert (
        a.post(
            f"/api/finance/import/preview?account={lee}&name=m.csv", content=MAYBANK, headers=H
        ).status_code
        == 404
    )


@pytest.mark.parametrize(("text", "sign"), [
    ("GO+ Cash In", -1), ("GO + Cash-In", -1), ("GOplus Cash In", -1), ("Cash In to GO+", -1), ("GO+ Auto Cash In", -1),
    ("GO+ Top Up", -1), ("GO+ Deposit", -1), ("GO+ Cash 123 GO+ In", -1),  # a PDF wrapped "In" onto the next line
    ("GO+ Cash Out", 1), ("GO+ Withdrawal", 1), ("GO+ Daily Earnings", 1), ("Reload", 1), ("Payment", -1)])  # fmt: skip
def test_go_plus_direction(text, sign):
    assert st.direction(text) == sign


def test_go_plus_cash_in_wrapped_in_pdf_with_wallet_unchanged():
    # Cashed in to GO+ straight from a card: the wallet balance doesn't move, the words decide.
    lines = [
        "Date Status Transaction Type Reference Description Details Amount (RM) Wallet Balance",
        "16/11/2026 Success GO+ Cash 9101 GO+ RM 200.00 RM 50.00",
        "In",
        "15/11/2026 Success Payment 9100 KFC RM 12.00 RM 50.00",
        "14/11/2026 Success Reload 9099 Maybank RM 62.00 RM 62.00",
    ]
    header, rows = st.read(_pdf(lines), "tng.pdf")
    out = st.normalise(header, rows, st.guess_mapping(header, rows), date(2026, 11, 19))
    go = next(x for x in out["items"] if "GO+" in x["desc"])
    assert go["amount"] == -200.0 and not go.get("uncertain")
