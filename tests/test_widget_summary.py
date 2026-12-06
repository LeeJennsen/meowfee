"""The home-screen widgets' snapshot: safe to spend, budget left, the pet's needs."""

from datetime import date

from meowfee.services.widget import safe_to_spend_today

from .conftest import H


def test_safe_to_spend_today():
    # RM 3,000 budget, RM 1,000 gone before the 21st of a 30-day month, RM 50 today:
    # RM 2,000 over 10 days is RM 200 a day, RM 150 still fine today.
    assert safe_to_spend_today(300_000, 100_000, 5_000, date(2026, 11, 21)) == 15_000
    assert safe_to_spend_today(300_000, 290_000, 20_000, date(2026, 11, 30)) == 0  # over: never below 0
    assert safe_to_spend_today(310_000, 0, 0, date(2026, 12, 1)) == 10_000  # 31 days


def test_widget_summary_has_what_the_widgets_show(pair):
    a, _ = pair
    a.post("/api/items/fincfg", json={"base_currency": "MYR"}, headers=H)
    a.post("/api/items/budget", json={"cat": "Food", "amount": 600}, headers=H)
    a.post(
        "/api/items/expense",
        json={"amount": 12.5, "cat": "Food", "date": date.today().isoformat()},
        headers=H,
    )
    s = a.get("/api/widget/summary").json()
    f = s["finance"]
    assert f["month_budget"] == 600 and f["month_spend"] == 12.5 and f["month_left"] == 587.5
    assert 0 <= f["safe_today"] <= 600
    assert {"hunger", "happiness", "energy", "mood", "name"} <= set(s["pet"])


def test_widget_summary_names_the_next_habit(pair):
    a, _ = pair
    a.post("/api/items/habit", json={"name": "Stretch", "emoji": "🧘"}, headers=H)
    t = a.get("/api/widget/summary").json()["today"]
    assert (t["habits_done"], t["habits_total"], t["next_habit"]) == (0, 1, "🧘 Stretch")
