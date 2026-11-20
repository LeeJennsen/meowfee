"""Body plan: targets from body + goal, workouts fitted into free time, weekly review."""

import itertools
from datetime import date, timedelta

from meowfee.services import bodyplan

from .conftest import H

TODAY = date(2026, 11, 16)  # a Monday
PROFILE = {
    "sex": "f", "age": 30, "height": 165, "weight": 70, "goal_weight": 65,
    "plan": {"work_start": "09:00", "work_end": "18:00", "commute": 30, "wake": "06:30", "bed": "23:00",
             "sessions": 3, "minutes": 40, "likes": ["Walking", "Weights"], "job": "sitting"},
}  # fmt: skip


def test_missing_body_data_is_listed():
    p = bodyplan.build({"weight": 70}, TODAY)
    assert p["ready"] is False and set(p["missing"]) == {"sex", "age", "height"}


def test_loss_target_is_below_maintenance_and_safe():
    p = bodyplan.build(PROFILE, TODAY)
    assert p["ready"] and p["direction"] == "lose"
    assert p["bmr"] == round(10 * 70 + 6.25 * 165 - 5 * 30 - 161)
    assert p["kcal"] < p["base_kcal"] and p["kcal"] >= 1200
    assert 0 < p["kg_per_week"] <= 0.7  # never above 1% of body weight
    assert p["finish"] and p["finish"] > TODAY.isoformat()
    assert p["protein"] == 112 and p["water_ml"] == 2450


def test_rushed_goal_date_is_held_back_with_a_warning():
    p = bodyplan.build({**PROFILE, "goal_weight": 55, "goal_date": "2026-12-01"}, TODAY)
    assert p["kg_per_week"] <= 0.7
    assert any("safe" in w for w in p["warnings"])
    assert p["finish"] > "2026-12-01"


def test_goal_below_healthy_bmi_is_flagged_and_gain_adds_calories():
    assert any(
        "below a healthy BMI" in w for w in bodyplan.build({**PROFILE, "goal_weight": 40}, TODAY)["warnings"]
    )
    g = bodyplan.build({**PROFILE, "goal_weight": 75}, TODAY)
    assert g["direction"] == "gain" and g["kcal"] > g["base_kcal"]
    k = bodyplan.build({**PROFILE, "goal_weight": None}, TODAY)
    assert k["direction"] == "keep" and abs(k["delta"]) <= 5


def test_workouts_avoid_work_hours_and_bedtime():
    p = bodyplan.build(PROFILE, TODAY)
    done = [d for d in p["week"] if d["workout"]]
    assert len(done) == 3
    days = [d["day"] for d in done]
    assert all(b - a >= 2 for a, b in itertools.pairwise(days))  # rest days between
    for d in done:
        w = d["workout"]
        assert w["start"] >= "07:00" and w["end"] <= "22:00"
        if d["day"] < 5:  # work day: not between leaving for work and getting home
            assert not ("08:00" < w["start"] < "18:30" or "08:00" < w["end"] < "18:30")
    assert any(d["workout"]["kind"] == "strength" for d in done)
    assert all(d["water_ml"] == p["water_ml"] + 500 for d in done)


def test_no_gear_limits_activities_and_morning_preference():
    prefs = {
        **PROFILE["plan"],
        "equipment": "none",
        "likes": ["Cycling", "Yoga"],
        "when": "morning",
        "work_days": [],
    }
    p = bodyplan.build({**PROFILE, "plan": prefs}, TODAY)
    acts = {d["workout"]["activity"] for d in p["week"] if d["workout"]}
    assert acts <= bodyplan.HOME_OK
    assert all(d["workout"]["start"] < "12:00" for d in p["week"] if d["workout"])


def test_burn_is_net_of_resting():
    assert bodyplan.burn("Running", 30, 70) == round((9.8 - 1) * 3.5 * 70 * 30 / 200)


def test_review_gives_advice_from_what_was_logged():
    plan = bodyplan.build(PROFILE, TODAY)
    assert "at least 4 days" in bodyplan.review(plan, {}, TODAY)["advice"][0]
    days = {}
    for i in range(7):
        k = date.fromordinal(TODAY.toordinal() - i).isoformat()
        days[k] = {"kcal": plan["kcal"] + 400, "minutes": 0, "water_ml": 800, "sleep": 5.5, "weights": [70.0]}
    for i in range(7, 14):
        days[date.fromordinal(TODAY.toordinal() - i).isoformat()] = {"weights": [70.0]}
    r = bodyplan.review(plan, days, TODAY)
    text = " ".join(r["advice"])
    assert r["logged_days"] == 7 and r["weight_change"] == 0
    for word in ("above your target", "planned minutes", "water", "sleeping"):
        assert word in text
    assert "hasn't moved" not in text  # eating over plan explains it


def test_api_returns_plan_and_review_and_keeps_routine_private(client, pair):
    a, b = pair
    assert a.get("/api/bodyplan").json()["plan"]["ready"] is False
    r = a.patch("/api/me", json={"profile": {**{k: v for k, v in PROFILE.items()}}}, headers=H)
    assert r.status_code == 200, r.text
    a.post("/api/items/food", json={"name": "Rice", "kcal": 600, "day": "2026-11-16"}, headers=H)
    a.post("/api/items/exercise", json={"type": "Walking", "minutes": 30, "day": "2026-11-16"}, headers=H)
    out = a.get("/api/bodyplan?day=2026-11-16").json()
    assert out["plan"]["ready"] and out["plan"]["kcal"] > 1200
    assert out["review"]["minutes"] == 30
    assert a.get("/api/bodyplan?day=nope").status_code == 422
    # the partner doesn't see your routine
    partner_view = b.get("/api/me").json()
    assert "plan" not in (partner_view.get("partner") or {}).get("profile", {})


def _mins(hhmm):
    return int(hhmm[:2]) * 60 + int(hhmm[3:])


def test_calorie_floor_never_turns_a_loss_plan_into_a_surplus():
    small = {**PROFILE, "height": 155, "weight": 45, "goal_weight": 44}  # BMI 18.7, maintenance ~1330
    p = bodyplan.build(small, TODAY)
    assert p["direction"] == "lose" and p["kcal"] <= p["base_kcal"] and p["delta"] <= 0
    assert p["kg_per_week"] == 0 and p["finish"] is None
    assert any("isn't safe" in w for w in p["warnings"])
    # Room for a real deficit above the floor: eat at the floor, still below maintenance.
    q = bodyplan.build({**PROFILE, "weight": 60, "goal_weight": 55, "goal_date": "2026-11-30"}, TODAY)
    assert q["kcal"] == 1200 and q["base_kcal"] - q["kcal"] >= bodyplan.MIN_DEFICIT
    assert q["kg_per_week"] > 0 and q["finish"] > TODAY.isoformat()


def test_no_loss_plan_when_already_underweight():
    p = bodyplan.build({**PROFILE, "height": 170, "weight": 50, "goal_weight": 47}, TODAY)  # BMI 17.3
    assert p["bmi"] < 18.5 and p["direction"] == "keep" and abs(p["delta"]) <= 5
    assert p["finish"] is None and p["kg_per_week"] == 0
    assert any("doctor" in w and "18.5" in w for w in p["warnings"])


def test_review_warns_when_eating_far_below_a_loss_target():
    plan = bodyplan.build(PROFILE, TODAY)
    days = {
        (TODAY - timedelta(days=i)).isoformat(): {"kcal": 800, "minutes": 60, "water_ml": 3000, "sleep": 8}
        for i in range(7)
    }
    text = " ".join(bodyplan.review(plan, days, TODAY)["advice"])
    assert "well under your" in text
    ok = {k: {**v, "kcal": plan["kcal"]} for k, v in days.items()}
    assert "well under your" not in " ".join(bodyplan.review(plan, ok, TODAY)["advice"])


def test_bedtime_after_midnight_and_short_sleep():
    late = bodyplan.build({**PROFILE, "plan": {**PROFILE["plan"], "wake": "09:00", "bed": "01:30"}}, TODAY)
    assert late["sleep"] == 7.5 and not any("under 7 hours" in w for w in late["warnings"])
    sat = late["week"][5]["windows"]
    assert sat == [["09:30", "00:30"]]  # awake until after midnight, not cut at 23:30
    short = bodyplan.build({**PROFILE, "plan": {**PROFILE["plan"], "wake": "06:00", "bed": "01:00"}}, TODAY)
    assert any("under 7 hours" in w for w in short["warnings"])
    normal = bodyplan.build(PROFILE, TODAY)
    assert normal["sleep"] == 7.5


def test_night_shift_keeps_workouts_and_meals_out_of_work_and_sleep():
    prefs = {**PROFILE["plan"], "work_start": "22:00", "work_end": "06:00", "commute": 30,
             "wake": "14:00", "bed": "07:00", "sessions": 4, "minutes": 45}  # fmt: skip
    p = bodyplan.build({**PROFILE, "plan": prefs}, TODAY)
    assert p["ready"] and p["sleep"] == 7
    for d in p["week"]:
        w = d["workout"]
        if not w:
            continue
        start = _mins(w["start"])
        assert not 7 * 60 <= start < 14 * 60 and not 7 * 60 < (start + 45) % 1440 <= 14 * 60  # not asleep
        if d["day"] < 5:  # after waking, before leaving for the night shift
            assert start >= 14 * 60 and start + 45 <= 21 * 60 + 10
    for m in p["meals"]:
        t = _mins(m["time"])
        assert not 7 * 60 <= t < 14 * 60  # never while asleep


def test_zero_workouts_is_respected_and_default_meets_who():
    p = bodyplan.build({**PROFILE, "plan": {**PROFILE["plan"], "sessions": 0}}, TODAY)
    assert p["sessions"] == 0 and p["planned_minutes"] == 0
    assert not any(d["workout"] for d in p["week"])
    assert any("steps" in w for w in p["warnings"]) and not any("WHO" in w for w in p["warnings"])
    prefs = {k: v for k, v in PROFILE["plan"].items() if k not in ("sessions", "minutes")}
    d = bodyplan.build({**PROFILE, "plan": prefs}, TODAY)
    assert d["planned_minutes"] >= 150 and not any("WHO" in w for w in d["warnings"])
