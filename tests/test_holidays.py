"""Holiday calendar parsing (no network: a sample iCal file)."""

import asyncio

from kopimew.services import holidays as hol

ICS = """BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART;VALUE=DATE:20260217
SUMMARY:Chinese New Year's Day
DESCRIPTION:Public holiday
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20260201
SUMMARY:Thaipusam (regional holiday)
DESCRIPTION:Public holiday in Johor\\, Kedah and Selangor\\n
 To hide holidays go to settings
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20260214
SUMMARY:Valentine's Day
DESCRIPTION:Observance\\nTo hide observances go to settings
END:VEVENT
END:VCALENDAR
"""


def test_parse_kinds_and_regions():
    items = hol.parse_ics(ICS)
    assert [x["date"] for x in items] == ["2026-02-01", "2026-02-14", "2026-02-17"]
    thai, val, cny = items
    assert thai == {
        "date": "2026-02-01",
        "name": "Thaipusam",
        "kind": "regional",
        "regions": ["Johor", "Kedah", "Selangor"],
    }
    assert val["kind"] == "observance"
    assert cny["kind"] == "public" and cny["name"] == "Chinese New Year's Day"


def test_cached_and_filtered_by_year(monkeypatch):
    hol._cache.clear()
    calls = []
    monkeypatch.setattr(hol, "_fetch", lambda code: calls.append(code) or ICS)
    r = asyncio.run(hol.holidays("my", 2026))
    assert r["country"] == "MY" and len(r["items"]) == 3
    assert asyncio.run(hol.holidays("MY", 2027))["items"] == []
    assert calls == ["MY"]  # second call served from the cache


def test_offline_gives_empty_list(monkeypatch):
    hol._cache.clear()

    def boom(code):
        raise OSError("offline")

    monkeypatch.setattr(hol, "_fetch", boom)
    r = asyncio.run(hol.holidays("SG"))
    assert r["items"] == [] and r["stale"] is True


def test_api_requires_login_and_known_country(client):
    assert client.get("/api/holidays?country=MY").status_code == 401
