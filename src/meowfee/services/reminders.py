"""Calendar reminders: a notification before a plan starts, once per occurrence.

Checked every minute on the server, so they arrive with the app closed. A plan
"for both of us" reminds both of you; "just me" only its author. All-day plans
count from 9 am. Repeats (every N days/weeks/months/years, until a date) and
skipped occurrences follow the same rules as the calendar in the app.
"""

from __future__ import annotations

import calendar as cal
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import select, update

from meowfee.core.time import utcnow
from meowfee.db import Item, User

from .context import Ctx
from .push import notify_self


def _months(a: date, b: date) -> int:
    return (b.year - a.year) * 12 + b.month - a.month


def occurs_on(e: dict[str, Any], day: date) -> bool:
    """Does a plan start on `day`? (Mirrors occursOn() in the app.)"""
    try:
        start = date.fromisoformat(e["date"])
    except (KeyError, ValueError):
        return False
    k = day.isoformat()
    if k in (e.get("skip") or []) or day < start:
        return False
    if e.get("until") and k > e["until"]:
        return False
    rep, n = e.get("repeat") or "", max(1, int(e.get("every") or 1))
    if day == start:
        return True
    if rep == "daily":
        return (day - start).days % n == 0
    if rep == "weekly":
        return (day - start).days % (7 * n) == 0
    if rep == "monthly":
        last = cal.monthrange(day.year, day.month)[1]
        return _months(start, day) % n == 0 and day.day == min(start.day, last)
    if rep == "yearly":
        if (day.year - start.year) % n:
            return False
        if start.month == 2 and start.day == 29 and not cal.isleap(day.year):
            return day.month == 2 and day.day == 28
        return (day.month, day.day) == (start.month, start.day)
    return False


def _when(e: dict[str, Any], day: date) -> datetime:
    t = e.get("time") or "09:00"
    hh, mm = (int(x) for x in t.split(":")[:2])
    return datetime(day.year, day.month, day.day, hh, mm)


def habit_due_today(hb: dict[str, Any], day: date) -> bool:
    if hb.get("paused"):
        return False
    if hb.get("schedule") == "days":
        return day.weekday() in (hb.get("days") or [])
    return True  # daily, or "N times a week" (any day can count)


async def check_habits(ctx: Ctx, now: datetime) -> int:
    """At a habit's reminder time, nudge whoever hasn't done it yet today."""
    sent = 0
    for row in list(await ctx.db.scalars(select(Item).where(Item.kind == "habit"))):
        hb = dict(row.data or {})
        t = hb.get("remind")
        if not t or not habit_due_today(hb, now.date()):
            continue
        hh, mm = (int(x) for x in t.split(":"))
        if now < datetime(now.year, now.month, now.day, hh, mm) or now > datetime(
            now.year, now.month, now.day, hh, mm
        ) + timedelta(hours=3):
            continue
        today = now.date().isoformat()
        people = (
            [row.user_id]
            if not hb.get("together", True) or row.private
            else list(await ctx.db.scalars(select(User.id).where(User.couple_id == row.couple_id)))
        )
        if hb.get("schedule") == "weekly":  # already met this week's target: no nudge
            monday = (now.date() - timedelta(days=now.date().weekday())).isoformat()
            people = [
                u
                for u in people
                if sum(1 for d in (hb.get("done") or {}).get(str(u), []) if monday <= d <= today)
                < int(hb.get("times") or 3)
            ]
        todo = [
            u
            for u in people
            if today not in (hb.get("done") or {}).get(str(u), [])
            and (hb.get("reminded") or {}).get(str(u)) != today
        ]
        if not todo:
            continue
        new = {**hb, "reminded": {**(hb.get("reminded") or {}), **{str(u): today for u in todo}}}
        done = await ctx.db.execute(
            update(Item)
            .where(Item.id == row.id, Item.updated_at == row.updated_at)
            .values(data=new, updated_at=utcnow())
        )
        if done.rowcount != 1:
            await ctx.db.rollback()
            continue
        await ctx.db.commit()
        for uid in todo:
            user = await ctx.db.get(User, uid)
            if user is not None:
                await notify_self(
                    ctx,
                    user,
                    f"{hb.get('emoji') or '🔥'} {hb.get('name')}",
                    "Time for today's one. Keep the streak going!",
                    url="/#/wellbeing/habits",
                    tag=f"habit-{row.id}",
                )
                sent += 1
    return sent


async def check(ctx: Ctx, now_local: datetime | None = None) -> int:
    now = now_local or (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).replace(tzinfo=None)
    sent = await check_habits(ctx, now)
    rows = list(await ctx.db.scalars(select(Item).where(Item.kind == "event")))
    for row in rows:
        e = dict(row.data or {})
        if e.get("remind") is None:
            continue
        for day in (now.date(), now.date() + timedelta(days=1)):
            if not occurs_on(e, day) or day.isoformat() in (e.get("reminded") or []):
                continue
            start = _when(e, day)
            fire = start - timedelta(minutes=int(e["remind"]))
            if not (fire <= now < start + timedelta(minutes=10)):
                continue
            new = {**e, "reminded": ([*(e.get("reminded") or []), day.isoformat()])[-60:]}
            done = await ctx.db.execute(
                update(Item)
                .where(Item.id == row.id, Item.updated_at == row.updated_at)
                .values(data=new, updated_at=utcnow())
            )
            if done.rowcount != 1:
                await ctx.db.rollback()
                break
            await ctx.db.commit()
            e = new
            who = (
                [row.user_id]
                if e.get("who") == "me" or row.private
                else list(await ctx.db.scalars(select(User.id).where(User.couple_id == row.couple_id)))
            )
            mins = int((start - now).total_seconds() // 60)
            soon = (
                "now"
                if mins <= 0
                else f"in {mins} min"
                if mins < 60
                else f"in {mins // 60}h{mins % 60:02d}"
                if mins < 24 * 60
                else "tomorrow"
            )
            body = (
                f"{e.get('emoji') or '📅'} {e.get('title')} {soon}"
                + (f" at {e['time']}" if e.get("time") else "")
                + (f" · {e['location']}" if e.get("location") else "")
            )
            for uid in who:
                user = await ctx.db.get(User, uid)
                if user is not None:
                    await notify_self(
                        ctx,
                        user,
                        "📅 Reminder",
                        body,
                        url="/#/plans/calendar",
                        tag=f"event-{row.id}-{day.isoformat()}",
                    )
                    sent += 1
    return sent


async def check_alarms(ctx: Ctx, now: datetime | None = None) -> int:
    """Ring alarms (and snoozes) that are due: a push that stays until stopped.
    Also sends the gentle heads-up `pre` minutes before, honours a skipped day,
    one-off dates, and resets the snooze count each new ring."""
    from .push import notify_alarm, notify_alarm_soon

    now = now or (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).replace(tzinfo=None)
    epoch = utcnow().timestamp()
    today = now.date().isoformat()
    rung = 0
    for row in list(await ctx.db.scalars(select(Item).where(Item.kind == "alarm"))):
        a = dict(row.data or {})
        new, kind = None, ""
        days = a.get("days") or []
        due_today = (
            a.get("on", True)
            and a.get("skip") != today
            and (not a.get("date") or a["date"] == today)
            and (not days or now.weekday() in days)
            and a.get("time")
        )
        at = None
        if due_today:
            hh, mm = (int(x) for x in a["time"].split(":"))
            at = datetime(now.year, now.month, now.day, hh, mm)
        if a.get("snooze") and epoch >= a["snooze"]:
            new, kind = {**a, "snooze": None}, "ring"
        elif due_today and a.get("fired") != today and at <= now <= at + timedelta(minutes=2):
            one_off = not days
            new = {**a, "fired": today, "snoozes": 0, **({"on": False, "date": None} if one_off else {})}
            kind = "ring"
        elif (
            due_today
            and (a.get("pre") or 0) > 0
            and a.get("pre_sent") != today
            and at - timedelta(minutes=a["pre"]) <= now < at
        ):
            new, kind = {**a, "pre_sent": today}, "pre"
        if new is None:
            continue
        done = await ctx.db.execute(
            update(Item)
            .where(Item.id == row.id, Item.updated_at == row.updated_at)
            .values(data=new, updated_at=utcnow())
        )
        if done.rowcount != 1:
            await ctx.db.rollback()
            continue
        await ctx.db.commit()
        user = await ctx.db.get(User, row.user_id)
        if user is None:
            continue
        if kind == "pre":
            await notify_alarm_soon(
                ctx, user, row.id, a.get("label") or "Alarm", a.get("time") or "", a["pre"]
            )
        else:
            await notify_alarm(
                ctx, user, row.id, a.get("label") or "Alarm", a.get("time") or "", a.get("note") or ""
            )
            rung += 1
    return rung


async def check_medicines(ctx: Ctx, now: datetime | None = None) -> int:
    """Medicine times that are due (and snoozes): one push per slot, Taken / Snooze."""
    from .push import notify_medicine

    now = now or (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).replace(tzinfo=None)
    epoch = utcnow().timestamp()
    today = now.date().isoformat()
    sent = 0
    for row in list(await ctx.db.scalars(select(Item).where(Item.kind == "medicine"))):
        m = dict(row.data or {})
        new, slot = None, ""
        if m.get("snooze") and epoch >= m["snooze"]:
            slot = m.get("snooze_slot") or ""
            new = {**m, "snooze": None}
        elif m.get("on", True) and not m.get("prn") and m.get("times"):
            if (m.get("start") and today < m["start"]) or (m.get("end") and today > m["end"]):
                continue
            days = m.get("days") or []
            if days and now.weekday() not in days:
                continue
            for t in m["times"]:
                hh, mm = (int(x) for x in t.split(":"))
                at = datetime(now.year, now.month, now.day, hh, mm)
                key = f"{today}T{t}"
                if at <= now <= at + timedelta(minutes=2) and m.get("fired", "") < key:
                    new, slot = {**m, "fired": key}, t
                    break
        if new is None:
            continue
        done = await ctx.db.execute(
            update(Item)
            .where(Item.id == row.id, Item.updated_at == row.updated_at)
            .values(data=new, updated_at=utcnow())
        )
        if done.rowcount != 1:
            await ctx.db.rollback()
            continue
        await ctx.db.commit()
        user = await ctx.db.get(User, row.user_id)
        if user is not None:
            await notify_medicine(ctx, user, row.id, m, slot)
            sent += 1
    return sent


async def check_cycles(ctx: Ctx, now: datetime | None = None) -> int:
    """Period tracker reminders, once a day each: period due in 2 days, fertile window
    starts today, and (in the evening) a nudge to log the day. Off unless switched on."""
    from . import cycle
    from .push import notify_simple

    now = now or (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).replace(tzinfo=None)
    today = now.date()
    if now.hour not in (9, 20) or now.minute > 2:
        return 0
    sent = 0
    users = list(
        await ctx.db.scalars(
            select(User).where(User.id.in_(select(Item.user_id).where(Item.kind == "cycle").distinct()))
        )
    )
    for user in users:
        prof = dict(user.profile or {})
        if prof.get("cycle_track") is False:  # tracking switched off: no reminders
            continue
        done = prof.get("cycle_notified") or {}
        if done.get("date") != today.isoformat():
            done = {"date": today.isoformat(), "kinds": []}
        todo: list[tuple[str, str, str]] = []
        if now.hour == 9:
            rows = await ctx.db.scalars(select(Item).where(Item.user_id == user.id, Item.kind == "cycle"))
            days = [r.data or {} for r in rows]
            pred = cycle.predict(days, prof, today)
            sent += await _cycle_partner_nudge(ctx, user, days, prof, today)
            if pred and prof.get("cycle_remind_period", True) and (pred["next"] - today).days == 2:
                todo.append(
                    (
                        "period",
                        "🌸 Period coming soon",
                        "It may start in about 2 days. Maybe pack some pads or a cup.",
                    )
                )
            if pred and prof.get("cycle_remind_fertile") and pred["fertile_from"] == today:
                todo.append(
                    (
                        "fertile",
                        "🌱 Fertile window starts today",
                        "Your fertile days are estimated to begin today.",
                    )
                )
        if now.hour == 20 and prof.get("cycle_remind_log"):
            todo.append(("log", "📝 How was today?", "Log your flow and symptoms in the period tracker."))
        for kind, title, body in todo:
            if kind in done["kinds"]:
                continue
            await notify_simple(ctx, user, title, body, "/#/wellbeing/period", tag=f"cycle-{kind}")
            done["kinds"].append(kind)
            sent += 1
        if todo:
            user.profile = {**prof, "cycle_notified": done}
            await ctx.db.commit()
    return sent


async def _cycle_partner_nudge(ctx: Ctx, user: User, days: list, prof: dict, today) -> int:
    """'Their period may start in about 2 days', to a partner who asked for it,
    only when the tracker shares their cycle."""
    from . import cycle
    from .people import partner_of
    from .push import notify_simple

    summary = cycle.shared_summary(days, prof, today)
    if not summary or summary["days_until"] != 2:
        return 0
    partner = await partner_of(ctx, user)
    pp = dict(partner.profile or {}) if partner else {}
    if not partner or not pp.get("cycle_partner_remind"):
        return 0
    done = pp.get("cycle_notified") or {}
    if done.get("date") != today.isoformat():
        done = {"date": today.isoformat(), "kinds": []}
    if "partner-period" in done["kinds"]:
        return 0
    name = user.display_name
    await notify_simple(
        ctx, partner, f"🌸 {name}'s period may start soon",
        f"Likely in about 2 days. A good moment to check in with {name}.",
        "/#/wellbeing/period", tag="cycle-partner",
    )  # fmt: skip
    done["kinds"].append("partner-period")
    partner.profile = {**pp, "cycle_notified": done}
    await ctx.db.commit()
    return 1
