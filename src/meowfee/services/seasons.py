"""Seasonal themes: when Meowfee dresses up (Christmas, Chinese New Year, Hari Raya,
Deepavali, Halloween, Valentine's…) and for how long.

Festivals that move each year (Chinese New Year, Hari Raya, Deepavali, Mid-Autumn,
Wesak…) are dated from the public holiday calendars (services/holidays.py) of your
country and of Malaysia, Singapore and Indonesia, so a Singapore user still gets
Deepavali; a small table covers them if the calendars can't be reached. Fixed days
(Christmas, Valentine's, Halloween, New Year, national days) and Easter are computed.
"""

from __future__ import annotations

import logging
import re
from datetime import date, timedelta
from typing import Any

from . import holidays

log = logging.getLogger("meowfee.seasons")

# id -> (name, emoji, greeting)
SEASONS: dict[str, tuple[str, str, str]] = {
    "newyear": ("New Year", "🎆", "Happy New Year!"),
    "cny": ("Chinese New Year", "🧧", "Gong Xi Fa Cai! Happy Chinese New Year"),
    "valentine": ("Valentine's Day", "💕", "Happy Valentine's Day"),
    "ramadan": ("Ramadan", "🌙", "Ramadan Kareem"),
    "raya": ("Hari Raya Aidilfitri", "🌙", "Selamat Hari Raya Aidilfitri! Maaf zahir dan batin"),
    "easter": ("Easter", "🐣", "Happy Easter"),
    "vesak": ("Wesak Day", "🪷", "Happy Wesak Day"),
    "haji": ("Hari Raya Haji", "🐐", "Selamat Hari Raya Aidiladha"),
    "merdeka": ("Merdeka", "🇲🇾", "Selamat Hari Merdeka!"),
    "sgday": ("National Day", "🇸🇬", "Happy National Day, Singapore!"),
    "idday": ("Hari Kemerdekaan", "🇮🇩", "Dirgahayu Republik Indonesia!"),
    "midautumn": ("Mid-Autumn Festival", "🥮", "Happy Mid-Autumn Festival"),
    "sakura": ("Sakura Festival", "🌸", "Happy cherry blossom season! Time for hanami"),
    "halloween": ("Halloween", "🎃", "Happy Halloween"),
    "deepavali": ("Deepavali", "🪔", "Happy Deepavali! May your home be full of light"),
    "christmas": ("Christmas", "🎄", "Merry Christmas!"),
}

# Festivals found by name in the holiday calendars: (id, pattern, days before, days after).
MOVING: list[tuple[str, re.Pattern[str], int, int]] = [
    ("cny", re.compile(r"Chinese New Year|Lunar New Year|Imlek|Tahun Baru Cina", re.I), 7, 14),
    (
        "raya",
        re.compile(r"Hari Raya (Aidilfitri|Puasa)|Eid al-?Fitr|Idul Fitri|Hari Raya Idul Fitri", re.I),
        3,
        14,
    ),
    ("haji", re.compile(r"Hari Raya (Haji|Aidiladha)|Eid al-?Adha|Idul Adha", re.I), 2, 3),
    ("deepavali", re.compile(r"Deepavali|Diwali", re.I), 5, 2),
    ("midautumn", re.compile(r"Mid-?Autumn|Mooncake", re.I), 5, 1),
    ("vesak", re.compile(r"Wesak|Vesak|Waisak", re.I), 1, 1),
]
# If the calendars can't be reached: first day of each festival.
FALLBACK: dict[str, list[str]] = {
    "cny": ["2025-01-29", "2026-02-17", "2027-02-06", "2028-01-26", "2029-02-13", "2030-02-03"],
    "raya": ["2025-03-31", "2026-03-20", "2027-03-10", "2028-02-27", "2029-02-15", "2030-02-05"],
    "haji": ["2025-06-07", "2026-05-27", "2027-05-17", "2028-05-05", "2029-04-24", "2030-04-13"],
    "deepavali": ["2025-10-20", "2026-11-08", "2027-10-28", "2028-10-17", "2029-11-05", "2030-10-26"],
    "midautumn": ["2025-10-06", "2026-09-25", "2027-09-15", "2028-10-03", "2029-09-22", "2030-09-12"],
    "vesak": ["2025-05-12", "2026-05-31", "2027-05-20", "2028-05-09", "2029-05-27", "2030-05-16"],
}
FESTIVAL_CALENDARS = ("MY", "SG", "ID")
NATIONAL = {
    "MY": [("merdeka", 8, 28, 8, 31), ("merdeka", 9, 15, 9, 16)],
    "SG": [("sgday", 8, 3, 8, 9)],
    "ID": [("idday", 8, 14, 8, 17)],
}


def easter(year: int) -> date:
    """Western Easter Sunday (Anonymous Gregorian algorithm)."""
    a, b, c = year % 19, year // 100, year % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    ll = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * ll) // 451
    month = (h + ll - 7 * m + 114) // 31
    day = (h + ll - 7 * m + 114) % 31 + 1
    return date(year, month, day)


def _fixed(year: int, country: str) -> list[tuple[str, date, date]]:
    out = [
        ("newyear", date(year - 1, 12, 31), date(year, 1, 1)),
        ("valentine", date(year, 2, 7), date(year, 2, 14)),
        ("sakura", date(year, 3, 22), date(year, 4, 12)),  # cherry blossoms, the hanami weeks
        ("halloween", date(year, 10, 24), date(year, 10, 31)),
        ("christmas", date(year, 12, 1), date(year, 12, 26)),
        ("easter", easter(year) - timedelta(days=2), easter(year) + timedelta(days=1)),
    ]
    for sid, m1, d1, m2, d2 in NATIONAL.get(country, []):
        out.append((sid, date(year, m1, d1), date(year, m2, d2)))
    return out


async def _festival_days(country: str) -> dict[str, list[date]]:
    """First day of each moving festival, from the calendars (else the fallback table)."""
    found: dict[str, set[date]] = {sid: set() for sid, *_ in MOVING}
    codes = (
        [country] + [c for c in FESTIVAL_CALENDARS if c != country]
        if country in holidays.COUNTRIES
        else list(FESTIVAL_CALENDARS)
    )
    for code in codes:
        try:
            items = (await holidays.holidays(code))["items"]
        except Exception:  # that calendar adds nothing; the others (and the table) still do
            log.info("holiday calendar %s unavailable for seasons", code)
            continue
        for x in items:
            for sid, pat, *_ in MOVING:
                if pat.search(x["name"]) and x["kind"] in ("public", "regional", "observance"):
                    found[sid].add(date.fromisoformat(x["date"]))
    out: dict[str, list[date]] = {}
    for sid, days in found.items():
        # Holidays span days (CNY day 1 and 2): keep the first of each cluster.
        firsts, last = [], None
        for d in sorted(
            days
            | {date.fromisoformat(s) for s in FALLBACK.get(sid, []) if not _near(days, date.fromisoformat(s))}
        ):
            if last is None or (d - last).days > 20:
                firsts.append(d)
            last = d
        out[sid] = firsts
    return out


def _near(days: set[date], d: date) -> bool:
    return any(abs((x - d).days) <= 20 for x in days)


async def calendar(country: str = "MY", today: date | None = None) -> dict[str, Any]:
    """Every season from a month ago to a year ahead: [{id, name, emoji, greeting, start, end}]."""
    today = today or date.today()
    country = (country or "MY").upper()
    lo, hi = today - timedelta(days=31), today + timedelta(days=400)
    spans: list[tuple[str, date, date]] = []
    for y in range(today.year - 1, today.year + 3):
        spans += _fixed(y, country)
    days = await _festival_days(country)
    for sid, _, before, after in MOVING:
        for d in days.get(sid, []):
            spans.append((sid, d - timedelta(days=before), d + timedelta(days=after)))
            if sid == "raya":  # the fasting month before it
                spans.append(("ramadan", d - timedelta(days=30), d - timedelta(days=before + 1)))
    out = []
    for sid, a, b in sorted(spans, key=lambda s: (s[1], s[0])):
        if b >= lo and a <= hi:
            name, emoji, greet = SEASONS[sid]
            out.append(
                {
                    "id": sid,
                    "name": name,
                    "emoji": emoji,
                    "greeting": greet,
                    "start": a.isoformat(),
                    "end": b.isoformat(),
                }
            )
    return {
        "country": country,
        "items": out,
        "all": [{"id": k, "name": v[0], "emoji": v[1]} for k, v in SEASONS.items()],
    }


async def active(country: str = "MY", today: date | None = None) -> set[str]:
    """The seasons on today (their themes, and the holiday sets on sale)."""
    today = today or date.today()
    cal = await calendar(country, today)
    t = today.isoformat()
    return {x["id"] for x in cal["items"] if x["start"] <= t <= x["end"]}
