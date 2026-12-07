"""Bank and e-wallet statement import (Maybank2u, Ryt, Touch 'n Go, any bank).

A statement is read into rows of (date, description, signed amount, balance):

* CSV / TSV (any delimiter, junk lines before the header are skipped),
  Excel .xlsx, and PDF statements (text is read line by line: a date, a
  description, then the amount and usually the running balance).
* Columns are recognised by their headings in English or Malay (Date /
  Tarikh, Description / Keterangan, Debit / Credit, Amount, Balance / Baki…)
  or, without headings, by their contents. You can override the guess.
* Money in vs out comes from separate debit / credit columns, a minus sign,
  brackets, a DR / CR or transaction-type column, or (when only unsigned
  amounts are given) from how the running balance moves, line by line, then
  from the words on the line (Reload, Receive from Wallet, Payment…).
  Failed transactions are skipped.
* Dates are read day-first (Malaysia), unless the file can only be
  month-first.

Each row then gets a stable reference (so importing the same statement twice
adds nothing), a suggested type and category (your own rules first, then
common Malaysian merchants), and, if it matches a transaction you already
typed in (same account, same amount, within 3 days), a link to that one so
it isn't counted twice.
"""

from __future__ import annotations

import csv
import hashlib
import io
import re
from datetime import date, datetime, timedelta
from itertools import pairwise
from typing import Any

MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 2000


class StatementError(ValueError):
    pass


class PasswordRequired(StatementError):
    """The PDF really needs a password (an empty one didn't open it): ask for it."""

    def __init__(self, message: str, *, wrong: bool = False) -> None:
        super().__init__(message)
        self.wrong = wrong


# ── reading files ──────────────────────────────────────────────────────────
def read(data: bytes, name: str, password: str | None = None) -> tuple[list[str], list[list[str]]]:
    """(header, rows) as text. PDFs come back already as Date/Description/Amount/Balance.
    `password`: for a PDF that needs one to open (most don't, even when "encrypted")."""
    if len(data) > MAX_BYTES:
        raise StatementError("The file is larger than 5 MB")
    low = (name or "").lower()
    if low.endswith(".pdf") or data[:5] == b"%PDF-":
        return _pdf(data, password)
    if low.endswith((".xlsx", ".xlsm")) or data[:2] == b"PK":
        return _table(_xlsx(data))
    if low.endswith(".xls"):
        raise StatementError("Old Excel (.xls) files can't be read: open it and save as .xlsx or CSV")
    return _table(_csv(data))


def _text(data: bytes) -> str:
    for enc in ("utf-8-sig", "utf-16", "cp1252", "latin-1"):
        try:
            t = data.decode(enc)
            if enc == "utf-16" and "\x00" in t:
                continue
            return t
        except UnicodeDecodeError:
            continue
    raise StatementError("Couldn't read the file's text")


def _csv(data: bytes) -> list[list[str]]:
    text = _text(data)
    sample = "\n".join(text.splitlines()[:40])
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    return [
        [c.strip() for c in row]
        for row in csv.reader(io.StringIO(text), dialect)
        if any(c.strip() for c in row)
    ]


def _xlsx(data: bytes) -> list[list[str]]:
    from openpyxl import load_workbook

    try:
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as e:
        raise StatementError("Couldn't open this Excel file") from e
    ws = wb.worksheets[0]
    out = []
    for row in ws.iter_rows(values_only=True):
        cells = [
            ""
            if v is None
            else v.date().isoformat()
            if isinstance(v, datetime)
            else v.isoformat()
            if isinstance(v, date)
            else str(v).strip()
            for v in row
        ]
        if any(cells):
            out.append(cells)
        if len(out) > MAX_ROWS + 50:
            break
    return out


HEADINGS = {
    "date": ["transaction date", "posting date", "trans date", "txn date", "value date", "entry date", "date", "tarikh", "time",
             "tanggal transaksi", "tanggal", "tgl transaksi", "tgl"],
    "desc": ["transaction description", "transaction details", "description", "details", "particulars", "keterangan", "narration",
             "merchant", "remarks", "remark", "transaction", "recipient", "payee", "beneficiary",
             "uraian transaksi", "uraian", "deskripsi", "rincian", "keterangan transaksi"],
    "debit": ["debit amount", "withdrawal", "withdrawals", "money out", "debit", "pengeluaran", "outflow", "amount out", "out",
              "mutasi debet", "mutasi debit", "debet", "uang keluar", "keluar"],
    "credit": ["credit amount", "deposit", "deposits", "money in", "credit", "simpanan", "inflow", "amount in", "in",
               "mutasi kredit", "kredit", "uang masuk", "masuk", "pemasukan"],
    "amount": ["transaction amount", "amount", "amaun", "value", "total", "mutasi", "nominal", "jumlah"],
    "balance": ["running balance", "available balance", "balance", "baki", "wallet balance", "saldo akhir", "saldo"],
    "sign": ["dr/cr", "cr/dr", "debit/credit", "transaction type", "txn type", "type", "jenis", "jenis transaksi",
             "db/cr", "d/k", "debet/kredit"],
    "status": ["status", "transaction status", "txn status"],
}  # fmt: skip


def _role(cell: str) -> str | None:
    """Exact heading first; otherwise the role whose heading word matches most of it."""
    c = re.sub(r"[^a-z/ ]", " ", cell.lower()).strip()
    c = re.sub(r"\s+", " ", c)
    if not c:
        return None
    for role, words in HEADINGS.items():
        if c in words:
            return role
    best, score = None, 0
    for role, words in HEADINGS.items():
        for w in words:
            if len(w) > 3 and w in c and len(w) > score:
                best, score = role, len(w)
    return best


def _table(rows: list[list[str]]) -> tuple[list[str], list[list[str]]]:
    if not rows:
        raise StatementError("The file is empty")
    # The header is the first row (of the first 30) naming a date and an amount-ish column.
    for i, row in enumerate(rows[:30]):
        roles = {_role(c) for c in row}
        if "date" in roles and roles & {"amount", "debit", "credit", "balance"}:
            width = len(row)
            body = [r + [""] * (width - len(r)) for r in rows[i + 1 :]]
            return [str(c) for c in row], [r[:width] for r in body][:MAX_ROWS]
    # No header: number the columns and let the contents decide.
    width = max(len(r) for r in rows)
    return [f"Column {i + 1}" for i in range(width)], [r + [""] * (width - len(r)) for r in rows][:MAX_ROWS]


# PDF statements: a line starting with a date, then text, then one to three amounts.
DATE_START = re.compile(
    r"^\s*(\d{1,2}[/\-.]\d{1,2}(?:[/\-.]\d{2,4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]{3,9}(?:\s+\d{2,4})?|[A-Za-z]{3}\s+\d{1,2},?\s+\d{4})\b"
)
MONEY = r"[-+]?\(?(?:RM\s?)?\d{1,3}(?:,\d{3})*(?:\.\d{2,4})\)?(?:\s?(?:DR|CR|Dr|Cr|-|\+))?"
AMOUNTS_END = re.compile(rf"((?:\s+{MONEY}){{1,3}})\s*$")
# Page furniture that must never be glued onto a transaction's description.
NOT_DESC = re.compile(
    r"\b(page|halaman|muka surat|balance|baki|total|jumlah|statement|penyata|date|tarikh|account|akaun|continued|bersambung)\b",
    re.I,
)
# Lines that are never part of a transaction: e-mail footers, table titles.
FURNITURE = re.compile(
    r"system generated|do not reply|customer service|operating hours|careline|public holidays|^\+?\d[\d ]{6,}\.|^[A-Z0-9+&' ]+ TRANSACTION( HISTORY)?$",
    re.I,
)
# A table's heading row, e.g. "Date Status ... Amount (RM) Wallet Balance": names the table.
TABLE_HEAD = re.compile(r"^\s*(date|tarikh)\b.*?([\w+]+)\s+(balance|baki)\s*$", re.I)
# Reference numbers wrapped into the description: "20251120101 10000010000 TNGOW3MY1 941".
REF_TOKEN = re.compile(r"^(\d{3,}|(?=[A-Z0-9_]*\d[A-Z0-9_]*\d)[A-Z0-9_]{7,})$")


# Touch 'n Go's internal type codes (often wrapped mid-word by the PDF) -> plain words.
TNG_CODES = {
    "DUITNOW_TRANSFERTO": "DuitNow transfer to", "DUITNOW_TRANSFER": "DuitNow transfer",
    "DUITNOW_RECEIVEFROM": "DuitNow received from", "DUITNOW_RECEIVE": "DuitNow received",
    "CARDISSUANCE_PAYMENT": "Card payment", "MONEY_PACKET_REFUND": "Money packet refund", "MONEY_PACKET": "Money packet",
}  # fmt: skip
TNG_CODE_RE = [
    (re.compile(r"\s?".join(re.escape(c) for c in code)), label) for code, label in TNG_CODES.items()
]


# A time printed after the date ("06 Dec 2026 12:51 PM DuitNow…", Ryt Bank's Date/Time column).
LEAD_TIME = re.compile(r"^\s*\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:[AaPp]\.?[Mm]\.?)?(?=\s|$)")


def _clean_desc(text: str) -> str:
    text = LEAD_TIME.sub("", text)
    text = re.sub(r"([a-z])((?:[A-Z]{2,4})?\d{6,})", r"\1 \2", text)  # "EarningsMMF2025112", "Wallet2025…"
    out = " ".join(w for w in text.split() if not REF_TOKEN.match(w))
    for pat, label in TNG_CODE_RE:
        out = pat.sub(label + " ", out)
    out = re.sub(r"\s+(?:ref(?:erence)?|no)\.?\s*[:#]?\s*$", "", out, flags=re.I)  # its number was taken out
    return re.sub(r"\s+", " ", out).strip() or text.strip()


def _unlock(reader: Any, password: str | None) -> None:
    """Open an encrypted PDF. Many bank statements (Ryt / YTL Digital Bank, Maybank…) are
    "encrypted" with an empty user password: they open without asking, so an empty one is
    always tried first. Only when that fails is a password needed."""
    from pypdf.errors import DependencyError

    for pw in dict.fromkeys(["", *([password] if password else [])]):
        try:
            if reader.decrypt(pw):
                return
        except DependencyError as e:
            raise StatementError("This PDF's encryption can't be read on this server") from e
        except Exception:  # noqa: S112 (a damaged encryption dictionary: try the next one)
            continue
    if password:
        raise PasswordRequired("That password didn't open the PDF: check it and try again", wrong=True)
    raise PasswordRequired("This PDF needs a password to open: enter it to import the statement")


def _pdf(data: bytes, password: str | None = None) -> tuple[list[str], list[list[str]]]:
    from pypdf import PdfReader

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            _unlock(reader, password)
        lines = [ln for page in reader.pages for ln in (page.extract_text() or "").splitlines()]
    except StatementError:
        raise
    except Exception as e:
        raise StatementError("Couldn't read this PDF") from e
    return _pdf_rows(lines)


# A heading row with separate money-in and money-out columns (Ryt Bank: "Date/Time
# Description/Reference Money In (RM) Money Out (RM) Balance (RM)"; Maybank: "Debit Credit").
IN_HEAD = re.compile(r"\b(money\s+in|credit|deposits?|kredit|masuk|simpanan)\b", re.I)
OUT_HEAD = re.compile(r"\b(money\s+out|debit|withdrawals?|debet|keluar|pengeluaran)\b", re.I)
# An empty money-in / money-out cell printed as a dash, between two amounts: "3,060.00 - 3,272.35".
# Also one before the last two amounts: "GRAB*RIDE - 25.00 3,234.85" (nothing came in).
DASH_CELL = re.compile(
    r"(?<=\d\.\d\d)\s+[-–—](?=\s+(?:RM\s?)?\d)"
    r"|\s+[-–—](?=\s+(?:RM\s?)?\d[\d,]*\.\d\d\s+(?:RM\s?)?-?\d[\d,]*\.\d\d\s*$)"
)


def _in_out_order(ln: str) -> str | None:
    """ "in_out" / "out_in" for a heading row naming both columns (and a balance), else None."""
    i, o = IN_HEAD.search(ln), OUT_HEAD.search(ln)
    if not (i and o and re.search(r"\b(balance|baki|saldo)\b", ln, re.I)) or not re.search(
        r"\b(date|tarikh)", ln, re.I
    ):
        return None
    return "in_out" if i.start() < o.start() else "out_in"


def _in_minus_out(amounts: list[str], order: str) -> str:
    """Money in and money out cells (one of them empty or 0.00) -> one signed amount."""
    a, b = (money(x) or 0.0 for x in amounts[-3:-1])
    cin, cout = (a, b) if order == "in_out" else (b, a)
    v = abs(cin) - abs(cout)
    return f"{'+' if v >= 0 else '-'}{abs(v):.2f}"


def _pdf_rows(lines: list[str]) -> tuple[list[str], list[list[str]]]:
    """A PDF's text lines -> rows of Date/Description/Amount/Balance(/Table)."""
    rows: list[list[str]] = []
    order: str | None = None  # separate money in / out columns, in this order
    pending: list[str] | None = None  # the last complete row (its description may continue)
    partial: list[str] | None = None  # a dated line whose amounts are on the next line
    # Some statements hold more than one table, each with its own balance (Touch 'n Go:
    # the wallet, then GO+). Each row remembers which table it came from.
    section = ""
    for ln in lines:
        ln = ln.strip()
        if not ln or FURNITURE.search(ln):
            continue
        if (partial is not None or pending is not None) and (ln.isdigit() or REF_TOKEN.match(ln)):
            continue  # a piece of a reference number wrapped onto its own line ("941", "16")
        if o := _in_out_order(ln):
            order = o
        if head := TABLE_HEAD.match(ln):
            name = head.group(2)
            section = "" if name.lower() in ("running", "available", "closing", "ledger", "date") else name
            pending = partial = None
            continue
        m = DATE_START.match(ln)
        rest = ln[m.end() :] if m else ln
        if order:
            rest = DASH_CELL.sub(" 0.00", rest)
        tail = AMOUNTS_END.search(" " + rest)
        if m or partial is not None:
            if tail:
                amounts = re.findall(MONEY, tail.group(1))
                desc = (" " + rest)[: tail.start()].strip()
                when, desc = (m.group(1), desc) if m else (partial[0], f"{partial[1]} {desc}".strip())
                amount, balance = (amounts[-2], amounts[-1]) if len(amounts) >= 2 else (amounts[0], "")
                if order and len(amounts) >= 3:
                    amount = _in_minus_out(amounts, order)
                pending, partial = [when, desc, amount, balance, section], None
                rows.append(pending)
                continue
            if m:
                partial, pending = [m.group(1), rest.strip()], None
                continue
            if partial is not None and len(partial[1]) < 160:
                partial[1] = f"{partial[1]} {ln}".strip()
                continue
        if (
            pending is not None
            and not tail
            and len(pending[1]) < 160
            and len(ln) < 70
            and not NOT_DESC.search(ln)
        ):
            pending[1] = f"{pending[1]} {ln}".strip()  # a description wrapped onto the next line
    if not rows:
        raise StatementError(
            "No transactions found in this PDF. If it's a scanned image, export the statement as CSV or Excel from your bank's website instead."
        )
    for r in rows:
        r[1] = _clean_desc(r[1])
    if len({r[4] for r in rows}) > 1:
        return ["Date", "Description", "Amount", "Balance", "Table"], rows[:MAX_ROWS]
    return ["Date", "Description", "Amount", "Balance"], [r[:4] for r in rows][:MAX_ROWS]


def tables(header: list[str], rows: list[list[str]]) -> list[str]:
    """The tables a statement holds (e.g. ["Wallet", "GO+"]), in order; [] for one table."""
    if not header or header[-1] != "Table":
        return []
    return list(dict.fromkeys(r[-1] for r in rows))


def pick_table(
    header: list[str], rows: list[list[str]], want: str | None, account: dict[str, Any]
) -> tuple[str | None, list[list[str]]]:
    """Only the rows of one table: the one asked for, else the one the account's name points to
    (a "GO+" account gets the GO+ table), else the first (the wallet)."""
    names = tables(header, rows)
    if not names:
        return None, rows
    if want not in names:
        label = f"{account.get('name', '')} {account.get('institution', '')}".upper().replace(" ", "")
        want = next((n for n in names if n.upper().replace(" ", "") in label and n.upper() != "WALLET"), None)
        want = want or next((n for n in names if "WALLET" in n.upper()), names[0])
    return want, [r for r in rows if r[-1] == want]


# ── understanding values ───────────────────────────────────────────────────
MONTHS = {
    m: i + 1
    for i, m in enumerate(
        ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
    )
}
MONTHS.update({"mei": 5, "ogo": 8, "okt": 10, "dis": 12, "sept": 9})  # Malay and variants


def money(text: str) -> float | None:
    """'1,234.56' '(12.00)' '-12' '12.00 DR' 'RM12.00' '12.00-' -> signed float (DR = negative)."""
    t = str(text or "").strip()
    if not t:
        return None
    neg = (
        t.startswith("-")
        or t.endswith("-")
        or (t.startswith("(") and t.endswith(")"))
        or bool(re.search(r"\bDR\b|\bDB\b|\bD\b$", t, re.I))
    )
    num = re.sub(r"[^\d.,]", "", t)
    if not num or not re.search(r"\d", num):
        return None
    if re.search(r"\bRp\.?|\bIDR\b", t, re.I):
        from meowfee.finance.alerts import number

        v = number(num, "IDR")  # Rp1.234.567 or Rp 50.000,00: dots are thousands
        return None if v is None else (-v if neg else v)
    if re.search(r",\d{2}$", num) and (num.count(".") == 0 or num.rfind(",") > num.rfind(".")):
        num = num.replace(".", "").replace(",", ".")  # 1.234,56 style
    elif num.count(".") > 1:
        num = num.replace(".", "").replace(",", ".")  # 1.234.567 (rupiah without "Rp")
    num = num.replace(",", "")
    try:
        v = float(num)
    except ValueError:
        return None
    return -v if neg else v


def _date_parts(text: str) -> tuple[int, int, int | None] | None:
    t = str(text or "").strip()
    if not t:
        return None
    t = re.split(r"[ T]\d{1,2}:\d{2}", t)[0].strip()  # drop a time
    m = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", t)
    if m:
        return int(m[3]), int(m[2]), int(m[1])  # (day, month, year)
    m = re.match(r"^(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?$", t)
    if m:
        y = int(m[3]) if m[3] else None
        if y is not None and y < 100:
            y += 2000
        return int(m[1]), int(m[2]), y  # first, second: order decided later
    m = re.match(r"^(\d{1,2})[\s\-]+([A-Za-z]{3,9})[\s\-,]*(\d{2,4})?$", t)
    if m and m[2][:3].lower() in MONTHS:
        y = int(m[3]) if m[3] else None
        return int(m[1]), -MONTHS[m[2][:3].lower()], (y + 2000 if y and y < 100 else y)
    m = re.match(r"^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$", t)
    if m and m[1][:3].lower() in MONTHS:
        return int(m[2]), -MONTHS[m[1][:3].lower()], int(m[3])
    return None


def _dates(values: list[str], today: date) -> list[date | None]:
    """Parse a column of dates together, so day/month order is decided once."""
    parts = [_date_parts(v) for v in values]
    numeric = [p for p in parts if p and p[1] > 0]
    month_first = not any(p[0] > 12 for p in numeric) and any(p[1] > 12 for p in numeric)
    years = [p[2] for p in parts if p and p[2]]
    out: list[date | None] = []
    for p in parts:
        if not p:
            out.append(None)
            continue
        a, b, y = p
        if b < 0:
            d, mth = a, -b  # month given by name
        elif month_first:
            d, mth = b, a
        else:
            d, mth = a, b
        if y is None:  # "13/11" or "13 Nov": the statement's year, else the latest that isn't in the future
            y = max(years) if years else today.year
            if not years and (mth, d) > (today.month, today.day):
                y -= 1
        try:
            out.append(date(y, mth, d))
        except ValueError:
            out.append(None)
    return out


# ── mapping columns ────────────────────────────────────────────────────────
def guess_mapping(header: list[str], rows: list[list[str]]) -> dict[str, int | None]:
    mapping: dict[str, int | None] = {**{k: None for k in HEADINGS}, "desc2": None}
    for i, cell in enumerate(header):
        role = _role(cell)
        if role and mapping.get(role) is None:
            mapping[role] = i
        elif role == "desc" and mapping.get("desc2") is None:
            mapping["desc2"] = i  # e.g. Touch 'n Go's "Description" and "Details"
    sample = rows[:60]

    def share(i: int, test) -> float:
        vals = [r[i] for r in sample if i < len(r) and str(r[i]).strip()]
        return sum(1 for v in vals if test(v)) / len(vals) if vals else 0.0

    cols = range(len(header))
    used = {v for v in mapping.values() if v is not None}
    if mapping["date"] is None:
        best = max(cols, key=lambda i: share(i, _date_parts), default=None)
        if best is not None and share(best, _date_parts) > 0.6:
            mapping["date"] = best
            used.add(best)
    if mapping["amount"] is None and mapping["debit"] is None and mapping["credit"] is None:
        nums = [i for i in cols if i not in used and share(i, lambda v: money(v) is not None) > 0.7]
        if nums:
            mapping["amount"] = nums[0]
            used.add(nums[0])
            if mapping["balance"] is None and len(nums) > 1:
                mapping["balance"] = nums[-1]
                used.add(nums[-1])
    if mapping["desc"] is None:
        texts = [
            i
            for i in cols
            if i not in used and share(i, lambda v: money(v) is None and _date_parts(v) is None) > 0.6
        ]
        if texts:
            mapping["desc"] = max(texts, key=lambda i: sum(len(str(r[i])) for r in sample if i < len(r)))
    return mapping


# A status (column, or the first word of a PDF line) saying the transaction didn't go through.
FAILED = re.compile(
    r"^\s*(FAIL(ED|URE)?|UNSUCCESSFUL|CANCELL?ED|DECLINED|REJECTED|EXPIRED|VOID(ED)?)\b", re.I
)
STATUS_LEAD = re.compile(r"^(SUCCESS(FUL)?|COMPLETED?|PENDING|PROCESSING)\b\s*", re.I)
# A statement's summary lines, never transactions: opening / closing balance (a balance to
# check against) and totals (Touch 'n Go's "Total Reload", Ryt's "Total Money In"…).
BALANCE_LINE = re.compile(
    r"^\W*(?:(?:opening|closing|beginning|ending|starting|previous|brought forward|carried forward)\s+balance|"
    r"balance\s+(?:b/?f|c/?f|brought forward|carried forward|as at)|(?:b/?f|c/?f)\b|"
    r"baki\s+(?:awal|akhir|pembukaan|penutup|dibawa)|saldo\s+(?:awal|akhir))",
    re.I,
)
TOTAL_LINE = re.compile(
    r"^\W*(?:sub\s*)?(?:total|jumlah)\s+(?:amount\s+)?(?:of\s+)?(?:cash\s*in|cash\s*out|reloads?|top\s*ups?|spend(?:ing)?|"
    r"money\s+(?:in|out)|debits?|credits?|deposits?|withdrawals?|payments?|transactions?|incoming|outgoing|transfers?(?:\s+(?:in|out))?|"
    r"in|out|keluar|masuk|pengeluaran|simpanan|debit|kredit|earnings?|interest)\b|^\W*(?:grand\s+)?total\s*:?\s*$",
    re.I,
)
# Which way money went, from the words on the line (Touch 'n Go's transaction types and
# common bank wording). Checked in order; the first match wins.
DIRECTION: list[tuple[re.Pattern[str], int]] = [
    (re.compile(p, re.I), s)
    for p, s in [
        (
            r"\b(TRANSFER(RED)?|PAYMENT|PAY|SEN[DT]|MONEY SENT)\s+TO\b|\bTO WALLET\b|\bDUITNOW\s*(QR|PAY|TRANSFER(?!\s+FROM))\b",
            -1,
        ),
        (
            r"\bRECEIVE[DS]?\b|\bFROM WALLET\b|\b(TRANSFER(RED)?|PAYMENT|RECEIVED)\s+FROM\b|DUITNOW_RECEIVE|\bINCOMING\b|\bMONEY IN\b",
            1,
        ),
        (
            r"\b(RELOAD|AUTO ?RELOAD|TOP ?UP|TOPUP|REFUND(ED)?|CASH ?BACK|REVERSAL|REVERSED|REBATE|REWARDS?|EARNINGS?|INTEREST|"
            r"DIVIDENDS?|SALARY|GAJI|DEPOSIT|CASH ?IN|CREDITED|CREDIT|CR)\b",
            1,
        ),
        (
            r"\b(PAYMENT|PAY|PAID|PURCHASE|PEMBAYARAN|QR|WITHDRAWAL|WITHDRAW|CASH ?OUT|DEBITED|DEBIT|DR|TOLL|PARKING|FEE|CHARGES?|"
            r"BILL|SPENT|TRANSFER|PINDAHAN)\b",
            -1,
        ),
    ]
]


# Touch 'n Go wording. "eWallet Cash Out" moves money from the wallet into GO+; the GO+
# table then shows it as "GO+ Cash In" (money into GO+), with GO+'s daily earnings. A
# PDF can wrap the words apart ("GO+ Cash" ... "In"), so they're looked for anywhere.
GO_PLUS = re.compile(r"\bGO\s*\+|\bGO\s*PLUS\b|\bGOPLUS\b", re.I)
GO_PLUS_IN = re.compile(
    r"\bCASH\W*IN\b|\bTOP\W*UP\b|\bDEPOSIT\b|\bINVEST\w*|\bSUBSCRI\w*|\bEARNINGS?\b|\bINTEREST\b|\bRETURNS?\b|\bPROFIT\b",
    re.I,
)
GO_PLUS_OUT = re.compile(r"\bCASH\W*OUT\b|\bWITHDRAW\w*|\bREDEEM\w*|\bREDEMPTION\b", re.I)
TNG_TYPES: list[tuple[re.Pattern[str], int]] = [
    (re.compile(r"\bE-?WALLET\s+CASH\W*OUT\b", re.I), -1),  # wallet -> GO+
    (re.compile(r"\bE-?WALLET\s+CASH\W*IN\b", re.I), 1),
    (re.compile(r"DUITNOW_\s*TRANS", re.I), -1),  # DUITNOW_TRANSFER
    (re.compile(r"DUITNOW_\s*RECEI", re.I), 1),  # DUITNOW_RECEIVEFROM
]


def _tng(t: str) -> int | None:
    for pat, sign in TNG_TYPES:
        if pat.search(t):
            return sign
    if not GO_PLUS.search(t) or re.search(
        r"\bRELOAD\b", t, re.I
    ):  # "Quick Reload (via GO+ Balance)": into the wallet
        return None
    if GO_PLUS_IN.search(t):
        return 1
    if GO_PLUS_OUT.search(t):
        return -1
    if re.search(r"\bCASH\b", t, re.I):  # "GO+ Cash ... In" / "... Out", wrapped apart
        if re.search(r"\bIN\b", t, re.I):
            return 1
        if re.search(r"\bOUT\b", t, re.I):
            return -1
    return None


def direction(text: str) -> int | None:
    """+1 money in, −1 money out, None if the words don't say."""
    t = str(text or "").strip()
    if not t:
        return None
    if (g := _tng(t)) is not None:
        return g
    for pat, sign in DIRECTION:
        if pat.search(t):
            return sign
    return None


def _sign_word(text: str) -> int | None:
    """A DR / CR (or Transaction Type) cell -> +1 / −1."""
    t = str(text or "").strip().upper()
    if t in ("DR", "D", "DEBIT", "-", "OUT", "D/R", "DB", "DEBET", "KELUAR"):
        return -1
    if t in ("CR", "C", "CREDIT", "+", "IN", "C/R", "K", "KREDIT", "MASUK"):
        return 1
    return direction(t)


def _explicit(text: str) -> bool:
    """Does an amount cell itself say which way: a + or − sign, brackets, DR / CR?"""
    t = str(text or "").strip()
    return bool(re.match(r"^[-+(]", t) or re.search(r"[-+)]$", t) or re.search(r"\b(DR|CR|DB|D)\b", t, re.I))


def normalise(
    header: list[str], rows: list[list[str]], mapping: dict[str, int | None], today: date | None = None
) -> dict[str, Any]:
    """Rows -> [{date, desc, amount (+ in / − out), balance}] with problems noted."""
    today = today or date.today()
    if mapping.get("date") is None:
        raise StatementError("Pick which column has the date")
    if all(mapping.get(k) is None for k in ("amount", "debit", "credit")):
        raise StatementError("Pick which column has the amount (or the debit and credit columns)")
    col = lambda r, k: r[mapping[k]] if mapping.get(k) is not None and mapping[k] < len(r) else ""  # noqa: E731
    dates = _dates([col(r, "date") for r in rows], today)
    items: list[dict[str, Any]] = []
    anchors: list[dict[str, Any]] = []  # dated lines with a balance but no amount (opening balance…)
    skipped = 0
    for idx, (r, d) in enumerate(zip(rows, dates, strict=True)):
        if d is None:
            skipped += 1  # headings repeated on each page, totals, notes…
            continue
        parts = [
            str(col(r, "desc")).strip(),
            str(col(r, "desc2")).strip() if mapping.get("desc2") is not None else "",
        ]
        desc = re.sub(r"\s+", " ", " ".join(p for p in parts if p))
        status = str(col(r, "status")).strip()
        if FAILED.match(status) or (not status and FAILED.match(desc)):
            skipped += 1  # a failed payment never moved any money
            continue
        desc = (STATUS_LEAD.sub("", desc) if not status else desc)[:200] or "(no description)"
        labels = [desc, str(col(r, "sign")).strip() if mapping.get("sign") is not None else ""]
        is_balance = any(BALANCE_LINE.match(t) for t in labels if t)
        if is_balance or any(TOTAL_LINE.match(t) for t in labels if t):
            # "Opening Balance 300.00" is where the money stood, not RM300 coming in.
            bal = money(col(r, "balance")) if mapping.get("balance") is not None else None
            if bal is None and is_balance:
                raws = [col(r, k) for k in ("amount", "credit", "debit") if mapping.get(k) is not None]
                bal = next((v for v in map(money, raws) if v is not None), None)
            if bal is not None and is_balance:
                anchors.append({"i": idx, "date": d, "amount": None, "balance": bal, "known": True})
            skipped += 1
            continue
        known, raw_neg = False, False
        if mapping.get("debit") is not None or mapping.get("credit") is not None:
            dr, cr = money(col(r, "debit")), money(col(r, "credit"))
            if dr is None and cr is None:
                raw = col(r, "amount") if mapping.get("amount") is not None else ""
                amt, known = money(raw), _explicit(raw)
            else:
                amt, known = (abs(cr) if cr else 0.0) - (abs(dr) if dr else 0.0), True
        else:
            raw = col(r, "amount")
            amt = money(raw)
            known = _explicit(raw)
            raw_neg = known and amt is not None and amt < 0
        if amt is not None and not known and mapping.get("sign") is not None:
            s = _sign_word(col(r, "sign"))
            if s:
                amt, known = abs(amt) * s, True
        bal = money(col(r, "balance")) if mapping.get("balance") is not None else None
        if amt is None or round(amt, 2) == 0:  # nothing, or a GO+ earning under half a sen
            if bal is not None:
                anchors.append({"i": idx, "date": d, "amount": None, "balance": bal, "known": True})
            skipped += 1
            continue
        hint = " ".join(
            p for p in (str(col(r, "sign")) if mapping.get("sign") is not None else "", desc) if p
        )
        items.append({"date": d, "desc": desc, "amount": round(amt, 2), "balance": bal, "i": idx, "known": known,
                      "raw_neg": raw_neg, "hint": hint})  # fmt: skip
    # A file that marks money out with a minus sign: its unsigned amounts are money in.
    if any(x["raw_neg"] for x in items):
        for x in items:
            if not x["known"]:
                x["amount"], x["known"] = abs(x["amount"]), True
    by_balance = _signs_from_balance(items, anchors)
    for x in items:
        if x["known"]:
            continue
        s = direction(x["hint"])
        x["amount"] = round(abs(x["amount"]) * (s or -1), 2)
        if s is None:  # no clue at all: ask to check
            x["uncertain"] = True
    unsure = sum(1 for x in items if x.get("uncertain"))
    closing = _closing(items + anchors)
    for x in items:
        for k in ("known", "raw_neg", "hint"):
            x.pop(k, None)
    newest_first = len(items) > 1 and items[0]["date"] > items[-1]["date"]
    items.sort(key=lambda x: (x["date"], -x["i"] if newest_first else x["i"]))  # same day: oldest first too
    return {
        "items": items,
        "skipped": skipped,
        "signs_from_balance": by_balance > 0,
        "signs_unknown": bool(items) and unsure == len(items),
        "unsure": unsure,
        "closing_balance": closing,
    }


def _closing(items: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The statement's last balance: the newest line's, in the file's own order."""
    with_bal = sorted((x for x in items if x["balance"] is not None), key=lambda x: x["i"])
    if not with_bal:
        return None
    newest = max(x["date"] for x in with_bal)
    same = [x for x in with_bal if x["date"] == newest]
    ascending = with_bal[0]["date"] <= with_bal[-1]["date"]
    last = max(same, key=lambda x: x["i"]) if ascending else min(same, key=lambda x: x["i"])
    return {"date": newest.isoformat(), "balance": last["balance"]}


def _signs_from_balance(items: list[dict[str, Any]], anchors: list[dict[str, Any]] | None = None) -> int:
    """Unsigned amounts with a running balance: each line's sign from how the balance moved.

    Line by line, not all-or-nothing: a line is compared with the balance just
    before it; if that doesn't add up (two payments in the same minute listed
    the other way round, a GO+ line or failed payment that didn't move the
    wallet, a misread line), with the balances a few lines earlier and later.
    Lines nothing adds up for are left for the words on the line to decide.
    Returns how many lines got their sign this way."""
    seq = sorted((x for x in [*items, *(anchors or [])] if x["balance"] is not None), key=lambda x: x["i"])
    if len(seq) < 2 or all(x["known"] for x in items):
        return 0

    def fits(x: dict[str, Any], before: float) -> int | None:
        diff = round(x["balance"] - before, 2)
        if diff and abs(abs(diff) - abs(x["amount"])) < 0.011:
            return 1 if diff > 0 else -1
        return None

    # Oldest-first or newest-first? Whichever way more lines add up (dates break a tie).
    # A line adding up only counts if its words (if any) agree: GO+ earns nearly the same
    # each day, so its balance adds up read either way round, but "Earnings" is money in.
    def score(order: list[dict[str, Any]]) -> int:
        n = 0
        for a, b in pairwise(order):
            if b["amount"] is not None and (s := fits(b, a["balance"])) is not None:
                n += direction(b.get("hint", "")) in (None, s)
        return n

    fwd, back = score(seq), score(seq[::-1])
    order = seq if fwd > back or (fwd == back and seq[0]["date"] <= seq[-1]["date"]) else seq[::-1]
    done = 0
    for k, x in enumerate(order):
        if x["amount"] is None or x["known"]:
            continue
        if _tng(x.get("hint", "")) is not None:
            continue  # Touch 'n Go's own transaction type says which way, whatever the balance did
        s = fits(x, order[k - 1]["balance"]) if k > 0 else None
        if s is None:
            for dist in range(1, 5):  # nearby lines, before and after
                for j in (k - dist - 1, k + dist):
                    if 0 <= j < len(order) and j != k and (s := fits(x, order[j]["balance"])) is not None:
                        break
                if s is not None:
                    break
            # A nearby line can add up by chance (GO+ earns about the same every day); if the
            # line's own words (Daily Earnings, Payment…) say otherwise, the words win.
            words = direction(x.get("hint", ""))
            if s is not None and words is not None and words != s:
                s = None
        if s is None:
            continue
        x["amount"], x["known"] = round(abs(x["amount"]) * s, 2), True
        done += 1
    return done


# ── suggestions ────────────────────────────────────────────────────────────
DEFAULT_RULES: list[tuple[str, str, str | None]] = [
    # (pattern, category, type) — checked in order; first match wins
    (
        r"GRAB\s*FOOD|FOODPANDA|SHOPEEFOOD|MCDONALD|\bKFC\b|STARBUCKS|TEALIVE|\bZUS\b|MAMAK|RESTORAN|RESTAURANT|NASI|KOPITIAM|PIZZA|SUBWAY|MARRYBROWN|SECRET RECIPE|BOOST JUICE|CAFE|"
        r"TOAST ?BOX|YA ?KUN|FOOD ?REPUBLIC|KOUFU|HAWKER|DELIVEROO|"
        r"GO ?FOOD|GRAB ?FOOD|KOPI KENANGAN|JANJI JIWA|FORE COFFEE|SOLARIA|HOKBEN|RICHEESE|MIXUE|CHATIME|WARUNG|RUMAH MAKAN|BAKSO|SATE",
        "Food",
        "expense",
    ),
    (
        r"GRAB|AIRASIA RIDE|MAXIM|PETRONAS|SHELL|PETRON|CALTEX|\bBHP\b|TOLL|\bPLUS\b|SMART\s?TAG|PARKING|PARKIR|\bMRT\b|\bLRT\b|RAPID ?KL|KTM|EASYPARCEL|"
        r"\bGOJEK\b|GO ?RIDE|GO ?CAR|BLUEBIRD|PERTAMINA|TRANSJAKARTA|\bKRL\b|\bKAI\b|E-?TOLL|\bSIMPLYGO\b|TRANSITLINK|COMFORTDELGRO|\bTADA\b|\bGOJEK SG\b|ESSO|\bSPC\b",
        "Transport",
        "expense",
    ),
    (
        r"SHOPEE|LAZADA|TAOBAO|ZALORA|UNIQLO|IKEA|MR\.? ?DIY|DAISO|H&M|DECATHLON|TOKOPEDIA|BLIBLI|TIKTOK ?SHOP|BUKALAPAK|AMAZON|QOO10|COURTS|BEST DENKI|MINISO|ACE HARDWARE|INFORMA",
        "Shopping",
        "expense",
    ),
    (
        r"\bTNB\b|TENAGA|SYABAS|AIR SELANGOR|INDAH WATER|UNIFI|TIME DOTCOM|\bTM\b|MAXIS|CELCOM|\bDIGI\b|U ?MOBILE|YES 4G|\bSESB\b|\bSAJ\b|RANHILL|CUKAI|ASSESSMENT|"
        r"\bPLN\b|TOKEN LISTRIK|\bPDAM\b|TELKOMSEL|INDIHOME|\bXL\b|INDOSAT|\bBPJS\b|SP SERVICES|SP GROUP|SINGTEL|STARHUB|\bM1\b|SIMBA|CIRCLES",
        "Bills",
        "expense",
    ),
    (
        r"NETFLIX|SPOTIFY|YOUTUBE|DISNEY|APPLE\.COM|ITUNES|GOOGLE ?\*|GOOGLE PLAY|ASTRO|VIU|ICLOUD|CHATGPT|OPENAI|ADOBE|MICROSOFT",
        "Subscriptions",
        "expense",
    ),
    (
        r"AEON|JAYA GROCER|LOTUS|TESCO|GIANT|MYDIN|99 ?SPEEDMART|VILLAGE GROCER|\bNSK\b|TF VALUE|ECONSAVE|HERO MARKET|COLD STORAGE|MERCATO|FAMILYMART|7-?ELEVEN|KK MART|GROCER|"
        r"FAIRPRICE|NTUC|SHENG ?SIONG|\bGIANT\b|PRIME SUPERMARKET|DON ?DON ?DONKI|INDOMARET|ALFAMART|ALFAMIDI|HYPERMART|SUPERINDO|TRANSMART|LOTTE ?MART|HERO SUPERMARKET|RANCH MARKET|LAWSON",
        "Groceries",
        "expense",
    ),
    (
        r"GUARDIAN|WATSONS|CARING|CLINIC|KLINIK|HOSPITAL|PHARMACY|FARMASI|DENTAL|BIG PHARMACY|ALPRO|UNITY|POLYCLINIC|KIMIA FARMA|CENTURY|HALODOC|APOTEK|RUMAH SAKIT|PUSKESMAS",
        "Health",
        "expense",
    ),
    (
        r"INSURANCE|TAKAFUL|PRUDENTIAL|\bAIA\b|GREAT EASTERN|ALLIANZ|ETIQA|ZURICH|TOKIO MARINE",
        "Insurance",
        "expense",
    ),
    (r"AIRASIA|MALAYSIA AIRLINES|BATIK|AGODA|BOOKING\.COM|AIRBNB|TRIP\.COM|KLOOK|HOTEL", "Travel", "expense"),
    (r"\bGSC\b|\bTGV\b|CINEMA|STEAM|PLAYSTATION|NINTENDO", "Fun", "expense"),
    (r"ZAKAT|DERMA|DONATION|MASJID|SURAU|CHARITY", "Charity & zakat", "expense"),
    (r"\bLHDN\b|HASIL|INCOME TAX|CP ?500", "Tax", "expense"),
    (
        r"SERVICE CHARGE|ANNUAL FEE|\bSST\b|STAMP DUTY|LATE CHARGE|LATE PAYMENT|\bFEE\b|CAJ|COMMISSION",
        "Fees & charges",
        "expense",
    ),
    (r"SALARY|GAJI|PAYROLL|\bPAY\b.*\bSAL", "Salary", "income"),
    (r"BONUS", "Bonus", "income"),
    (r"DIVIDEND|DIVIDEN|\bASB\b.*(PROFIT|DIV)", "Dividends", "income"),
    (r"INTEREST|FAEDAH|PROFIT PAID|HIBAH|\bPROFIT\b", "Interest", "income"),
    (r"REFUND|REVERSAL|CASHBACK|RETURN", "Refund", "income"),
]
TRANSFER_WORDS = re.compile(
    r"\bSWEEP|GO\s*\+\s*CASH|CASH ?(?:IN|OUT)\b.*GO\s*\+|"
    r"TRANSFER|TRF|\bIBG\b|IBFT|DUITNOW|INSTANT TRANSFER|FUND TRANSFER|RELOAD|TOP ?UP|TOPUP|FPX|JOMPAY|PAYMENT TO|PAY TO|E-?WALLET|TNG|TOUCH ?N ?GO|BOOST|SHOPEEPAY|SETEL|BIGPAY",
    re.I,
)


# Money sent to or received from someone (not between your own accounts): the Transfer
# category. Pay, bonuses, dividends and refunds that arrive by transfer keep their own.
PERSON_TRANSFER = re.compile(
    r"\bTRANSFER(RED)?\b|\bTRF\b|\bIBG\b|\bIBFT\b|DUITNOW[ _]?(TRANSFER|TRANS|RECEIVED?|RECEI)|\bRECEIVE[DS]? FROM\b|"
    r"\bFROM WALLET\b|\bTO WALLET\b|\bPINDAHAN\b|\bMONEY SENT\b|\bSEND MONEY\b|\bINTERBANK\b",
    re.I,
)
NOT_A_PLAIN_TRANSFER = re.compile(
    r"SALARY|GAJI|PAYROLL|BONUS|DIVIDEN|INTEREST|FAEDAH|HIBAH|REFUND|CASH ?BACK|REVERSAL|\bQR\b|RELOAD|TOP ?UP|ZAKAT",
    re.I,
)


def is_person_transfer(text: str) -> bool:
    return bool(PERSON_TRANSFER.search(text or "")) and not NOT_A_PLAIN_TRANSFER.search(text or "")


# Account names that say nothing about where money went ("Cash" would match "eWallet Cash Out").
GENERIC = {"CASH", "SAVINGS", "SAVING", "WALLET", "EWALLET", "E-WALLET", "BANK", "ACCOUNT", "CURRENT", "MAIN", "SPENDING",
           "DEBIT", "CREDIT", "CARD", "MY", "THE", "JOINT", "PERSONAL", "OUR", "OURS"}  # fmt: skip


def _name_keys(a: dict[str, Any]) -> list[str]:
    keys = []
    for k in (a.get("name"), a.get("institution")):
        words = re.findall(r"[A-Z0-9+&'-]+", str(k or "").upper())
        if len(str(k or "").strip()) >= 3 and words and not all(w in GENERIC for w in words):
            keys.append(" ".join(words))
    return keys


def _says(up: str, key: str) -> bool:
    """The words of `key`, as whole words, in the line."""
    return bool(
        re.search(r"(?<![A-Z0-9])" + r"\W*".join(re.escape(w) for w in key.split()) + r"(?![A-Z0-9])", up)
    )


def suggest(
    desc: str, amount: float, rules: list[dict[str, Any]], accounts: list[dict[str, Any]], account_id: int
) -> dict[str, Any]:
    """Type, category and (for transfers) the other account, for one line."""
    up = desc.upper()
    # Your own rules first ("GRAB" -> Transport), longest match wins.
    for r in sorted(rules or [], key=lambda r: -len(str(r.get("match") or ""))):
        m = str(r.get("match") or "").strip().upper()
        if m and m in up:
            if r.get("type") == "transfer" and r.get("to_account"):
                return {
                    "type": "transfer",
                    "cat": "Savings",
                    "to_account": r["to_account"],
                    "why": f"your rule “{r['match']}”",
                }
            t = r.get("type") or ("income" if amount > 0 else "expense")
            return {"type": t, "cat": r.get("cat") or None, "why": f"your rule “{r['match']}”"}
    # Money moving to or from another account of yours: a transfer.
    if TRANSFER_WORDS.search(up):
        for a in accounts:
            if a["id"] == account_id:
                continue
            if (
                any(_says(up, k) for k in _name_keys(a))
                or any(p.search(up) for p in a.get("_pats", []))
                or (
                    re.search(r"TNG|TOUCH ?N ?GO", up)
                    and re.search(r"TOUCH|TNG", str(a.get("name", "")).upper())
                )
            ):
                return {
                    "type": "transfer",
                    "cat": "Savings",
                    "to_account": a["id"],
                    "why": f"looks like a transfer {'to' if amount < 0 else 'from'} {a.get('name')}",
                }
    if GO_PLUS.search(up) and (TRANSFER_WORDS.search(up) or re.search(r"\bCASH\b|\bRELOAD\b", up)):
        # Money between the Touch 'n Go wallet and GO+ is neither earned nor spent.
        return {"type": "income" if amount > 0 else "expense", "cat": "Transfer",
                "why": "money moved between the wallet and GO+ (add a GO+ account to make it a transfer)"}  # fmt: skip
    if is_person_transfer(up):
        return {
            "type": "income" if amount > 0 else "expense",
            "cat": "Transfer",
            "why": "a transfer to or from someone",
        }
    for pat, cat, typ in DEFAULT_RULES:
        if re.search(pat, up):
            if typ == "income" and amount < 0:
                continue  # "INTEREST CHARGED" on a loan is spending, not income
            if typ == "expense" and amount > 0 and cat != "Fees & charges":
                return {"type": "income", "cat": "Refund", "why": f"money back from {cat.lower()}"}
            return {
                "type": typ or ("income" if amount > 0 else "expense"),
                "cat": cat,
                "why": "recognised merchant",
            }
    return {"type": "income" if amount > 0 else "expense", "cat": None, "why": ""}


def ref(account_id: int, d: date, amount: float, desc: str, n: int) -> str:
    """Stable id for a statement line; n separates identical lines on the same day."""
    key = f"{account_id}|{d.isoformat()}|{amount:.2f}|{re.sub(r'[^A-Z0-9]', '', desc.upper())[:60]}|{n}"
    return hashlib.sha1(key.encode(), usedforsecurity=False).hexdigest()[:20]  # an id, not security


def effect(x: dict[str, Any], account_id: int) -> float | None:
    """What an existing meowfee transaction did to this account (+ in, − out)."""
    a = float(x.get("amount") or 0)
    t = x.get("type", "expense")
    if t == "transfer":
        if x.get("account") == account_id:
            return -a
        if x.get("to_account") == account_id:
            return a
        return None
    if x.get("account") != account_id or t == "settle":
        return None
    return a if t == "income" else -a


def anchor(existing: list[dict[str, Any]], account: dict[str, Any]) -> date | None:
    """The last day the account's balance was set to what the bank said (a balance
    adjustment, or an alert balance it already agreed with). Lines up to then are already
    counted in that balance: adding them again would shift it (the "+RM300" drift)."""
    days = [str(x.get("date") or "")[:10] for x in existing
            if x.get("account") == account.get("id") and "adjustment" in (x.get("tags") or [])]  # fmt: skip
    days.append(str(account.get("reconciled_at") or "")[:10])
    best = None
    for d in days:
        try:
            best = max(best or date.min, date.fromisoformat(d))
        except ValueError:
            continue
    return best


def preview(items: list[dict[str, Any]], existing: list[dict[str, Any]], account_id: int, rules: list[dict[str, Any]],
            accounts: list[dict[str, Any]], anchored: date | None = None) -> list[dict[str, Any]]:  # fmt: skip
    """Each line with its reference, suggestion and any duplicate it matches. With `anchored`
    (see anchor()), new lines on or before that day are "covered": shown, not added by default."""
    imported = {r for x in existing for r in (x.get("import_ref"), x.get("import_ref_to")) if r}
    # Transactions a line can match (each once): typed in by hand on this account, or a
    # transfer imported from the other account's statement (the wallet's "eWallet Cash Out"
    # is the same money as GO+'s "GO+ Cash In").
    pool = []
    for x in existing:
        if not x.get("date"):
            continue
        other_side = (
            x.get("type") == "transfer"
            and x.get("import_acc") not in (None, account_id)
            and not x.get("import_ref_to")
        )
        if x.get("import_ref") and not other_side:
            continue
        e = effect(x, account_id)
        if e is not None:
            pool.append(
                {
                    "id": x["id"],
                    "date": date.fromisoformat(x["date"][:10]),
                    "effect": round(e, 2),
                    "title": x.get("title") or x.get("cat") or "",
                }
            )
    used: set[int] = set()
    seen: dict[str, int] = {}
    out = []
    for it in items:
        base = (it["date"], it["amount"], it["desc"].upper())
        n = seen.get(str(base), 0)
        seen[str(base)] = n + 1
        r = ref(account_id, it["date"], it["amount"], it["desc"], n)
        match = None
        if r not in imported:
            cands = [
                p
                for p in pool
                if p["id"] not in used
                and abs(p["effect"] - it["amount"]) < 0.005
                and abs((p["date"] - it["date"]).days) <= 3
            ]
            if cands:
                match = min(cands, key=lambda p: abs((p["date"] - it["date"]).days))
                used.add(match["id"])
        s = suggest(it["desc"], it["amount"], rules, accounts, account_id)
        out.append({
            "ref": r, "date": it["date"].isoformat(), "desc": it["desc"], "amount": it["amount"], "balance": it["balance"],
            "status": "imported" if r in imported else "match" if match else "covered" if anchored and it["date"] <= anchored else "new",
            "uncertain": bool(it.get("uncertain")),
            "match": {"id": match["id"], "title": match["title"], "date": match["date"].isoformat()} if match else None,
            **s,
        })  # fmt: skip
    return out


def window(items: list[dict[str, Any]]) -> tuple[date, date] | None:
    if not items:
        return None
    return min(x["date"] for x in items) - timedelta(days=4), max(x["date"] for x in items) + timedelta(
        days=4
    )
