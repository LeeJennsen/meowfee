"""Period tracker maths (the app has the same in life/period.js) and reminders.

Periods are runs of logged flow days (light/medium/heavy; a one-day gap is
allowed). Cycle length = days between period starts; predictions use the average
of the last six cycles (or the person's typical length until there's history).
Ovulation is estimated `luteal` days before the next period; the fertile window
is the five days before ovulation, ovulation day and the day after.
"""

from __future__ import annotations

from datetime import date, timedelta
from itertools import pairwise
from typing import Any

FLOW = {"light", "medium", "heavy"}


def periods(days: list[dict[str, Any]]) -> list[tuple[date, date]]:
    flow = sorted({date.fromisoformat(d["day"]) for d in days if d.get("flow") in FLOW})
    out: list[list[date]] = []
    for d in flow:
        if out and (d - out[-1][1]).days <= 2:
            out[-1][1] = d
        else:
            out.append([d, d])
    return [(a, b) for a, b in out]


def stats(days: list[dict[str, Any]], profile: dict[str, Any]) -> dict[str, Any]:
    ps = periods(days)
    starts = [a for a, _ in ps]
    cycles = [(b - a).days for a, b in pairwise(starts) if 15 <= (b - a).days <= 60]
    lens = [(b - a).days + 1 for a, b in ps if (b - a).days < 15]
    cycle = round(sum(cycles[-6:]) / len(cycles[-6:])) if cycles else int(profile.get("cycle_len") or 28)
    period = round(sum(lens[-6:]) / len(lens[-6:])) if lens else int(profile.get("period_len") or 5)
    luteal = int(profile.get("luteal_len") or 14)
    return {
        "periods": ps,
        "starts": starts,
        "cycles": cycles,
        "cycle": cycle,
        "period": period,
        "luteal": luteal,
    }


def predict(days: list[dict[str, Any]], profile: dict[str, Any], today: date) -> dict[str, Any] | None:
    st = stats(days, profile)
    if not st["starts"]:
        return None
    last = st["starts"][-1]
    nxt = last + timedelta(days=st["cycle"])
    late = max(0, (today - nxt).days) if today > nxt and not any(a > last for a in st["starts"]) else 0
    ovulation = nxt - timedelta(days=st["luteal"])
    return {**st, "last": last, "next": nxt, "late": late, "ovulation": ovulation,
            "fertile_from": ovulation - timedelta(days=5), "fertile_to": ovulation + timedelta(days=1)}  # fmt: skip
