"""Read-only views across everything a couple has: search, activity, insights, CSV.

These never change data, and every query respects the same visibility rule as
the items API: shared items are visible to both partners, private items only
to their author.
"""

from __future__ import annotations

import csv
import io
from collections import defaultdict
from datetime import date, timedelta
from typing import Any

from sqlalchemy import func, or_, select

from meowfee.core.errors import BadRequest
from meowfee.core.time import epoch, utcnow
from meowfee.db import Couple, Item, Message, User
from meowfee.schemas.items import KINDS

from .context import Ctx
from .people import partner_of, require_couple
from .serialize import item_out

# Kinds that hold nothing a person would search for or want in a feed.
QUIET_KINDS = frozenset({"score", "place", "water", "budget", "fincfg", "account", "salary"})
# How far back search and the feed look. A couple adds a few thousand items a
# year, so this keeps every query bounded without hiding anything recent.
WINDOW = 5000


def _visible(user: User):
    return (Item.couple_id == require_couple(user), or_(Item.private.is_(False), Item.user_id == user.id))


def _texts(value: Any) -> list[str]:
    """Every string inside an item document, for matching."""
    if isinstance(value, str):
        return [value]
    if isinstance(value, dict):
        return [t for v in value.values() for t in _texts(v)]
    if isinstance(value, list):
        return [t for v in value for t in _texts(v)]
    return []


def _snippet(text: str, q: str, width: int = 70) -> str:
    i = text.lower().find(q)
    start = max(0, i - width // 3)
    out = text[start : start + width]
    return ("…" if start else "") + out + ("…" if start + width < len(text) else "")


def _like_escape(q: str) -> str:
    return q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


# ── search ─────────────────────────────────────────────────────────────────
async def search(ctx: Ctx, user: User, q: str, limit: int = 40) -> dict[str, Any]:
    q = q.strip().lower()
    if len(q) < 2:
        raise BadRequest("Type at least 2 characters")
    if len(q) > 100:
        raise BadRequest("Search is too long")
    limit = max(1, min(limit, 100))

    # Item documents are JSON, stored differently per database, so match in
    # Python over a bounded window of the most recent items.
    rows = await ctx.db.scalars(
        select(Item)
        .where(*_visible(user), Item.kind.not_in(QUIET_KINDS))
        .order_by(Item.updated_at.desc())
        .limit(WINDOW)
    )
    items: list[dict[str, Any]] = []
    for item in rows:
        hit = next((t for t in _texts(item.data or {}) if q in t.lower()), None)
        if hit is None:
            continue
        out = item_out(item)
        out["match"] = _snippet(hit, q)
        items.append(out)
        if len(items) >= limit:
            break

    # the chat's own search: honours "delete for me", disappearing messages,
    # read-receipt settings and keeps each person's stars private
    from meowfee.core import textsearch

    from . import messages as msg_svc

    found = await msg_svc.page(ctx, user, 0, limit, q, kind="text") if list(textsearch.terms(q)) else []
    found = [m for m in found if q.lower() in (m.get("body") or "").lower()]  # the exact text, as typed
    return {"q": q, "items": items, "messages": found}


# ── activity ───────────────────────────────────────────────────────────────
async def activity(ctx: Ctx, user: User, limit: int = 40) -> list[dict[str, Any]]:
    """What the partner has added or changed recently, newest first."""
    partner = await partner_of(ctx, user)
    if not partner:
        return []
    rows = await ctx.db.scalars(
        select(Item)
        .where(
            Item.couple_id == require_couple(user),
            Item.user_id == partner.id,
            Item.private.is_(False),
            Item.kind.not_in(QUIET_KINDS),
        )
        .order_by(Item.updated_at.desc())
        .limit(max(1, min(limit, 100)))
    )
    out = []
    for item in rows:
        o = item_out(item)
        o["action"] = "added" if abs(o["updated_at"] - o["created_at"]) < 2 else "updated"
        out.append(o)
    return out


# ── insights ───────────────────────────────────────────────────────────────
def _day_of(item: Item) -> str:
    d = item.data or {}
    return d.get("day") or d.get("date") or item.created_at.date().isoformat()


def _streak(days: set[str], today: date) -> int:
    """Consecutive days ending today (or yesterday, if today isn't in yet)."""
    cur = today if today.isoformat() in days else today - timedelta(days=1)
    n = 0
    while cur.isoformat() in days:
        n += 1
        cur -= timedelta(days=1)
    return n


async def insights(ctx: Ctx, user: User, days: int = 30) -> dict[str, Any]:
    if days not in (7, 30, 90, 365):
        raise BadRequest("days must be 7, 30, 90 or 365")
    cid = require_couple(user)
    partner = await partner_of(ctx, user)
    people = [user.id] + ([partner.id] if partner else [])
    today = (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).date()  # local day
    first = today - timedelta(days=days - 1)
    since = utcnow() - timedelta(days=days + 1)  # created_at prefilter; exact day check below

    kinds = ("mood", "sleep", "exercise", "water", "food", "expense", "photo", "moment", "diary", "letter")
    rows = await ctx.db.scalars(
        select(Item).where(
            *_visible(user), Item.kind.in_(kinds), Item.created_at >= since - timedelta(days=60)
        )
    )
    per: dict[int, dict[str, Any]] = {
        uid: {
            "mood_scores": [], "mood_days": set(), "sleep": [], "exercise_min": 0.0, "workouts": 0,
            "water": [], "kcal_days": defaultdict(float), "spent": 0.0, "photos": 0, "entries": 0,
        }
        for uid in people
    }  # fmt: skip
    mood_by_day: dict[str, dict[int, int]] = defaultdict(dict)
    all_mood_days: dict[int, set[str]] = {uid: set() for uid in people}
    for item in rows:
        p = per.get(item.user_id)
        if p is None:
            continue
        d, data = _day_of(item), item.data or {}
        if item.kind == "mood":
            all_mood_days[item.user_id].add(d)
        if not (first.isoformat() <= d <= today.isoformat()):
            continue
        match item.kind:
            case "mood":
                p["mood_days"].add(d)
                if isinstance(data.get("score"), int):
                    p["mood_scores"].append(data["score"])
                    mood_by_day[d][item.user_id] = data["score"]
            case "sleep":
                p["sleep"].append(float(data.get("hours") or 0))
            case "exercise":
                p["exercise_min"] += float(data.get("minutes") or 0)
                p["workouts"] += 1
            case "water":
                # Litres a day (older entries only counted 250 ml glasses).
                ml = data.get("ml")
                p["water"].append(
                    round((float(ml) if ml is not None else int(data.get("glasses") or 0) * 250) / 1000, 2)
                )
            case "food":
                p["kcal_days"][d] += float(data.get("kcal") or 0)
            case "expense":
                if data.get("type", "expense") == "expense":
                    p["spent"] += float(data.get("amount") or 0)
            case "photo":
                p["photos"] += 1
            case "diary" | "letter":
                p["entries"] += 1

    msg_counts = dict(
        (
            await ctx.db.execute(
                select(Message.user_id, func.count())
                .where(Message.couple_id == cid, Message.created_at >= since, Message.kind != "unsent")
                .group_by(Message.user_id)
            )
        ).all()
    )
    nudge_counts = dict(
        (
            await ctx.db.execute(
                select(Message.user_id, func.count())
                .where(Message.couple_id == cid, Message.created_at >= since, Message.kind == "nudge")
                .group_by(Message.user_id)
            )
        ).all()
    )
    msg_days_rows = (
        await ctx.db.execute(
            select(Message.created_at).where(Message.couple_id == cid, Message.created_at >= since)
        )
    ).all()
    msgs_per_day: dict[str, int] = defaultdict(int)
    for (at,) in msg_days_rows:
        msgs_per_day[(at + timedelta(hours=ctx.settings.tz_offset_hours)).date().isoformat()] += 1

    def avg(xs: list[float]) -> float | None:
        return round(sum(xs) / len(xs), 2) if xs else None

    people_out = {}
    for uid, p in per.items():
        kcal_days = list(p["kcal_days"].values())
        people_out[str(uid)] = {
            "mood_avg": avg(p["mood_scores"]),
            "checkins": len(p["mood_days"]),
            "checkin_streak": _streak(all_mood_days[uid], today),
            "sleep_avg": avg(p["sleep"]),
            "exercise_min": round(p["exercise_min"]),
            "workouts": p["workouts"],
            "water_avg": avg(p["water"]),
            "kcal_avg": round(sum(kcal_days) / len(kcal_days)) if kcal_days else None,
            "spent": round(p["spent"], 2),
            "photos": p["photos"],
            "entries": p["entries"],
            "messages": int(msg_counts.get(uid, 0)),
            "nudges": int(nudge_counts.get(uid, 0)),
        }

    both = set.intersection(*all_mood_days.values()) if len(people) == 2 else set()
    series = []
    for i in range(days):
        d = (first + timedelta(days=i)).isoformat()
        series.append(
            {
                "day": d,
                "messages": msgs_per_day.get(d, 0),
                "moods": {str(k): v for k, v in mood_by_day.get(d, {}).items()},
            }
        )

    totals = await _totals(ctx, user)
    return {
        "days": days,
        "from": first.isoformat(),
        "to": today.isoformat(),
        "people": people_out,
        "together_streak": _streak(both, today),
        "series": series,
        "totals": totals,
    }


async def _totals(ctx: Ctx, user: User) -> dict[str, Any]:
    cid = require_couple(user)
    couple = await ctx.db.get(Couple, cid)
    counts = dict(
        (
            await ctx.db.execute(select(Item.kind, func.count()).where(*_visible(user)).group_by(Item.kind))
        ).all()
    )
    messages = await ctx.db.scalar(select(func.count()).select_from(Message).where(Message.couple_id == cid))
    first_msg = await ctx.db.scalar(select(func.min(Message.created_at)).where(Message.couple_id == cid))
    return {
        "messages": int(messages or 0),
        "photos": int(counts.get("photo", 0)),
        "moments": int(counts.get("moment", 0)),
        "events": int(counts.get("event", 0)),
        "letters": int(counts.get("letter", 0)),
        "diary": int(counts.get("diary", 0)),
        "since": epoch(couple.created_at) if couple else None,
        "first_message": epoch(first_msg) if first_msg else None,
    }


# ── CSV export ─────────────────────────────────────────────────────────────
async def csv_export(ctx: Ctx, user: User, kind: str) -> str:
    if kind not in KINDS:
        raise BadRequest("Unknown kind")
    rows = list(
        await ctx.db.scalars(select(Item).where(*_visible(user), Item.kind == kind).order_by(Item.created_at))
    )
    partner = await partner_of(ctx, user)
    names = {user.id: user.display_name, **({partner.id: partner.display_name} if partner else {})}
    fields: list[str] = []
    custom: list[str] = []  # keys inside the `fields` dict (custom fields)
    for item in rows:
        for k, v in (item.data or {}).items():
            if k == "fields" and isinstance(v, dict):
                custom += [c for c in v if c not in custom]
            elif k not in fields and (not isinstance(v, dict | list) or k == "tags"):
                fields.append(k)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["id", "by", "private", "created", *fields, *custom])
    for item in rows:
        data = item.data or {}
        extra = data.get("fields") if isinstance(data.get("fields"), dict) else {}
        cells = [", ".join(map(str, v)) if isinstance(v := data.get(f, ""), list) else v for f in fields]
        w.writerow([
            item.id, names.get(item.user_id, ""), "yes" if item.private else "no",
            item.created_at.isoformat(timespec="seconds"),
            *[_csv_safe(c) for c in cells], *[_csv_safe(extra.get(c, "")) for c in custom],
        ])  # fmt: skip
    return buf.getvalue()


def _csv_safe(v: Any) -> Any:
    # Spreadsheet apps run cells that start with these as formulas.
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + v
    return v
