"""Medicines: reminders at their times, doses count down the stock, snooze; symptoms."""

from datetime import datetime

from meowfee.services import reminders as r

from .conftest import H


def _runner(client):
    st = client.app.state
    from meowfee.services.context import Ctx

    async def go(now):
        async with st.db.session() as s:
            ctx = Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter)
            return await r.check_medicines(ctx, now)

    return lambda now: client.portal.call(go, now)


def _get(c, kind, item_id):
    return next(x for x in c.get(f"/api/items/{kind}").json() if x["id"] == item_id)


def test_medicine_reminds_at_each_time_once(client, pair):
    a, b = pair
    med = a.post(
        "/api/items/medicine",
        json={"name": "Amoxicillin", "dose": "500 mg", "reason": "throat infection", "times": ["08:00", "20:00"],
              "end": "2026-11-20", "stock": 10, "refill_at": 2, "private": True},
        headers=H,
    ).json()  # fmt: skip
    assert all(x["id"] != med["id"] for x in b.get("/api/items/medicine").json())  # private
    run = _runner(client)
    run(datetime(2026, 11, 16, 8, 0, 20))
    assert _get(a, "medicine", med["id"])["fired"] == "2026-11-16T08:00"
    run(datetime(2026, 11, 16, 8, 1))
    assert _get(a, "medicine", med["id"])["fired"] == "2026-11-16T08:00"  # once
    run(datetime(2026, 11, 16, 20, 0, 5))
    assert _get(a, "medicine", med["id"])["fired"] == "2026-11-16T20:00"
    run(datetime(2026, 11, 21, 8, 0, 5))  # course over
    assert _get(a, "medicine", med["id"])["fired"] == "2026-11-16T20:00"


def test_dose_counts_down_stock_and_logs(client, pair):
    a, b = pair
    med = a.post(
        "/api/items/medicine", json={"name": "Vitamin D", "times": ["09:00"], "stock": 3}, headers=H
    ).json()
    r1 = a.post(f"/api/medicines/{med['id']}/dose", json={"slot": "09:00", "day": "2026-11-16"}, headers=H)
    assert r1.status_code == 200, r1.text
    assert r1.json()["medicine"]["stock"] == 2
    a.post(f"/api/medicines/{med['id']}/dose", json={"slot": "09:00", "status": "skipped"}, headers=H)
    assert _get(a, "medicine", med["id"])["stock"] == 2  # skipping doesn't use one
    doses = [d for d in a.get("/api/items/dose").json() if d["medicine"] == med["id"]]
    assert sorted(d["status"] for d in doses) == ["skipped", "taken"]
    # someone else can't log your doses
    assert b.post(f"/api/medicines/{med['id']}/dose", json={}, headers=H).status_code == 404
    assert a.post(f"/api/medicines/{med['id']}/snooze?minutes=10&slot=09:00", headers=H).json() == {
        "ok": True
    }


def test_symptoms_and_bad_values(client, pair):
    a, _ = pair
    ok = a.post(
        "/api/items/symptom",
        json={"day": "2026-11-16", "temp": 38.4, "symptoms": ["Fever", "Cough"], "severity": 3},
        headers=H,
    )
    assert ok.status_code == 200, ok.text
    assert a.post("/api/items/symptom", json={"day": "2026-11-16", "temp": 52}, headers=H).status_code in (
        400,
        422,
    )
    assert a.post("/api/items/medicine", json={"name": "X", "times": ["25:00"]}, headers=H).status_code in (
        400,
        422,
    )
