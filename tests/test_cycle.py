"""Period tracker: predictions, privacy and reminders."""

from datetime import date, datetime

from kopimew.services import cycle
from kopimew.services import reminders as r

from .conftest import H


def _days(starts, length=5):
    out = []
    for s in starts:
        d0 = date.fromisoformat(s)
        out += [
            {"day": date.fromordinal(d0.toordinal() + i).isoformat(), "flow": "medium"} for i in range(length)
        ]
    return out


def test_predictions_from_history():
    days = _days(["2026-08-01", "2026-08-29", "2026-09-27", "2026-10-25"], 4)
    p = cycle.predict(days, {}, date(2026, 11, 1))
    assert p["cycle"] == 28 and p["period"] == 4
    assert p["next"] == date(2026, 11, 22)
    assert p["ovulation"] == date(2026, 11, 8) and p["fertile_from"] == date(2026, 11, 3)
    assert p["late"] == 0
    assert cycle.predict(days, {}, date(2026, 11, 26))["late"] == 4
    # no history: the person's typical length
    assert cycle.predict(_days(["2026-11-01"]), {"cycle_len": 31}, date(2026, 11, 2))["next"] == date(
        2026, 12, 2
    )
    assert cycle.predict([], {}, date(2026, 11, 2)) is None


def test_logs_are_private_and_sharing_is_a_summary(pair):
    a, b = pair
    r1 = a.post(
        "/api/items/cycle",
        json={"day": "2026-11-10", "flow": "heavy", "symptoms": ["Cramps"], "private": False},
        headers=H,
    )
    assert r1.status_code == 200 and r1.json()["private"] is True  # always private
    assert not [x for x in b.get("/api/items/cycle").json()]
    a.post("/api/items/cycle_share", json={"phase": "period", "next_period": "2026-12-08"}, headers=H)
    assert b.get("/api/items/cycle_share").json()[0]["next_period"] == "2026-12-08"
    assert a.post(
        "/api/items/cycle", json={"day": "2026-11-10", "flow": "gushing"}, headers=H
    ).status_code in (400, 422)


def test_period_due_reminder(client, pair):
    a, _ = pair
    for x in _days(["2026-09-01", "2026-09-29", "2026-10-27"], 4):
        a.post("/api/items/cycle", json=x, headers=H)
    st = client.app.state
    from kopimew.services.context import Ctx

    async def run(now):
        async with st.db.session() as s:
            return await r.check_cycles(
                Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter), now
            )

    # next period ~ 2026-11-24 → reminder on 22 Nov at 9:00, once
    client.portal.call(run, datetime(2026, 11, 21, 9, 0, 30))
    prof = a.get("/api/me").json()["user"]["profile"]
    assert "period" not in (prof.get("cycle_notified") or {}).get("kinds", [])
    client.portal.call(run, datetime(2026, 11, 22, 9, 0, 30))
    assert "period" in a.get("/api/me").json()["user"]["profile"]["cycle_notified"]["kinds"]
