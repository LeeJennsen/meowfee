"""Importing a statement into an account: preview first, then add what you ticked."""

from __future__ import annotations

from datetime import date
from typing import Any

from sqlalchemy import or_, select

from meowfee.core.errors import BadRequest, NotFound
from meowfee.core.time import utcnow
from meowfee.db import Item, User

from . import institutions as inst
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
                  today: date | None = None, table: str | None = None, password: str | None = None) -> dict[str, Any]:  # fmt: skip
    acc, accounts = await _account(ctx, user, account_id)
    try:
        header, rows = st.read(data, name, password)
        all_rows = rows
        tables = st.tables(header, rows)
        table, rows = st.pick_table(header, rows, table, {**(acc.data or {})})
        guessed = st.guess_mapping(header, rows)
        use = {
            k: (int(v) if v not in (None, "") else None)
            for k, v in {**guessed, **(mapping or {})}.items()
            if k in guessed
        }
        norm = st.normalise(header, rows, use, today)
    except st.PasswordRequired as e:
        raise BadRequest(str(e), field="password") from e  # the app asks for it, then reads again
    except st.StatementError as e:
        raise BadRequest(str(e)) from e
    existing = [_plain(i) for i in await _visible_items(ctx, user, "expense")]
    cfg = await _cfg(ctx, user)
    rules = (cfg.data or {}).get("import_rules", []) if cfg else []
    country = _country(acc, cfg)
    accounts = _with_patterns(accounts, _plain(acc), country)
    anchored = st.anchor(existing, _plain(acc))
    lines = st.preview(norm["items"], existing, account_id, rules, accounts, anchored)
    missing = _missing(lines, header, all_rows, tables, table, _plain(acc), accounts, country, today)
    return {
        "account": account_id, "currency": (acc.data or {}).get("currency"), "header": header, "mapping": use, "guessed": guessed,
        "sample": rows[:5], "rows": lines, "skipped": norm["skipped"], "signs_from_balance": norm["signs_from_balance"],
        "signs_unknown": norm["signs_unknown"], "unsure": norm["unsure"], "tables": tables, "table": table, "missing": missing, "closing_balance": norm["closing_balance"],
        "anchor": anchored.isoformat() if anchored else None,
        "counts": {s: sum(1 for x in lines if x["status"] == s) for s in ("new", "match", "imported", "covered")},
    }  # fmt: skip


def _country(acc: Item, cfg: Item | None) -> str | None:
    cur = (acc.data or {}).get("currency") or ((cfg.data or {}).get("base_currency") if cfg else None)
    return inst.COUNTRY_OF_CURRENCY.get(cur or "")


def _with_patterns(
    accounts: list[dict[str, Any]], target: dict[str, Any], country: str | None
) -> list[dict[str, Any]]:
    """Each account with what statement lines call it ("GO+", "TOUCH N GO"…), so money moving
    to or from it is seen as a transfer. A pot's own statement names its parent too: GO+'s
    lines say "Via eWallet" for money from the Touch 'n Go wallet."""
    t = inst.of_account(target, country)
    out = []
    for a in accounts:
        pats = inst.account_patterns(a, country)
        ai = inst.of_account(a, country)
        if t and ai and t.get("parent") == ai["id"]:
            pats += t["_parent_re"]
        out.append({**a, "_pats": pats})
    return out


def _missing(lines: list[dict[str, Any]], header: list[str], all_rows: list[list[str]], tables: list[str], table: str | None,
             target: dict[str, Any], accounts: list[dict[str, Any]], country: str | None, today: date | None) -> list[dict[str, Any]]:  # fmt: skip
    """Accounts this statement moves money to and from that aren't in Meowfee yet (GO+, the
    bank you reload from…), most-used first, so you can add them and the lines become transfers."""
    have = {i["id"] for a in accounts if (i := inst.of_account(a, country))}
    own = inst.of_account(target, country)
    counts: dict[str, int] = {}
    for ln in lines:
        if ln["status"] != "new" or ln.get("type") == "transfer":
            continue
        up = ln["desc"].upper()
        for x in inst.find(up, country):
            if x["id"] in have or (own and x["id"] == own["id"]):
                continue
            rest = up
            for p in x["_re"]:
                rest = p.sub(" ", rest)
            if st.TRANSFER_WORDS.search(rest):  # "Reload … via GO+", "eWallet Cash Out … to GO+"
                counts[x["id"]] = counts.get(x["id"], 0) + 1
    out = []
    for iid, n in counts.items():
        if n >= 2:
            x = inst.get(iid)
            out.append({"inst": iid, "name": x["name"], "type": x["type"], "lines": n, "table": None})
    # Another table in this file is an account of its own (Touch 'n Go's GO+ table).
    for t in tables:
        x = next((i for i in inst.all_() if i.get("table") == t), None)
        if t == table or x is None or x["id"] in have:
            continue
        rows = [r for r in all_rows if r[-1] == t]
        try:
            norm = st.normalise(header, rows, st.guess_mapping(header, rows), today)
        except st.StatementError:
            norm = {"items": []}
        first = norm["items"][0] if norm["items"] else None
        found = next((m for m in out if m["inst"] == x["id"]), None)
        entry = found or {"inst": x["id"], "name": x["name"], "type": x["type"], "lines": 0}
        entry.update({"table": t, "table_lines": len(norm["items"])})
        if first and first.get("balance") is not None:
            entry["opening"] = round(
                first["balance"] - first["amount"], 2
            )  # before the statement's first line
        if not found:
            out.append(entry)
    return sorted(out, key=lambda m: -(m["lines"] + (1000 if m.get("table") else 0)))[:3]


async def relink_candidates(ctx: Ctx, user: User, account_id: int) -> dict[str, Any]:
    """Transactions already in Meowfee that moved money to or from this account but were
    saved as spending or income in another account (imported before the account existed)."""
    acc, _ = await _account(ctx, user, account_id)
    cfg = await _cfg(ctx, user)
    country = _country(acc, cfg)
    target = _with_patterns([_plain(acc)], {}, country)[0]
    found = []
    for i in await _visible_items(ctx, user, "expense"):
        d = i.data or {}
        if d.get("type") not in ("expense", "income") or not d.get("account") or d["account"] == account_id:
            continue
        if i.user_id != user.id and i.private:
            continue
        signed = -float(d.get("amount") or 0) if d["type"] == "expense" else float(d.get("amount") or 0)
        s = st.suggest(str(d.get("title") or ""), signed, [], [target], d["account"])
        if s["type"] == "transfer" and s.get("to_account") == account_id:
            found.append(i)
    found.sort(key=lambda i: (i.data or {}).get("date", ""), reverse=True)
    return {"account": account_id, "count": len(found), "ids": [i.id for i in found],
            "examples": [{"id": i.id, "date": (i.data or {}).get("date"), "title": (i.data or {}).get("title"), "amount": (i.data or {}).get("amount"),
                          "type": (i.data or {}).get("type")} for i in found[:5]]}  # fmt: skip


async def relink(ctx: Ctx, user: User, account_id: int, ids: list[int]) -> dict[str, Any]:
    """Turn those into transfers with this account: spending from the wallet becomes a
    transfer to it, income into the wallet a transfer from it."""
    cand = await relink_candidates(ctx, user, account_id)
    allowed = set(cand["ids"]) & {int(x) for x in ids}
    items = [i for i in await _visible_items(ctx, user, "expense") if i.id in allowed]
    now = utcnow()
    for i in items:
        d = dict(i.data or {})
        other = d["account"]
        if d["type"] == "expense":
            d["account"], d["to_account"] = other, account_id
        else:
            d["account"], d["to_account"] = account_id, other
        d["type"], d["cat"] = "transfer", "Savings"
        if d.get("import_ref") and not d.get("import_acc"):
            d["import_acc"] = other  # it came from that account's statement
        i.data = _check(ctx, "expense", d)
        i.updated_at = now
    await ctx.db.commit()
    if items:
        await notify_couple(
            ctx, require_couple(user), {"t": "items", "kind": "expense", "by": user.id, "action": "reload"}
        )
    return {"linked": len(items)}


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
    done = {
        r
        for i in expenses
        for r in ((i.data or {}).get("import_ref"), (i.data or {}).get("import_ref_to"))
        if r
    }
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
            xd = (x.data or {}) if x is not None else {}
            if x is not None and not xd.get("import_ref"):
                x.data = {**xd, "import_ref": ref, "import_acc": account_id}
            elif (
                x is not None
                and xd.get("type") == "transfer"
                and xd.get("import_acc") != account_id
                and not xd.get("import_ref_to")
            ):
                x.data = {**xd, "import_ref_to": ref}  # the same transfer, on the other account's statement
            else:
                continue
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
                               "cat": (str(r.get("cat") or "")[:40] or None), "split": "mine", "import_acc": account_id}  # fmt: skip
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
