"""Reading a bank, card or e-wallet alert into a transaction.

The alert can be a phone notification (forwarded by the Android app), an SMS, an email
forwarded to your Meowfee address, an Apple Pay purchase sent by an iPhone Shortcut, or
text you paste. Malaysian, Singaporean and Indonesian banks and wallets word them in
English, Malay or Indonesian, e.g.

  Maybank   RM12.30 was charged to your card ending 1234 at STARBUCKS on 20/11/2026
  CIMB      Card ending 1234 was used for RM12.30 at STARBUCKS
  TNG       You've paid RM5.00 to KEDAI MAJU
  DBS       Amount: SGD12.30 From: DBS/POSB card ending 1234 To: STARBUCKS
  OCBC/UOB  A transaction of SGD 12.30 was made with your UOB Card ending 1234 at …
  BCA       Transaksi Rp50.000 di INDOMARET dgn Kartu Kredit BCA 1234
  GoPay     Pembayaran Rp25.000 ke Kopi Kenangan berhasil
  DuitNow   You have received RM100.00 from ALI BIN ABU
  TNG       DuitNow Transfer is successful! You have successfully transferred RM 1.00 to ALI.
  Ryt Bank  Transfer settled! Hi ALI, You've sent RM5.00 to ABU on 6/12/2026, 12:51 PM (GMT+8)

Anything that isn't a completed money movement (one-time codes, declined or failed
payments, promotions) gives None, so it is never added.
"""

from __future__ import annotations

import re
from datetime import UTC, date, datetime, timedelta, timezone
from typing import Any

# ── what isn't a transaction ───────────────────────────────────────────────
NOT_TXN = re.compile(
    r"\bOTP\b|\bTAC\b|one[- ]time (pass|code|pin)|verification code|security code|\bkod (pengesahan|keselamatan|TAC)\b|"
    r"kode (verifikasi|OTP|rahasia)|do not share|don'?t share|never share|jangan (beri|kongsi|berikan|bagikan)|"
    r"\bdeclined\b|\bunsuccessful\b|\bnot successful\b|\bfailed\b|\bgagal\b|\bditolak\b|tidak berjaya|\brejected\b|"
    r"insufficient|\bpending approval\b|has been cancelled|telah dibatalkan|"
    r"\bpromo(tion)?s?\b|\bvoucher\b|\bT&Cs?\b|terms (and|&) conditions|\bshop now\b|\bdeal(s)? of\b|limited time|"
    r"\bwin\b|\bup to\b.*\b(off|cashback)\b|\b\d+% off\b|statement is ready|e-?statement|penyata .* sedia|"
    r"payment due|minimum payment|due date|tarikh akhir|jatuh tempo|bill is ready|reminder",
    re.I,
)

# ── amounts ────────────────────────────────────────────────────────────────
CUR = {
    "RM": "MYR", "MYR": "MYR", "SGD": "SGD", "S$": "SGD", "SG$": "SGD", "IDR": "IDR", "RP": "IDR", "RP.": "IDR",
    "USD": "USD", "US$": "USD", "EUR": "EUR", "€": "EUR", "GBP": "GBP", "£": "GBP", "AUD": "AUD", "A$": "AUD",
    "JPY": "JPY", "¥": "JPY", "THB": "THB", "฿": "THB", "PHP": "PHP", "₱": "PHP", "HKD": "HKD", "HK$": "HKD",
    "CNY": "CNY", "RMB": "CNY", "KRW": "KRW", "₩": "KRW", "TWD": "TWD", "NT$": "TWD", "VND": "VND", "₫": "VND",
    "INR": "INR", "₹": "INR", "NZD": "NZD", "CAD": "CAD", "CHF": "CHF", "AED": "AED", "SAR": "SAR", "$": None,
}  # fmt: skip
_CUR_KEYS = sorted(CUR, key=len, reverse=True)
_CUR_RE = "|".join(re.escape(k) for k in _CUR_KEYS)
NUM = r"\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?"
AMOUNT = re.compile(
    rf"(?<![A-Z0-9])(?P<cur>{_CUR_RE})\s?(?P<num>{NUM})(?![\d])|(?<![\d.,])(?P<num2>{NUM})\s?(?P<cur2>MYR|SGD|IDR|USD|EUR|GBP|AUD|THB|PHP|HKD|JPY|RM)\b",
    re.I,
)
# An amount right after these is a balance or a limit, not what was spent.
NOT_THE_AMOUNT = re.compile(
    r"(balance|\bbal\b|baki|saldo|available|limit|had|remaining|sisa|tersedia|outstanding|minimum|min\.?|due)\W*(\w+\W+){0,3}$",
    re.I,
)


def number(num: str, cur: str | None) -> float | None:
    """'1,234.56' '1.234,56' 'Rp50.000' '12' -> float; rupiah has no cents and dots for thousands."""
    n = num.replace(" ", "")
    if cur == "IDR":
        if re.search(r",\d{1,2}$", n):
            n = n[: n.rfind(",")].replace(".", "").replace(",", "") + "." + n[n.rfind(",") + 1 :]
        elif re.search(r"\.\d{2}$", n) and n.count(".") == 1 and "," in n:
            n = n.replace(",", "")  # 1,000,000.00
        else:
            n = n.replace(".", "").replace(",", "")
    elif (
        re.search(r",\d{1,2}$", n)
        and (n.count(".") == 0 or n.rfind(",") > n.rfind("."))
        and n.count(",") == 1
    ):
        n = n.replace(".", "").replace(",", ".")  # 1.234,56
    elif n.count(".") > 1:
        n = n.replace(".", "")
    else:
        n = n.replace(",", "")
    try:
        v = float(n)
    except ValueError:
        return None
    return v if 0 < v < 1e12 else None


# …and these, of those, are the account's balance after the payment (not a limit or a due amount).
BALANCE_WORD = re.compile(
    r"(balance|\bbal\b|baki|saldo|available|remaining|sisa|tersedia)\W*(\w+\W+){0,3}$", re.I
)


def reported_balance(text: str) -> float | None:
    """The balance an alert says is left ("Bal: RM1,234.50", "Baki RM12"), or None."""
    for m in AMOUNT.finditer(text or ""):
        before = text[max(0, m.start() - 40) : m.start()]
        if not BALANCE_WORD.search(before) or re.search(
            r"(limit|outstanding|minimum|due)\W*(\w+\W+){0,1}$", before, re.I
        ):
            continue
        raw_cur = (m.group("cur") or m.group("cur2") or "").upper()
        v = number(m.group("num") or m.group("num2"), CUR.get(raw_cur, CUR.get(raw_cur.rstrip("."))))
        if v is not None:
            return v
    return None


def amounts(text: str) -> list[tuple[float, str | None, int]]:
    """(amount, currency, position) for each amount that isn't a balance or a limit."""
    out = []
    for m in AMOUNT.finditer(text):
        raw_cur = (m.group("cur") or m.group("cur2") or "").upper()
        cur = CUR.get(raw_cur, CUR.get(raw_cur.rstrip(".")))
        v = number(m.group("num") or m.group("num2"), cur)
        if v is None or NOT_THE_AMOUNT.search(text[max(0, m.start() - 40) : m.start()]):
            continue
        out.append((v, cur, m.start()))
    return out


# ── which way the money went ───────────────────────────────────────────────
MONEY_IN = re.compile(
    r"\breceived?\b|\bcredited\b|\bdeposit(ed)?\b|\brefund(ed)?\b|\bcash ?back\b|\brebate\b|\bincoming\b|"
    r"\btransfer(red)? from\b|\bsent you\b|\bfrom\s+\S+.*\bto your (account|wallet)\b|has been added to your|"
    r"\breloaded\b|\btop[- ]?up successful\b|\btopped up\b|\bsalary\b|\binterest (paid|credited)\b|"
    r"\bditerima\b|\bdana masuk\b|\buang masuk\b|\bmasuk\b|\bterima\b|\bmenerima\b|\bdikreditkan\b|(?<!kartu )(?<!kad )\bkredit(an)?\b|"
    r"\bpengembalian dana\b|\bisi (semula|ulang)\b|\bpindahan masuk\b|\bduitnow (received|diterima)\b|"
    r"\b(has )?(transferred|sent)\b[^\n]{0,30}\bto you\b",
    re.I,
)
MONEY_OUT = re.compile(
    r"\bspent\b|\bspend\b|\bpurchase[ds]?\b|\bpaid\b|\bpayment\b|\bpay\b|\bcharged\b|\bdebited\b|\bdeducted\b|"
    r"\bwithdraw(n|al)?\b|\btransaction (of|amount)\b|\bwas used\b|\bused (for|at)\b|\btransfer(red)? to\b|\bsent\b|"
    r"\bpembayaran\b|\bpembelian\b|\bbayar\b|\bbelanja\b|\btarik tunai\b|\btransfer ke\b|\bkirim\b|\bdidebit\b|"
    r"\bpotongan\b|\bdana keluar\b|\bpembayaran anda\b|\bbayaran\b|\bdibayar\b|\bpengeluaran\b|\bpindahan\b|"
    r"\btransaksi\b|\bauthori[sz]ed\b|\bapproved\b|\btransferred\b|\btransfer (is )?(successful|settled|completed)\b|"
    r"\btransfer of\b|\bduitnow qr\b|\bduitnow transfer\b|\bpindahan wang\b",
    re.I,
)

# ── who it was paid to / from ──────────────────────────────────────────────
STOP = r"(?=\s+(?:on|using|with|via|dgn|dengan|pada|tgl|tanggal|from|for|ref|reference|at\s+\d|is|was|has|telah|berhasil|successful(?:ly)?|sebesar|amounting)\b|[.,;!|\n]|\s+\d{1,2}[/-]\d{1,2}|\s+\d{1,2}:\d{2}|\s+RM|\s+Rp|\s+SGD|$)"
MERCHANT = [
    re.compile(r"(?:^|[!.:]\s+|\n)(?P<m>[A-Z][A-Za-z.'@/&-]*(?: [A-Z][A-Za-z.'@/&-]*){0,6}) has (?:transferred|sent)\b"),
    re.compile(r"\b(?:merchant(?: name)?|to|payee|penerima|recipient|nama merchant|toko)\s*:\s*(?P<m>[^\n|]{2,60})", re.I),
    re.compile(r"\b(?:from|sender|pengirim|dari)\s*:\s*(?P<m>[^\n|]{2,60})", re.I),
    re.compile(rf"\b(?:at|di|@)\s+(?![\d:]+\s?(?:AM|PM)\b)(?P<m>[A-Za-z0-9][^\n]{{1,60}}?){STOP}", re.I),
    re.compile(rf"\b(?:paid|pay|payment|transfer(?:red)?|sent|bayar|pembayaran|kirim|transfer)\b[^\n]{{0,40}}?\b(?:to|ke|kepada)\s+(?P<m>[A-Za-z0-9][^\n]{{1,60}}?){STOP}", re.I),
    re.compile(rf"\b(?:from|dari|daripada)\s+(?P<m>[A-Za-z0-9][^\n]{{1,60}}?){STOP}", re.I),
    re.compile(rf"\b(?:to|ke|kepada)\s+(?P<m>[A-Za-z][^\n]{{1,60}}?){STOP}", re.I),
]  # fmt: skip
NOT_A_MERCHANT = re.compile(
    r"^(your|you|the|a|an|my|anda|kamu|account|acc|a/c|card|kad|kartu|wallet|ewallet|e-wallet|rekening|akaun|"
    r"\d+|x+\d*|\*+\d*|SGT|MYT|WIB|\(SGT\))\b",
    re.I,
)
CARD = re.compile(
    r"(?:ending(?: with| in)?|ends? (?:with|in)|berakhir(?:an)?(?: dengan)?|no\.?|number|nombor|nomor|kartu|card|kad)\s*[:#]?\s*(?:[x*•·.]+[\s-]?)*(?P<d>\d{4})\b"
    r"|[x*•·]{2,}[\s-]?(?P<d2>\d{4})\b"
    r"|\b(?:kartu|card|kad)\b[^\d\n]{0,25}?(?<![\d.,])(?P<d3>\d{4})\b(?![.,]\d)",
    re.I,
)
DATE = re.compile(
    r"(?<![\d.,])(?P<d>\d{1,2})(?P<s>[/\-. ])(?P<m>\d{1,2}|[A-Za-z]{3,9})(?P=s)(?P<y>\d{2,4})\b|\b(?P<y2>20\d{2})-(?P<m2>\d{2})-(?P<d2>\d{2})\b"
    r"|(?<![\d.,])(?P<d3>\d{1,2})\s?(?P<m3>[A-Za-z]{3,9})\b"
)
MONTHS = {
    m: i + 1
    for i, m in enumerate(
        ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
    )
}
MONTHS.update({"mei": 5, "ogo": 8, "agu": 8, "agt": 8, "okt": 10, "des": 12, "dis": 12})

# Android apps -> institution id (finance/institutions.json), for notifications that don't name the bank.
APPS = {
    "com.maybank2u.life": "mae", "com.maybank2u.m2umobile": "maybank", "com.cimb.cimbocto": "cimb", "com.cimbmalaysia": "cimb",
    "com.cimb.octo": "cimb", "my.com.publicbank.pbengage": "publicbank", "com.rhbgroup.rhbmobilebanking": "rhb",
    "my.com.hongleongconnect.mobileconnect": "hongleong", "com.ambank.ambankonline": "ambank", "my.com.bankislam.go": "bankislam",
    "com.gxbank.app": "gxbank", "my.com.aeonbank": "aeonbank", "com.ryt.bank": "ryt", "my.rytbank.app": "ryt", "my.com.tngdigital.ewallet": "tng",
    "com.grabtaxi.passenger": "grabpay", "my.com.myboost": "boost", "com.shopee.my": "shopeepay", "com.setel.mobile": "setel",
    "com.bigpay.app": "bigpay", "com.dbs.sg.dbsmbanking": "dbs", "com.dbs.dbspaylah": "paylah", "com.dbs.sg.digibank": "dbs",
    "com.ocbc.mobile": "ocbc-sg", "com.uob.mighty.app": "uob-sg", "sg.trust": "trust", "com.gxs.bank": "gxs",
    "com.youtrip.app": "youtrip", "com.bca": "bca", "com.bca.mybca.omni.android": "bca", "id.bmri.livin": "mandiri",
    "id.co.bri.brimo": "bri", "src.com.bni": "bni", "com.bsm.activity2": "bsi", "id.co.cimbniaga.mobile.android": "cimbniaga",
    "com.jago.digitalBanking": "jago", "id.co.bankbkemobile.digitalbank": "seabank", "com.btpn.dc": "jenius",
    "com.gojek.app": "gopay", "com.gojek.gopay": "gopay", "ovo.id": "ovo", "id.dana": "dana", "com.telkom.mwallet": "linkaja",
    "com.transferwise.android": "wise", "com.revolut.revolut": "revolut", "com.bcadigital.blu": "blu",
}  # fmt: skip


# Packages we don't know exactly yet, by a word in their id (Ryt Bank ships as a YTL app).
APP_WORDS = [
    ("ryt", "ryt"), ("rytbank", "ryt"), ("ytldigital", "ryt"), ("ytlbank", "ryt"), ("tngdigital", "tng"), ("touchngo", "tng"), ("maybank2u", "maybank"),
    ("cimb", "cimb"), ("publicbank", "publicbank"), ("rhb", "rhb"), ("hongleong", "hongleong"), ("ambank", "ambank"),
    ("bankislam", "bankislam"), ("gxbank", "gxbank"), ("aeonbank", "aeonbank"), ("myboost", "boost"), ("grab", "grabpay"),
    ("shopee", "shopeepay"), ("bigpay", "bigpay"),
]  # fmt: skip


def app_inst(app: str) -> str | None:
    """The bank or wallet whose Android app sent an alert."""
    if not app:
        return None
    if app in APPS:
        return APPS[app]
    parts = app.lower().split(".")
    return next((inst for word, inst in APP_WORDS if any(p.startswith(word) for p in parts)), None)


WALLETS = {
    "tng",
    "grabpay",
    "boost",
    "shopeepay",
    "setel",
    "bigpay",
    "paylah",
    "youtrip",
    "gopay",
    "ovo",
    "dana",
    "linkaja",
    "mae",
}


TRANSFER = re.compile(
    r"\btransfer(red|s)?\b|\bduitnow\b(?! qr)|\bsent\b|\bpindahan\b|\bkirim\b|\binterbank\b|\bIBG\b|\bFPX\b(?! payment)",
    re.I,
)


def _clean_merchant(m: str) -> str:
    m = re.sub(r"\s+", " ", m).strip(" -:*#'\"")
    m = re.sub(r"\b(ref(erence)?|no|id)\b.*$", "", m, flags=re.I).strip(" -:")
    m = re.sub(r"\s+\d{6,}.*$", "", m)  # trailing reference numbers
    return m[:60]


def merchant(text: str) -> str:
    for pat in MERCHANT:
        for m in pat.finditer(text):
            name = _clean_merchant(m.group("m"))
            if len(name) >= 2 and not NOT_A_MERCHANT.match(name) and not AMOUNT.fullmatch(name):
                return name
    return ""


def when(text: str, today: date) -> date:
    """The date the alert gives, if it's a sensible one; else today."""
    for m in DATE.finditer(text):
        try:
            if m.group("y2"):
                d = date(int(m.group("y2")), int(m.group("m2")), int(m.group("d2")))
            else:
                dd, mm, yy = (
                    (m.group("d"), m.group("m"), m.group("y"))
                    if m.group("d")
                    else (m.group("d3"), m.group("m3"), None)
                )
                mon = int(mm) if mm.isdigit() else MONTHS.get(mm[:3].lower())
                if not mon:
                    continue
                y = int(yy) if yy else today.year
                y = y + 2000 if y < 100 else y
                d = date(y, mon, int(dd))
                if not yy and d > today:
                    d = date(y - 1, mon, int(dd))
        except ValueError:
            continue
        if today - timedelta(days=45) <= d <= today + timedelta(days=1):
            return min(d, today)
    return today


TIME = re.compile(
    r"(?<![\d.,:])(?P<h>[01]?\d|2[0-3])(?::(?P<mi>[0-5]\d)(?::[0-5]\d)?|\.(?P<mi2>[0-5]\d)(?=\s?[AaPp]\.?[Mm]))"
    r"\s?(?P<ap>[AaPp]\.?[Mm]\.?)?(?![\d])"
    r"(?:\s*\(?\s*(?:GMT|UTC)\s?(?P<tz>[+-]\d{1,2})(?::?(?P<tzm>\d{2}))?\s*\)?)?"
)
MYT = timezone(timedelta(hours=8))  # Malaysia, Singapore: where the alerts this reads come from


def occurred(text: str, day: date, tz: timezone | None = None) -> datetime | None:
    """The moment an alert says the money moved ("on 6/12/2026, 12:51 PM (GMT+8)"), in UTC,
    or None when it gives no time. Without a GMT offset, the bank's local time (GMT+8)."""
    m = TIME.search(text or "")
    if not m:
        return None
    h, mi = int(m.group("h")), int(m.group("mi") or m.group("mi2"))
    ap = (m.group("ap") or "").lower()
    if ap.startswith("p") and h < 12:
        h += 12
    elif ap.startswith("a") and h == 12:
        h = 0
    if m.group("tz"):
        off = int(m.group("tz"))
        mins = int(m.group("tzm") or 0) * (1 if off >= 0 else -1)
        tz = timezone(timedelta(hours=off, minutes=mins))
    local = datetime(day.year, day.month, day.day, h, mi, tzinfo=tz or MYT)
    return local.astimezone(UTC)


# The counterparty is the person themself: "to LEE JENNSEN", "LEE JENNSEN has transferred … to you".
def _name_tokens(name: str) -> list[str]:
    return re.findall(r"[A-Z0-9]+", (name or "").upper())


def is_own_name(who: str, names: list[str]) -> bool:
    """Whether `who` (from an alert) is one of the person's own names. A name counts when
    all of its words show up in `who`; a one-word name only when it is a long one."""
    got = set(_name_tokens(who))
    if not got:
        return False
    for n in names:
        toks = _name_tokens(n)
        if not toks or (len(toks) == 1 and len(toks[0]) < 6):
            continue
        if set(toks) <= got:
            return True
    return False


# "to / from <someone>" just before a card or account number: it is that someone's.
# "to your account", "from your card" are the person's own, and so is a "From:" label
# (the card that paid, in DBS-style alerts).
COUNTERPARTY = re.compile(
    r"\b(?:(?:to|ke|kepada)\s*:|(?:to|ke|kepada|into|from|dari|daripada)\b(?!\s*:))"
    r"(?P<own>\s+(?:your|you|anda|kamu|akaun anda|rekening anda)\b)?",
    re.I,
)


def _cards(body: str) -> tuple[str | None, str | None]:
    """(the alert's own account or card digits, the other side's)."""
    own = other = None
    for m in CARD.finditer(body):
        digits = m.group("d") or m.group("d2") or m.group("d3")
        before = body[max(0, m.start() - 80) : m.start()]
        last = None
        for p in COUNTERPARTY.finditer(before):
            last = p
        if (
            last is not None
            and not last.group("own")
            and not re.search(r"\b(your|anda|kamu)\b", before[last.end() :], re.I)
        ):
            other = other or digits
        else:
            own = own or digits
    return own, other


def parse(text: str, *, title: str = "", app: str = "", today: date | None = None) -> dict[str, Any] | None:
    """The transaction in an alert: signed amount (negative = money out), currency, who,
    card's last 4 digits, the bank or wallet, and the date. None if it isn't one."""
    today = today or date.today()
    body = re.sub(
        r"[ \t\r\f\v]+", " ", f"{title}\n{text}" if title and title not in text else text or title
    ).strip()
    if not body or len(body) > 20000:
        return None
    if NOT_TXN.search(body):
        return None
    found = amounts(body)
    if not found:
        return None
    # The first amount that has a currency; else the first one.
    amount, cur, pos = next((a for a in found if a[1]), found[0])
    if cur is None and re.search(r"\$", body[max(0, pos - 2) : pos + 1]):
        cur = None  # a bare $: the account's own currency decides
    near = body[max(0, pos - 160) : pos + 160]
    in_hit, out_hit = MONEY_IN.search(near), MONEY_OUT.search(near)
    if in_hit and out_hit:
        # "Payment received", "Transfer from …": whichever is closer to the amount wins.
        sign = 1 if abs(in_hit.start() - min(pos, 160)) <= abs(out_hit.start() - min(pos, 160)) else -1
        if re.search(
            r"\b(you('ve| have)? received|anda (telah )?menerima|kamu (terima|menerima)|dana masuk)\b|\bto you\b",
            near,
            re.I,
        ):
            sign = 1
        elif re.search(
            r"\b(you('ve| have)? (successfully )?(paid|sent|spent|transferred)|kamu (bayar|kirim)|anda (bayar|membayar))\b",
            near,
            re.I,
        ):
            sign = -1
    elif in_hit:
        sign = 1
    elif out_hit:
        sign = -1
    elif CARD.search(body):
        sign = -1  # "Card ending 1234: RM12.30 at …" is spending
    else:
        sign = 0
    inst = app_inst(app or "")
    if (
        inst in WALLETS
        and re.search(r"\b(reload(ed)?|top[- ]?up|isi (ulang|saldo|semula)|cash ?in)\b", near, re.I)
        and not re.search(r"\b(paid|pay|bayar)\b", near, re.I)
    ):
        sign = 1  # in the wallet's own app, a reload is money coming in
    if not sign:
        return None
    card, other_card = _cards(body)
    day = when(body, today)
    return {
        "amount": round(sign * amount, 2),
        "currency": cur,
        "merchant": merchant(body),
        "card": card,
        # The other side's digits ("transferred … to LEE's Ryt Bank account ending 6751"):
        # where the money went (or came from), never the account the alert is about.
        "other_card": other_card,
        "inst": inst,
        "date": day,
        "at": occurred(body, day),
        # A movement between accounts (DuitNow / bank / wallet transfer), not a purchase.
        "transfer": bool(TRANSFER.search(body)),
        "text": body[:300],
    }


def from_wallet(fields: dict[str, Any]) -> str:
    """An iPhone Shortcut's Wallet transaction (merchant, amount, card name) as alert text."""
    amount = str(fields.get("amount") or "").strip()
    who = str(fields.get("merchant") or fields.get("name") or "").strip()
    card = str(fields.get("card") or "").strip()
    return f"Spent {amount} at {who}{f' with {card}' if card else ''}".strip()
