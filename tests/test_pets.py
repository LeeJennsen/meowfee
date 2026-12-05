"""Pets: gentle needs, server-side coins and shop, the room, self-care rewards, two pets."""

import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

from meowfee.services import pets

from .conftest import H, user

TODAY = datetime.now(UTC).date().isoformat()


def solo():
    c = user("pet")
    c.post("/api/couple", headers=H)
    return c


def test_new_pet_starts_cosy_with_coins_and_a_room():
    c = solo()
    s = c.get("/api/pet").json()
    assert s["coins"] == pets.START_COINS and s["level"] == 1
    assert all(v >= 79 for v in s["needs"].values()) and s["mood"] == "happy"
    assert {i["k"] for i in s["room"]["items"]} >= {"bowl", "bed_cushion", "win_square"}
    assert s["inventory"]["fish"] == 3 and s["daily"] is True


def test_needs_drift_gently_and_never_hit_zero():
    now = datetime.now(UTC)
    pet = SimpleNamespace(needs=dict(pets.START_NEEDS), needs_at=now - timedelta(days=30), asleep_at=None)
    n = pets.needs_now(pet, now)
    assert all(v == pets.FLOOR for v in n.values())  # a month away: sleepy and sad, never gone
    pet.needs_at = now - timedelta(hours=5)
    n = pets.needs_now(pet, now)
    assert n["hunger"] == 60 and n["clean"] == 72.5
    # asleep: energy comes back, the rest drifts at half speed; it wakes after 12 h
    pet = SimpleNamespace(
        needs={**pets.START_NEEDS, "energy": 20},
        needs_at=now - timedelta(hours=2),
        asleep_at=now - timedelta(hours=2),
    )
    n = pets.needs_now(pet, now)
    assert n["energy"] == 60 and n["hunger"] == 76
    pet.needs_at = pet.asleep_at = now - timedelta(hours=14)
    assert pets.needs_now(pet, now)["energy"] == 94  # full after 4 h asleep, then 2 h awake
    assert not pets.is_asleep(pet, now)


def test_care_actions_and_food():
    c = solo()
    r = c.post("/api/pet/act", json={"action": "feed", "item": "fish"}, headers=H)
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["inventory"]["fish"] == 2 and s["needs"]["hunger"] == 100
    # kibble is free and never runs out; a food you don't have is refused
    assert c.post("/api/pet/act", json={"action": "feed"}, headers=H).status_code == 200
    assert c.post("/api/pet/act", json={"action": "feed", "item": "cake"}, headers=H).status_code == 409
    assert c.post("/api/pet/act", json={"action": "feed", "item": "sofa"}, headers=H).status_code == 400
    s = c.post("/api/pet/act", json={"action": "sleep"}, headers=H).json()
    assert s["asleep"]
    s = c.post("/api/pet/act", json={"action": "pet"}, headers=H).json()
    assert s["asleep"] and s["needs"]["love"] > 80  # a cuddle doesn't wake it
    s = c.post("/api/pet/act", json={"action": "bathe"}, headers=H).json()
    assert not s["asleep"] and s["needs"]["clean"] == 100
    assert c.post("/api/pet/act", json={"action": "play", "item": "toy_tower"}, headers=H).status_code == 400
    assert c.post("/api/pet/act", json={"action": "play", "item": "toy_ball"}, headers=H).status_code == 200
    assert c.post("/api/pet/act", json={"action": "explode"}, headers=H).status_code == 422


def test_coins_are_kept_by_the_server():
    c = solo()
    # the profile can't be used to wear things you haven't got
    c.patch("/api/me", json={"profile": {"cat_acc": "crown", "coins": 99999}}, headers=H)
    assert c.get("/api/me").json()["user"]["profile"].get("cat_acc") in (None, "none")
    assert c.post("/api/pet/looks", json={"acc": "crown"}, headers=H).status_code == 400
    assert c.post("/api/pet/buy", json={"item": "piano"}, headers=H).status_code == 409  # 260 > 60
    s = c.post("/api/pet/buy", json={"item": "cookie", "qty": 2}, headers=H).json()
    assert s["coins"] == pets.START_COINS - 10 and s["inventory"]["cookie"] == 4
    s = c.post("/api/pet/buy", json={"item": "scarf", "cat": "acc"}, headers=H).json()
    assert s["coins"] == pets.START_COINS - 40
    assert c.post("/api/pet/buy", json={"item": "scarf", "cat": "acc"}, headers=H).status_code == 409
    s = c.post(
        "/api/pet/looks", json={"acc": "scarf", "outfit": "tee", "name": "Mochi", "species": "fox"}, headers=H
    ).json()
    assert s["looks"] == {"species": "fox", "coat": "", "acc": "scarf", "outfit": "tee", "name": "Mochi"}
    assert c.post("/api/pet/buy", json={"item": "kibble"}, headers=H).status_code == 409
    assert c.post("/api/pet/buy", json={"item": "nope"}, headers=H).status_code == 404


def test_room_only_holds_what_you_own():
    c = solo()
    room = c.get("/api/pet").json()["room"]
    moved = [{**i, "x": i["x"] + 10, "f": 1} for i in room["items"]]
    s = c.request(
        "PUT", "/api/pet/room", json={"wall": "wp_cream", "floor": "fl_wood", "items": moved}, headers=H
    ).json()
    assert s["room"]["items"][0]["f"] == 1
    bad = [*moved, {"k": "sofa", "x": 10, "y": 250}]
    assert (
        c.request(
            "PUT", "/api/pet/room", json={"wall": "wp_cream", "floor": "fl_wood", "items": bad}, headers=H
        ).status_code
        == 400
    )
    two = [*moved, {"k": "bowl", "x": 10, "y": 250}]  # one free bowl, not two
    assert (
        c.request(
            "PUT", "/api/pet/room", json={"wall": "wp_cream", "floor": "fl_wood", "items": two}, headers=H
        ).status_code
        == 400
    )
    assert (
        c.request(
            "PUT", "/api/pet/room", json={"wall": "wp_stars", "floor": "fl_wood", "items": []}, headers=H
        ).status_code
        == 400
    )
    c.post("/api/pet/buy", json={"item": "wp_stripes"}, headers=H)
    s = c.request(
        "PUT",
        "/api/pet/room",
        json={"wall": "wp_stripes", "floor": "fl_wood", "items": [{"k": "bowl", "x": 999, "y": -5, "r": 90}]},
        headers=H,
    ).json()
    assert s["room"]["wall"] == "wp_stripes" and s["room"]["items"] == [
        {"k": "bowl", "x": 400, "y": 0, "r": 45}
    ]


def test_self_care_earns_coins_once_a_day():
    c = solo()
    s = c.get(f"/api/pet?day={TODAY}").json()
    assert not any(x["done"] for x in s["selfcare"])
    assert c.post("/api/pet/claim", json={"day": TODAY}, headers=H).status_code == 409
    c.post("/api/items/mood", json={"day": TODAY, "emoji": "🙂", "score": 4}, headers=H)
    c.post("/api/items/water", json={"day": TODAY, "glasses": 8, "ml": 2500}, headers=H)
    c.post("/api/items/exercise", json={"type": "Walk", "minutes": 20, "day": TODAY}, headers=H)
    before = s["coins"]
    r = c.post("/api/pet/claim", json={"day": TODAY}, headers=H)
    assert r.status_code == 200, r.text
    assert sorted(r.json()["claimed"]) == ["exercise", "mood", "water"]
    assert r.json()["coins"] >= before + 25
    assert c.post("/api/pet/claim", json={"day": TODAY}, headers=H).status_code == 409
    assert c.post("/api/pet/claim", json={"day": "2020-01-01"}, headers=H).status_code == 400


def test_daily_gift_once_a_day():
    c = solo()
    r = c.post("/api/pet/daily", json={"day": TODAY}, headers=H)
    assert r.status_code == 200 and r.json()["gift"]["coins"] == pets.DAILY_GIFT_COINS
    assert r.json()["daily"] is False
    assert c.post("/api/pet/daily", json={"day": TODAY}, headers=H).status_code == 409


def test_game_coins_are_capped_per_day():
    c = solo()
    start = c.get("/api/pet").json()["coins"]
    for _ in range(5):
        s = c.post("/api/pet/game", json={"game": "catch", "score": 60}, headers=H).json()
    assert s["coins"] - start <= pets.GAME_COINS_PER_DAY + 20  # (+ a level-up present)
    assert c.post("/api/pet/game", json={"game": "slots", "score": 1}, headers=H).status_code == 400


def test_partners_visit_and_give_treats(pair):
    a, b = pair
    assert b.get("/api/pet").status_code == 200
    v = a.get("/api/pet/partner").json()
    assert v["owner"].startswith("Bob") and "coins" not in v and "inventory" not in v
    with b.websocket_connect("/ws") as ws:
        r = a.post("/api/pet/give", json={"item": "fish"}, headers=H)
        assert r.status_code == 200, r.text
        msg = ws.receive_json()
        while msg.get("t") != "pet":
            msg = ws.receive_json()
        assert msg["type"] == "gift" and msg["item"] == "fish"
    assert r.json()["inventory"]["fish"] == 2
    bs = b.get("/api/pet").json()
    assert bs["inventory"]["fish"] == 4 and bs["log"][0]["type"] == "gift"
    assert a.post("/api/pet/give", json={"item": "kibble"}, headers=H).status_code == 400
    s = a.post("/api/pet/visit", json={"on": True}, headers=H).json()
    assert s["visiting"] is True
    assert b.get("/api/pet").json()["guest"]["user_id"] == s["user_id"]
    assert b.get("/api/pet/partner").json()["guest"] is None
    a.post("/api/pet/visit", json={"on": False}, headers=H)
    assert b.get("/api/pet").json()["guest"] is None


def test_single_person_has_no_partner_pet():
    c = solo()
    assert c.get("/api/pet/partner").status_code == 404
    assert c.post("/api/pet/visit", json={"on": True}, headers=H).status_code == 404


def test_gentle_reminder_at_most_once_a_day_and_only_if_asked(client):
    from meowfee.db import Pet
    from meowfee.services.context import Ctx

    c = solo()
    uid = c.get("/api/pet").json()["user_id"]
    st = client.app.state

    async def go(now, starve=False):
        async with st.db.session() as s:
            if starve:
                p = await s.get(Pet, uid)
                p.needs_at = datetime.now(UTC) - timedelta(hours=30)
                await s.commit()
            ctx = Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter)
            await pets.check_reminders(ctx, now)
            p = await s.get(Pet, uid)
            await s.refresh(p)
            return (p.data or {}).get("notified")

    noon = datetime(2026, 11, 20, 12, 0)
    assert client.portal.call(go, noon, True) is None  # off by default
    c.post("/api/pet/notify", json={"on": True}, headers=H)
    assert client.portal.call(go, datetime(2026, 11, 20, 22, 0), True) is None  # never at night
    assert client.portal.call(go, noon, True) == "2026-11-20"
    assert client.portal.call(go, datetime(2026, 11, 20, 15, 0)) == "2026-11-20"  # and once a day


def test_catalogue_matches_the_app():
    """Every item the server sells has art in the app, and the other way round."""
    js = (Path(pets.__file__).parents[1] / "static/js/pet/catalog.js").read_text()
    keys = set(re.findall(r'^\s+([a-z_]+): \{ cat: "', js, re.M)) | set(
        re.findall(r'\b((?:wp|fl)_[a-z]+): "', js)
    )
    server = {k for k, (c, _) in pets.CATALOG.items()}
    assert keys == server, keys ^ server


def _befriend(a, b):
    ida, idb = a.get("/api/me").json()["user"]["id"], b.get("/api/me").json()["user"]["id"]
    a.get("/api/social/me"), b.get("/api/social/me")
    a.post(f"/api/social/friends/{idb}/request", headers=H)
    assert b.post(f"/api/social/friends/{ida}/accept", headers=H).json().get("friend") == "friends"
    return ida, idb


def test_friends_pets_can_be_visited_patted_and_given_treats(pair):
    a, b = pair
    f, stranger = solo(), solo()
    f.get("/api/pet")
    stranger.get("/api/pet")
    _, idf = _befriend(a, f)
    pets_ = a.get("/api/pet/visitable").json()["pets"]
    assert [p["relation"] for p in pets_] == ["partner", "friend"]
    assert pets_[1]["user_id"] == idf and "coins" not in pets_[1] and pets_[1]["looks"]["species"]
    v = a.get(f"/api/pet/friend/{idf}").json()
    assert v["relation"] == "friend" and v["room"] and v["mood"]
    before = v["needs"]["love"]
    r = a.post(f"/api/pet/friend/{idf}/pat", headers=H).json()
    assert r["needs"]["love"] > before or before >= 99
    assert r["gained"]  # once a day
    assert a.post(f"/api/pet/friend/{idf}/pat", headers=H).json()["gained"] == {}
    r = a.post("/api/pet/give", json={"item": "fish", "to": idf}, headers=H)
    assert r.status_code == 200, r.text
    fs = f.get("/api/pet").json()
    assert fs["inventory"]["fish"] >= 1 and fs["log"][0]["type"] == "gift" and fs["log"][0]["name"]
    # not a friend: nothing to see
    sid = stranger.get("/api/me").json()["user"]["id"]
    assert a.get(f"/api/pet/friend/{sid}").status_code == 404
    assert a.post(f"/api/pet/friend/{sid}/pat", headers=H).status_code == 404
    assert a.post("/api/pet/give", json={"item": "fish", "to": sid}, headers=H).status_code == 404
    # the partner shows up through the same door
    bid = b.get("/api/me").json()["user"]["id"]
    assert a.get(f"/api/pet/friend/{bid}").json()["relation"] == "partner"
