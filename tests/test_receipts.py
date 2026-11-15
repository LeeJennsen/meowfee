"""Reading receipt text (the OCR engine itself runs only in the Docker image)."""

from datetime import date

from kopimew.services import receipts

AEON = """AEON CO. (M) BHD
AEON MALL SHAH ALAM
Tax Invoice
Date: 12/11/2026 18:42
MILO 1KG              24.90
EGGS 30S              16.50
SUBTOTAL              41.40
SST 0%                 0.00
ROUNDING              -0.00
TOTAL RM              41.40
CASH                  50.00
CHANGE                 8.60
"""

MAMAK = """RESTORAN NASI KANDAR PELITA
No. 12 Jalan Ampang
Resit
13 Nov 2026
Nasi Kandar 1       12.00
Teh Tarik 2          5.60
Service Charge 10%   1.76
Jumlah Besar        19.36
"""

NO_LABEL = """KEDAI RUNCIT AH SENG
2026-11-10
Item A 3.50
Item B 12.00
"""


def test_total_is_the_labelled_total_not_cash_or_change():
    r = receipts.parse(AEON, date(2026, 11, 13))
    assert r == {
        "amount": 41.4,
        "tax": None,
        "date": "2026-11-12",
        "merchant": "AEON MALL SHAH ALAM",
    }  # "… BHD" line is the company, skipped


def test_malay_total_and_service_charge():
    r = receipts.parse(MAMAK, date(2026, 11, 13))
    assert (
        r["amount"] == 19.36 and r["date"] == "2026-11-13" and r["merchant"] == "RESTORAN NASI KANDAR PELITA"
    )


def test_without_a_total_line_the_biggest_amount():
    r = receipts.parse(NO_LABEL, date(2026, 11, 13))
    assert r["amount"] == 12.0 and r["date"] == "2026-11-10"


def test_nothing_readable():
    assert receipts.parse("~~~ ### ~~~", date(2026, 11, 13))["amount"] is None


def test_endpoint_explains_when_ocr_is_missing(pair, monkeypatch):
    a, _ = pair
    monkeypatch.setattr(receipts, "available", lambda: False)
    r = a.post("/api/finance/receipt", content=b"\\x89PNG fake", headers={"x-kopimew": "1"})
    assert r.status_code == 400 and "isn't installed" in r.json()["detail"]
