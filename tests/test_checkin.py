"""The weekly money check-in."""

from datetime import date, datetime, timedelta

from kopimew.services import checkin

from .conftest import H


def _d(n: int) -> str:
    return (date.today() - timedelta(days=n)).isoformat()


def test_checkin_finds_what_needs_a_look(client, pair):
    a, b = pair
    acc = a.post("/api/items/account", json={"name": "Maybank", "type": "bank"}, headers=H).json()["id"]
    a.post("/api/items/fincfg", json={"base_currency": "MYR"}, headers=H)

    def post(**d):
        return a.post("/api/items/expense", json={"split": "mine", "account": acc, **d}, headers=H).json()

    for n in range(8, 60, 8):  # usual groceries ~RM100
        post(amount=100, title="AEON", cat="Groceries", date=_d(n))
    post(amount=480, title="Jaya Grocer party", cat="Groceries", date=_d(1))  # unusual
    post(amount=35.5, title="GRAB*RIDE", cat="Transport", date=_d(2))
    post(amount=35.5, title="Grab ride", cat="Transport", date=_d(1))  # same amount, same place, a day apart
    post(amount=60, title="Lunch", cat="Food", date=_d(9))  # last week
    post(amount=50, title="Shared dinner", cat="Food", date=_d(3), split="shared")  # half is mine
    rec = a.post(
        "/api/items/recurring",
        json={"title": "Netflix", "amount": 59, "every": "monthly", "next": _d(-5), "cat": "Subscriptions"},
        headers=H,
    ).json()
    post(amount=55, title="Netflix", cat="Subscriptions", date=_d(40), recurring=rec["id"])
    post(amount=59, title="Netflix", cat="Subscriptions", date=_d(10), recurring=rec["id"])
    a.post("/api/items/budget", json={"cat": "Groceries", "amount": 600}, headers=H)
    r = a.get("/api/finance/checkin").json()
    assert r["spent"] == 576.0  # 480 + 35.50 + 35.50 + half of the RM50 shared dinner
    assert (
        r["spent_before"] == 219.0
    )  # 7–13 days ago: AEON 100 (day 8) + lunch 60 (day 9) + Netflix 59 (day 10)
    assert r["change"] == round(576 / 219 - 1, 3)
    assert [u["title"] for u in r["unusual"]] == ["Jaya Grocer party"] and r["unusual"][0]["usual"] == 100
    assert r["increases"] == [{"title": "Netflix", "from": 55.0, "to": 59.0, "currency": "MYR", "pct": 0.073}]
    assert len(r["duplicates"]) == 1 and r["duplicates"][0]["amount"] == 35.5
    assert [x["title"] for x in r["upcoming"]] == ["Netflix"]
    month = date.today().strftime("%Y-%m")
    groceries = 480 + sum(100 for n in range(8, 60, 8) if _d(n).startswith(month))
    assert (groceries >= 480) and ([b_["cat"] for b_ in r["budgets"]] == ["Groceries"]) == (
        groceries >= 0.8 * 600
    )
    assert "this week" in r["summary"] and "double charge" in r["summary"]
    # The partner's own check-in counts their share only: half the shared dinner.
    assert b.get("/api/finance/checkin").json()["spent"] == 25


def test_weekly_send_once_on_sunday_evening(client, pair):
    st = client.app.state
    from kopimew.services.context import Ctx

    async def go(now):
        async with st.db.session() as s:
            return await checkin.send_weekly(
                Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter), now
            )

    saturday = datetime(2026, 11, 14, 21, 0)
    sunday_morning, sunday_evening = datetime(2026, 11, 15, 9, 0), datetime(2026, 11, 15, 20, 30)
    assert client.portal.call(go, saturday) == 0 and client.portal.call(go, sunday_morning) == 0
    client.portal.call(go, sunday_evening)
    assert client.portal.call(go, sunday_evening) == 0  # once a week
