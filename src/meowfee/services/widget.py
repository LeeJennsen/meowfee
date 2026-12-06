"""One compact snapshot for the Android home-screen widgets, and their one-tap actions."""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import select

from meowfee.core.errors import BadRequest, Conflict
from meowfee.core.time import utcnow
from meowfee.db import Couple, Item, LiveState, User
from meowfee.schemas.api import MessageIn

from . import items, live, messages, pets, weather
from .context import Ctx
from .people import partner_of
from .reminders import habit_due_today

CUP_ML = 250


def _local(ctx: Ctx) -> datetime:
    return (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).replace(tzinfo=None)


async def _mine(ctx: Ctx, user: User, *kinds: str) -> list[Item]:
    if not user.couple_id:
        return []
    return list(
        await ctx.db.scalars(
            select(Item).where(
                Item.couple_id == user.couple_id, Item.kind.in_(kinds), Item.user_id == user.id
            )
        )
    )


def _water_ml(d: dict[str, Any]) -> float:
    return float(d["ml"]) if d.get("ml") is not None else float(d.get("glasses") or 0) * CUP_ML


def _avatar(u: User) -> str | None:
    """The profile picture (/media/<id>.<ext>), if there is one."""
    v = (u.profile or {}).get("avatar")
    return v if isinstance(v, str) and re.fullmatch(r"/media/[a-f0-9]{32}\.(jpg|png|webp|gif)", v) else None


async def _partner(ctx: Ctx, user: User) -> dict[str, Any] | None:
    p = await partner_of(ctx, user)
    if not p:
        return None
    seen = await live.visible(ctx, p)
    loc, bat = seen.get("location") or {}, seen.get("battery") or {}
    mine = await ctx.db.get(LiveState, user.id)
    here = ((mine.data if mine else None) or {}).get("location") or {}
    couple = await ctx.db.get(Couple, user.couple_id) if user.couple_id else None
    out = {
        "name": p.display_name, "online": seen.get("online"), "last_seen": seen.get("last_seen"),
        "battery": bat.get("level"), "charging": bat.get("charging"),
        "speed_kmh": round((loc.get("speed") or 0) * 3.6) if loc else None,
        "place": seen.get("place") if loc else None, "weather_temp": None, "weather_icon": None,
        "avatar": _avatar(p), "emoji": (p.profile or {}).get("emoji") or None, "my_avatar": _avatar(user),
        "distance_m": round(live.distance_m(here["lat"], here["lng"], loc["lat"], loc["lng"]))
        if loc.get("lat") is not None and here.get("lat") is not None else None,
        "days": (_local(ctx).date() - couple.anniversary).days + 1 if couple and couple.anniversary else None,
    }  # fmt: skip
    if loc:
        try:
            now = (await weather.forecast(loc["lat"], loc["lng"])).get("now") or {}
            out["weather_temp"], out["weather_icon"] = round(now.get("temp") or 0), now.get("emoji")
        except Exception:  # weather is optional
            out["weather_temp"] = None
    return out


async def _today(ctx: Ctx, user: User, day: str, today: date) -> dict[str, Any]:
    rows = await _mine(ctx, user, "mood", "water", "habit")
    mood = next((r.data.get("emoji") for r in rows if r.kind == "mood" and r.data.get("day") == day), None)
    ml = sum(_water_ml(r.data) for r in rows if r.kind == "water" and r.data.get("day") == day)
    habits = [r for r in rows if r.kind == "habit" and habit_due_today(r.data, today)]
    left = [h for h in habits if day not in ((h.data.get("done") or {}).get(str(user.id)) or [])]
    nxt = left[0].data if left else None
    return {
        "mood": mood, "water_cups": round(ml / CUP_ML, 1), "water_goal": round(pets._water_goal(user) / CUP_ML),
        "habits_done": len(habits) - len(left), "habits_total": len(habits),
        "next_habit": (f"{nxt.get('emoji') or ''} {nxt.get('name') or ''}".strip() or None) if nxt else None,
    }  # fmt: skip


def _next_alarm(alarms: list[Item], now: datetime) -> dict[str, Any] | None:
    best = None
    for a in (r.data for r in alarms):
        if not a.get("on", True) or not a.get("time"):
            continue
        hh, mm = (int(x) for x in a["time"].split(":"))
        for i in range(8):
            d = now.date() + timedelta(days=i)
            at = datetime(d.year, d.month, d.day, hh, mm)
            if at < now or a.get("skip") == d.isoformat():
                continue
            if (a.get("date") and a["date"] != d.isoformat()) or (
                a.get("days") and d.weekday() not in a["days"]
            ):
                continue
            if best is None or at < best[0]:
                best = (at, a.get("label") or "")
            break
    return {"at": best[0].isoformat(timespec="minutes"), "label": best[1]} if best else None


def _next_med(meds: list[Item], doses: list[Item], now: datetime) -> dict[str, Any] | None:
    day = now.date().isoformat()
    taken = {(r.data.get("medicine"), r.data.get("slot")) for r in doses if r.data.get("day") == day}
    best = None
    for r in meds:
        m = r.data
        if (
            not m.get("on", True)
            or m.get("prn")
            or (m.get("start") and day < m["start"])
            or (m.get("end") and day > m["end"])
        ):
            continue
        if m.get("days") and now.weekday() not in m["days"]:
            continue
        for t in m.get("times") or []:
            if (r.id, t) not in taken and (best is None or t < best["time"]):
                best = {
                    "id": r.id,
                    "name": m.get("name", ""),
                    "time": t,
                    "slot": t,
                    "due": t <= now.strftime("%H:%M"),
                }
    return best


def _top_countdown(rows: list[Item], today: date) -> dict[str, Any] | None:
    best = None
    for c in (r.data for r in rows):
        try:
            d = date.fromisoformat(c["date"])
        except (KeyError, ValueError):
            continue
        if c.get("yearly"):
            try:
                d = d.replace(year=today.year if d.replace(year=today.year) >= today else today.year + 1)
            except ValueError:  # 29 Feb
                d = date(today.year + (d.replace(year=today.year, day=28) < today), 3, 1)
        if d < today:
            continue
        key = (not c.get("pinned"), d)
        if best is None or key < best[0]:
            best = (
                key,
                {"title": c.get("title", ""), "emoji": c.get("emoji", "⏳"), "days": (d - today).days},
            )
    return best[1] if best else None


async def _finance(ctx: Ctx, user: User, day: str) -> dict[str, Any]:
    rows = list(
        await ctx.db.scalars(
            select(Item).where(Item.couple_id == user.couple_id, Item.kind.in_(["expense", "budget", "fincfg"]))
        )
    ) if user.couple_id else []  # fmt: skip
    cfg = next((r.data for r in rows if r.kind == "fincfg"), {})
    spent = [
        (r.data.get("date") or day, float(r.data.get("amount") or 0)) for r in rows
        if r.kind == "expense" and r.user_id == user.id and r.data.get("type", "expense") == "expense"
        and not r.data.get("currency")
    ]  # fmt: skip
    budget = sum(float(r.data.get("amount") or 0) for r in rows if r.kind == "budget")
    sen = lambda v: round(v * 100)  # noqa: E731  (money adds up in whole sen)
    today_sen = sum(sen(a) for d, a in spent if d == day)
    month_sen = sum(sen(a) for d, a in spent if d[:7] == day[:7])
    budget_sen = sen(budget)
    return {
        "currency": cfg.get("base_currency") or "USD",
        "today_spend": today_sen / 100,
        "month_spend": month_sen / 100,
        "month_budget": budget_sen / 100,
        "month_left": (budget_sen - month_sen) / 100 if budget_sen else None,
        "safe_today": safe_to_spend_today(
            budget_sen, month_sen - today_sen, today_sen, date.fromisoformat(day)
        )
        / 100
        if budget_sen
        else None,
    }


def safe_to_spend_today(budget_sen: int, before_today_sen: int, today_sen: int, today: date) -> int:
    """What can still go out today (in sen) and keep the month on budget: what was left this
    morning shared across the days left (today too), less what went out today. Never below 0."""
    nxt = (today.replace(day=28) + timedelta(days=4)).replace(day=1)
    days_left = (nxt - today).days
    per_day = (budget_sen - before_today_sen) // max(1, days_left)
    return max(0, per_day - today_sen)


async def _pet(ctx: Ctx, user: User) -> dict[str, Any]:
    pet = await pets.get_pet(ctx, user)
    n = pets.needs_now(pet)
    return {
        "name": pets._looks(user)["name"] or "Pet",
        "mood": pets.mood_of(n),
        "hunger": round(n["hunger"]),
        "happiness": round((n["fun"] + n["love"]) / 2),
        "energy": round(n["energy"]),
    }


async def summary(ctx: Ctx, user: User) -> dict[str, Any]:
    now = _local(ctx)
    day = now.date().isoformat()
    sched = await _mine(ctx, user, "alarm", "medicine", "dose", "countdown")
    by = lambda k: [r for r in sched if r.kind == k]  # noqa: E731
    cds = (
        list(
            await ctx.db.scalars(
                select(Item).where(Item.couple_id == user.couple_id, Item.kind == "countdown")
            )
        )
        if user.couple_id
        else []
    )
    return {
        "partner": await _partner(ctx, user),
        "today": await _today(ctx, user, day, now.date()),
        "schedule": {
            "next_alarm": _next_alarm(by("alarm"), now),
            "next_med": _next_med(by("medicine"), by("dose"), now),
            "top_countdown": _top_countdown(cds, now.date()),
        },
        "finance": await _finance(ctx, user, day),
        "pet": await _pet(ctx, user),
    }  # fmt: skip


async def add_water(ctx: Ctx, user: User) -> dict[str, Any]:
    day = _local(ctx).date().isoformat()
    row = next((r for r in await _mine(ctx, user, "water") if r.data.get("day") == day), None)
    drink = {"t": int(utcnow().timestamp()), "ml": CUP_ML, "kind": "water"}
    if row is None:
        await items.create(ctx, user, "water", {"day": day, "glasses": 1, "ml": CUP_ML, "drinks": [drink]})
    else:
        d = row.data
        ml = _water_ml(d) + CUP_ML
        await items.update(
            ctx, user, row.id,
            {**d, "ml": ml, "glasses": min(100, round(ml / CUP_ML)), "drinks": [*(d.get("drinks") or []), drink][-80:]},
        )  # fmt: skip
    return await _today(ctx, user, day, _local(ctx).date())


async def care_pet(ctx: Ctx, user: User) -> dict[str, Any]:
    """Feed when hungry (kibble), otherwise a pet; falls back to a pet when there's no food."""
    if not user.couple_id:
        raise BadRequest("Link with your partner first")
    if pets.needs_now(await pets.get_pet(ctx, user))["hunger"] < 70:
        try:
            await pets.act(ctx, user, "feed", "kibble")
            return await _pet(ctx, user)
        except (Conflict, BadRequest):
            pass
    await pets.act(ctx, user, "pet")
    return await _pet(ctx, user)


async def ping(ctx: Ctx, user: User) -> dict[str, Any]:
    """A heart for your partner: a chat nudge, pushed like any message."""
    if not await partner_of(ctx, user):
        raise BadRequest("Link with your partner first")
    await messages.send(ctx, user, MessageIn(kind="nudge", body="💗 Thinking of you"))
    return {"ok": True}


async def pet_act(ctx: Ctx, user: User, action: str) -> dict[str, Any]:
    if not user.couple_id:
        raise BadRequest("Link with your partner first")
    await pets.act(ctx, user, action, "kibble" if action == "feed" else None)
    return await _pet(ctx, user)
