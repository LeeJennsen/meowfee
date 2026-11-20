"""Holiday themes: which season is on, from the holiday calendars or the fallback table."""

import asyncio
from datetime import date

from meowfee.services import holidays, seasons

from .conftest import H


def test_easter():
    assert seasons.easter(2026) == date(2026, 4, 5)
    assert seasons.easter(2027) == date(2027, 3, 28)


def _on(cal, day):
    return {x["id"] for x in cal["items"] if x["start"] <= day <= x["end"]}


def test_calendar_without_the_internet(monkeypatch):
    async def offline(code, year=None):
        raise OSError("offline")

    monkeypatch.setattr(holidays, "holidays", offline)
    cal = asyncio.run(seasons.calendar("MY", date(2026, 11, 20)))
    assert _on(cal, "2026-12-24") == {"christmas"}
    assert _on(cal, "2027-02-06") == {"cny"}  # from the table
    assert "merdeka" in _on(cal, "2027-08-31")
    assert _on(cal, "2027-03-11") == {"raya"} and "ramadan" in _on(cal, "2027-02-20")
    assert _on(cal, "2026-10-31") == {"halloween"}
    sg = asyncio.run(seasons.calendar("SG", date(2027, 7, 1)))
    assert "sgday" in _on(sg, "2027-08-09") and "merdeka" not in _on(sg, "2027-08-31")
    assert {"christmas", "cny", "raya", "deepavali", "halloween", "valentine"} <= {
        x["id"] for x in cal["all"]
    }


def test_calendar_from_holidays(monkeypatch):
    async def cal(code, year=None):
        items = (
            [{"date": "2027-10-28", "name": "Deepavali", "kind": "public", "regions": []}]
            if code == "MY"
            else []
        )
        return {"country": code, "items": items}

    monkeypatch.setattr(holidays, "holidays", cal)
    got = asyncio.run(seasons.calendar("MY", date(2027, 9, 1)))
    dv = [x for x in got["items"] if x["id"] == "deepavali"]
    assert dv[0]["start"] == "2027-10-23" and dv[0]["end"] == "2027-10-30"


def test_endpoint(pair, monkeypatch):
    async def offline(code, year=None):
        raise OSError("offline")

    monkeypatch.setattr(holidays, "holidays", offline)
    a, _ = pair
    r = a.get("/api/seasons", params={"country": "ID"}, headers=H)
    assert r.status_code == 200 and r.json()["country"] == "ID"
