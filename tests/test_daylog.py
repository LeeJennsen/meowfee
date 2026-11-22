"""The Daily Log: one day's check-ins read and saved in one go."""

from .conftest import H


def test_day_collects_check_ins_by_their_day(pair):
    a, b = pair
    a.post("/api/items/mood", json={"day": "2026-11-20", "emoji": "🙂", "score": 4}, headers=H)
    a.post("/api/items/water", json={"day": "2026-11-20", "ml": 500, "glasses": 2}, headers=H)
    a.post("/api/items/water", json={"day": "2026-11-21", "ml": 250, "glasses": 1}, headers=H)
    a.post("/api/items/event", json={"title": "Dinner", "date": "2026-11-20"}, headers=H)  # not a check-in
    b.post("/api/items/mood", json={"day": "2026-11-20", "emoji": "😴", "score": 2}, headers=H)
    b.post("/api/items/calm", json={"type": "checkin", "day": "2026-11-20"}, headers=H)  # always private
    d = a.get("/api/day/2026-11-20").json()
    assert d["day"] == "2026-11-20"
    assert [w["ml"] for w in d["items"]["water"]] == [500]
    assert sorted(m["emoji"] for m in d["items"]["mood"]) == sorted(["🙂", "😴"])  # partner's shared mood too
    assert "event" not in d["items"] and "calm" not in d["items"]


def test_batch_saves_several_and_toggles_habits(pair):
    a, _ = pair
    habit = a.post("/api/items/habit", json={"name": "Stretch"}, headers=H).json()
    r = a.post(
        "/api/day/2026-11-19/batch",
        json={"entries": [
            {"kind": "mood", "data": {"emoji": "😊", "score": 5, "factors": ["work"]}},
            {"kind": "water", "data": {"ml": 750, "glasses": 3}},
            {"kind": "sleep", "data": {"hours": 7.5}},
            {"kind": "memo", "data": {"text": "Good day"}},
            {"kind": "habit", "id": habit["id"], "done": True},
        ]},
        headers=H,
    )  # fmt: skip
    assert r.status_code == 200, r.text
    d = a.get("/api/day/2026-11-19").json()
    assert d["items"]["mood"][0]["day"] == "2026-11-19"
    assert d["items"]["memo"][0]["text"] == "Good day"
    assert next(h for h in d["habits"] if h["id"] == habit["id"])["done"] is True
    # update an entry in place and untick the habit
    mood = d["items"]["mood"][0]
    a.post("/api/day/2026-11-19/batch", json={"entries": [{"kind": "mood", "id": mood["id"], "data": {"emoji": "😐", "score": 3}},
                                                          {"kind": "habit", "id": habit["id"], "done": False}]}, headers=H)  # fmt: skip
    d = a.get("/api/day/2026-11-19").json()
    assert [m["emoji"] for m in d["items"]["mood"]] == ["😐"]
    assert next(h for h in d["habits"] if h["id"] == habit["id"])["done"] is False


def test_batch_is_checked_before_saving(pair):
    a, _ = pair
    bad = a.post(
        "/api/day/2026-11-18/batch",
        json={
            "entries": [
                {"kind": "water", "data": {"ml": 300, "glasses": 1}},
                {"kind": "sleep", "data": {"hours": 99}},
            ]
        },
        headers=H,
    )
    assert bad.status_code == 400
    assert "water" not in a.get("/api/day/2026-11-18").json()["items"]  # nothing saved
    assert (
        a.post(
            "/api/day/2026-11-18/batch", json={"entries": [{"kind": "event", "data": {}}]}, headers=H
        ).status_code
        == 400
    )
    assert a.get("/api/day/2026-13-40").status_code == 400
    assert a.post("/api/day/2026-11-18/batch", json={"entries": []}, headers=H).status_code == 400


def test_items_without_a_day_use_the_day_they_were_made(pair):
    a, _ = pair
    memo = a.post(
        "/api/items/memo", json={"text": "Buy milk", "created_at": 1763625600}, headers=H
    ).json()  # 2025-11-20 08:00 UTC
    d = a.get("/api/day/2025-11-20").json()
    assert [m["id"] for m in d["items"]["memo"]] == [memo["id"]]
