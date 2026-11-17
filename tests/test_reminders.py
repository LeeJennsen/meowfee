"""Calendar repeats and reminders."""

from datetime import date, datetime

from meowfee.services import reminders as r

from .conftest import H


def on(e, *days):
    return [r.occurs_on(e, date.fromisoformat(d)) for d in days]


def test_repeats_every_n_until_and_skips():
    assert on(
        {"date": "2026-11-02", "repeat": "weekly", "every": 2}, "2026-11-02", "2026-11-09", "2026-11-16"
    ) == [True, False, True]
    assert on({"date": "2026-01-31", "repeat": "monthly"}, "2026-02-28", "2026-03-31", "2026-04-30") == [
        True,
        True,
        True,
    ]  # month-end
    assert on({"date": "2024-02-29", "repeat": "yearly"}, "2025-02-28", "2028-02-29") == [True, True]
    e = {"date": "2026-11-01", "repeat": "daily", "until": "2026-11-05", "skip": ["2026-11-03"]}
    assert on(e, "2026-11-02", "2026-11-03", "2026-11-05", "2026-11-06") == [True, False, True, False]
    assert on({"date": "2026-11-10"}, "2026-11-09", "2026-11-10", "2026-11-11") == [False, True, False]


def test_reminder_fires_once_for_both(client, pair):
    a, _b = pair
    ev = a.post(
        "/api/items/event",
        json={"title": "Dinner date", "date": "2026-11-20", "time": "19:30", "remind": 60, "who": "both"},
        headers=H,
    ).json()
    st = client.app.state
    from meowfee.services.context import Ctx

    async def go(now):
        async with st.db.session() as s:
            return await r.check(
                Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter), now
            )

    assert client.portal.call(go, datetime(2026, 11, 20, 18, 0)) == 0  # 90 min before: too early
    client.portal.call(
        go, datetime(2026, 11, 20, 18, 31)
    )  # within the hour: fires (push may have no devices)
    saved = next(x for x in a.get("/api/items/event").json() if x["id"] == ev["id"])
    assert saved["reminded"] == ["2026-11-20"]
    assert client.portal.call(go, datetime(2026, 11, 20, 18, 45)) == 0  # once only


def test_habit_reminder_only_for_who_has_not_done_it(client, pair):
    a, _b = pair
    hb = a.post(
        "/api/items/habit", json={"name": "Read", "remind": "21:00", "together": True, "done": {}}, headers=H
    ).json()
    me = a.get("/api/items/habit").json()[0]["user_id"]
    a.patch(
        f"/api/items/habit/{hb['id']}", json={"done": {str(me): ["2026-11-20"]}}, headers=H
    )  # Jen already read today
    st = client.app.state
    from meowfee.services.context import Ctx

    async def go(now):
        async with st.db.session() as s:
            return await r.check(
                Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter), now
            )

    client.portal.call(go, datetime(2026, 11, 20, 20, 0))  # before the time: nothing
    assert a.get("/api/items/habit").json()[0].get("reminded", {}) == {}
    client.portal.call(go, datetime(2026, 11, 20, 21, 5))
    reminded = a.get("/api/items/habit").json()[0]["reminded"]
    assert str(me) not in reminded and list(reminded.values()) == ["2026-11-20"]  # only the partner
    assert r.habit_due_today({"schedule": "days", "days": [0, 2]}, date(2026, 11, 16)) is True  # a Monday
    assert r.habit_due_today({"schedule": "days", "days": [0, 2]}, date(2026, 11, 17)) is False
