"""Importing a statement into an account: preview first, then add what you ticked."""

from __future__ import annotations

from datetime import date
from typing import Any

from sqlalchemy import or_, select

from meowfee.core.errors import BadRequest, NotFound
from meowfee.core.time import utcnow
from meowfee.db import Item, User

from . import statements as st
from .context import Ctx
from .items import _check
from .people import notify_couple, require_couple
from .serialize import item_out

MAX_RULES = 300


async def _visible_items(ctx: Ctx, user: User, kind: str) -> list[Item]:
    return list(await ctx.db.scalars(select(Item).where(
        Item.couple_id == require_couple(user), Item.kind == kind, or_(Item.private.is_(False), Item.user_id == user.id))))  # fmt: skip


def _plain(i: Item) -> dict[str, Any]:
    return {**(i.data or {}), "id": i.id, "user_id": i.user_id, "private": i.private}


async def _account(ctx: Ctx, user: User, account_id: int) -> tuple[Item, list[dict[str, Any]]]:
    accounts = await _visible_items(ctx, user, "account")
    acc = next((a for a in accounts if a.id == account_id), None)
    if acc is None:
        raise NotFound("Pick one of your accounts")
    if acc.user_id != user.id and not (acc.data or {}).get("joint"):
        raise BadRequest("You can import into your own or shared accounts only")
    return acc, [_plain(a) for a in accounts if not (a.data or {}).get("archived")]


async def _cfg(ctx: Ctx, user: User) -> Item | None:
    return await ctx.db.scalar(
        select(Item).where(Item.couple_id == require_couple(user), Item.kind == "fincfg").order_by(Item.id)
    )


async def preview(ctx: Ctx, user: User, account_id: int, data: bytes, name: str, mapping: dict[str, Any] | None,
                  today: date | None = None, table: str | None = None) -> dict[str, Any]:  # fmt: skip
    acc, accounts = await _account(ctx, user, account_id)
    try:
        header, rows = st.read(data, name)
        tables = st.tables(header, rows)
        table, rows = st.pick_table(header, rows, table, {**(acc.data or {})})
        guessed = st.guess_mapping(header, rows)
        use = {
            k: (int(v) if v not in (None, "") else None)
            for k, v in {**guessed, **(mapping or {})}.items()
            if k in guessed
        }
        norm = st.normalise(header, rows, use, today)
    except st.StatementError as e:
        raise BadRequest(str(e)) from e
    existing = [_plain(i) for i in await _visible_items(ctx, user, "expense")]
    cfg = await _cfg(ctx, user)
    rules = (cfg.data or {}).get("import_rules", []) if cfg else []
    lines = st.preview(norm["items"], existing, account_id, rules, accounts)
    return {
        "account": account_id, "currency": (acc.data or {}).get("currency"), "header": header, "mapping": use, "guessed": guessed,
        "sample": rows[:5], "rows": lines, "skipped": norm["skipped"], "signs_from_balance": norm["signs_from_balance"],
        "signs_unknown": norm["signs_unknown"], "unsure": norm["unsure"], "tables": tables, "table": table, "closing_balance": norm["closing_balance"],
        "counts": {s: sum(1 for x in lines if x["status"] == s) for s in ("new", "match", "imported")},
    }  # fmt: skip


async def commit(
    ctx: Ctx, user: User, account_id: int, rows: list[dict[str, Any]], learn: list[dict[str, Any]]
) -> dict[str, Any]:
    """Add the chosen lines. A line matched to a transaction you typed in is
    linked to it instead of added again; a line already imported is skipped."""
    if len(rows) > st.MAX_ROWS:
        raise BadRequest(f"At most {st.MAX_ROWS} lines at a time")
    acc, accounts = await _account(ctx, user, account_id)
    by_id = {a["id"]: a for a in accounts}
    cid = require_couple(user)
    expenses = await _visible_items(ctx, user, "expense")
    done = {(i.data or {}).get("import_ref") for i in expenses if (i.data or {}).get("import_ref")}
    mine = {i.id: i for i in expenses}
    cur = (acc.data or {}).get("currency")
    acc_private = bool(acc.private) and not (acc.data or {}).get("joint")
    added, linked, skipped = [], 0, 0
    now = utcnow()
    for r in rows:
        ref = str(r.get("ref") or "")[:40]
        if not ref or ref in done:
            skipped += 1
            continue
        done.add(ref)
        if r.get("link"):
            x = mine.get(int(r["link"]))
            if x is not None and not (x.data or {}).get("import_ref"):
                x.data = {**(x.data or {}), "import_ref": ref}
                x.updated_at = now
                linked += 1
            continue
        try:
            day = date.fromisoformat(str(r["date"])[:10]).isoformat()
            amount = round(float(r["amount"]), 2)
        except (KeyError, TypeError, ValueError) as e:
            raise BadRequest("Each line needs a date and an amount") from e
        if not amount:
            continue
        typ = (
            r.get("type")
            if r.get("type") in ("expense", "income", "transfer")
            else ("income" if amount > 0 else "expense")
        )
        doc: dict[str, Any] = {"type": typ, "amount": abs(amount), "title": str(r.get("desc") or "")[:200], "date": day, "import_ref": ref,
                               "cat": (str(r.get("cat") or "")[:40] or None), "split": "mine"}  # fmt: skip
        if cur:
            doc["currency"] = cur
        private = acc_private
        if typ == "transfer":
            other = by_id.get(int(r.get("to_account") or 0))
            if other is None or other["id"] == account_id:
                raise BadRequest(f"Pick the other account for “{doc['title'][:40]}”")
            doc["account"], doc["to_account"] = (
                (account_id, other["id"]) if amount < 0 else (other["id"], account_id)
            )
            doc["cat"] = doc["cat"] or "Savings"
            private = (
                acc_private
                and bool(other.get("private"))
                and not other.get("joint")
                and other.get("user_id") == user.id
            )
        else:
            doc["account"] = account_id
            if (typ == "income" and amount < 0) or (typ == "expense" and amount > 0):
                raise BadRequest(
                    f"“{doc['title'][:40]}” is money {'out' if amount < 0 else 'in'}: it can't be {'income' if typ == 'income' else 'spending'}"
                )
        if r.get("earner") == "partner" and typ == "income":
            doc["earner"] = "partner"
        item = Item(
            couple_id=cid,
            user_id=user.id,
            kind="expense",
            private=private,
            data=_check(ctx, "expense", doc),
            created_at=now,
            updated_at=now,
        )
        ctx.db.add(item)
        added.append(item)
    # Remember categories you chose ("GRAB" -> Transport) for next time.
    if learn:
        cfg = await _cfg(ctx, user)
        if cfg is not None:
            rules = {str(x.get("match", "")).upper(): x for x in (cfg.data or {}).get("import_rules", [])}
            for x in learn[:100]:
                m = str(x.get("match") or "").strip()[:60]
                if len(m) >= 3:
                    rules[m.upper()] = {"match": m, "cat": (str(x.get("cat") or "")[:40] or None), "type": x.get("type") if x.get("type") in ("expense", "income", "transfer") else None,
                                        "to_account": int(x["to_account"]) if x.get("type") == "transfer" and x.get("to_account") else None}  # fmt: skip
            cfg.data = {**(cfg.data or {}), "import_rules": list(rules.values())[-MAX_RULES:]}
            cfg.updated_at = now
    await ctx.db.commit()
    # One refresh for both phones rather than hundreds of messages.
    await notify_couple(ctx, cid, {"t": "items", "kind": "expense", "by": user.id, "action": "reload"})
    if learn:
        await notify_couple(ctx, cid, {"t": "items", "kind": "fincfg", "by": user.id, "action": "reload"})
    return {
        "added": len(added),
        "linked": linked,
        "skipped": skipped,
        "items": [item_out(i) for i in added[:50]],
    }
