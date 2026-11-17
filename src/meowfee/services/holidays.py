"""Public holidays for the calendar, from Google's public holiday calendars (iCal,
no key). Fetched by this server and cached, so phones never contact Google.

Each holiday is one of:
  public      - a national public holiday
  regional    - a public holiday in some states/regions only (names listed)
  observance  - a notable day that is not a day off (Valentine's, Ramadan start…)
"""

from __future__ import annotations

import asyncio
import re
import time
import urllib.request
from typing import Any

from meowfee.core.errors import BadRequest

# ISO country code -> (name, Google calendar id part)
COUNTRIES: dict[str, tuple[str, str]] = {
    "MY": ("Malaysia", "malaysia"), "SG": ("Singapore", "singapore"), "ID": ("Indonesia", "indonesian"),
    "PH": ("Philippines", "philippines"), "TH": ("Thailand", "th"), "VN": ("Vietnam", "vietnamese"),
    "JP": ("Japan", "japanese"), "KR": ("South Korea", "south_korea"), "CN": ("China", "china"),
    "HK": ("Hong Kong", "hong_kong"), "TW": ("Taiwan", "taiwan"), "IN": ("India", "indian"),
    "AU": ("Australia", "australian"), "NZ": ("New Zealand", "new_zealand"), "GB": ("United Kingdom", "uk"),
    "US": ("United States", "usa"), "CA": ("Canada", "canadian"),
}  # fmt: skip
URL = (
    "https://calendar.google.com/calendar/ical/en.{}%23holiday%40group.v.calendar.google.com/public/basic.ics"
)
TTL = 12 * 3600
_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}


def _unescape(s: str) -> str:
    return s.replace("\\n", "\n").replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\").strip()


def parse_ics(text: str) -> list[dict[str, Any]]:
    """iCal text -> [{date, name, kind, regions}] sorted by date."""
    text = re.sub(r"\r?\n[ \t]", "", text)  # unfold continuation lines
    out = []
    for block in re.findall(r"BEGIN:VEVENT(.*?)END:VEVENT", text, re.S):
        d = re.search(r"^DTSTART;VALUE=DATE:(\d{4})(\d{2})(\d{2})", block, re.M)
        s = re.search(r"^SUMMARY:(.*)$", block, re.M)
        if not d or not s:
            continue
        desc = _unescape(m.group(1)) if (m := re.search(r"^DESCRIPTION:(.*)$", block, re.M)) else ""
        name = _unescape(s.group(1))
        regions: list[str] = []
        if "(regional holiday)" in name or desc.startswith("Public holiday in"):
            kind = "regional"
            name = name.replace("(regional holiday)", "").strip()
            if desc.startswith("Public holiday in"):
                first = desc.split("\n", 1)[0].removeprefix("Public holiday in").strip()
                regions = [r.strip() for r in re.split(r",| and ", first) if r.strip()]
        elif desc.startswith("Public holiday"):
            kind = "public"
        else:
            kind = "observance"
        out.append(
            {
                "date": f"{d.group(1)}-{d.group(2)}-{d.group(3)}",
                "name": name,
                "kind": kind,
                "regions": regions,
            }
        )
    out.sort(key=lambda x: (x["date"], x["name"]))
    return out


def _fetch(code: str) -> str:
    req = urllib.request.Request(URL.format(COUNTRIES[code][1]), headers={"User-Agent": "meowfee-calendar"})  # noqa: S310
    with urllib.request.urlopen(req, timeout=12) as r:  # noqa: S310 (fixed https URL)
        return r.read(4 * 1024 * 1024).decode("utf-8", "replace")


async def holidays(code: str, year: int | None = None) -> dict[str, Any]:
    code = (code or "").upper()
    if code not in COUNTRIES:
        raise BadRequest("Unknown country")
    hit = _cache.get(code)
    if not hit or time.time() - hit[0] > TTL:
        try:
            items = parse_ics(await asyncio.to_thread(_fetch, code))
            _cache[code] = hit = (time.time(), items)
        except Exception:
            if not hit:  # offline and nothing cached: an empty list, the calendar still works
                return {"country": code, "name": COUNTRIES[code][0], "items": [], "stale": True}
    items = hit[1] if not year else [x for x in hit[1] if x["date"].startswith(str(year))]
    return {"country": code, "name": COUNTRIES[code][0], "items": items, "stale": False}


def countries() -> list[dict[str, str]]:
    return [{"code": k, "name": v[0]} for k, v in sorted(COUNTRIES.items(), key=lambda kv: kv[1][0])]
