"""Exercise entries: activity-specific fields (strength sets, laps, heart rate) beside old plain ones."""

from .conftest import H, user


def test_strength_and_old_entries_side_by_side():
    a = user("lifter")
    old = a.post("/api/items/exercise", json={"type": "Weights", "minutes": 45, "kcal": 200}, headers=H)
    assert old.status_code == 200, old.text
    sets = [{"ex": "squat", "reps": 5, "kg": 100, "rest": 120}, {"ex": "plank", "secs": 60, "rpe": 7}]
    new = a.post(
        "/api/items/exercise",
        json={
            "type": "Weights",
            "cat": "strength",
            "minutes": 40,
            "sets": sets,
            "volume": 500,
            "intensity": "vigorous",
        },
        headers=H,
    )
    assert new.status_code == 200, new.text
    lengths = {"type": "Swimming", "cat": "cardio", "minutes": 30, "laps": 40, "pool": 25, "distance": 1}
    swim = a.post("/api/items/exercise", json={**lengths, "hr": 140}, headers=H)
    assert swim.status_code == 200, swim.text
    got = {x["id"]: x for x in a.get("/api/items/exercise").json()}
    assert got[new.json()["id"]]["sets"][0]["kg"] == 100
    assert got[old.json()["id"]]["type"] == "Weights"
    empty_ex = {"type": "Weights", "minutes": 10, "sets": [{"ex": "", "reps": 5}]}
    bad = a.post("/api/items/exercise", json=empty_ex, headers=H)
    assert bad.status_code in (400, 422)
    extreme = {"type": "Run", "minutes": 10, "intensity": "extreme"}
    bad = a.post("/api/items/exercise", json=extreme, headers=H)
    assert bad.status_code in (400, 422)
