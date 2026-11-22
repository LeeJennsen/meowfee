"""The Daily Log: everything you checked in on one day (mood, water, sleep, food, exercise,
weight, medicines, symptoms, period, habits and notes), read and saved in one go.

Items of the kinds below carry the day they're about in `items.day` (from their own
"day" field, or the local date they were made), indexed for one-day reads.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import and_, or_, select

from meowfee.core.errors import BadRequest
from meowfee.core.time import aware
from meowfee.db import Item, User
from meowfee.schemas.items import ALWAYS_PRIVATE

from .context import Ctx
from .people import require_couple
from .serialize import item_out

# Kinds that are about one day, and so belong in the Daily Log.
DAY_KINDS = frozenset(
    {
        "mood",
        "sleep",
        "water",
        "food",
        "exercise",
        "weight",
        "dose",
        "symptom",
        "cycle",
        "diary",
        "memo",
        "recording",
        "calm",
    }
)
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MAX_BATCH = 30


def valid_day(day: str) -> str:
    if not isinstance(day, str) or not _DATE.match(day):
        raise BadRequest("Use a date like 2026-11-22")
    try:
        datetime.strptime(day, "%Y-%m-%d")
    except ValueError:
        raise BadRequest("That date doesn't exist") from None
    return day


def day_of(
    kind: str, data: dict[str, Any] | None, created_at: datetime | None, tz_hours: float
) -> str | None:
    """The day an item is about: its own "day" when it has one, else the local day it was made."""
    if kind not in DAY_KINDS:
        return None
    d = (data or {}).get("day")
    if isinstance(d, str) and _DATE.match(d):
        return d
    if created_at is None:
        return None
    return (aware(created_at) + timedelta(hours=tz_hours)).date().isoformat()


def _habit_out(item: Item, user: User, day: str) -> dict[str, Any]:
    d = item.data or {}
    return {
        "id": item.id,
        "name": d.get("name", ""),
        "emoji": d.get("emoji", "🔥"),
        "paused": bool(d.get("paused")),
        "done": day in ((d.get("done") or {}).get(str(user.id)) or []),
    }


async def get_day(ctx: Ctx, user: User, day: str) -> dict[str, Any]:
    """Your check-ins for the day (and your partner's shared ones), plus your habits."""
    day = valid_day(day)
    cid = require_couple(user)
    seen = or_(Item.user_id == user.id, and_(Item.private.is_(False), Item.kind.not_in(ALWAYS_PRIVATE)))
    rows = await ctx.db.scalars(
        select(Item)
        .where(Item.couple_id == cid, Item.day == day, Item.kind.in_(DAY_KINDS), seen)
        .order_by(Item.created_at)
    )
    by_kind: dict[str, list[dict[str, Any]]] = {}
    for it in rows:
        by_kind.setdefault(it.kind, []).append(item_out(it))
    habits = await ctx.db.scalars(
        select(Item).where(
            Item.couple_id == cid, Item.kind == "habit", or_(Item.user_id == user.id, Item.private.is_(False))
        )
    )
    return {"day": day, "items": by_kind, "habits": [_habit_out(h, user, day) for h in habits]}


async def save_batch(ctx: Ctx, user: User, day: str, body: dict[str, Any]) -> dict[str, Any]:
    """Save several check-ins for one day at once.

    entries: [{"kind": "water", "data": {...}}, {"kind": "mood", "id": 5, "data": {...}},
              {"kind": "habit", "id": 9, "done": true}]
    Every entry is checked before anything is saved, so a bad one saves nothing.
    """
    from . import items

    day = valid_day(day)
    require_couple(user)
    entries = body.get("entries")
    if not isinstance(entries, list) or not entries:
        raise BadRequest("Nothing to save")
    if len(entries) > MAX_BATCH:
        raise BadRequest(f"At most {MAX_BATCH} entries at once")
    plan: list[tuple[str, dict[str, Any]]] = []
    for e in entries:
        if not isinstance(e, dict):
            raise BadRequest("Each entry needs a kind")
        kind = e.get("kind")
        if kind == "habit":
            if not isinstance(e.get("id"), int):
                raise BadRequest("Which habit?")
            plan.append(("habit", e))
            continue
        if kind not in DAY_KINDS:
            raise BadRequest(f"{kind!r} isn't a daily check-in")
        data = e.get("data")
        if not isinstance(data, dict):
            raise BadRequest(f"{kind}: nothing to save")
        data = {**data, "day": day}
        items._check(ctx, kind, data)  # fail before saving anything
        if e.get("id") is not None and not isinstance(e.get("id"), int):
            raise BadRequest("Bad id")
        plan.append((kind, {**e, "data": data}))
    saved: list[dict[str, Any]] = []
    for kind, e in plan:
        if kind == "habit":
            it = await items._visible(ctx, user, e["id"])
            if it.kind != "habit":
                raise BadRequest("That isn't a habit")
            done = dict((it.data or {}).get("done") or {})
            mine = [d for d in done.get(str(user.id)) or [] if d != day]
            if e.get("done", True):
                mine.append(day)
            done[str(user.id)] = sorted(mine)[-800:]
            saved.append(await items.update(ctx, user, it.id, {"done": done}))
        elif e.get("id") is not None:
            it = await items._visible(ctx, user, e["id"])
            if it.kind != kind:
                raise BadRequest("That entry is a different kind")
            saved.append(await items.update(ctx, user, it.id, e["data"]))
        else:
            saved.append(await items.create(ctx, user, kind, e["data"]))
    return {"day": day, "saved": saved}
