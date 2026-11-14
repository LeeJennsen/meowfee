"""Alarms: ring once at their time, on their weekdays, snooze, one-offs switch off."""

from datetime import datetime

from voi.services import reminders as r

from .conftest import H


def _runner(client):
    st = client.app.state
    from voi.services.context import Ctx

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
