"""Money features that need the server: posting recurring bills exactly once."""

from __future__ import annotations

import calendar
from datetime import date, timedelta
from typing import Any

from sqlalchemy import select, update

from voi.core.time import utcnow
from voi.db import Item, User

from .context import Ctx
from .people import notify_couple, require_couple
from .serialize import item_out

MAX_CATCH_UP = 24  # never post more than this many missed periods in one go


def _add_months(d: date, n: int, day: int) -> date:
    m = d.month - 1 + n
    y, m = d.year + m // 12, m % 12 + 1
    return date(y, m, min(day, calendar.monthrange(y, m)[1]))


def next_due(d: date, every: str, anchor_day: int) -> date:
    if every == "weekly":
        return d + timedelta(days=7)
    months = {"monthly": 1, "quarterly": 3, "yearly": 12}[every]
    return _add_months(d, months, anchor_day)


async def run_recurring(ctx: Ctx, user: User, today: date | None = None) -> dict[str, Any]:
    """Post every due, automatic recurring item in this couple, once.

    Both partners' apps may call this at the same moment. Each recurring item
    is claimed with a compare-and-set on its `updated_at`; only the caller
    whose update lands posts the transactions, so nothing is posted twice.
    """
    cid = require_couple(user)
    today = today or utcnow().date()
    rows = await ctx.db.scalars(select(Item).where(Item.couple_id == cid, Item.kind == "recurring"))
    # Plain snapshots: a rollback below expires ORM objects, and an expired
    # attribute can't be lazy-loaded in async code.
    snaps = [(r.id, dict(r.data or {}), r.updated_at, r.user_id, r.private) for r in rows]
    posted: list[Item] = []
    changed: list[int] = []
    for rec_id, d, stamp, author, private in snaps:
        if not d.get("active", True) or not d.get("auto", True) or not d.get("next"):
            continue
        due = date.fromisoformat(d["next"])
        until = date.fromisoformat(d["until"]) if d.get("until") else None
        anchor = int(d.get("anchor_day") or due.day)
        dates: list[date] = []
        while due <= today and len(dates) < MAX_CATCH_UP and (until is None or due <= until):
            dates.append(due)
            due = next_due(due, d.get("every", "monthly"), anchor)
        if not dates:
            continue
        new_data = {**d, "next": due.isoformat(), "anchor_day": anchor, "last_posted": dates[-1].isoformat()}
        if until is not None and due > until:
            new_data["active"] = False
        claimed = await ctx.db.execute(
            update(Item)
            .where(Item.id == rec_id, Item.updated_at == stamp)
            .values(data=new_data, updated_at=utcnow())
        )
        if claimed.rowcount != 1:
            await ctx.db.rollback()
            continue
        for day in dates:
            tx = {
                "type": d.get("type", "expense"), "amount": d["amount"], "title": d.get("title"),
                "cat": d.get("cat"), "split": d.get("split") or "mine", "date": day.isoformat(),
                "account": d.get("account"), "to_account": d.get("to_account"), "recurring": rec_id,
            }  # fmt: skip
            item = Item(
                couple_id=cid, user_id=author, kind="expense", private=private,
                data={k: v for k, v in tx.items() if v is not None}, created_at=utcnow(), updated_at=utcnow(),
            )  # fmt: skip
            ctx.db.add(item)
            posted.append(item)
        await ctx.db.commit()
        changed.append(rec_id)
    out = [item_out(i) for i in posted]
    if changed:
        for rec in await ctx.db.scalars(select(Item).where(Item.id.in_(changed))):
            msg = {
                "t": "items",
                "kind": "recurring",
                "by": user.id,
                "action": "update",
                "item": item_out(rec),
            }
            await (ctx.hub.send([rec.user_id], msg) if rec.private else notify_couple(ctx, cid, msg))
    for i in out:
        if not i["private"]:
            await notify_couple(
                ctx, cid, {"t": "items", "kind": "expense", "by": user.id, "action": "create", "item": i}
            )
    return {"posted": out}
