"""Body plan: targets from body + goal, workouts fitted into free time, weekly review."""

import itertools
from datetime import date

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
