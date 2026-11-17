"""Alarms: ring once at their time, on their weekdays, snooze, one-offs switch off."""

from datetime import datetime

from meowfee.services import reminders as r

from .conftest import H


def _runner(client):
    st = client.app.state
    from meowfee.services.context import Ctx

    async def go(now):
        async with st.db.session() as s:
            return await r.check_alarms(
                Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter), now
            )

    return lambda now: client.portal.call(go, now)


def test_weekday_alarm_rings_once(client, pair):
    a, b = pair
    al = a.post(
        "/api/items/alarm", json={"time": "07:00", "days": [0, 1, 2, 3, 4], "label": "Work"}, headers=H
    ).json()
    assert al["private"] is True  # alarms are always private
    assert all(x["id"] != al["id"] for x in b.get("/api/items/alarm").json())
    run = _runner(client)
    assert run(datetime(2026, 11, 16, 6, 59)) == 0  # Monday, too early
    assert run(datetime(2026, 11, 16, 7, 0, 30)) >= 1  # rings
    assert run(datetime(2026, 11, 16, 7, 1)) == 0  # once
    assert run(datetime(2026, 11, 21, 7, 0, 30)) == 0  # Saturday: not on its days
    saved = next(x for x in a.get("/api/items/alarm").json() if x["id"] == al["id"])
    assert saved["fired"] == "2026-11-16" and saved.get("on", True) is True  # defaults are not stored


def test_one_off_switches_off_and_snooze(client, pair):
    a, _b = pair
    al = a.post("/api/items/alarm", json={"time": "06:30", "label": "Flight"}, headers=H).json()
    run = _runner(client)
    run(datetime(2026, 11, 17, 6, 30, 10))
    saved = next(x for x in a.get("/api/items/alarm").json() if x["id"] == al["id"])
    assert saved["on"] is False
    assert a.post(f"/api/alarms/{al['id']}/snooze?minutes=10", headers=H).json() == {"ok": True}
    assert a.post(f"/api/alarms/{al['id']}/snooze").status_code == 403  # needs the app header


def test_bad_alarm_time(client, pair):
    a, _b = pair
    assert a.post("/api/items/alarm", json={"time": "25:00"}, headers=H).status_code in (400, 422)


def test_heads_up_skip_date_and_snooze_limit(client, pair):
    a, _b = pair
    run = _runner(client)
    al = a.post(
        "/api/items/alarm",
        json={"time": "06:00", "days": [0, 1, 2, 3, 4, 5, 6], "pre": 10, "max_snooze": 1, "snooze_min": 5},
        headers=H,
    ).json()

    def saved():
        return next(x for x in a.get("/api/items/alarm").json() if x["id"] == al["id"])

    run(datetime(2026, 11, 16, 5, 51))  # heads-up 10 min before
    assert saved()["pre_sent"] == "2026-11-16" and saved().get("fired") is None
    run(datetime(2026, 11, 16, 6, 0, 10))
    assert saved()["fired"] == "2026-11-16"
    assert a.post(f"/api/alarms/{al['id']}/snooze", headers=H).status_code == 200
    assert a.post(f"/api/alarms/{al['id']}/snooze", headers=H).status_code == 409  # only 1 allowed
    # skipping tomorrow
    a.patch(f"/api/items/alarm/{al['id']}", json={"skip": "2026-11-17"}, headers=H)
    run(datetime(2026, 11, 17, 6, 0, 10))
    assert saved()["fired"] == "2026-11-16"
    # a one-off on a set date rings only that day, then switches off
    one = a.post("/api/items/alarm", json={"time": "09:30", "date": "2026-11-20"}, headers=H).json()
    run(datetime(2026, 11, 19, 9, 30, 10))
    assert next(x for x in a.get("/api/items/alarm").json() if x["id"] == one["id"]).get("fired") is None
    run(datetime(2026, 11, 20, 9, 30, 10))
    got = next(x for x in a.get("/api/items/alarm").json() if x["id"] == one["id"])
    assert got["fired"] == "2026-11-20" and got["on"] is False
