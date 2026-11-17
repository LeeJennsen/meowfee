"""The weekly money check-in: what changed and what needs a look.

Worked out on the server for each person from what they can see, so the
Sunday notification and the card in the app say the same thing:

* spending this week (your share) against last week, and the categories that moved
* budgets close to (or over) their monthly limit
* unusual charges: far above what that category usually costs
* subscriptions and bills that went up in price
* possible double charges: same amount, same place, within two days
* bills due in the next 7 days
"""

from __future__ import annotations

import logging
import re
import statistics
from datetime import date, timedelta
from typing import Any

from sqlalchemy import or_, select

from meowfee.core.time import utcnow
from meowfee.db import Item, User

from . import fx
from .context import Ctx
from .people import require_couple

log = logging.getLogger("meowfee.checkin")

CHECK_DAY, CHECK_HOUR = 6, 20  # Sunday (Monday = 0), 8 pm local time


def _local_today(ctx: Ctx) -> date:
    return (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).date()


async def _items(ctx: Ctx, user: User, kind: str) -> list[Item]:
    return list(await ctx.db.scalars(select(Item).where(
        Item.couple_id == require_couple(user), Item.kind == kind, or_(Item.private.is_(False), Item.user_id == user.id))))  # fmt: skip


def _norm(t: str) -> str:
    return re.sub(r"[^A-Z]", "", (t or "").upper())[:20]


async def digest(ctx: Ctx, user: User, today: date | None = None) -> dict[str, Any]:
    today = today or _local_today(ctx)
    cfg_row = (await _items(ctx, user, "fincfg"))[:1]
    cfg = (cfg_row[0].data or {}) if cfg_row else {}
    base = (cfg.get("base_currency") or "MYR").upper()
    rates = (
        await fx.rates(
            ctx.settings.fx_url,
            base,
            live=cfg.get("fx_live", True) is not False,
            market_url=ctx.settings.market_url,
        )
    )["rates"]
    for k, v in (cfg.get("fx_manual") or {}).items():
        if v and v > 0:
            rates[k] = v

    def to_base(a: float, cur: str | None) -> float:
        cur = (cur or base).upper()
        r = rates.get(cur)
        return a / r if cur != base and r else a if cur == base else 0.0

    rows = [(i, i.data or {}) for i in await _items(ctx, user, "expense")]
    spend = [
        (i, d)
        for i, d in rows
        if d.get("type", "expense") == "expense"
        and "adjustment" not in (d.get("tags") or [])
        and d.get("date")
    ]

    def share(i: Item, d: dict[str, Any]) -> float:
        a = to_base(float(d.get("amount") or 0), d.get("currency"))
        split = d.get("split") or "mine"
        if split == "shared":
            return a / 2
        if split == "for_partner":
            return 0.0 if i.user_id == user.id else a
        return a if i.user_id == user.id else 0.0

    def window(days_back: int, length: int) -> list[tuple[Item, dict[str, Any]]]:
        start, end = today - timedelta(days=days_back + length - 1), today - timedelta(days=days_back)
        return [(i, d) for i, d in spend if start.isoformat() <= d["date"][:10] <= end.isoformat()]

    week, prev = window(0, 7), window(7, 7)
    week_total, prev_total = sum(share(i, d) for i, d in week), sum(share(i, d) for i, d in prev)
    by_cat: dict[str, list[float]] = {}
    for i, d in week:
        by_cat.setdefault(d.get("cat") or "Other", [0.0, 0.0])[0] += share(i, d)
    for i, d in prev:
        by_cat.setdefault(d.get("cat") or "Other", [0.0, 0.0])[1] += share(i, d)
    movers = sorted(
        (
            {"cat": c, "now": round(a, 2), "before": round(b, 2), "change": round(a - b, 2)}
            for c, (a, b) in by_cat.items()
            if abs(a - b) >= 1
        ),
        key=lambda x: -abs(x["change"]),
    )[:4]

    # Budgets: the household's month so far against each monthly limit.
    month = today.strftime("%Y-%m")
    month_cat: dict[str, float] = {}
    for _i, d in spend:
        if d["date"].startswith(month):
            a = to_base(float(d.get("amount") or 0), d.get("currency"))
            month_cat[d.get("cat") or "Other"] = month_cat.get(d.get("cat") or "Other", 0) + a
    budgets = []
    for b in await _items(ctx, user, "budget"):
        bd = b.data or {}
        limit = float(bd.get("amount") or 0)
        used = month_cat.get(bd.get("cat"), 0)
        if limit > 0 and used >= 0.8 * limit:
            budgets.append(
                {"cat": bd.get("cat"), "used": round(used, 2), "limit": limit, "pct": round(used / limit, 3)}
            )

    # Unusual: this week's charges far above their category's usual (last 90 days, 5+ charges).
    unusual = []
    history = window(7, 90)
    for i, d in week:
        same = [
            to_base(float(x.get("amount") or 0), x.get("currency"))
            for _j, x in history
            if (x.get("cat") or "Other") == (d.get("cat") or "Other")
        ]
        a = to_base(float(d.get("amount") or 0), d.get("currency"))
        if len(same) >= 5 and a >= 50 and a > 3 * statistics.median(same):
            unusual.append(
                {
                    "id": i.id,
                    "title": d.get("title") or d.get("cat"),
                    "amount": round(a, 2),
                    "usual": round(statistics.median(same), 2),
                    "date": d["date"][:10],
                }
            )

    # Price rises: the latest charge from a repeating bill vs the one before.
    increases = []
    by_rec: dict[int, list[dict[str, Any]]] = {}
    for _i, d in spend:
        if d.get("recurring"):
            by_rec.setdefault(int(d["recurring"]), []).append(d)
    for lst in by_rec.values():
        lst.sort(key=lambda d: d["date"])
        if len(lst) >= 2 and lst[-1]["date"][:10] >= (today - timedelta(days=31)).isoformat():
            new, old = float(lst[-1].get("amount") or 0), float(lst[-2].get("amount") or 0)
            if old > 0 and new > old * 1.01:
                increases.append(
                    {
                        "title": lst[-1].get("title"),
                        "from": old,
                        "to": new,
                        "currency": lst[-1].get("currency") or base,
                        "pct": round(new / old - 1, 3),
                    }
                )

    # Possible double charges in the last 14 days.
    dupes, seen = [], set()
    recent = sorted(window(0, 14), key=lambda x: x[1]["date"])
    for n, (i, d) in enumerate(recent):
        for j, e in recent[n + 1 :]:
            if (
                (i.id, j.id) in seen
                or d.get("account") != e.get("account")
                or d.get("recurring")
                or e.get("recurring")
            ):
                continue
            same = (
                abs(float(d.get("amount") or 0) - float(e.get("amount") or 0)) < 0.005
                and _norm(d.get("title")) == _norm(e.get("title"))
                and _norm(d.get("title"))
            )
            close = abs((date.fromisoformat(e["date"][:10]) - date.fromisoformat(d["date"][:10])).days) <= 2
            if same and close:
                seen.add((i.id, j.id))
                dupes.append(
                    {
                        "ids": [i.id, j.id],
                        "title": d.get("title"),
                        "amount": float(d.get("amount") or 0),
                        "currency": d.get("currency") or base,
                        "dates": [d["date"][:10], e["date"][:10]],
                    }
                )

    # Bills in the next 7 days.
    upcoming = []
    for r in await _items(ctx, user, "recurring"):
        rd = r.data or {}
        if rd.get("type", "expense") != "expense" or not rd.get("active", True) or not rd.get("next"):
            continue
        if today.isoformat() <= rd["next"] <= (today + timedelta(days=7)).isoformat():
            upcoming.append(
                {
                    "title": rd.get("title"),
                    "date": rd["next"],
                    "amount": float(rd.get("amount") or 0),
                    "currency": rd.get("currency") or base,
                }
            )
    upcoming.sort(key=lambda x: x["date"])

    return {
        "currency": base, "from": (today - timedelta(days=6)).isoformat(), "to": today.isoformat(),
        "spent": round(week_total, 2), "spent_before": round(prev_total, 2),
        "change": round(week_total / prev_total - 1, 3) if prev_total else None,
        "movers": movers, "budgets": budgets, "unusual": unusual[:5], "increases": increases[:5], "duplicates": dupes[:5], "upcoming": upcoming[:6],
        "to_look_at": len(budgets) + len(unusual) + len(increases) + len(dupes),
    }  # fmt: skip


def summary(d: dict[str, Any]) -> str:
    def m(v: float) -> str:
        return f"{d['currency']} {v:,.2f}".replace("MYR ", "RM")

    parts = [
        f"You spent {m(d['spent'])} this week"
        + (
            f" ({'+' if d['change'] >= 0 else '−'}{abs(d['change']) * 100:.0f}% vs last week)"
            if d["change"] is not None
            else ""
        )
        + "."
    ]
    looks = []
    for b in d["budgets"][:2]:
        looks.append(f"{b['cat']} budget at {b['pct'] * 100:.0f}%")
    for u in d["unusual"][:1]:
        looks.append(f"an unusual {m(u['amount'])} at {u['title']}")
    for i in d["increases"][:1]:
        looks.append(f"{i['title']} went up {i['pct'] * 100:.0f}%")
    for x in d["duplicates"][:1]:
        looks.append(f"a possible double charge at {x['title']}")
    if looks:
        parts.append(f"To look at: {', '.join(looks)}.")
    if d["upcoming"]:
        parts.append(f"{len(d['upcoming'])} bill{'s' if len(d['upcoming']) > 1 else ''} due this week.")
    return " ".join(parts)


async def send_weekly(ctx: Ctx, now_local=None) -> int:
    """On Sunday evening (local time), send each person their check-in once."""
    from .push import notify_self

    now = now_local or (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours))
    if now.weekday() != CHECK_DAY or now.hour < CHECK_HOUR:
        return 0
    week = f"{now.isocalendar().year}-W{now.isocalendar().week:02d}"
    sent = 0
    for user in await ctx.db.scalars(select(User).where(User.couple_id.is_not(None))):
        prof = dict(user.profile or {})
        if prof.get("money_checkin") is False or prof.get("checkin_sent") == week:
            continue
        try:
            d = await digest(ctx, user, now.date())
        except Exception:
            log.exception("weekly money check-in failed for user %s", user.id)
            continue
        prof["checkin_sent"] = week
        user.profile = prof
        await ctx.db.commit()
        if d["spent"] or d["to_look_at"] or d["upcoming"]:
            await notify_self(
                ctx,
                user,
                "📋 Your weekly money check-in",
                summary(d),
                url="/#/life/budget/overview",
                tag="checkin",
            )
            sent += 1
    return sent
