"""Period tracker: predictions, consent, privacy, partner sharing and reminders."""

from datetime import date, datetime

from meowfee.services import cycle
from meowfee.services import reminders as r

from .conftest import H


def _days(starts, length=5):
    out = []
    for s in starts:
        d0 = date.fromisoformat(s)
        out += [
            {"day": date.fromordinal(d0.toordinal() + i).isoformat(), "flow": "medium"} for i in range(length)
        ]
    return out


def _track(c):
    assert c.post("/api/cycle/tracking", json={"on": True}, headers=H).status_code == 200


def _log_history(c):
    for x in _days(["2026-09-01", "2026-09-29", "2026-10-27"], 4):
        x["sex"], x["notes"], x["temp"] = "unprotected", "secret", 36.5
        assert c.post("/api/items/cycle", json=x, headers=H).status_code == 200


def _run_reminders(client, now):
    st = client.app.state
    from meowfee.services.context import Ctx

    async def run():
        async with st.db.session() as s:
            return await r.check_cycles(
                Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter), now
            )

    return client.portal.call(run)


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


def test_phases():
    days = _days(["2026-09-27", "2026-10-25"], 4)
    p = cycle.predict(days, {}, date(2026, 11, 1))
    ph = lambda d: cycle.phase(days, p, d)  # noqa: E731
    assert ph(date(2026, 10, 26)) == "period"
    assert ph(date(2026, 10, 31)) == "follicular"
    assert ph(date(2026, 11, 8)) == "ovulation" and ph(date(2026, 11, 5)) == "fertile"
    assert ph(date(2026, 11, 15)) == "luteal" and ph(date(2026, 11, 25)) == "late"


def test_logs_are_private_and_sharing_is_a_summary(pair):
    a, b = pair
    _track(a)
    r1 = a.post(
        "/api/items/cycle",
        json={"day": "2026-11-10", "flow": "heavy", "symptoms": ["Cramps"], "private": False},
        headers=H,
    )
    assert r1.status_code == 200 and r1.json()["private"] is True  # always private
    assert not [x for x in b.get("/api/items/cycle").json()]
    # the summary items older versions wrote are private now too
    a.post("/api/items/cycle_share", json={"phase": "period", "next_period": "2026-12-08"}, headers=H)
    assert b.get("/api/items/cycle_share").json() == []
    assert a.post(
        "/api/items/cycle", json={"day": "2026-11-10", "flow": "gushing"}, headers=H
    ).status_code in (400, 422)


def test_tracking_needs_consent_and_records_it(pair):
    a, _ = pair
    assert (
        a.post("/api/items/cycle", json={"day": "2026-11-10", "flow": "light"}, headers=H).status_code == 403
    )
    # the client can't write consent itself
    a.patch("/api/me", json={"profile": {"cycle_consent": "2020-01-01", "cycle_track": True}}, headers=H)
    assert "cycle_consent" not in a.get("/api/me").json()["user"]["profile"]
    prof = a.post("/api/cycle/tracking", json={"on": True}, headers=H).json()["user"]["profile"]
    assert prof["cycle_track"] is True and prof["cycle_consent"].startswith("20")
    assert (
        a.post("/api/items/cycle", json={"day": "2026-11-10", "flow": "light"}, headers=H).status_code == 200
    )
    # turning it off also stops sharing
    a.patch("/api/me", json={"profile": {"cycle_share": True}}, headers=H)
    off = a.post("/api/cycle/tracking", json={"on": False}, headers=H).json()["user"]["profile"]
    assert off["cycle_track"] is False and off["cycle_share"] is False


def test_partner_sees_only_what_is_shared(pair):
    a, b = pair
    _track(a)
    _log_history(a)
    # nothing shared yet: no summary, and no cycle settings in the partner's copy of the profile
    a.patch("/api/me", json={"profile": {"cycle_goal": "conceive", "cycle_len": 29}}, headers=H)
    assert b.get("/api/cycle/partner").json()["share"] is None
    pp = b.get("/api/me").json()["partner"]["profile"]
    assert not [k for k in pp if k.startswith("cycle_")]

    # phase & next period only (the default)
    a.patch("/api/me", json={"profile": {"cycle_share": True}}, headers=H)
    assert b.get("/api/me").json()["partner"]["profile"] == {**pp, "cycle_shared": True}
    s = b.get("/api/cycle/partner").json()["share"]
    assert s["next_period"] and s["phase"] and s["cycle_day"] >= 1
    today = s["today"]
    a.post(
        "/api/items/cycle",
        json={"day": today, "moods": ["😢 Sad"], "symptoms": ["Cramps"], "sex": "protected", "notes": "x"},
        headers=H,
    )
    s = b.get("/api/cycle/partner", params={"day": today}).json()["share"]
    for k in ("fertile_from", "fertile_to", "moods", "symptoms", "sex", "notes", "temp"):
        assert k not in s, k
    assert s["phase"] not in ("fertile", "ovulation")

    # opt-in extras
    a.patch(
        "/api/me",
        json={
            "profile": {"cycle_share_fertile": True, "cycle_share_mood": True, "cycle_share_symptoms": True}
        },
        headers=H,
    )
    s = b.get("/api/cycle/partner", params={"day": today}).json()["share"]
    assert s["fertile_from"] and s["moods"] == ["😢 Sad"] and s["symptoms"] == ["Cramps"]
    assert "sex" not in s and "notes" not in s
    # the date can't be used to read your partner's history
    past = date.fromordinal(date.fromisoformat(today).toordinal() - 20).isoformat()
    assert b.get("/api/cycle/partner", params={"day": past}).json()["share"]["today"] == today
    # nothing about yourself here, and the raw logs stay private
    assert a.get("/api/cycle/partner").json()["share"] is None
    assert b.get("/api/items/cycle").json() == []

    # tracking off: nothing shared any more
    a.post("/api/cycle/tracking", json={"on": False}, headers=H)
    assert b.get("/api/cycle/partner").json()["share"] is None
    assert "cycle_shared" not in b.get("/api/me").json()["partner"]["profile"]


def test_both_partners_can_track_and_share(pair):
    a, b = pair
    for c in (a, b):
        _track(c)
        _log_history(c)
        c.patch("/api/me", json={"profile": {"cycle_share": True}}, headers=H)
    assert a.get("/api/cycle/partner").json()["share"]["user_id"] == b.get("/api/me").json()["user"]["id"]
    assert b.get("/api/cycle/partner").json()["share"]["user_id"] == a.get("/api/me").json()["user"]["id"]


def test_delete_all_my_cycle_data(pair):
    a, b = pair
    _track(a)
    _log_history(a)
    a.patch("/api/me", json={"profile": {"cycle_share": True, "cycle_len": 30, "luteal_len": 13}}, headers=H)
    assert a.delete("/api/cycle/data").status_code == 403  # CSRF header required
    r1 = a.delete("/api/cycle/data", headers=H).json()
    assert r1["deleted"] == 12
    assert a.get("/api/items/cycle").json() == []
    prof = r1["user"]["profile"]
    assert prof["cycle_track"] is False and "cycle_consent" not in prof and "luteal_len" not in prof
    assert b.get("/api/cycle/partner").json()["share"] is None
    # starting again needs consent again
    assert (
        a.post("/api/items/cycle", json={"day": "2026-11-10", "flow": "light"}, headers=H).status_code == 403
    )


def test_period_due_reminder(client, pair):
    a, _ = pair
    _track(a)
    for x in _days(["2026-09-01", "2026-09-29", "2026-10-27"], 4):
        a.post("/api/items/cycle", json=x, headers=H)
    # next period ~ 2026-11-24 → reminder on 22 Nov at 9:00, once
    _run_reminders(client, datetime(2026, 11, 21, 9, 0, 30))
    prof = a.get("/api/me").json()["user"]["profile"]
    assert "period" not in (prof.get("cycle_notified") or {}).get("kinds", [])
    _run_reminders(client, datetime(2026, 11, 22, 9, 0, 30))
    assert "period" in a.get("/api/me").json()["user"]["profile"]["cycle_notified"]["kinds"]


def test_partner_reminder(client, pair):
    a, b = pair
    _track(a)
    _log_history(a)  # next period ~ 2026-11-24
    b.patch("/api/me", json={"profile": {"cycle_partner_remind": True}}, headers=H)
    _run_reminders(client, datetime(2026, 11, 22, 9, 0, 30))  # not shared: nothing
    assert "cycle_notified" not in b.get("/api/me").json()["user"]["profile"]
    a.patch("/api/me", json={"profile": {"cycle_share": True}}, headers=H)
    _run_reminders(client, datetime(2026, 11, 22, 9, 1, 30))
    assert b.get("/api/me").json()["user"]["profile"]["cycle_notified"]["kinds"] == ["partner-period"]
    _run_reminders(client, datetime(2026, 11, 22, 9, 2, 30))  # once a day
    assert b.get("/api/me").json()["user"]["profile"]["cycle_notified"]["kinds"] == ["partner-period"]


def test_full_logs_are_opt_in_and_never_include_intimacy(pair):
    a, b = pair
    _track(a)
    _log_history(a)
    a.patch("/api/me", json={"profile": {"cycle_share": True}}, headers=H)
    assert "history" not in b.get("/api/cycle/partner").json()["share"]
    a.patch("/api/me", json={"profile": {"cycle_share_logs": True}}, headers=H)
    s = b.get("/api/cycle/partner").json()["share"]
    h = s["history"]
    assert len(h["periods"]) == 3 and h["cycles"] == [28, 28] and h["irregular"] is False
    assert h["logs"] and all("sex" not in x for x in h["logs"])
    assert any(x.get("notes") == "secret" for x in h["logs"])
    assert all("temp" not in x for x in h["logs"])  # temperature needs the fertile window shared too
    assert b.get("/api/items/cycle").json() == []  # raw items stay private
    # irregular cycles are flagged
    for x in _days(["2026-12-20", "2027-02-10"], 3):
        a.post("/api/items/cycle", json=x, headers=H)
    h = cycle.history(
        _days(["2026-01-01", "2026-01-29", "2026-02-26", "2026-04-10"]),
        cycle.predict(_days(["2026-01-01", "2026-01-29", "2026-02-26", "2026-04-10"]), {}, date(2026, 4, 11)),
        date(2026, 4, 11),
    )
    assert h["irregular"] is True


def test_turning_sharing_off_also_turns_full_logs_off(pair):
    a, b = pair
    _track(a)
    _log_history(a)
    a.patch("/api/me", json={"profile": {"cycle_share": True, "cycle_share_logs": True}}, headers=H)
    assert "history" in b.get("/api/cycle/partner").json()["share"]
    # the logs switch only works together with sharing itself, and is reset with it
    a.patch("/api/me", json={"profile": {"cycle_share": False, "cycle_share_logs": True}}, headers=H)
    assert b.get("/api/cycle/partner").json()["share"] is None
    assert a.get("/api/me").json()["user"]["profile"]["cycle_share_logs"] is False
    # sharing back on does not quietly bring the full logs back
    a.patch("/api/me", json={"profile": {"cycle_share": True}}, headers=H)
    assert "history" not in b.get("/api/cycle/partner").json()["share"]
    # nor does switching tracking off and on again
    a.patch("/api/me", json={"profile": {"cycle_share_logs": True}}, headers=H)
    assert a.post("/api/cycle/tracking", json={"on": False}, headers=H).status_code == 200
    assert a.get("/api/me").json()["user"]["profile"]["cycle_share_logs"] is False


def _row(b, day):
    logs = b.get("/api/cycle/partner").json()["share"]["history"]["logs"]
    return next(x for x in logs if x["day"] == day), logs


def test_full_logs_respect_the_other_switches(pair):
    a, b = pair
    _track(a)
    _log_history(a)
    day = {"day": "2026-11-10", "moods": ["😢 Sad"], "symptoms": ["Cramps"]}
    day |= {"test": "positive", "temp": 36.6, "discharge": "creamy"}
    a.post("/api/items/cycle", json=day, headers=H)
    a.patch("/api/me", json={"profile": {"cycle_share": True, "cycle_share_logs": True}}, headers=H)
    row, logs = _row(b, "2026-11-10")
    assert row["discharge"] == "creamy"
    for k in ("moods", "symptoms", "temp", "test", "sex"):
        assert all(k not in x for x in logs), k
    a.patch("/api/me", json={"profile": {"cycle_share_mood": True}}, headers=H)
    row, _ = _row(b, "2026-11-10")
    assert row["moods"] == ["😢 Sad"]
    assert "symptoms" not in row and "temp" not in row and "test" not in row
    both = {"cycle_share_symptoms": True, "cycle_share_fertile": True}
    a.patch("/api/me", json={"profile": both}, headers=H)
    row, _ = _row(b, "2026-11-10")
    assert row["symptoms"] == ["Cramps"] and row["temp"] == 36.6 and row["test"] == "positive"
    assert "sex" not in row


def test_history_gates_fields_by_switch():
    days = _days(["2026-01-01", "2026-01-29"])
    days[0].update(moods=["🙂"], symptoms=["Cramps"], temp=36.4, test="negative", notes="n")
    today = date(2026, 2, 5)
    pred = cycle.predict(days, {}, today)
    logs = cycle.history(days, pred, today)["logs"]
    assert logs[0] == {"day": "2026-01-01", "flow": "medium", "notes": "n"}
    on = {"cycle_share_fertile": True, "cycle_share_mood": True, "cycle_share_symptoms": True}
    row = cycle.history(days, pred, today, on)["logs"][0]
    assert row["moods"] == ["🙂"] and row["symptoms"] == ["Cramps"]
    assert row["temp"] == 36.4 and row["test"] == "negative"
