"""Pets: gentle needs, a bond that grows with care, coins, a shop and a room.

The rules live here so coins and what you own can't be edited by the client:
the app asks ("feed a fish", "buy a sofa", "save my room") and the server checks.

Needs drift slowly over real time and are worked out from timestamps, so they
are the same on every device and nothing has to run while the app is closed.
They never reach zero and the pet never leaves: at worst it looks sleepy or a
bit sad, and it perks up as soon as someone cares for it. The app has the same
maths in js/pet/state.js (needsNow), for the live display.
"""

from __future__ import annotations

import math
import random
import re
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import or_, select

from meowfee.core.errors import BadRequest, Conflict, NotFound
from meowfee.core.time import aware, epoch, utcnow
from meowfee.db import Item, Pet, User

from .context import Ctx
from .mapshare import friend_ids
from .people import partner_of
from .push import notify_self

# ── needs ────────────────────────────────────────────────────────────────────
NEEDS = ("hunger", "fun", "energy", "clean", "love")
RATES = {"hunger": 4.0, "fun": 4.0, "energy": 3.0, "clean": 1.5, "love": 3.0}  # points per hour awake
SLEEP_GAIN = 20.0  # energy per hour asleep; other needs drift at half speed while asleep
FLOOR = 10.0  # needs never drop below this: a pet can be sleepy or sad, never in danger
MAX_SLEEP_H = 12.0  # a pet put to bed wakes by itself after this long
START_NEEDS = dict.fromkeys(NEEDS, 80.0)
VISIT_H = 3.0  # a visit to your partner's room lasts this long unless you call your pet home

# ── the catalogue: key -> (category, price). Price 0 = everyone has one. ─────────
# Art and names are in js/pet/catalog.js; tests check both lists match.
SHOP = """
food:      kibble 0, fish 8, milk 6, cookie 5, berry 6, onigiri 10, cake 15, carrot 4, honey 8, seeds 3, apple 4
food:      bamboo 6, bone 6, cheese 7, shrimp 9, salmon 12, icecream 12, sushi 14, pizza 16
care:      brush 0, bubble_wand 0, lullaby 0, shampoo 8, bubble_bath 14, vitamins 10, medicine 15, catnip 10
care:      lotion 10, comb 40, blanket 60, massager 80
toy:       toy_ball 0, toy_yarn 20, toy_mouse 25, toy_duck 20, toy_tunnel 60, toy_tower 120
toy:       toy_feather 30, toy_frisbee 35, toy_plush 45, toy_puzzle 70
bed:       bed_cushion 0, bed_basket 60, bed_house 140, bed_cloud 180
furniture: bowl 0, table_round 70, armchair 110, dresser 100, bookshelf 120, sofa 160, desk 130, piano 260
rug:       rug_round 0, rug_stripe 40, rug_heart 60, rug_cloud 70
plant:     plant_cactus 0, plant_tulips 35, plant_hanging 45, plant_monstera 50, plant_bonsai 80
light:     lantern 50, lamp_mushroom 55, fairy_lights 60, lamp_floor 70, moon_lamp 90
decor:     frame_heart 0, poster_fish 30, garland 35, clock 40, frame_pet 45, shelf_wall 50, mirror 70
window:    win_square 0, win_round 60, win_arch 90, win_wide 120
wall:      wp_cream 0, wp_stripes 40, wp_dots 40, wp_gingham 50, wp_hearts 50, wp_clouds 60, wp_leaves 60, wp_wainscot 70, wp_stars 80
floor:     fl_wood 0, fl_checker 40, fl_carpet 50, fl_tatami 60, fl_herring 70, fl_marble 90
acc:       none 0, bow 0, bell 0, flower 0, scarf 30, party 30, bandana 30, beret 40, glasses 40, songkok 40, shades 50, headphones 60, halo 90, crown 120
acc:       cap 0, beanie 0, bowtie 0, eyepatch 40, flowercrown 45, cowboy 50, chef 50, devil 50, monocle 55
acc:       tophat 60, grad 60, witch 70, pearls 80, tiara 90
acc:       santahat 60, lantern 60, sakura 50, pumpkin 60, ketupat 50
outfit:    none 0, tee 0, pajamas 0, sweater 50, hoodie 50, raincoat 60, overalls 60, dress 70, sailor 70, cape 80, baju 80, kimono 90, santa 90, tuxedo 100
outfit:    jersey 0, apron 0, tutu 50, hawaiian 50, labcoat 60, puffer 60, bee 70, jacket 70, ninja 80, cheongsam 90
outfit:    wizard 100, gown 110, armor 120, astronaut 130
outfit:    wintercozy 90, tangsuit 90, bajumelayu 90, yukata 90, vampire 90
species:   cat 0, dog 0, bear 0, bunny 0, panda 0, fox 0, hamster 0, penguin 0, mouse 0, pig 0
species:   frog 60, tiger 80, raccoon 90, koala 90, owl 100, lion 120, unicorn 200, dragon 250
"""


def _shop() -> dict[str, dict[str, int]]:
    out: dict[str, dict[str, int]] = {}
    for line in SHOP.strip().splitlines():
        cat, rest = line.split(":", 1)
        out.setdefault(cat, {}).update({k: int(v) for k, v in (x.split() for x in rest.split(","))})
    return out


_LISTS = _shop()
ACC_PRICE, OUTFIT_PRICE, SPECIES_PRICE = _LISTS.pop("acc"), _LISTS.pop("outfit"), _LISTS.pop("species")
LOOK_PRICES = {"acc": ACC_PRICE, "outfit": OUTFIT_PRICE, "species": SPECIES_PRICE}
CATALOG: dict[str, tuple[str, int]] = {k: (c, v) for c, items in _LISTS.items() for k, v in items.items()}


# Accessories, outfits and animals (drawn in js/fx/pets.js) have their own price lists:
# they share key names ("none"), so the inventory keeps them as "acc:crown", "species:owl".
def inv_key(cat: str, key: str) -> str:
    return f"{cat}:{key}" if cat in LOOK_PRICES else key


SPECIES = set(SPECIES_PRICE)

# Complete looks: an accessory and an outfit that go together, bought in one go for less than
# the two apart. Holiday sets ("season") are limited: on sale only while that season's theme
# is on (services/seasons.py), and kept in the wardrobe for good once bought.
SET_DISCOUNT = 0.85
SETS: dict[str, dict[str, Any]] = {
    "royal": {"name": "Royal", "acc": "crown", "outfit": "gown"},
    "gent": {"name": "Gentleman", "acc": "tophat", "outfit": "tuxedo"},
    "chef": {"name": "Little chef", "acc": "chef", "outfit": "apron"},
    "wizard": {"name": "Wizard", "acc": "witch", "outfit": "wizard"},
    "space": {"name": "Space cadet", "acc": "headphones", "outfit": "astronaut"},
    "beach": {"name": "Beach day", "acc": "shades", "outfit": "hawaiian"},
    "cowboy": {"name": "Cowpoke", "acc": "cowboy", "outfit": "jacket"},
    "ninja": {"name": "Ninja", "acc": "bandana", "outfit": "ninja"},
    "scholar": {"name": "Scholar", "acc": "grad", "outfit": "labcoat"},
    "sailor": {"name": "Sailor", "acc": "cap", "outfit": "sailor"},
    "knight": {"name": "Knight", "acc": "halo", "outfit": "armor"},
    "honeybee": {"name": "Honeybee", "acc": "flower", "outfit": "bee"},
    # limited-time holiday sets
    "xmas": {
        "name": "Santa's Winter Cozy",
        "acc": "santahat",
        "outfit": "wintercozy",
        "season": ["christmas", "newyear"],
    },
    "lunar": {
        "name": "Lunar New Year Tang Suit & Lantern",
        "acc": "lantern",
        "outfit": "tangsuit",
        "season": ["cny"],
    },
    "raya": {
        "name": "Raya Baju Melayu, Sampin & Songkok",
        "acc": "songkok",
        "outfit": "bajumelayu",
        "season": ["raya", "ramadan", "haji"],
    },
    "sakura": {"name": "Sakura Festival Yukata", "acc": "sakura", "outfit": "yukata", "season": ["sakura"]},
    "spooky": {
        "name": "Spooky Vampire & Pumpkin",
        "acc": "pumpkin",
        "outfit": "vampire",
        "season": ["halloween"],
    },
}
# Pieces only sold while their holiday is on (bought singly or in their set).
LIMITED = {SETS[k][p]: SETS[k]["season"] for k in SETS if SETS[k].get("season") for p in ("acc", "outfit")}
LIMITED.pop("songkok", None)  # the songkok was always in the shop


def set_price(key: str) -> int:
    s = SETS[key]
    return _half_up((ACC_PRICE[s["acc"]] + OUTFIT_PRICE[s["outfit"]]) * SET_DISCOUNT)


def _half_up(x: float) -> int:
    """42.5 -> 43, as the app shows it (Python's round() would give 42)."""
    return math.floor(x + 0.5)


PLACEABLE = {"toy", "bed", "furniture", "rug", "plant", "light", "decor", "window"}
CONSUMABLE = {"food"}
ONE_EACH = {"wall", "floor"}  # bought once, used as the room's surface

# What each food does (and kibble is free and never runs out).
FOOD: dict[str, dict[str, float]] = {
    "kibble": {"hunger": 25},
    "fish": {"hunger": 40, "love": 5},
    "milk": {"hunger": 15, "energy": 10},
    "cookie": {"hunger": 15, "fun": 10},
    "berry": {"hunger": 20, "fun": 5, "energy": 5},
    "onigiri": {"hunger": 45},
    "cake": {"hunger": 30, "fun": 20, "love": 10},
    "carrot": {"hunger": 20, "energy": 5},
    "honey": {"hunger": 20, "love": 10, "energy": 5},
    "seeds": {"hunger": 12, "fun": 4},
    "apple": {"hunger": 18, "clean": 3},
    "bamboo": {"hunger": 22, "energy": 6},
    "bone": {"hunger": 15, "fun": 12},
    "cheese": {"hunger": 25, "love": 4},
    "shrimp": {"hunger": 30, "energy": 6},
    "salmon": {"hunger": 45, "love": 8},
    "icecream": {"hunger": 15, "fun": 20, "love": 6},
    "sushi": {"hunger": 40, "fun": 8},
    "pizza": {"hunger": 50, "fun": 10, "energy": -4},
}
# Care things for each need. use: True = used up (one per use), False = kept and reused.
CARE: dict[str, dict[str, Any]] = {
    "brush": {"fx": {"clean": 20, "love": 5}, "use": False},
    "bubble_wand": {"fx": {"fun": 15, "love": 3}, "use": False},
    "lullaby": {"fx": {"energy": 12, "love": 6}, "use": False},
    "shampoo": {"fx": {"clean": 70, "love": 3}, "use": True},
    "bubble_bath": {"fx": {"clean": 100, "fun": 12}, "use": True},
    "vitamins": {"fx": {"energy": 30, "love": 2}, "use": True},
    "medicine": {"fx": {"hunger": 10, "fun": 10, "energy": 15, "clean": 10, "love": 10}, "use": True},
    "catnip": {"fx": {"fun": 35, "energy": -5}, "use": True},
    "lotion": {"fx": {"love": 25, "clean": 5}, "use": True},
    "comb": {"fx": {"clean": 30, "love": 8}, "use": False},
    "blanket": {"fx": {"energy": 20, "love": 8}, "use": False},
    "massager": {"fx": {"love": 25, "energy": 8}, "use": False},
}
# Each toy plays differently.
TOYS: dict[str, dict[str, float]] = {
    "toy_ball": {"fun": 25, "energy": -6, "love": 4},
    "toy_yarn": {"fun": 30, "energy": -6, "love": 4},
    "toy_mouse": {"fun": 32, "energy": -7, "love": 3},
    "toy_duck": {"fun": 25, "clean": 6, "love": 3},
    "toy_tunnel": {"fun": 35, "energy": -8, "love": 3},
    "toy_tower": {"fun": 30, "energy": -4, "love": 6},
    "toy_feather": {"fun": 36, "energy": -8, "love": 3},
    "toy_frisbee": {"fun": 38, "energy": -10, "love": 4},
    "toy_plush": {"fun": 15, "love": 16},
    "toy_puzzle": {"fun": 30, "love": 5, "energy": -2},
}
# Mini-games, and what a round does for the pet.
GAMES: dict[str, dict[str, float]] = {
    "catch": {"fun": 20, "energy": -5},
    "laser": {"fun": 20, "energy": -5},
    "ball": {"fun": 20, "energy": -5},
    "fetch": {"fun": 25, "energy": -8},
    "brush": {"clean": 25, "love": 6},
    "hide": {"fun": 20, "love": 4, "energy": -4},
    "memory": {"fun": 15, "love": 5},
    "bubbles": {"fun": 18, "energy": -3},
}
ACTIONS: dict[str, dict[str, float]] = {
    "play": {"fun": 25, "energy": -6, "love": 4},
    "bathe": {"clean": 100, "love": 3},
    "pet": {"love": 15, "fun": 3},
}
# Self-care the app already tracks, and what looking after yourself earns.
SELF_CARE = {"water": 10, "habit": 10, "mood": 5, "sleep": 8, "exercise": 10}
CARE_COINS_PER_DAY = 15  # small coins for caring for the pet itself
GAME_COINS_PER_DAY = 60
XP_PER_DAY = 150
# A thriving pet: every need at THRIVE_AT or more earns a bonus once a day; days in a row add to it.
THRIVE_AT = 80.0
THRIVE_COINS, THRIVE_STREAK_COINS, THRIVE_STREAK_MAX, THRIVE_XP = 12, 2, 10, 15
DAILY_GIFT_COINS = 10
START_COINS = 60
STARTER = {"fish": 3, "cookie": 2}
LOG_KEEP = 30

DEFAULT_ROOM = {
    "wall": "wp_cream",
    "floor": "fl_wood",
    "items": [
        {"k": "win_square", "x": 210, "y": 86},
        {"k": "frame_heart", "x": 96, "y": 96},
        {"k": "rug_round", "x": 200, "y": 262},
        {"k": "bed_cushion", "x": 86, "y": 268},
        {"k": "bowl", "x": 318, "y": 266},
        {"k": "plant_cactus", "x": 360, "y": 214},
        {"k": "toy_ball", "x": 250, "y": 284},
    ],
}


def level_of(xp: int) -> int:
    return 1 + int(math.sqrt(max(0, xp) / 20))


def xp_for(level: int) -> int:
    return 20 * (level - 1) ** 2


def _clamp(v: float) -> float:
    return max(FLOOR, min(100.0, v))


def needs_now(pet: Pet, now: datetime | None = None) -> dict[str, float]:
    """The needs right now, from the last snapshot and how long ago it was."""
    now = now or utcnow()
    base = {k: float((pet.needs or {}).get(k, START_NEEDS[k])) for k in NEEDS}
    t0 = aware(pet.needs_at or now)
    hours = max(0.0, (now - t0).total_seconds() / 3600)
    asleep_h = 0.0
    if pet.asleep_at:
        wake = aware(pet.asleep_at) + timedelta(hours=MAX_SLEEP_H)
        asleep_h = min(hours, max(0.0, (wake - t0).total_seconds() / 3600))
    awake_h = hours - asleep_h
    out = dict(base)
    if asleep_h:  # first the nap, then the time awake after it (if it woke by itself)
        for k in NEEDS:
            out[k] = _clamp(
                out[k] + SLEEP_GAIN * asleep_h if k == "energy" else out[k] - RATES[k] * asleep_h / 2
            )
    for k in NEEDS:
        out[k] = _clamp(out[k] - RATES[k] * awake_h)
    return {k: round(v, 1) for k, v in out.items()}


def is_asleep(pet: Pet, now: datetime | None = None) -> bool:
    now = now or utcnow()
    return bool(pet.asleep_at) and now < aware(pet.asleep_at) + timedelta(hours=MAX_SLEEP_H)


def mood_of(needs: dict[str, float]) -> str:
    low = min(needs.values())
    avg = sum(needs.values()) / len(needs)
    if avg >= 75 and low >= 50:
        return "happy"
    if avg >= 50:
        return "okay"
    return "low"


def _local_today(ctx: Ctx) -> date:
    return (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).date()


def _day(ctx: Ctx, day: str | None) -> str:
    """The person's own today (their phone's date), within a day of the server's."""
    if not day:
        return _local_today(ctx).isoformat()
    try:
        d = date.fromisoformat(day)
    except ValueError:
        raise BadRequest("Bad day") from None
    if abs((d - utcnow().date()).days) > 1:
        raise BadRequest("That day isn't today")
    return d.isoformat()


# ── loading ──────────────────────────────────────────────────────────────────
async def get_pet(ctx: Ctx, user: User) -> Pet:
    pet = await ctx.db.get(Pet, user.id)
    if pet is None:
        prof = user.profile or {}
        inv: dict[str, Any] = dict(STARTER)
        # whatever the pet already wears stays theirs
        if prof.get("cat_acc") in ACC_PRICE:
            inv[inv_key("acc", prof["cat_acc"])] = 1
        if prof.get("cat_outfit") in OUTFIT_PRICE:
            inv[inv_key("outfit", prof["cat_outfit"])] = 1
        now = utcnow()
        pet = Pet(
            user_id=user.id,
            coins=START_COINS,
            xp=0,
            needs=dict(START_NEEDS),
            needs_at=now,
            inventory=inv,
            room={**DEFAULT_ROOM, "items": [dict(i) for i in DEFAULT_ROOM["items"]]},
            data={},
            created_at=now,
            updated_at=now,
        )
        ctx.db.add(pet)
        await ctx.db.flush()
    return pet


def owned(pet: Pet, key: str) -> int:
    cat, price = CATALOG[key]
    if price == 0:
        return 10**6 if cat in CONSUMABLE else 1
    return int((pet.inventory or {}).get(key, 0))


def owns_look(pet: Pet, cat: str, key: str) -> bool:
    price = LOOK_PRICES[cat].get(key)
    return price is not None and (price == 0 or int((pet.inventory or {}).get(inv_key(cat, key), 0)) > 0)


def _snapshot(pet: Pet, now: datetime) -> dict[str, float]:
    """Fold the drift so far into the stored needs (before changing them)."""
    n = needs_now(pet, now)
    if pet.asleep_at and not is_asleep(pet, now):
        pet.asleep_at = None  # it woke up by itself
    pet.needs, pet.needs_at = n, now
    return n


def _today(ctx: Ctx, pet: Pet) -> dict[str, Any]:
    """Per-day counters (caps), reset when the local day changes."""
    data = dict(pet.data or {})
    t = dict(data.get("today") or {})
    today = _local_today(ctx).isoformat()
    if t.get("day") != today:
        t = {"day": today, "care": 0, "game": 0, "xp": 0}
    data["today"] = t
    pet.data = data
    return t


def _gain(
    ctx: Ctx, pet: Pet, xp: int = 0, coins: int = 0, *, care: bool = False, game: bool = False
) -> dict[str, Any]:
    """Add XP and coins within the daily limits. Levelling up gives a small present."""
    t = _today(ctx, pet)
    xp = max(0, min(xp, XP_PER_DAY - t["xp"]))
    if care:
        coins = max(0, min(coins, CARE_COINS_PER_DAY - t["care"]))
        t["care"] += coins
    if game:
        coins = max(0, min(coins, GAME_COINS_PER_DAY - t["game"]))
        t["game"] += coins
    t["xp"] += xp
    before = level_of(pet.xp)
    pet.xp += xp
    after = level_of(pet.xp)
    bonus = 10 * after if after > before else 0
    pet.coins += coins + bonus
    pet.data = {**(pet.data or {}), "today": t}
    return {"xp": xp, "coins": coins + bonus, "level_up": after if after > before else None}


def _log(pet: Pet, entry: dict[str, Any]) -> None:
    data = dict(pet.data or {})
    data["log"] = ([{**entry, "t": int(utcnow().timestamp())}, *(data.get("log") or [])])[:LOG_KEEP]
    pet.data = data


def _touch(pet: Pet) -> None:
    pet.updated_at = utcnow()


async def _tell(ctx: Ctx, user: User, kind: str, **more: Any) -> None:
    """Your other devices and your partner's (who may be looking at your room)."""
    ids = [user.id]
    p = await partner_of(ctx, user)
    if p:
        ids.append(p.id)
    await ctx.hub.send(ids, {"t": "pet", "by": user.id, "type": kind, **more})


# ── what the app sees ───────────────────────────────────────────────────────
def _visiting(pet: Pet, now: datetime) -> bool:
    v = (pet.data or {}).get("visiting")
    return bool(v) and now.timestamp() - float(v) < VISIT_H * 3600


def _looks(user: User) -> dict[str, Any]:
    p = user.profile or {}
    return {
        "species": p.get("cat_species") or "cat",
        "coat": p.get("cat_coat") or "",
        "acc": p.get("cat_acc") or "none",
        "outfit": p.get("cat_outfit") or "none",
        "name": p.get("cat_name") or "",
    }


def public(pet: Pet, user: User, now: datetime | None = None) -> dict[str, Any]:
    """What your partner may see: looks, mood, room. Not your coins or rewards."""
    now = now or utcnow()
    n = needs_now(pet, now)
    return {
        "user_id": user.id,
        "looks": _looks(user),
        "needs": n,
        "needs_at": epoch(now),
        "mood": mood_of(n),
        "asleep": is_asleep(pet, now),
        "asleep_at": epoch(pet.asleep_at) if is_asleep(pet, now) else None,
        "level": level_of(pet.xp),
        "room": pet.room or DEFAULT_ROOM,
        "visiting": _visiting(pet, now),
    }


async def state(ctx: Ctx, user: User, day: str | None = None) -> dict[str, Any]:
    pet = await get_pet(ctx, user)
    now = utcnow()
    data = pet.data or {}
    d = _day(ctx, day)
    partner = await partner_of(ctx, user)
    guest = None
    if partner:
        pp = await ctx.db.get(Pet, partner.id)
        if pp and _visiting(pp, now):
            guest = public(pp, partner, now)  # their pet is over at yours
    lvl = level_of(pet.xp)
    out = {
        **public(pet, user, now),
        "coins": pet.coins,
        "xp": pet.xp,
        "level_xp": xp_for(lvl),
        "next_xp": xp_for(lvl + 1),
        "inventory": pet.inventory or {},
        "selfcare": await selfcare(ctx, user, pet, d),
        "daily": (data.get("daily") or "") != d,
        "log": data.get("log") or [],
        "notify": bool(data.get("notify")),
        "today": _today(ctx, pet),
        "thrive": thrive_info(ctx, pet, now),
        "guest": guest,
        "day": d,
    }
    await ctx.db.commit()
    return out


def catalog() -> dict[str, Any]:
    return {
        "items": {k: {"cat": c, "price": p} for k, (c, p) in CATALOG.items() if c not in ("acc", "outfit")},
        "acc": ACC_PRICE,
        "outfit": OUTFIT_PRICE,
        "species": SPECIES_PRICE,
        "sets": {k: {**v, "price": set_price(k)} for k, v in SETS.items()},
        "limited": LIMITED,
        "food": FOOD,
        "care": CARE,
        "toys": TOYS,
        "games": GAMES,
        "thrive": {
            "at": THRIVE_AT,
            "coins": THRIVE_COINS,
            "streak_coins": THRIVE_STREAK_COINS,
            "streak_max": THRIVE_STREAK_MAX,
            "xp": THRIVE_XP,
        },
        "actions": ACTIONS,
        "selfcare": SELF_CARE,
        "rates": RATES,
        "sleep_gain": SLEEP_GAIN,
        "floor": FLOOR,
        "max_sleep_h": MAX_SLEEP_H,
        "caps": {"care": CARE_COINS_PER_DAY, "game": GAME_COINS_PER_DAY, "xp": XP_PER_DAY},
    }


def _use_one(pet: Pet, key: str) -> None:
    inv = dict(pet.inventory or {})
    inv[key] = int(inv.get(key, 0)) - 1
    if inv[key] <= 0:
        inv.pop(key)
    pet.inventory = inv


# ── caring ──────────────────────────────────────────────────────────────────
async def act(ctx: Ctx, user: User, action: str, item: str | None = None) -> dict[str, Any]:
    pet = await get_pet(ctx, user)
    now = utcnow()
    n = _snapshot(pet, now)
    gained: dict[str, Any] = {}
    if action == "feed":
        item = item or "kibble"
        if item not in FOOD:
            raise BadRequest("That isn't food")
        if owned(pet, item) < 1:
            raise Conflict("None left: buy more in the shop")
        if CATALOG[item][1] > 0:
            _use_one(pet, item)
        effect, need = FOOD[item], n["hunger"]
    elif action == "care":
        if item not in CARE:
            raise BadRequest("That isn't a care thing")
        if owned(pet, item) < 1:
            raise Conflict("Get that in the shop first")
        if CARE[item]["use"]:
            _use_one(pet, item)
        effect = CARE[item]["fx"]
        need = n[max(effect, key=lambda k: effect[k])]  # the need it's mainly for
    elif action in ACTIONS:
        if action == "play" and item and (CATALOG.get(item, ("", 0))[0] != "toy" or owned(pet, item) < 1):
            raise BadRequest("You don't have that toy")
        effect = TOYS.get(item or "", ACTIONS["play"]) if action == "play" else ACTIONS[action]
        need = {"play": n["fun"], "bathe": n["clean"], "pet": n["love"]}[action]
    elif action == "sleep":
        pet.asleep_at = now
        effect, need = {}, n["energy"]
    elif action == "wake":
        pet.asleep_at = None
        effect, need = {}, 100.0
    else:
        raise BadRequest("Unknown action")
    if action not in ("pet", "sleep", "wake"):
        pet.asleep_at = None  # food, play or a bath wakes a sleeping pet
    pet.needs = {k: round(_clamp(n[k] + effect.get(k, 0)), 1) for k in NEEDS}
    if action != "wake":
        # Real care (a need that was low) is worth more than tapping a happy pet.
        helpful = need < 70
        gained = _gain(ctx, pet, xp=5 if helpful else 1, coins=1 if helpful else 0, care=True)
    _touch(pet)
    await ctx.db.commit()
    await _tell(ctx, user, action, item=item)
    return {**(await state(ctx, user)), "gained": gained}


async def game(ctx: Ctx, user: User, name: str, score: int) -> dict[str, Any]:
    """A finished mini-game: a little fun for the pet and a few coins (capped per day)."""
    if name not in GAMES:
        raise BadRequest("Unknown game")
    pet = await get_pet(ctx, user)
    now = utcnow()
    n = _snapshot(pet, now)
    pet.asleep_at = None
    pet.needs = {k: round(_clamp(n[k] + GAMES[name].get(k, 0)), 1) for k in NEEDS}
    coins = max(0, min(int(score), 200)) // 2
    gained = _gain(ctx, pet, xp=4, coins=coins, game=True)
    _touch(pet)
    await ctx.db.commit()
    await _tell(ctx, user, "game")
    return {**(await state(ctx, user)), "gained": gained}


# ── a thriving pet ──────────────────────────────────────────────────────────
def thrive_info(ctx: Ctx, pet: Pet, now: datetime | None = None) -> dict[str, Any]:
    """Which needs are high, whether today's bonus is ready, and the streak of days."""
    n = needs_now(pet, now)
    t = (pet.data or {}).get("thrive") or {}
    today = _local_today(ctx)
    last = t.get("last") or ""
    alive = last in (today.isoformat(), (today - timedelta(days=1)).isoformat())
    streak = int(t.get("streak") or 0) if alive else 0
    high = [k for k in NEEDS if n[k] >= THRIVE_AT]
    done = last == today.isoformat()
    return {
        "at": THRIVE_AT,
        "high": high,
        "ready": len(high) == len(NEEDS) and not done,
        "done": done,
        "streak": streak,
        "best": int(t.get("best") or 0),
        "next": THRIVE_COINS
        + THRIVE_STREAK_COINS * min(THRIVE_STREAK_MAX, streak if not done else streak - 1),
    }


async def thrive(ctx: Ctx, user: User) -> dict[str, Any]:
    """Collect the daily bonus for a pet with every need high. Once a (server) day; days in a
    row add a little more, up to a cap. Bond (XP) stays within the daily XP limit."""
    pet = await get_pet(ctx, user)
    now = utcnow()
    info = thrive_info(ctx, pet, now)
    if info["done"]:
        raise Conflict("Already collected today: keep it up tomorrow")
    if not info["ready"]:
        raise Conflict(f"Get every need to {int(THRIVE_AT)} or more first")
    streak = info["streak"] + 1
    coins = THRIVE_COINS + THRIVE_STREAK_COINS * min(THRIVE_STREAK_MAX, streak - 1)
    data = dict(pet.data or {})
    data["thrive"] = {
        "last": _local_today(ctx).isoformat(),
        "streak": streak,
        "best": max(streak, int((data.get("thrive") or {}).get("best") or 0)),
    }
    pet.data = data
    pet.coins += coins
    gained = _gain(ctx, pet, xp=THRIVE_XP)
    gained["coins"] += coins
    _log(pet, {"type": "thrive", "streak": streak})
    _touch(pet)
    await ctx.db.commit()
    await _tell(ctx, user, "thrive")
    return {**(await state(ctx, user)), "gained": gained, "streak": streak}


# ── self-care, the daily gift ───────────────────────────────────────────────
def _water_goal(user: User) -> float:
    p = user.profile or {}
    try:
        if p.get("water_ml"):
            return float(p["water_ml"])
        if p.get("water") and not p.get("weight"):
            return float(p["water"]) * 250
        if p.get("weight"):
            return round(float(p["weight"]) * 35 / 50) * 50
    except (TypeError, ValueError):
        pass
    return 2000.0


async def selfcare(ctx: Ctx, user: User, pet: Pet, day: str) -> list[dict[str, Any]]:
    """What you did for yourself today (read from the trackers), and what's been collected."""
    done: dict[str, bool] = dict.fromkeys(SELF_CARE, False)
    if user.couple_id:
        rows = await ctx.db.scalars(
            select(Item).where(
                Item.couple_id == user.couple_id,
                Item.kind.in_(list(SELF_CARE)),
                or_(Item.user_id == user.id, Item.kind == "habit"),
            )
        )
        offset = timedelta(hours=ctx.settings.tz_offset_hours)
        for it in rows:
            d = it.data or {}
            if it.kind == "habit":
                if it.private and it.user_id != user.id:
                    continue
                if day in ((d.get("done") or {}).get(str(user.id)) or []):
                    done["habit"] = True
            elif it.kind == "water":
                ml = d.get("ml")
                ml = float(ml) if ml is not None else float(d.get("glasses") or 0) * 250
                if d.get("day") == day and ml >= _water_goal(user):
                    done["water"] = True
            elif it.kind == "exercise":
                on = d.get("day") or (aware(it.created_at) + offset).date().isoformat()
                if on == day:
                    done["exercise"] = True
            elif d.get("day") == day:  # mood, sleep
                done[it.kind] = True
    claimed = ((pet.data or {}).get("claimed") or {}).get(day) or []
    return [{"key": k, "coins": c, "done": done[k], "claimed": k in claimed} for k, c in SELF_CARE.items()]


async def claim(ctx: Ctx, user: User, day: str | None) -> dict[str, Any]:
    d = _day(ctx, day)
    pet = await get_pet(ctx, user)
    now = utcnow()
    got = [x for x in await selfcare(ctx, user, pet, d) if x["done"] and not x["claimed"]]
    if not got:
        raise Conflict("Nothing new to collect yet")
    n = _snapshot(pet, now)
    pet.needs = {**n, "love": _clamp(n["love"] + 5 * len(got)), "fun": _clamp(n["fun"] + 3 * len(got))}
    data = dict(pet.data or {})
    claimed = {
        k: v
        for k, v in (data.get("claimed") or {}).items()
        if k >= (date.fromisoformat(d) - timedelta(days=3)).isoformat()
    }
    claimed[d] = [*(claimed.get(d) or []), *(x["key"] for x in got)]
    data["claimed"] = claimed
    pet.data = data
    coins = sum(x["coins"] for x in got)
    pet.coins += coins
    gained = _gain(ctx, pet, xp=5 * len(got))
    gained["coins"] += coins
    _touch(pet)
    await ctx.db.commit()
    await _tell(ctx, user, "claim")
    return {**(await state(ctx, user, d)), "gained": gained, "claimed": [x["key"] for x in got]}


async def daily_gift(ctx: Ctx, user: User, day: str | None) -> dict[str, Any]:
    """One small present a day. Missing a day costs nothing; there's no streak to lose."""
    d = _day(ctx, day)
    pet = await get_pet(ctx, user)
    data = dict(pet.data or {})
    if data.get("daily") == d:
        raise Conflict("Already opened today: come back tomorrow")
    data["daily"] = d
    treat = random.choice([k for k, v in FOOD.items() if CATALOG[k][1] > 0])
    inv = dict(pet.inventory or {})
    inv[treat] = int(inv.get(treat, 0)) + 1
    pet.inventory = inv
    pet.data = data
    pet.coins += DAILY_GIFT_COINS
    _touch(pet)
    await ctx.db.commit()
    return {**(await state(ctx, user, d)), "gift": {"coins": DAILY_GIFT_COINS, "item": treat}}


# ── shop ────────────────────────────────────────────────────────────────────
async def _season_open(ctx: Ctx, user: User, seasons_on: list[str], today: date | None = None) -> bool:
    from . import seasons  # avoid an import cycle at start-up

    country = str((user.profile or {}).get("country") or "MY")
    return bool(set(seasons_on) & await seasons.active(country, today))


async def buy(
    ctx: Ctx, user: User, key: str, qty: int = 1, cat: str | None = None, today: date | None = None
) -> dict[str, Any]:
    qty = max(1, min(int(qty or 1), 20))
    pet = await get_pet(ctx, user)
    if cat in LOOK_PRICES:
        prices = LOOK_PRICES[cat]
        if key not in prices:
            raise NotFound("Not in the shop")
        if key in LIMITED and not await _season_open(ctx, user, LIMITED[key], today):
            raise Conflict("That's a holiday piece: it's back in the shop next season")
        price, ik, qty = prices[key], inv_key(cat, key), 1
        if price == 0 or (pet.inventory or {}).get(ik):
            raise Conflict("Already yours")
    else:
        if key not in CATALOG:
            raise NotFound("Not in the shop")
        c, price = CATALOG[key]
        ik = key
        if price == 0:
            raise Conflict("Already yours")
        if c in ONE_EACH or (c == "care" and not CARE[key]["use"]):
            if (pet.inventory or {}).get(key):
                raise Conflict("Already yours")
            qty = 1
    cost = price * qty
    if pet.coins < cost:
        raise Conflict("Not enough coins yet")
    pet.coins -= cost
    inv = dict(pet.inventory or {})
    inv[ik] = int(inv.get(ik, 0)) + qty
    pet.inventory = inv
    _touch(pet)
    await ctx.db.commit()
    await _tell(ctx, user, "buy")
    return await state(ctx, user)


async def buy_set(ctx: Ctx, user: User, key: str, today: date | None = None) -> dict[str, Any]:
    """A complete look: the pieces you don't have yet, at the set's discount (what you
    already own comes off the price). A holiday set only while its season is on."""
    s = SETS.get(key)
    if s is None:
        raise NotFound("Not in the shop")
    if s.get("season") and not await _season_open(ctx, user, s["season"], today):
        raise Conflict("That holiday set is back next season")
    pet = await get_pet(ctx, user)
    missing = [(c, s[c]) for c in ("acc", "outfit") if not owns_look(pet, c, s[c])]
    if not missing:
        raise Conflict("Already yours")
    cost = _half_up(sum(LOOK_PRICES[c][k] for c, k in missing) * SET_DISCOUNT)
    if pet.coins < cost:
        raise Conflict("Not enough coins yet")
    pet.coins -= cost
    inv = dict(pet.inventory or {})
    for c, k in missing:
        inv[inv_key(c, k)] = 1
    pet.inventory = inv
    _touch(pet)
    await ctx.db.commit()
    await _tell(ctx, user, "buy")
    return await state(ctx, user)


# ── room ────────────────────────────────────────────────────────────────────
MAX_ITEMS = 60


async def save_room(ctx: Ctx, user: User, room: dict[str, Any]) -> dict[str, Any]:
    pet = await get_pet(ctx, user)
    wall, floor = room.get("wall") or "wp_cream", room.get("floor") or "fl_wood"
    for key, cat in ((wall, "wall"), (floor, "floor")):
        if CATALOG.get(key, ("",))[0] != cat or owned(pet, key) < 1:
            raise BadRequest("You don't have that yet")
    raw = room.get("items") or []
    if not isinstance(raw, list) or len(raw) > MAX_ITEMS:
        raise BadRequest("Too many things in one room")
    items, count = [], {}
    for it in raw:
        if not isinstance(it, dict):
            raise BadRequest("Bad item")
        k = it.get("k")
        if CATALOG.get(k, ("",))[0] not in PLACEABLE:
            raise BadRequest("That can't go in a room")
        count[k] = count.get(k, 0) + 1
        if count[k] > owned(pet, k):
            raise BadRequest("You don't have enough of those")
        try:
            x, y = float(it.get("x", 0)), float(it.get("y", 0))
            r = int(it.get("r", 0) or 0)
        except (TypeError, ValueError):
            raise BadRequest("Bad position") from None
        out = {"k": k, "x": round(min(400.0, max(0.0, x)), 1), "y": round(min(300.0, max(0.0, y)), 1)}
        if it.get("f"):
            out["f"] = 1
        if r:
            out["r"] = max(-45, min(45, r))
        items.append(out)
    pet.room = {"wall": wall, "floor": floor, "items": items}
    _touch(pet)
    await ctx.db.commit()
    await _tell(ctx, user, "room")
    return await state(ctx, user)


# ── looks ───────────────────────────────────────────────────────────────────
# A coat made from a photo: x:<pattern>:<fur>:<marking>:<belly>:<eyes>, pattern
# s solid, t two-tone, b tabby stripes, d spots, x tuxedo (drawn in js/fx/pets.js).
CUSTOM_COAT = re.compile(r"x:[stbdx](:[0-9a-f]{6}){4}")


async def set_looks(ctx: Ctx, user: User, body: dict[str, Any]) -> dict[str, Any]:
    pet = await get_pet(ctx, user)
    prof = dict(user.profile or {})
    if "species" in body:
        if body["species"] not in SPECIES:
            raise BadRequest("Unknown animal")
        if not owns_look(pet, "species", body["species"]):
            raise BadRequest("Get that animal in the shop first")
        prof["cat_species"] = body["species"]
    if "coat" in body:
        coat = str(body["coat"] or "")
        if coat.startswith("x:") and not CUSTOM_COAT.fullmatch(coat):
            raise BadRequest("That coat doesn't look right")
        prof["cat_coat"] = coat[:40] if coat.startswith("x:") else coat[:20]
    if "name" in body:
        prof["cat_name"] = str(body["name"] or "").strip()[:20]
    for field, cat in (("acc", "acc"), ("outfit", "outfit")):
        if field in body:
            k = body[field] or "none"
            if not owns_look(pet, cat, k):
                raise BadRequest("Get that in the shop first")
            prof[f"cat_{field}"] = k
    user.profile = prof
    _touch(pet)
    await ctx.db.commit()
    await _tell(ctx, user, "looks")
    p = await partner_of(ctx, user)
    if p:  # their screen redraws your pet walking around
        await ctx.hub.send([p.id], {"t": "profile"})
    return await state(ctx, user)


async def set_notify(ctx: Ctx, user: User, on: bool) -> dict[str, Any]:
    pet = await get_pet(ctx, user)
    pet.data = {**(pet.data or {}), "notify": bool(on)}
    await ctx.db.commit()
    return await state(ctx, user)


# ── you two ─────────────────────────────────────────────────────────────────
async def _partner_pet(ctx: Ctx, user: User) -> tuple[User, Pet]:
    p = await partner_of(ctx, user)
    if not p:
        raise NotFound("Link with your partner first")
    return p, await get_pet(ctx, p)


async def partner_view(ctx: Ctx, user: User) -> dict[str, Any]:
    p, pp = await _partner_pet(ctx, user)
    mine = await get_pet(ctx, user)
    now = utcnow()
    out = {
        **public(pp, p, now),
        "owner": p.display_name,
        "guest": public(mine, user, now) if _visiting(mine, now) else None,
    }
    await ctx.db.commit()
    return out


async def give(ctx: Ctx, user: User, item: str, to: int | None = None) -> dict[str, Any]:
    """Send one of your treats to your partner's pet (or, with `to`, a friend's): it arrives in
    their pantry, with a cuddle."""
    if item not in FOOD or CATALOG[item][1] == 0:
        raise BadRequest("Pick a treat from your pantry")
    if to is None:
        p, pp = await _partner_pet(ctx, user)
        relation = "partner"
    else:
        p, pp, relation = await _visitable(ctx, user, to)
    pet = await get_pet(ctx, user)
    if owned(pet, item) < 1:
        raise Conflict("None left: buy more in the shop")
    inv = dict(pet.inventory or {})
    inv[item] -= 1
    if inv[item] <= 0:
        inv.pop(item)
    pet.inventory = inv
    pinv = dict(pp.inventory or {})
    pinv[item] = int(pinv.get(item, 0)) + 1
    pp.inventory = pinv
    now = utcnow()
    n = _snapshot(pp, now)
    pp.needs = {**n, "love": _clamp(n["love"] + 10)}
    _log(pp, {"type": "gift", "by": user.id, "name": user.display_name, "item": item})
    gained = _gain(ctx, pet, xp=4)
    _touch(pet)
    _touch(pp)
    await ctx.db.commit()
    await _tell(ctx, user, "gift", item=item, to=p.id)
    if relation == "friend":  # (_tell reached you and your partner)
        await ctx.hub.send(
            [p.id],
            {"t": "pet", "by": user.id, "name": user.display_name, "type": "gift", "item": item, "to": p.id},
        )
    if (pp.data or {}).get("notify"):
        name = (p.profile or {}).get("cat_name") or "Your pet"
        await notify_self(
            ctx, p, f"🎁 {user.display_name} sent {name} a treat", "", url="/#/pet", tag="pet-gift"
        )
    return {**(await state(ctx, user)), "gained": gained}


async def visit(ctx: Ctx, user: User, on: bool) -> dict[str, Any]:
    """Send your pet over to your partner's room (or call it home). Once a day, a playdate
    makes both pets happier and grows both bonds."""
    _, pp = await _partner_pet(ctx, user)
    pet = await get_pet(ctx, user)
    now = utcnow()
    data = dict(pet.data or {})
    gained: dict[str, Any] = {}
    if on:
        data["visiting"] = now.timestamp()
        pet.data = data
        today = _local_today(ctx).isoformat()
        if data.get("playdate") != today:
            pet.data = {**pet.data, "playdate": today}
            for who in (pet, pp):
                n = _snapshot(who, now)
                who.needs = {**n, "love": _clamp(n["love"] + 10), "fun": _clamp(n["fun"] + 10)}
            gained = _gain(ctx, pet, xp=8)
            _gain(ctx, pp, xp=8)
        _log(pp, {"type": "visit", "by": user.id, "name": user.display_name})
    else:
        data.pop("visiting", None)
        pet.data = data
    _touch(pet)
    _touch(pp)
    await ctx.db.commit()
    await _tell(ctx, user, "visit", on=on)
    return {**(await state(ctx, user)), "gained": gained}


# ── friends' pets ───────────────────────────────────────────────────────────
# Accepted friends (no block either way) can look in on each other's pets, pat them and send
# treats. Sending your pet over to stay is for partners (the guest in your room is theirs).
PAT_LOVE = 5


async def _visitable(ctx: Ctx, user: User, uid: int) -> tuple[User, Pet, str]:
    """Your partner's pet or an accepted friend's (who has one), else 404."""
    p = await partner_of(ctx, user)
    if p and p.id == uid:
        return p, await get_pet(ctx, p), "partner"
    if uid != user.id and uid in await friend_ids(ctx, user.id):
        other, pet = await ctx.db.get(User, uid), await ctx.db.get(Pet, uid)
        if other and pet:
            return other, pet, "friend"
    raise NotFound("That pet isn't one you can visit")


def _visit_card(pet: Pet, owner: User, relation: str, now: datetime) -> dict[str, Any]:
    return {**public(pet, owner, now), "owner": owner.display_name, "relation": relation}


async def visitable_pets(ctx: Ctx, user: User) -> dict[str, Any]:
    """Pets you can visit: your partner's first, then friends' who have a pet (by name)."""
    now = utcnow()
    out: list[dict[str, Any]] = []
    p = await partner_of(ctx, user)
    if p:
        out.append(_visit_card(await get_pet(ctx, p), p, "partner", now))
    ids = await friend_ids(ctx, user.id) - {user.id, p.id if p else -1}
    if ids:
        owners = {u.id: u for u in await ctx.db.scalars(select(User).where(User.id.in_(ids)))}
        friends = [
            _visit_card(pet, owners[pet.user_id], "friend", now)
            for pet in await ctx.db.scalars(select(Pet).where(Pet.user_id.in_(ids)))
            if pet.user_id in owners
        ]
        out.extend(sorted(friends, key=lambda x: (x["owner"] or "").lower()))
    await ctx.db.commit()
    return {"pets": out}


async def friend_view(ctx: Ctx, user: User, uid: int) -> dict[str, Any]:
    """One visitable pet, as its owner's friend sees it (looks, mood, room; never coins)."""
    other, pet, relation = await _visitable(ctx, user, uid)
    if relation == "partner":
        return {**(await partner_view(ctx, user)), "relation": "partner"}
    out = _visit_card(pet, other, relation, utcnow())
    out["guest"] = None
    await ctx.db.commit()
    return out


async def pat(ctx: Ctx, user: User, uid: int) -> dict[str, Any]:
    """Say hi to a partner's or friend's pet: a little love for it, a little bond for yours
    (the bond once a day per pet you visit)."""
    other, pp, _ = await _visitable(ctx, user, uid)
    pet = await get_pet(ctx, user)
    now = utcnow()
    n = _snapshot(pp, now)
    pp.needs = {**n, "love": _clamp(n["love"] + PAT_LOVE)}
    today = _local_today(ctx).isoformat()
    pats = {k: v for k, v in ((pet.data or {}).get("pats") or {}).items() if v == today}
    gained: dict[str, Any] = {}
    if pats.get(str(uid)) != today:
        pats[str(uid)] = today
        gained = _gain(ctx, pet, xp=2)
        _log(pp, {"type": "pat", "by": user.id, "name": user.display_name})
    pet.data = {**(pet.data or {}), "pats": pats}
    _touch(pet)
    _touch(pp)
    await ctx.db.commit()
    await ctx.hub.send(
        [other.id], {"t": "pet", "by": user.id, "name": user.display_name, "type": "pat", "to": other.id}
    )
    return {**(await friend_view(ctx, user, uid)), "gained": gained}


# ── gentle reminders ────────────────────────────────────────────────────────
NEED_WORDS = {
    "hunger": ("🍚", "is a little hungry"),
    "fun": ("🧶", "would love to play"),
    "energy": ("😴", "is sleepy"),
    "clean": ("🫧", "could use a bath"),
    "love": ("💗", "misses you"),
}


async def check_reminders(ctx: Ctx, now_local: datetime | None = None) -> int:
    """At most one gentle note a day, only if asked for, only in the daytime (10:00-20:00)."""
    now_local = now_local or (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).replace(tzinfo=None)
    if not 10 <= now_local.hour < 20:
        return 0
    today = now_local.date().isoformat()
    sent = 0
    for pet in list(await ctx.db.scalars(select(Pet))):
        data = pet.data or {}
        if not data.get("notify") or data.get("notified") == today or is_asleep(pet):
            continue
        n = needs_now(pet)
        need = min(n, key=lambda k: n[k])
        if n[need] >= 25:
            continue
        user = await ctx.db.get(User, pet.user_id)
        if user is None:
            continue
        pet.data = {**data, "notified": today}
        await ctx.db.commit()
        emoji, words = NEED_WORDS[need]
        name = (user.profile or {}).get("cat_name") or "Your pet"
        await notify_self(
            ctx, user, f"{emoji} {name} {words}", "Pop in when you have a minute.", url="/#/pet", tag="pet"
        )
        sent += 1
    return sent
