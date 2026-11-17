"""Price alerts: "tell me when Maybank goes above RM10" or "when USD/MYR drops
below 4.00". Checked every few minutes on the server, so they work with the
app closed; each alert fires once (a phone notification) and can be re-armed."""

from __future__ import annotations

import logging
import time
from typing import Any

from sqlalchemy import select, update

from meowfee.core.time import utcnow
from meowfee.db import Item, User

from . import market
from .context import Ctx
from .push import notify_self
from .serialize import item_out

log = logging.getLogger("meowfee.alerts")


def crossed(alert: dict[str, Any], price: float | None) -> bool:
    if price is None or alert.get("fired"):
        return False
    return price >= alert["price"] if alert["op"] == "above" else price <= alert["price"]


def _fmt(v: float) -> str:
    return f"{v:,.4f}".rstrip("0").rstrip(".") if v < 10 else f"{v:,.2f}"


async def check(ctx: Ctx, fetch=None) -> int:
    """Fire every alert whose level has been crossed. Returns how many fired."""
    base = ctx.settings.market_url
    if not base:
        return 0
    rows = list(await ctx.db.scalars(select(Item).where(Item.kind == "watch")))
    armed = [(r, a) for r in rows for a in (r.data or {}).get("alerts", []) if not a.get("fired")]
    if not armed:
        return 0
    kw = {"fetch": fetch} if fetch else {}
    try:
        qs = await market.quotes(base, list({a["symbol"] for _, a in armed}), **kw)
    except Exception as e:
        log.warning("alert check skipped: %s", e)
        return 0
    fired = 0
    for row in rows:
        data = dict(row.data or {})
        alerts, hits = [dict(a) for a in data.get("alerts", [])], []
        for a in alerts:
            q = qs.get(a["symbol"]) or {}
            if q.get("stale") or not crossed(a, q.get("price")):
                continue
            a.update(fired=True, fired_at=int(time.time()), fired_price=q["price"])
            hits.append((a, q))
        if not hits:
            continue
        # Only if nobody changed the list meanwhile; otherwise the next check retries.
        done = await ctx.db.execute(update(Item).where(Item.id == row.id, Item.updated_at == row.updated_at)
                                    .values(data={**data, "alerts": alerts}, updated_at=utcnow()))  # fmt: skip
        if done.rowcount != 1:
            await ctx.db.rollback()
            continue
        await ctx.db.commit()
        user = await ctx.db.get(User, row.user_id)
        fresh = await ctx.db.get(Item, row.id)
        if fresh is not None:
            await ctx.hub.send(
                [row.user_id],
                {
                    "t": "items",
                    "kind": "watch",
                    "by": row.user_id,
                    "action": "update",
                    "item": item_out(fresh),
                },
            )
        for a, q in hits:
            fired += 1
            name = (data.get("names") or {}).get(a["symbol"]) or q.get("short") or a["symbol"]
            cur = f" {q['currency']}" if q.get("currency") else ""
            body = (
                f"{name} is {_fmt(q['price'])}{cur}, {'above' if a['op'] == 'above' else 'below'} your {_fmt(a['price'])}."
                + (f" {a['note']}" if a.get("note") else "")
            )
            if user is not None:
                await notify_self(
                    ctx,
                    user,
                    "📈 Price alert" if a["op"] == "above" else "📉 Price alert",
                    body,
                    url="/#/life/budget/live",
                    tag=f"alert-{a['symbol']}",
                )
    return fired
