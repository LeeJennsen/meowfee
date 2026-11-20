"""Numbers for the admin dashboard: who uses Meowfee and how, never what they wrote.

* activity_days: one row per person per day they used the app (and on what kind of device)
* auth_events: sign-ups and sign-ins, and how (password, Google…)
* usage_days: how often each person opened each part of the app on a day

From these: daily / weekly / monthly active people, stickiness, sign-ups, sign-ins by
method, devices, retention (day 1 / 7 / 30 and weekly cohorts), the most used parts of
the app, countries, and how much gets created.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from meowfee.core.errors import BadRequest
from meowfee.core.time import utcnow
from meowfee.db import ActivityDay, AuthEvent, Couple, Feedback, Item, Media, Message, UsageDay, User

from .context import Ctx

_seen: set[tuple[int, str]] = set()  # (user, day) already recorded by this process


def platform_of(ua: str) -> str:
    u = (ua or "").lower()
    if "android" in u:
        return "android"
    if "iphone" in u or "ipad" in u or "ios" in u:
        return "ios"
    if "windows" in u:
        return "windows"
    if "mac os" in u or "macintosh" in u:
        return "mac"
    if "linux" in u or "cros" in u:
        return "linux"
    return "web"


async def seen(ctx: Ctx, user_id: int, ua: str) -> None:
    """Mark today as an active day for this person (at most one write per person per day)."""
    day = utcnow().date().isoformat()
    key = (user_id, day)
    if key in _seen:
        return
    if len(_seen) > 200_000:
        _seen.clear()
    _seen.add(key)
    try:
        if not await ctx.db.get(ActivityDay, (user_id, day)):
            ctx.db.add(ActivityDay(user_id=user_id, day=day, platform=platform_of(ua)))
            await ctx.db.commit()
    except IntegrityError:  # another server instance wrote it first
        await ctx.db.rollback()


_AREA = re.compile(r"^[a-z0-9_-]{1,20}(/[a-z0-9_-]{1,18})?$")


async def record_usage(ctx: Ctx, user_id: int, areas: dict[str, int]) -> int:
    """Add up how often each part of the app was opened today (sent by the app in batches)."""
    if not isinstance(areas, dict) or len(areas) > 60:
        raise BadRequest("Too many areas")
    day = utcnow().date().isoformat()
    n = 0
    for area, count in areas.items():
        if (
            not isinstance(area, str)
            or not _AREA.match(area)
            or not isinstance(count, int)
            or not 0 < count <= 500
        ):
            continue
        row = await ctx.db.get(UsageDay, (day, area, user_id))
        if row:
            row.count = min(100_000, row.count + count)
        else:
            ctx.db.add(UsageDay(day=day, area=area, user_id=user_id, count=count))
        n += 1
    try:
        await ctx.db.commit()
    except IntegrityError:
        await ctx.db.rollback()
    return n


def _d(s: str) -> date:
    return date.fromisoformat(s)


async def dashboard(ctx: Ctx, span: int = 60) -> dict[str, Any]:
    span = max(14, min(180, span))
    today = utcnow().date()
    start = today - timedelta(days=span - 1)
    since = (today - timedelta(days=max(span, 120))).isoformat()
    db = ctx.db

    acts = (
        await db.execute(
            select(ActivityDay.user_id, ActivityDay.day, ActivityDay.platform).where(ActivityDay.day >= since)
        )
    ).all()
    users = (
        await db.execute(select(User.id, User.created_at, User.profile, User.disabled, User.couple_id))
    ).all()
    created = {u.id: u.created_at.date() if isinstance(u.created_at, datetime) else today for u in users}
    by_day: dict[str, set[int]] = defaultdict(set)
    days_of: dict[int, set[date]] = defaultdict(set)
    plat: dict[int, Counter[str]] = defaultdict(Counter)
    for uid, d, p in acts:
        by_day[d].add(uid)
        days_of[uid].add(_d(d))
        if _d(d) > today - timedelta(days=30):
            plat[uid][p] += 1

    def distinct(a: date, b: date) -> int:
        out: set[int] = set()
        for i in range((b - a).days + 1):
            out |= by_day.get((a + timedelta(days=i)).isoformat(), set())
        return len(out)

    series = []
    for i in range(span):
        d = start + timedelta(days=i)
        series.append(
            {
                "day": d.isoformat(),
                "active": len(by_day.get(d.isoformat(), ())),
                "signups": sum(1 for c in created.values() if c == d),
                "wau": distinct(d - timedelta(days=6), d),
            }
        )
    dau = len(by_day.get(today.isoformat(), ()))
    wau = distinct(today - timedelta(days=6), today)
    mau = distinct(today - timedelta(days=29), today)
    avg_dau = sum(len(by_day.get((today - timedelta(days=i)).isoformat(), ())) for i in range(30)) / 30

    # sign-ins and sign-ups by method
    evs = (
        await db.execute(
            select(AuthEvent.kind, AuthEvent.method, AuthEvent.at).where(
                AuthEvent.at >= datetime.combine(start, datetime.min.time()).replace(tzinfo=utcnow().tzinfo)
            )
        )
    ).all()
    signins = Counter(m for k, m, _ in evs if k == "signin")
    signups_by = Counter(m for k, m, _ in evs if k == "signup")
    signin_days: Counter[str] = Counter(at.date().isoformat() for k, _, at in evs if k == "signin")
    for row in series:
        row["signins"] = signin_days.get(row["day"], 0)

    # devices: each person counted once, on the device they used most in the last 30 days
    devices = Counter(c.most_common(1)[0][0] for c in plat.values() if c)

    # retention: of people who joined long enough ago, how many came back on day N
    def ret(n: int) -> dict[str, Any]:
        cohort = [
            u for u, c in created.items() if today - timedelta(days=120) <= c <= today - timedelta(days=n)
        ]
        back = sum(1 for u in cohort if created[u] + timedelta(days=n) in days_of.get(u, ()))
        return {"n": len(cohort), "back": back, "pct": round(100 * back / len(cohort), 1) if cohort else None}

    def came_back(within: int) -> dict[str, Any]:
        cohort = [
            u
            for u, c in created.items()
            if today - timedelta(days=120) <= c <= today - timedelta(days=within)
        ]
        back = sum(
            1
            for u in cohort
            if any(created[u] < d <= created[u] + timedelta(days=within) for d in days_of.get(u, ()))
        )
        return {"n": len(cohort), "back": back, "pct": round(100 * back / len(cohort), 1) if cohort else None}

    week0 = today - timedelta(days=today.weekday())  # this Monday
    cohorts = []
    for w in range(7, -1, -1):
        ws = week0 - timedelta(weeks=w)
        members = [u for u, c in created.items() if ws <= c < ws + timedelta(days=7)]
        weeks = []
        for k in range(0, w + 1):
            a = ws + timedelta(weeks=k)
            b = a + timedelta(days=6)
            n = sum(1 for u in members if any(a <= d <= b for d in days_of.get(u, ())))
            weeks.append(round(100 * n / len(members)) if members else None)
        cohorts.append({"week": ws.isoformat(), "size": len(members), "weeks": weeks})

    # most used parts of the app (last 30 days)
    use = (
        await db.execute(
            select(UsageDay.area, UsageDay.user_id, UsageDay.count).where(
                UsageDay.day >= (today - timedelta(days=29)).isoformat()
            )
        )
    ).all()
    opens: Counter[str] = Counter()
    people: dict[str, set[int]] = defaultdict(set)
    for area, uid, c in use:
        opens[area] += c
        people[area].add(uid)
    areas = [{"area": a, "opens": n, "people": len(people[a])} for a, n in opens.most_common(25)]
    places: Counter[str] = Counter()
    for a, n in opens.items():
        places[a.split("/")[0]] += n

    # weekday pattern (last 8 weeks): average active people per weekday
    wd: dict[int, list[int]] = defaultdict(list)
    for i in range(56):
        d = today - timedelta(days=i)
        wd[d.weekday()].append(len(by_day.get(d.isoformat(), ())))
    weekdays = [round(sum(v) / len(v), 1) if v else 0 for _, v in sorted(wd.items())]

    countries = Counter(((u.profile or {}).get("country") or "?").upper()[:2] for u in users)
    month_ago = utcnow() - timedelta(days=30)
    kinds = (
        await db.execute(
            select(Item.kind, func.count()).where(Item.created_at >= month_ago).group_by(Item.kind)
        )
    ).all()
    inactive = sum(1 for u in created if not days_of.get(u) or max(days_of[u]) < today - timedelta(days=30))
    return {
        "span": span,
        "totals": {
            "users": len(users),
            "new_7d": sum(1 for c in created.values() if c > today - timedelta(days=7)),
            "new_30d": sum(1 for c in created.values() if c > today - timedelta(days=30)),
            "dau": dau,
            "wau": wau,
            "mau": mau,
            "stickiness": round(100 * avg_dau / mau, 1) if mau else None,
            "couples": await db.scalar(select(func.count()).select_from(Couple)) or 0,
            "paired": sum(1 for u in users if u.couple_id),
            "suspended": sum(1 for u in users if u.disabled),
            "dormant_30d": inactive,
            "messages_30d": await db.scalar(
                select(func.count()).select_from(Message).where(Message.created_at >= month_ago)
            )
            or 0,
            "items_30d": sum(n for _, n in kinds),
            "media_mb": round(
                (await db.scalar(select(func.coalesce(func.sum(Media.size), 0))) or 0) / 1e6, 1
            ),
            "feedback_open": await db.scalar(
                select(func.count()).select_from(Feedback).where(Feedback.status == "open")
            )
            or 0,
        },
        "series": series,
        "signins": dict(signins.most_common()),
        "signups_by": dict(signups_by.most_common()),
        "devices": dict(devices.most_common()),
        "retention": {
            "d1": ret(1),
            "d7": ret(7),
            "d30": ret(30),
            "week": came_back(7),
            "month": came_back(30),
        },
        "cohorts": cohorts,
        "areas": areas,
        "places": dict(places.most_common(12)),
        "weekdays": weekdays,
        "countries": dict(countries.most_common(12)),
        "kinds": dict(sorted(kinds, key=lambda x: -x[1])[:14]),
    }
