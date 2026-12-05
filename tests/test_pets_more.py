"""Pets, more: care tools, toys, new games, locked animals, custom coats, the thriving bonus."""

import re
from pathlib import Path

from meowfee.db import Pet
from meowfee.services import pets

from .conftest import H, user


def solo():
    c = user("pet")
    c.post("/api/couple", headers=H)
    return c


def _set_needs(client, c, value):
    """Put this person's pet's needs at `value` right now (as if well looked after)."""
    uid = c.get("/api/pet").json()["user_id"]
    db = client.app.state.db

    async def go():
        async with db.session() as s:
            p = await s.get(Pet, uid)
            p.needs, p.needs_at = dict.fromkeys(pets.NEEDS, value), pets.utcnow()
            await s.commit()

    client.portal.call(go)


def test_care_tools_have_their_own_effects():
    c = solo()
    r = c.post("/api/pet/act", json={"action": "care", "item": "brush"}, headers=H)
    assert r.status_code == 200, r.text  # free and kept
    assert c.post("/api/pet/act", json={"action": "care", "item": "shampoo"}, headers=H).status_code == 409
    assert c.post("/api/pet/act", json={"action": "care", "item": "fish"}, headers=H).status_code == 400
    s = c.post("/api/pet/buy", json={"item": "shampoo"}, headers=H).json()
    assert s["inventory"]["shampoo"] == 1
    s = c.post("/api/pet/act", json={"action": "care", "item": "shampoo"}, headers=H).json()
    assert "shampoo" not in s["inventory"] and s["needs"]["clean"] == 100  # used up
    s = c.post("/api/pet/buy", json={"item": "comb"}, headers=H).json()
    assert c.post("/api/pet/buy", json={"item": "comb"}, headers=H).status_code == 409  # kept for good
    assert c.post("/api/pet/act", json={"action": "care", "item": "comb"}, headers=H).status_code == 200
    assert c.post("/api/pet/act", json={"action": "care", "item": "comb"}, headers=H).status_code == 200


def test_toys_and_new_games():
    c = solo()
    before = c.get("/api/pet").json()["needs"]["fun"]
    s = c.post("/api/pet/act", json={"action": "play", "item": "toy_ball"}, headers=H).json()
    assert s["needs"]["fun"] >= min(100, before)
    for g in ("fetch", "brush", "hide", "memory", "bubbles"):
        r = c.post("/api/pet/game", json={"game": g, "score": 20}, headers=H)
        assert r.status_code == 200, r.text
    assert r.json()["today"]["game"] <= pets.GAME_COINS_PER_DAY
    for _ in range(10):
        s = c.post("/api/pet/game", json={"game": "memory", "score": 200}, headers=H).json()
    assert s["today"]["game"] == pets.GAME_COINS_PER_DAY  # capped per day


def test_locked_animals_and_try_before_you_buy():
    c = solo()
    assert c.post("/api/pet/looks", json={"species": "dragon"}, headers=H).status_code == 400
    assert c.post("/api/pet/looks", json={"species": "pig"}, headers=H).status_code == 200  # always free
    # the original animals stay free
    assert c.post("/api/pet/looks", json={"species": "penguin"}, headers=H).status_code == 200
    # the profile can't be used to skip the shop
    c.patch("/api/me", json={"profile": {"cat_species": "unicorn"}}, headers=H)
    assert c.get("/api/pet").json()["looks"]["species"] == "penguin"
    assert c.post("/api/pet/buy", json={"item": "unicorn", "cat": "species"}, headers=H).status_code == 409
    s = c.post("/api/pet/buy", json={"item": "frog", "cat": "species"}, headers=H).json()  # 60 coins
    assert s["coins"] == pets.START_COINS - 60 and s["inventory"]["species:frog"] == 1
    assert c.post("/api/pet/buy", json={"item": "frog", "cat": "species"}, headers=H).status_code == 409
    assert c.post("/api/pet/buy", json={"item": "mouse", "cat": "species"}, headers=H).status_code == 409
    assert c.post("/api/pet/looks", json={"species": "frog"}, headers=H).json()["looks"]["species"] == "frog"
    assert c.post("/api/pet/buy", json={"item": "griffin", "cat": "species"}, headers=H).status_code == 404
    assert len(pets.SPECIES) >= 16
    assert len(pets.ACC_PRICE) >= 28 and len(pets.OUTFIT_PRICE) >= 28


def test_coat_from_a_photo():
    c = solo()
    coat = "x:b:c8823a:7a4a1e:fff4e6:5fa04e"
    s = c.post("/api/pet/looks", json={"coat": coat}, headers=H).json()
    assert s["looks"]["coat"] == coat
    for bad in ("x:q:c8823a:7a4a1e:fff4e6:5fa04e", "x:b:zz823a:7a4a1e:fff4e6:5fa04e", "x:b:c8823a"):
        assert c.post("/api/pet/looks", json={"coat": bad}, headers=H).status_code == 400


def test_thriving_pet_bonus_once_a_day(client):
    c = solo()
    _set_needs(client, c, 60)
    s = c.get("/api/pet").json()
    assert not s["thrive"]["ready"] and s["thrive"]["streak"] == 0
    assert c.post("/api/pet/thrive", headers=H).status_code == 409
    _set_needs(client, c, 95)
    s = c.get("/api/pet").json()
    assert s["thrive"]["ready"] and set(s["thrive"]["high"]) == set(pets.NEEDS)
    coins = s["coins"]
    r = c.post("/api/pet/thrive", headers=H).json()
    assert r["coins"] == coins + pets.THRIVE_COINS and r["streak"] == 1 and r["gained"]["xp"] > 0
    assert r["thrive"]["done"] and not r["thrive"]["ready"]
    assert c.post("/api/pet/thrive", headers=H).status_code == 409  # once a day


def test_streak_grows_and_is_capped():
    from types import SimpleNamespace

    def P():
        return SimpleNamespace(
            data=P.data, needs=dict.fromkeys(pets.NEEDS, 90.0), needs_at=None, asleep_at=None
        )

    P.data = {"thrive": {"last": "2000-01-01", "streak": 30, "best": 30}}

    ctx = type("C", (), {"settings": type("S", (), {"tz_offset_hours": 8})()})()
    info = pets.thrive_info(ctx, P())
    assert info["streak"] == 0 and info["best"] == 30  # a missed day starts again
    yesterday = (pets._local_today(ctx) - pets.timedelta(days=1)).isoformat()
    P.data = {"thrive": {"last": yesterday, "streak": 30, "best": 30}}
    info = pets.thrive_info(ctx, P())
    assert (
        info["ready"]
        and info["next"] == pets.THRIVE_COINS + pets.THRIVE_STREAK_COINS * pets.THRIVE_STREAK_MAX
    )


def test_new_things_have_art_and_voices():
    js = Path(pets.__file__).parents[1] / "static/js"
    fx = (js / "fx/pets.js").read_text()
    talk = (js / "pet/talk.js").read_text()
    for sp in pets.SPECIES:
        assert re.search(rf"^\s+{sp}: \{{ name: ", fx, re.M), sp
        assert re.search(rf"^\s+{sp}: \{{ rate: ", talk, re.M), sp
    for k in pets.ACC_PRICE:
        assert k == "none" or re.search(rf"\b{k}: ", fx), k
    for k in pets.OUTFIT_PRICE:
        assert k == "none" or re.search(rf"\b{k}: ", fx), k


def test_complete_sets_and_limited_holiday_sets(monkeypatch):
    """Sets: both pieces in one go at a discount (owned pieces come off), then free to mix.
    Holiday sets (and their pieces) are only on sale in their season, and stay yours after."""
    from meowfee.services import seasons

    from .conftest import H, user

    monkeypatch.setattr(pets, "START_COINS", 1000)
    on: set[str] = set()

    async def active(country="MY", today=None):
        return set(on)

    monkeypatch.setattr(seasons, "active", active)
    c = user("petsets")
    c.post("/api/couple", headers=H)
    cat = c.get("/api/pet/catalog").json()
    assert cat["sets"]["chef"]["price"] == 43  # 50 x 0.85 = 42.5, rounded up like the app shows it
    assert cat["sets"]["royal"]["price"] == round(
        (pets.ACC_PRICE["crown"] + pets.OUTFIT_PRICE["gown"]) * 0.85
    )
    assert cat["sets"]["xmas"]["season"] == ["christmas", "newyear"] and cat["limited"]["wintercozy"] == [
        "christmas",
        "newyear",
    ]
    coins = c.get("/api/pet").json()["coins"]

    # an everyday set: both pieces, for less than the two apart
    s = c.post("/api/pet/buy-set", json={"set": "royal"}, headers=H).json()
    assert s["inventory"]["acc:crown"] == 1 and s["inventory"]["outfit:gown"] == 1
    assert s["coins"] == coins - cat["sets"]["royal"]["price"]
    assert c.post("/api/pet/buy-set", json={"set": "royal"}, headers=H).status_code == 409  # already yours
    # owning one piece already: only the other is paid for (at the set's discount)
    c.post("/api/pet/buy", json={"item": "tophat", "cat": "acc"}, headers=H)
    before = c.get("/api/pet").json()["coins"]
    s = c.post("/api/pet/buy-set", json={"set": "gent"}, headers=H).json()
    assert s["coins"] == before - round(pets.OUTFIT_PRICE["tuxedo"] * 0.85)
    # then mix and match freely: a set's hat with another set's outfit
    assert c.post("/api/pet/looks", json={"acc": "crown", "outfit": "tuxedo"}, headers=H).status_code == 200

    # holiday: closed out of season, singly or as a set
    assert c.post("/api/pet/buy-set", json={"set": "xmas"}, headers=H).status_code == 409
    assert c.post("/api/pet/buy", json={"item": "wintercozy", "cat": "outfit"}, headers=H).status_code == 409
    on.add("christmas")
    s = c.post("/api/pet/buy-set", json={"set": "xmas"}, headers=H).json()
    assert s["inventory"]["acc:santahat"] == 1 and s["inventory"]["outfit:wintercozy"] == 1
    on.clear()  # the season ends: it's still in the wardrobe and can be worn
    assert (
        c.post("/api/pet/looks", json={"acc": "santahat", "outfit": "wintercozy"}, headers=H).status_code
        == 200
    )
    # the songkok was always sold; the Raya set's outfit is the limited piece
    assert c.post("/api/pet/buy", json={"item": "songkok", "cat": "acc"}, headers=H).status_code == 200
    assert c.post("/api/pet/buy", json={"item": "bajumelayu", "cat": "outfit"}, headers=H).status_code == 409
    assert c.post("/api/pet/buy-set", json={"set": "nope"}, headers=H).status_code == 404


def test_sakura_season_and_whats_on_today(monkeypatch):
    import asyncio
    from datetime import date

    from meowfee.services import holidays, seasons

    async def offline(code, year=None):
        raise OSError("offline")

    monkeypatch.setattr(holidays, "holidays", offline)
    assert asyncio.run(seasons.active("MY", date(2027, 4, 1))) == {"sakura"}
    assert "christmas" in asyncio.run(seasons.active("MY", date(2026, 12, 20)))
    assert asyncio.run(seasons.active("MY", date(2027, 7, 1))) == set()
