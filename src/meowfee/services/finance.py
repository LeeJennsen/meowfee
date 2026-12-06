"""Money features that need the server: posting recurring bills exactly once."""

from __future__ import annotations

import calendar
from datetime import date, timedelta
from typing import Any

from sqlalchemy import select, update

from meowfee.core.errors import BadRequest, Conflict, Forbidden, NotFound
from meowfee.core.time import utcnow
from meowfee.db import Item, User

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


Snap = tuple[int, dict[str, Any], Any, int, bool]  # id, data, updated_at, author, private


def _tx(d: dict[str, Any], rec_id: int, day: date, **over: Any) -> dict[str, Any]:
    """The transaction a recurring item posts on `day`."""
    tx = {
        "type": d.get("type", "expense"), "amount": d.get("amount", 0), "title": d.get("title"),
        "cat": d.get("cat"), "split": d.get("split") or "mine", "date": day.isoformat(),
        "account": d.get("account"), "to_account": d.get("to_account"), "recurring": rec_id,
        # Keep the money in its own currency, who earned income, and the goal a transfer saves towards.
        "currency": d.get("currency"), "fee_type": d.get("fee_type"),
        "earner": d.get("earner") if d.get("type") == "income" else None,
        "goal": d.get("goal") if d.get("type") == "transfer" else None,
        **over,
    }  # fmt: skip
    return {k: v for k, v in tx.items() if v is not None}


def _set_asides(snaps: list[Snap], income: Snap, days: list[date]) -> list[tuple[Snap, dict[str, Any]]]:
    """Transfers that run on an income's payday ("when my salary comes in"),
    for each of `days`: a fixed amount, or a percentage of what was paid."""
    inc_id, inc, *_ = income
    out = []
    for snap in snaps:
        t_id, t, _, _, _ = snap
        if t.get("type") != "transfer" or t.get("after") != inc_id or not t.get("active", True):
            continue
        for day in days:
            if t.get("until") and day > date.fromisoformat(t["until"]):
                continue
            if t.get("since") and day < date.fromisoformat(t["since"]):
                continue
            if t.get("percent"):
                amount = round(float(inc.get("amount") or 0) * float(t["percent"]) / 100, 2)
                over = {"amount": amount, "currency": inc.get("currency")}
            else:
                over = {"amount": t.get("amount", 0)}
            if over["amount"] > 0:
                out.append((snap, _tx(t, t_id, day, **over)))
    return out


async def run_recurring(ctx: Ctx, user: User, today: date | None = None) -> dict[str, Any]:
    """Post every due, automatic recurring item in this couple, once.

    Both partners' apps may call this at the same moment. Each recurring item
    is claimed with a compare-and-set on its `updated_at`; only the caller
    whose update lands posts the transactions, so nothing is posted twice.
    Transfers tied to an income's payday post together with that income, in
    the same claim, so they can't run twice or without it.
    """
    cid = require_couple(user)
    today = today or (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).date()
    rows = await ctx.db.scalars(select(Item).where(Item.couple_id == cid, Item.kind == "recurring"))
    # Plain snapshots: a rollback below expires ORM objects, and an expired
    # attribute can't be lazy-loaded in async code.
    snaps: list[Snap] = [(r.id, dict(r.data or {}), r.updated_at, r.user_id, r.private) for r in rows]
    posted: list[Item] = []
    changed: list[int] = []
    for snap in snaps:
        rec_id, d, stamp, author, private = snap
        if d.get("after"):  # runs on its income's payday, below
            continue
        if not d.get("active", True) or not d.get("auto", True) or not d.get("next"):
            continue
        # "Not yet": delayed until a date (the salary is late). Wait until then.
        hold = date.fromisoformat(d["hold_until"]) if d.get("hold_until") else None
        if hold is not None and today < hold:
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
        new_data = {
            **d,
            "next": due.isoformat(),
            "anchor_day": anchor,
            "last_posted": dates[-1].isoformat(),
            "hold_until": None,
        }
        # A delayed payment is recorded on the day it was delayed to.
        if hold is not None and hold > dates[0]:
            dates[0] = hold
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
        posts = [((rec_id, d, stamp, author, private), _tx(d, rec_id, day)) for day in dates]
        if d.get("type") == "income":
            posts += _set_asides(snaps, snap, dates)
        for (_, _, _, by, priv), tx in posts:
            item = Item(
                couple_id=cid,
                user_id=by,
                kind="expense",
                private=priv,
                data=tx,
                created_at=utcnow(),
                updated_at=utcnow(),
            )
            ctx.db.add(item)
            posted.append(item)
        await ctx.db.commit()
        changed.append(rec_id)
    return await _announce(ctx, user, cid, posted, changed)


async def receive_now(
    ctx: Ctx,
    user: User,
    rec_id: int,
    *,
    on: date | None = None,
    amount: float | None = None,
    account: int | None = None,
    today: date | None = None,
) -> dict[str, Any]:
    """Record this period's income as received (or a bill as paid), now.

    `on` is the day it actually arrived: before its payday if it came early,
    after if it was late. The schedule stays anchored to the payday, so the
    next one is the following period's payday either way. `amount` is what
    actually arrived (pay varies with overtime or unpaid leave) and payday
    transfers given as a percentage use it. Clears any "not yet" delay.
    """
    cid = require_couple(user)
    today = today or (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).date()
    rows = await ctx.db.scalars(select(Item).where(Item.couple_id == cid, Item.kind == "recurring"))
    snaps: list[Snap] = [(r.id, dict(r.data or {}), r.updated_at, r.user_id, r.private) for r in rows]
    snap = next((x for x in snaps if x[0] == rec_id and (not x[4] or x[3] == user.id)), None)
    if snap is None or not snap[1].get("next") or snap[1].get("after") or not snap[1].get("active", True):
        raise NotFound("Nothing to record")
    _, d, stamp, author, private = snap
    if author != user.id:  # the partner's bills and paydays are view only
        raise Forbidden("That belongs to your partner: it's view only")
    scheduled = date.fromisoformat(d["next"])
    day = on or today
    if day > today:
        raise BadRequest("It can't have arrived in the future: pick today or earlier")
    if day < scheduled - timedelta(days=62):
        raise BadRequest(
            "That's more than two months before its payday: is it last period's? Record it as a transaction instead"
        )
    if account is not None and account not in await _own_account_ids(ctx, cid, user):
        raise Forbidden("Pick one of your own (or joint) accounts")
    got = {
        **d,
        **({"amount": round(float(amount), 2)} if amount is not None else {}),
        **({"account": account} if account is not None else {}),
    }
    anchor = int(d.get("anchor_day") or scheduled.day)
    new_data = {**d, "next": next_due(scheduled, d.get("every", "monthly"), anchor).isoformat(), "anchor_day": anchor,
                "last_posted": day.isoformat(), "hold_until": None}  # fmt: skip
    if d.get("until") and date.fromisoformat(new_data["next"]) > date.fromisoformat(d["until"]):
        new_data["active"] = False
    claimed = await ctx.db.execute(
        update(Item)
        .where(Item.id == rec_id, Item.updated_at == stamp)
        .values(data=new_data, updated_at=utcnow())
    )
    if claimed.rowcount != 1:
        await ctx.db.rollback()
        raise Conflict("It was just recorded on the other phone")
    got_snap: Snap = (rec_id, got, stamp, author, private)
    posts = [(got_snap, _tx(got, rec_id, day))] + (
        _set_asides(snaps, got_snap, [day]) if d.get("type") == "income" else []
    )
    posted = []
    for (_, _, _, by, priv), tx in posts:
        # Recorded by whoever tapped it, so keep "whose income" the same person.
        if by != user.id and tx.get("type") == "income":
            tx["earner"] = None if tx.get("earner") == "partner" else "partner"
            by = user.id
        item = Item(
            couple_id=cid,
            user_id=by,
            kind="expense",
            private=priv,
            data=tx,
            created_at=utcnow(),
            updated_at=utcnow(),
        )
        ctx.db.add(item)
        posted.append(item)
    await ctx.db.commit()
    return await _announce(ctx, user, cid, posted, [rec_id])


async def _own_account_ids(ctx: Ctx, cid: int, user: User) -> set[int]:
    """Accounts this person may move money through: theirs and joint ones."""
    rows = await ctx.db.scalars(select(Item).where(Item.couple_id == cid, Item.kind == "account"))
    return {r.id for r in rows if r.user_id == user.id or (r.data or {}).get("joint")}


async def _announce(ctx: Ctx, user: User, cid: int, posted: list[Item], changed: list[int]) -> dict[str, Any]:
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
        msg = {"t": "items", "kind": "expense", "by": user.id, "action": "create", "item": i}
        await (ctx.hub.send([i["user_id"]], msg) if i["private"] else notify_couple(ctx, cid, msg))
    # the caller only ever gets back what they're allowed to see
    return {"posted": [i for i in out if not i["private"] or i["user_id"] == user.id]}
