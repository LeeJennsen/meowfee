"""PDF statements: encrypted-but-open PDFs (an empty password), ones that need a password,
and Ryt Bank's statement layout."""

import io
from datetime import date

import pytest
from pypdf import PdfReader, PdfWriter

from meowfee.services import statements as st

from .conftest import H
from .test_import import _pdf

RYT_LINES = [
    "Ryt Bank",
    "Statement of Account",
    "Opening Balance 212.35",
    "Date/Time Description/Reference Money In (RM) Money Out (RM) Balance (RM)",
    "01 Dec 2026 Opening Balance 212.35",
    "06 Dec 2026 12:51 PM DuitNow Transfer from LEE JENNSEN 3,060.00 - 3,272.35",
    "Ref: 20261206RYTB123456",
    "07 Dec 2026 08:02 AM Payment to KK MART SS2 - 12.50 3,259.85",
    "07 Dec 2026 06:30 PM Card Payment GRAB*RIDE 0.00 25.00 3,234.85",
    "Page 1 of 2",
    "Date/Time Description/Reference Money In (RM) Money Out (RM) Balance (RM)",
    "08 Dec 2026 10:00 AM Interest Credit 0.85 - 3,235.70",
    "Closing Balance 3,235.70",
    "Total Money In 3,060.85",
    "Total Money Out 37.50",
]
RYT_WANT = [
    ("2026-12-06", "DuitNow Transfer from LEE JENNSEN", 3060.0),
    ("2026-12-07", "Payment to KK MART SS2", -12.5),
    ("2026-12-07", "Card Payment GRAB*RIDE", -25.0),
    ("2026-12-08", "Interest Credit", 0.85),
]


def _norm(header, rows):
    return st.normalise(header, rows, st.guess_mapping(header, rows), date(2026, 12, 9))


def _encrypted(lines, user_password=""):
    plain = PdfReader(io.BytesIO(_pdf(lines)))
    w = PdfWriter()
    for page in plain.pages:
        w.add_page(page)
    w.encrypt(user_password=user_password, owner_password="bank-owner-secret", algorithm="AES-128")
    out = io.BytesIO()
    w.write(out)
    return out.getvalue()


def test_ryt_statement_text_signs_descriptions_and_closing_balance():
    header, rows = st._pdf_rows(RYT_LINES)
    out = _norm(header, rows)
    got = [(x["date"].isoformat(), x["desc"], x["amount"]) for x in out["items"]]
    assert got == RYT_WANT
    assert out["unsure"] == 0
    # the opening balance line and the page furniture are never transactions
    assert out["closing_balance"] == {"date": "2026-12-08", "balance": 3235.7}
    # every line adds up from the opening balance to the closing one
    assert round(212.35 + sum(x["amount"] for x in out["items"]), 2) == 3235.7


def test_ryt_statement_without_placeholders_takes_signs_from_the_balance():
    lines = [
        "Date/Time Description/Reference Money In (RM) Money Out (RM) Balance (RM)",
        "01 Dec 2026 Opening Balance 212.35",
        "06 Dec 2026 12:51 PM DuitNow Transfer from LEE JENNSEN 3,060.00 3,272.35",
        "07 Dec 2026 08:02 AM Payment to KK MART SS2 12.50 3,259.85",
    ]
    out = _norm(*st._pdf_rows(lines))
    assert [x["amount"] for x in out["items"]] == [3060.0, -12.5]


@pytest.mark.parametrize(
    "text",
    ["Opening Balance", "CLOSING BALANCE", "Balance B/F", "Baki Akhir", "Total Reload", "Total Cash In",
     "Total Cash Out", "Total Spend", "Total Money In", "Jumlah Debit"],
)  # fmt: skip
def test_summary_lines_are_never_transactions(text):
    out = st.normalise(
        ["Date", "Description", "Amount", "Balance"],
        [["01/12/2026", text, "300.00", ""], ["02/12/2026", "KK MART", "-20.00", "280.00"]],
        {"date": 0, "desc": 1, "amount": 2, "balance": 3},
        date(2026, 12, 9),
    )
    assert [x["desc"] for x in out["items"]] == ["KK MART"]


def test_total_energies_is_still_a_merchant():
    out = st.normalise(
        ["Date", "Description", "Amount"],
        [["01/12/2026", "TOTALENERGIES SS2", "-80.00"], ["02/12/2026", "TOTAL ENERGIES PJ", "-50.00"]],
        {"date": 0, "desc": 1, "amount": 2},
        date(2026, 12, 9),
    )
    assert [x["amount"] for x in out["items"]] == [-80.0, -50.0]


def test_pdf_encrypted_with_an_empty_password_opens_without_asking():
    data = _encrypted(RYT_LINES)
    assert PdfReader(io.BytesIO(data)).is_encrypted  # "encrypted", yet anyone can open it
    header, rows = st.read(data, "ryt-statement.pdf")
    assert [(x["date"].isoformat(), x["desc"], x["amount"]) for x in _norm(header, rows)["items"]] == RYT_WANT


def test_unlock_tries_the_empty_password_first():
    class Reader:
        def __init__(self):
            self.tried = []

        def decrypt(self, pw):
            self.tried.append(pw)
            return 1 if pw == "" else 0

    r = Reader()
    st._unlock(r, None)
    assert r.tried == [""]
    r = Reader()
    st._unlock(r, "900101-14-5555")  # a password given but not needed: the empty one opens it
    assert r.tried == [""]


def test_pdf_that_really_needs_a_password():
    data = _encrypted(RYT_LINES, user_password="900101")
    with pytest.raises(st.PasswordRequired) as e:
        st.read(data, "s.pdf")
    assert not e.value.wrong
    with pytest.raises(st.PasswordRequired) as e:
        st.read(data, "s.pdf", "123456")
    assert e.value.wrong
    header, rows = st.read(data, "s.pdf", "900101")
    assert len(_norm(header, rows)["items"]) == 4


def test_password_through_the_endpoint(pair):
    a, _ = pair
    ryt = a.post(
        "/api/items/account", json={"name": "Ryt Bank", "type": "bank", "inst": "ryt"}, headers=H
    ).json()["id"]
    url = f"/api/finance/import/preview?account={ryt}&name=ryt.pdf&today=2026-12-09"
    # empty password: straight to the preview
    pv = a.post(url, content=_encrypted(RYT_LINES), headers=H)
    assert pv.status_code == 200, pv.text
    assert [r["amount"] for r in pv.json()["rows"]] == [x[2] for x in RYT_WANT]
    # a real password: the app is told to ask for it (field "password"), then sends it in a header
    locked = _encrypted(RYT_LINES, user_password="900101")
    r = a.post(url, content=locked, headers=H)
    assert r.status_code == 400 and r.json()["field"] == "password"
    r = a.post(url, content=locked, headers={**H, "x-pdf-password": "900101"})
    assert r.status_code == 200 and len(r.json()["rows"]) == 4
