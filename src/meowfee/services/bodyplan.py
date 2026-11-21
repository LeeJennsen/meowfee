"""Body plan: one goal that food, exercise, water, weight and sleep all serve.

Pure functions (no database, no HTTP): `build` turns someone's body, goal and
daily routine into daily targets and a weekly schedule; `review` compares what
they actually logged with the plan and says what to change. General wellness
guidance (Mifflin-St Jeor, WHO activity guidelines), not medical advice.
"""

from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Any

KCAL_PER_KG = 7700  # energy in a kilo of body fat, the usual rule of thumb
MIN_DEFICIT = 200  # kcal/day; less than this isn't a meaningful loss plan
JOB_FACTOR = {"sitting": 1.2, "light": 1.3, "standing": 1.45}  # daily life without planned workouts
SESSION_GAP_MIN = 15  # warm-up and change of clothes around a workout
DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

# name -> (MET, kind). Same names as the Exercise tool; kind drives the weekly mix.
ACTIVITIES: dict[str, tuple[float, str]] = {
    "Walking": (3.5, "cardio"), "Running": (9.8, "cardio"), "Cycling": (7.5, "cardio"),
    "Swimming": (7.0, "cardio"), "Weights": (5.0, "strength"), "Yoga": (2.5, "flex"),
    "HIIT": (8.0, "cardio"), "Dancing": (5.5, "cardio"), "Climbing": (8.0, "strength"),
    "Badminton": (5.5, "cardio"), "Football": (7.0, "cardio"), "Basketball": (6.5, "cardio"),
    "Tennis": (7.3, "cardio"), "Hiking": (6.0, "cardio"), "Skipping": (11.0, "cardio"),
    "Housework": (3.3, "cardio"), "Other sport": (6.0, "cardio"), "Rowing": (7.0, "cardio"),
    "Futsal": (7.0, "cardio"), "Martial arts": (5.3, "cardio"), "Pilates": (3.0, "flex"),
    "Stretching": (2.3, "flex"),
}  # fmt: skip
HOME_OK = {
    "Walking", "Running", "Weights", "Yoga", "HIIT", "Dancing", "Skipping", "Housework",
    "Pilates", "Stretching",
}  # fmt: skip
DEFAULT_LIKES = ["Walking", "Weights", "Cycling"]
_HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def burn(activity: str, minutes: float, kg: float) -> int:
    """kcal burned on top of just being awake: (MET − 1) × 3.5 ml/kg/min ÷ 200."""
    met = ACTIVITIES.get(activity, (5.0, "cardio"))[0]
    return round(max(met - 1, 0) * 3.5 * kg * minutes / 200)


def _num(v: Any) -> float | None:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x == x and x not in (float("inf"), float("-inf")) else None


def _mins(hhmm: Any, default: str) -> int:
    s = hhmm if isinstance(hhmm, str) and _HHMM.match(hhmm) else default
    return int(s[:2]) * 60 + int(s[3:])


def _hhmm(m: int) -> str:
    m %= 1440
    return f"{m // 60:02d}:{m % 60:02d}"


def age_of(profile: dict[str, Any], today: date) -> int | None:
    a = _num(profile.get("age"))
    if a and 10 <= a <= 110:
        return int(a)
    b = profile.get("birthday")
    if isinstance(b, str):
        try:
            d = date.fromisoformat(b[:10])
        except ValueError:
            return None
        return today.year - d.year - ((today.month, today.day) < (d.month, d.day))
    return None


def missing(profile: dict[str, Any], today: date) -> list[str]:
    """What the plan still needs to be worked out."""
    need = []
    if profile.get("sex") not in ("m", "f"):
        need.append("sex")
    if age_of(profile, today) is None:
        need.append("age")
    if not (_num(profile.get("height")) and 100 <= _num(profile.get("height")) <= 250):
        need.append("height")
    if not (_num(profile.get("weight")) and 25 <= _num(profile.get("weight")) <= 400):
        need.append("weight")
    return need


def _awake(prefs: dict[str, Any]) -> tuple[int, int]:
    """Wake and bed as minutes from the wake day's midnight; a bedtime after midnight runs past 1440."""
    wake = _mins(prefs.get("wake"), "07:00")
    bed = _mins(prefs.get("bed"), "23:00")
    return wake, bed if bed > wake else bed + 1440


def _shift(prefs: dict[str, Any]) -> tuple[int, int]:
    """Work start and end in minutes; a night shift ends the next morning (past 1440)."""
    ws = _mins(prefs.get("work_start"), "09:00")
    we = _mins(prefs.get("work_end"), "18:00")
    return ws, we if we > ws else we + 1440


def free_windows(prefs: dict[str, Any], weekday: int) -> list[tuple[int, int]]:
    """Minutes-of-day windows when someone is awake, not at work and not about to sleep.
    Times past midnight are kept as minutes over 1440 so a late bedtime or a night shift still works."""
    wake, bed = _awake(prefs)
    end = bed - 60  # no workout in the hour before bed
    work_days = prefs.get("work_days")
    works = weekday in work_days if isinstance(work_days, list) else weekday < 5
    if not works:
        return [(wake + 30, end)] if end - wake - 30 >= 20 else []
    commute = int(min(max(_num(prefs.get("commute")) or 0, 0), 240))
    ws, we = _shift(prefs)
    free = [(wake + 20, end)]
    for day in (-1440, 0, 1440):  # the shift as it falls on the day before, this day and the next
        busy_a, busy_b = ws - commute - 20 + day, we + commute + 15 + day
        cut: list[tuple[int, int]] = []
        for a, b in free:
            if busy_b <= a or busy_a >= b:
                cut.append((a, b))
                continue
            if busy_a > a:
                cut.append((a, busy_a))
            if busy_b < b:
                cut.append((busy_b, b))
        free = cut
    return [(a, b) for a, b in free if b - a >= 20]


def _likes(prefs: dict[str, Any]) -> list[str]:
    likes = [x for x in (prefs.get("likes") or []) if isinstance(x, str) and x in ACTIVITIES]
    if prefs.get("equipment") == "none":
        likes = [x for x in likes if x in HOME_OK]
    return likes or [x for x in DEFAULT_LIKES if prefs.get("equipment") != "none" or x in HOME_OK]


def _pick_days(prefs: dict[str, Any], n: int) -> list[int]:
    """Spread n sessions over the week with rest days in between, free days first."""
    best: list[int] = []
    best_score = -1.0
    from itertools import combinations

    for combo in combinations(range(7), n):
        gaps = [(combo[(i + 1) % n] - combo[i]) % 7 or 7 for i in range(n)] if n > 1 else [7]
        score = min(gaps) * 100 + sum(1 for d in combo if sum(b - a for a, b in free_windows(prefs, d)) > 240)
        score -= max(gaps)
        if score > best_score:
            best, best_score = list(combo), score
    return best


def build(profile: dict[str, Any], today: date) -> dict[str, Any]:
    """The plan for this person: targets for every tracker and a week of workouts."""
    prefs = profile.get("plan") if isinstance(profile.get("plan"), dict) else {}
    need = missing(profile, today)
    if need:
        return {"ready": False, "missing": need}
    kg = float(profile["weight"])
    cm = float(profile["height"])
    age = age_of(profile, today) or 30
    male = profile.get("sex") == "m"
    bmr = 10 * kg + 6.25 * cm - 5 * age + (5 if male else -161)
    base = bmr * JOB_FACTOR.get(str(prefs.get("job")), 1.3)
    bmi = kg / (cm / 100) ** 2
    warnings: list[str] = []

    goal_kg = _num(profile.get("goal_weight"))
    if goal_kg is not None and not 25 <= goal_kg <= 400:
        goal_kg = None
    direction = "keep"
    if goal_kg is not None and abs(goal_kg - kg) >= 0.3:
        direction = "lose" if goal_kg < kg else "gain"
    elif goal_kg is None and profile.get("goal") in ("lose", "gain"):
        direction = profile["goal"]
    if direction == "lose" and bmi < 18.5:
        direction = "keep"  # no loss plan for someone already underweight
        warnings.append(
            f"Your BMI is {bmi:.1f}, already under a healthy 18.5, so the plan won't help you lose "
            "weight. It's set to keep your weight; holding steady or gaining a little is safer. "
            "Please talk to a doctor."
        )
    elif goal_kg is not None and goal_kg / (cm / 100) ** 2 < 18.5:
        warnings.append(
            "That goal weight is below a healthy BMI (18.5). Pick a higher one, or talk to a doctor first."
        )

    # Pace: from the goal date when there is one, kept to what is safe to sustain.
    cap = round(kg * 0.01, 2) if direction == "lose" else round(kg * 0.005, 2)  # kg/week
    default = min(0.5, cap) if bmi >= 23 or direction != "lose" else min(0.25, cap)
    wanted = default
    finish = None
    gd = profile.get("goal_date")
    if direction != "keep" and goal_kg is not None:
        if isinstance(gd, str):
            try:
                weeks = max(0.5, (date.fromisoformat(gd[:10]) - today).days / 7)
                wanted = abs(goal_kg - kg) / weeks
            except ValueError:
                pass
        pace = min(wanted, cap)
    else:
        pace = default if direction != "keep" else 0.0
    pace = max(pace, 0.1) if direction != "keep" else 0.0
    delta = round(pace * KCAL_PER_KG / 7) * (-1 if direction == "lose" else 1 if direction == "gain" else 0)

    floor = 1500 if male else 1200
    lowest = max(floor, bmr * 0.9)  # the least it's safe to eat
    target = base + delta
    held = False  # a loss plan with no safe room for a deficit: eat at maintenance
    if direction == "lose" and target < lowest:
        if base - lowest >= MIN_DEFICIT:
            target = lowest
            warnings.append(
                "Eating less than this is hard to keep up and can cost muscle, so the pace is held back."
            )
        else:
            target, held = base, True
            warnings.append(
                f"At your size, eating under about {round(lowest / 10) * 10} kcal a day isn't safe, "
                "and that leaves no real room to eat less than you burn. The plan keeps you at "
                "maintenance; more daily movement is the safe way to lose, and a doctor or dietitian "
                "can help."
            )
    target = int(round(target / 10) * 10)
    if direction == "lose":
        target = min(target, int(base // 10 * 10))  # never a surplus on a loss plan
        pace = 0.0 if held else round((base - target) * 7 / KCAL_PER_KG, 2)
    delta = target - round(base)
    if direction != "keep" and goal_kg is not None and pace > 0:
        weeks_needed = abs(goal_kg - kg) / pace
        finish = (today + timedelta(days=round(weeks_needed * 7))).isoformat()
        if isinstance(gd, str) and wanted > pace + 0.01:
            warnings.append(
                f"By {gd[:10]} would need {wanted:.2f} kg a week, more than is safe. The plan reaches it around {finish}."
            )

    protein = round(kg * (1.6 if direction != "keep" else 1.2))
    fat = round(target * 0.27 / 9)
    carbs = max(0, round((target - protein * 4 - fat * 9) / 4))

    # Workouts: WHO says 150 active minutes and strength twice a week.
    # 0 sessions is a real choice: the plan then leans on daily activity and food.
    n = _num(prefs.get("sessions"))
    per_week = int(min(6, max(0, 3 if n is None else n)))
    minutes = int(min(120, max(10, _num(prefs.get("minutes")) or 50)))  # 3 x 50 meets the WHO's 150
    likes = _likes(prefs)
    cardio = [a for a in likes if ACTIVITIES[a][1] == "cardio"] or ["Walking"]
    strength = [a for a in likes if ACTIVITIES[a][1] == "strength"] or ["Weights"]
    days = _pick_days(prefs, per_week) if per_week else []
    morning = prefs.get("when") == "morning"
    sessions: dict[int, dict[str, Any]] = {}
    for i, d in enumerate(days):
        wins = [w for w in free_windows(prefs, d) if w[1] - w[0] >= minutes + SESSION_GAP_MIN]
        # Strength twice a week when there are 3+ sessions, otherwise once.
        is_strength = i % 2 == 1 or (per_week >= 3 and i == per_week - 1) if per_week > 1 else False
        if not wins:
            continue
        win = (min if morning else max)(wins, key=lambda w: w[0])
        start = win[0] + 10 if morning else max(win[0] + 10, win[1] - minutes - 10)
        activity = (strength if is_strength else cardio)[(i // 2) % len(strength if is_strength else cardio)]
        sessions[d] = {
            "activity": activity, "kind": ACTIVITIES[activity][1], "start": _hhmm(start),
            "end": _hhmm(start + minutes), "minutes": minutes, "kcal": burn(activity, minutes, kg),
        }  # fmt: skip
    planned_minutes = sum(s["minutes"] for s in sessions.values())
    if per_week and planned_minutes < 150:
        warnings.append(
            f"{planned_minutes} planned minutes is below the WHO's 150 a week. Add a session or lengthen them when you can."
        )
    elif not per_week:
        warnings.append(
            "No workouts planned, so the plan leans on food and daily movement: walk, take the stairs, "
            "aim for 7,000 or more steps a day."
        )

    water = int(round((kg * 35) / 50) * 50)
    week = []
    for d in range(7):
        s = sessions.get(d)
        week.append({
            "day": d, "name": DAY_NAMES[d], "workout": s,
            "windows": [[_hhmm(a), _hhmm(b)] for a, b in free_windows(prefs, d)],
            "water_ml": water + (500 if s else 0),
            "kcal": target,  # workouts are earned back on top; the Food tool adds them
        })  # fmt: skip

    # Meals around the day: breakfast after waking, lunch mid-work, dinner ≥ 3 h before bed.
    # Times past midnight run over 1440 (a late bedtime, a night shift) and wrap when shown.
    wake, bed = _awake(prefs)
    ws, we = _shift(prefs)
    latest_dinner = bed - 180
    if wake < ws and we + 60 <= latest_dinner:  # a day job inside the waking day
        lunch = (ws + we) // 2
        dinner = min(max(we + 60, 18 * 60 + 30), latest_dinner)
    else:  # night shift or an unusual day: spread meals across the waking hours
        dinner = latest_dinner
        lunch = (wake + 45 + dinner) // 2 // 5 * 5
    meals = [
        ("Breakfast", wake + 45, 0.25),
        ("Lunch", lunch, 0.33),
        ("Dinner", dinner, 0.30),
        ("Snack", (lunch + dinner) // 2, 0.12),
    ]
    sleep_h = round((1440 - (bed - wake)) / 60, 1)
    sleep_goal = 8 if sleep_h < 7 or sleep_h > 9 else sleep_h
    if sleep_h < 7:
        warnings.append(
            "Your sleep window is under 7 hours. Short sleep makes you hungrier and slows fat loss."
        )

    return {
        "ready": True, "direction": direction, "bmi": round(bmi, 1), "bmr": round(bmr), "base_kcal": round(base),
        "kcal": target, "delta": delta, "kg_per_week": round(pace, 2), "finish": finish, "goal_weight": goal_kg,
        "kcal_floor": floor,
        "protein": protein, "fat": fat, "carbs": carbs, "water_ml": water, "sleep": sleep_goal,
        "sessions": per_week, "planned_minutes": planned_minutes, "week": week, "warnings": warnings,
        "meals": [{"meal": m, "time": _hhmm(t), "kcal": round(target * s / 10) * 10} for m, t, s in meals],
    }  # fmt: skip


def review(plan: dict[str, Any], days: dict[str, dict[str, Any]], today: date) -> dict[str, Any]:
    """This week against the plan. `days` maps 'YYYY-MM-DD' to what was logged:
    kcal (None if no food logged), minutes, water_ml, sleep (hours), and a
    `weights` list of kg readings anywhere in it."""
    if not plan.get("ready"):
        return {"advice": []}
    last7 = [(today - timedelta(days=i)).isoformat() for i in range(6, -1, -1)]
    prev7 = [(today - timedelta(days=i)).isoformat() for i in range(13, 6, -1)]
    get = lambda k, key: days.get(k, {}).get(key)  # noqa: E731

    def mean(keys: list[str], key: str) -> float | None:
        xs = [v for k in keys if (v := get(k, key)) is not None and v > 0]
        return sum(xs) / len(xs) if xs else None

    logged_food = [k for k in last7 if (get(k, "kcal") or 0) > 0]
    kcal = mean(last7, "kcal")
    minutes = sum(get(k, "minutes") or 0 for k in last7)
    water = mean(last7, "water_ml")
    sleep = mean(last7, "sleep")

    def weight_avg(keys: list[str]) -> float | None:
        xs = [w for k in keys for w in (days.get(k, {}).get("weights") or [])]
        return sum(xs) / len(xs) if xs else None

    w_now, w_before = weight_avg(last7), weight_avg(prev7)
    change = round(w_now - w_before, 2) if w_now is not None and w_before is not None else None
    expected = {"lose": -plan["kg_per_week"], "gain": plan["kg_per_week"], "keep": 0.0}[plan["direction"]]
    planned_min = plan.get("planned_minutes", 0)

    advice: list[str] = []
    if len(logged_food) < 4:
        advice.append(
            "Log your meals on at least 4 days this week. The plan can only adjust to what it can see."
        )
    elif kcal is not None:
        gap = round(kcal - plan["kcal"])
        if gap > plan["kcal"] * 0.1:
            advice.append(
                f"You are eating about {gap} kcal a day above your target. A smaller portion at dinner closes most of it."
            )
        elif plan["direction"] == "lose" and (kcal < plan.get("kcal_floor", 0) or kcal < plan["kcal"] * 0.75):
            advice.append(
                f"You're averaging about {round(kcal)} kcal a day, well under your {plan['kcal']} target. "
                "Eating this little is hard to keep up and costs muscle; add a proper meal or a snack."
            )
        elif gap < -plan["kcal"] * 0.15 and plan["direction"] != "lose":
            advice.append(
                f"You are eating about {-gap} kcal a day under your target. Under-eating drains energy; add a snack."
            )
    if change is not None and len(logged_food) >= 4:
        if (
            plan["direction"] == "lose"
            and plan["kg_per_week"] > 0
            and change > -0.1
            and kcal is not None
            and kcal <= plan["kcal"] * 1.05
        ):
            advice.append(
                "Your weight hasn't moved though you're eating to plan. Hold two more weeks, then trim 100 kcal or add a 20 minute walk."
            )
        elif plan["direction"] == "lose" and change < -plan["kg_per_week"] * 1.5 - 0.1:
            advice.append(
                "You're losing faster than planned. Eat a little more (about 150 kcal) to protect muscle and energy."
            )
        elif plan["direction"] == "gain" and change < expected / 2:
            advice.append("Weight is rising slower than planned. Add a 200 kcal snack, like nuts or yoghurt.")
    if planned_min and minutes < planned_min * 0.6:
        advice.append(
            f"You moved {round(minutes)} of {planned_min} planned minutes. Shorter sessions still count; try 20 minutes on your next free slot."
        )
    if water is not None and water < plan["water_ml"] * 0.7:
        advice.append(
            "You're drinking well under your water target. A glass with each meal adds up to most of it."
        )
    if sleep is not None and sleep < plan["sleep"] - 1:
        advice.append(
            "You're sleeping over an hour short of your goal. Sleep loss raises hunger, so tonight's bedtime is part of the plan."
        )
    if not advice:
        advice.append("You're on track. Keep the same routine this week.")
    return {
        "logged_days": len(logged_food), "kcal_avg": round(kcal) if kcal is not None else None,
        "minutes": round(minutes), "water_avg": round(water) if water is not None else None,
        "sleep_avg": round(sleep, 1) if sleep is not None else None,
        "weight_change": change, "expected_change": round(expected, 2), "advice": advice,
    }  # fmt: skip
