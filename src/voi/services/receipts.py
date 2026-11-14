"""Reading a receipt photo: the shop, the date, the total (and tax).

The photo is read on your own server by Tesseract (installed in the Docker
image, English + Malay); nothing is sent anywhere else. Receipt text is then
searched for the total: the line labelled TOTAL / JUMLAH / GRAND TOTAL /
AMOUNT DUE (not subtotal, tax, change or cash given), else the largest
amount. Results are a suggestion you check before saving.
"""

from __future__ import annotations

import asyncio
import re
import shutil
from datetime import date
from typing import Any

from .statements import _dates, money

MAX_BYTES = 10 * 1024 * 1024


class ReceiptError(ValueError):
    pass


def available() -> bool:
    return shutil.which("tesseract") is not None


async def read_text(image: bytes) -> str:
    if not image:
        raise ReceiptError("No photo")
    if len(image) > MAX_BYTES:
        raise ReceiptError("The photo is larger than 10 MB")
    if not available():
        raise ReceiptError(
            "Receipt reading isn't installed on this server (Tesseract). Rebuild the Docker image to add it, or type the amount."
        )
    for langs in ("eng+msa", "eng"):
        proc = await asyncio.create_subprocess_exec(
            "tesseract", "stdin", "stdout", "-l", langs, "--psm", "6",
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        )  # fmt: skip
        try:
            out, err = await asyncio.wait_for(proc.communicate(image), timeout=30)
        except TimeoutError as e:
            proc.kill()
            raise ReceiptError("Reading the receipt took too long") from e
        if proc.returncode == 0:
            return out.decode("utf-8", "replace")
        if b"Failed loading language" not in err and b"Error opening data file" not in err:
            raise ReceiptError("Couldn't read that photo: try a sharper, flat picture in good light")
    raise ReceiptError("Couldn't read that photo")


TOTAL = re.compile(
    r"\b(grand\s*total|net\s*total|total\s*(?:amount|due|payable|rm|incl)?|jumlah(?:\s*besar|\s*bersih)?|amount\s*due|amaun|balance\s*due|to\s*pay)\b",
    re.I,
)
NOT_TOTAL = re.compile(
    r"\b(sub\s*-?\s*total|subtotal|tax|sst|gst|service\s*(?:charge|tax)|rounding|change|baki|cash|tunai|tendered|discount|diskaun|items?|qty|kuantiti|saving)\b",
    re.I,
)
CASH_LINE = re.compile(
    r"\b(cash|tunai|tendered|change|baki|paid|bayar|card|kad|visa|master|debit|credit|ewallet|e-wallet|tng|grabpay|boost)\b",
    re.I,
)  # money handed over, not the total
TAX = re.compile(r"\b(sst|gst|service\s*tax|tax|cukai)\b", re.I)
AMOUNT = re.compile(r"(?:RM|MYR|\$)?\s?(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})\b")
DATE = re.compile(
    r"\b(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4})\b"
)
SKIP_NAME = re.compile(
    r"receipt|resit|invoice|invois|tax|cukai|sdn|bhd|tel|phone|www|http|gst|sst|reg|no\.|^\W*$", re.I
)


def parse(text: str, today: date | None = None) -> dict[str, Any]:
    today = today or date.today()
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    total = None
    for ln in lines:  # the labelled total; the last one wins (after discounts and rounding)
        if TOTAL.search(ln) and not NOT_TOTAL.search(
            ln.split(TOTAL.search(ln).group(0))[0] + TOTAL.search(ln).group(0)
        ):
            amounts = [money(a) for a in AMOUNT.findall(ln)]
            amounts = [a for a in amounts if a]
            if amounts:
                total = amounts[-1]
    if total is None:  # fall back to the biggest amount on the receipt
        allv = [money(a) for ln in lines if not CASH_LINE.search(ln) for a in AMOUNT.findall(ln)]
        allv = [a for a in allv if a and a < 1e6]
        total = max(allv) if allv else None
    tax = None
    for ln in lines:
        if TAX.search(ln) and not TOTAL.search(ln):
            v = [money(a) for a in AMOUNT.findall(ln)]
            if v and v[-1] and (total is None or v[-1] < total):
                tax = v[-1]
    when = None
    for m in DATE.finditer(text):
        d = _dates([m.group(1)], today)[0]
        if d and d <= today and (today - d).days < 400:
            when = d.isoformat()
            break
    merchant = next(
        (
            re.sub(r"\s{2,}", " ", ln)[:60]
            for ln in lines[:6]
            if len(re.sub(r"[^A-Za-z]", "", ln)) >= 3 and not SKIP_NAME.search(ln)
        ),
        None,
    )
    return {
        "amount": round(total, 2) if total else None,
        "tax": round(tax, 2) if tax else None,
        "date": when,
        "merchant": merchant,
    }
