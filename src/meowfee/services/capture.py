"""Adding transactions automatically, from the alerts banks and e-wallets already send.

Each person can make a private capture link. Alerts reach it from:
  * the Android app, which forwards bank and e-wallet notifications (and SMS alerts)
  * an iPhone Shortcut: Wallet's "Transaction" automation sends each Apple Pay tap
  * email: alerts forwarded to <token>@<email_capture_domain> (a Cloudflare Email
    Routing worker posts them to /hooks/email)
  * text you paste or share into the app

Each alert is read (finance/alerts.py) and becomes a transaction on the right account:
the card's last 4 digits, the account named in the alert, the bank or wallet whose app
sent it, else the account you picked. It is categorised like an imported statement line
(your own rules first). A transaction you already typed in (same amount, within 3 days)
is linked instead of added again, the same alert arriving twice (notification and email)
is added once, and a statement imported later links to it rather than duplicating it.

A transfer to or from the person's own name (Ryt Bank -> Touch 'n Go, say) is a move
between their own wallets: it is kept as one `transfer`. Each side's alert is paired with
the other side's (same amount, within 30 minutes of each other, by the time the alert
gives or when it arrived), however late the second bank's notification shows up.
"""

from __future__ import annotations

import email
import email.policy
import hashlib
import html
import re
import secrets
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import select

from meowfee.core.errors import BadRequest, NotFound, TooMany
from meowfee.core.time import utcnow
from meowfee.db import CaptureLink, Item, User
from meowfee.finance import alerts

from . import institutions as inst
from . import push
from . import statements as st
from .context import Ctx
from .imports import _cfg, _plain, _visible_items, _with_patterns
from .items import _check
from .people import notify_couple, require_couple

PER_HOUR = 240
KEEP_EVENTS = 100  # the alert log keeps the newest 100…
KEEP_DAYS = 30  # …from the last 30 days
PAIR_WINDOW = timedelta(minutes=30)


def _token() -> str:
    # lower-case letters and digits only: it is also an email address's local part
    return "".join(secrets.choice("abcdefghijkmnpqrstuvwxyz23456789") for _ in range(24))


async def link_of(ctx: Ctx, user: User) -> CaptureLink | None:
    return await ctx.db.scalar(select(CaptureLink).where(CaptureLink.user_id == user.id))


def _address(ctx: Ctx, token: str) -> str | None:
    dom = (ctx.settings.email_capture_domain or "").strip().lower()
    return f"{token}@{dom}" if dom else None


def _out(ctx: Ctx, link: CaptureLink | None, base_url: str) -> dict[str, Any]:
    if link is None:
        return {"on": False, "email_available": bool(ctx.settings.email_capture_domain)}
    return {
        "on": True, "url": f"{base_url}/hooks/capture/{link.token}", "token": link.token,
        "email": _address(ctx, link.token), "email_available": bool(ctx.settings.email_capture_domain),
        "account": link.account_id, "count": link.count,
        "last_used": link.last_used_at.timestamp() if link.last_used_at else None,
        "events": (link.recent or {}).get("events", []),
        # The phone's own checks: when a test alert last arrived (and from where), and when
        # the phone last sent anything at all — "Connected" is only claimed once one has.
        "tested_at": (link.recent or {}).get("tested_at"), "tested_from": (link.recent or {}).get("tested_from"),
        "phone_at": (link.recent or {}).get("phone_at"),
    }  # fmt: skip


async def status(ctx: Ctx, user: User, base_url: str) -> dict[str, Any]:
    return _out(ctx, await link_of(ctx, user), base_url)


async def make_link(ctx: Ctx, user: User, base_url: str, account: int | None) -> dict[str, Any]:
    """A new link (an old one stops working)."""
    require_couple(user)
    link = await link_of(ctx, user)
    if link is None:
        link = CaptureLink(user_id=user.id, token=_token(), recent={"events": []}, created_at=utcnow())
        ctx.db.add(link)
    else:
        link.token = _token()
    if account is not None:
        link.account_id = await _own_account(ctx, user, account)
    await ctx.db.commit()
    return _out(ctx, link, base_url)


async def update(ctx: Ctx, user: User, base_url: str, account: int | None) -> dict[str, Any]:
    link = await link_of(ctx, user)
    if link is None:
        raise NotFound("Turn on automatic transactions first")
    link.account_id = await _own_account(ctx, user, account) if account else None
    await ctx.db.commit()
    return _out(ctx, link, base_url)


async def remove(ctx: Ctx, user: User) -> None:
    link = await link_of(ctx, user)
    if link is not None:
        await ctx.db.delete(link)
        await ctx.db.commit()


async def _own_account(ctx: Ctx, user: User, account_id: int) -> int:
    for a in await _visible_items(ctx, user, "account"):
        if a.id == account_id and (a.user_id == user.id or (a.data or {}).get("joint")):
            return a.id
    raise BadRequest("Pick one of your own (or shared) accounts")


# ── choosing the account ───────────────────────────────────────────────────
def _pick_account(parsed: dict[str, Any], card_name: str, accounts: list[dict[str, Any]], default: int | None,
                  country: str | None) -> tuple[dict[str, Any] | None, str]:  # fmt: skip
    """(account, why). Card digits beat a name in the alert, which beats the app it came from."""
    usable = [a for a in accounts if not a.get("archived")]
    if parsed.get("card"):
        hit = [a for a in usable if parsed["card"] in (a.get("cards") or [])]
        if len(hit) == 1:
            return hit[0], f"card ending {parsed['card']}"
    words = f"{card_name} {parsed.get('text', '')}".upper()
    if card_name:
        hit = [a for a in usable if any(st._says(card_name.upper(), k) for k in st._name_keys(a))]
        if len(hit) == 1:
            return hit[0], f"“{card_name}”"
    want = parsed.get("inst")
    # A bank named only as the other side ("… to LEE's Ryt Bank account") is where the money
    # went, not the account the alert is about.
    who = (parsed.get("merchant") or "").upper()
    found = {x["id"] for x in inst.find(words.replace(who, " ") if who else words, country)}
    # The app's own bank, then its family (the Maybank app says MAE, the account says
    # Maybank), then banks the alert names.
    keys = ([want] if want else []) + _family([want] if want else [])
    keys += [k for k in sorted(found) if k not in keys]
    keys += [k for k in _family(keys) if k not in keys]
    for key in keys:
        hit = [a for a in usable if (i := inst.of_account(a, country)) and i["id"] == key]
        if len(hit) > 1 and parsed.get("card"):
            hit = [a for a in hit if a.get("type") == "card"] or hit
        if len(hit) == 1:
            return hit[0], (inst.get(key) or {}).get("name", key)
    acc = next((a for a in usable if a["id"] == default), None)
    return acc, "your usual account" if acc else ""


def _family(keys: list[str]) -> list[str]:
    """Institutions related to these: a pot's parent bank (MAE -> Maybank), a bank's pots."""
    out: list[str] = []
    for k in keys:
        parent = (inst.get(k) or {}).get("parent")
        out += [parent] if parent else []
        out += [x["id"] for x in inst.all_() if x.get("parent") in (k, parent) and x["id"] != k]
    return list(dict.fromkeys(out))


def _other_account(parsed: dict[str, Any], acc: dict[str, Any], accounts: list[dict[str, Any]],
                   country: str | None) -> dict[str, Any] | None:  # fmt: skip
    """The person's own account at the other end of a transfer: by the digits the alert gives
    for the other side, else the bank the other side names ("… to LEE's Ryt Bank account")."""
    usable = [a for a in accounts if not a.get("archived") and a["id"] != acc["id"]]
    if parsed.get("other_card"):
        hit = [a for a in usable if parsed["other_card"] in (a.get("cards") or [])]
        if len(hit) == 1:
            return hit[0]
    mine = (inst.of_account(acc, country) or {}).get("id")
    for x in inst.find(parsed.get("merchant") or "", country):
        if x["id"] == mine:
            continue
        hit = [a for a in usable if (i := inst.of_account(a, country)) and i["id"] == x["id"]]
        if len(hit) == 1:
            return hit[0]
    return None


def local_today(ctx: Ctx, at: datetime | None = None) -> date:
    """The day it is (or was, at `at`) where the person is: never the server's UTC date,
    which is yesterday until 8 am in Malaysia."""
    t = _aware(at) if at else _aware(utcnow())
    return (t.astimezone(UTC) + timedelta(hours=ctx.settings.tz_offset_hours)).date()


def _ref(user_id: int, parsed: dict[str, Any]) -> str:
    who = re.sub(r"[^A-Z0-9]", "", (parsed.get("merchant") or "").upper())[:30]
    key = f"{user_id}|{parsed['date']}|{parsed['amount']:.2f}|{who}|{parsed.get('card') or ''}"
    return "c" + hashlib.sha256(key.encode()).hexdigest()[:24]


async def _remember(link: CaptureLink | None, event: dict[str, Any]) -> None:
    if link is None:
        return
    now = utcnow().timestamp()
    ev = [{**event, "at": now}, *(link.recent or {}).get("events", [])]
    # Never grows without end: only the last 30 days, at most the newest 100.
    ev = [e for e in ev if float(e.get("at") or 0) >= now - KEEP_DAYS * 86400][:KEEP_EVENTS]
    # Keep the other things kept here (test and phone times): only the events list changes.
    link.recent = {**(link.recent or {}), "events": ev}


async def clear_events(ctx: Ctx, user: User, base_url: str) -> dict[str, Any]:
    """DELETE /api/capture/alerts: empty the captured-alert log (the transactions stay)."""
    link = await link_of(ctx, user)
    if link is None:
        raise NotFound("Turn on automatic transactions first")
    link.recent = {**(link.recent or {}), "events": []}
    await ctx.db.commit()
    return _out(ctx, link, base_url)


TEST_SOURCES = {"phone", "web", "link"}


async def record_test(ctx: Ctx, link: CaptureLink, source: str) -> dict[str, Any]:
    """A test alert: proves the path from the phone (or this page) to the link works. Nothing is added."""
    source = source if source in TEST_SOURCES else "link"
    now = utcnow().timestamp()
    await _remember(link, {"source": source, "result": "test", "text": "Test alert received"})
    extra = {"tested_at": now, "tested_from": source}
    if source == "phone":
        extra["phone_at"] = now
    link.recent = {**(link.recent or {}), **extra}
    await ctx.db.commit()
    return {"test": True, "ok": True, "source": source, "at": now}


async def test_alert(ctx: Ctx, user: User) -> dict[str, Any]:
    """POST /api/capture/test from the app (a browser can't reach the phone's listener)."""
    link = await link_of(ctx, user)
    if link is None:
        raise NotFound("Turn on automatic transactions first")
    return await record_test(ctx, link, "web")


def _mark_synced(
    raw_accounts: list[Item], acc_id: int, text: str, now: Any, inst_id: str | None = None
) -> None:
    """The account an alert landed on: when it last synced and, when the person turned on
    "Auto-update wallet balance" for it, the balance the alert reported (the app reconciles).
    An account with no bank picked yet keeps the one the alert came from."""
    raw = next((a for a in raw_accounts if a.id == acc_id), None) if acc_id else None
    if raw is None:
        return
    data = {**(raw.data or {}), "synced_at": now.isoformat()}
    if inst_id and not data.get("inst") and inst.get(inst_id):
        data["inst"] = inst_id
    bal = alerts.reported_balance(text) if data.get("auto_balance") else None
    if bal is not None:
        data["reported_balance"], data["reported_at"] = bal, now.isoformat()
    raw.data = data
    raw.updated_at = now


# ── adding one ─────────────────────────────────────────────────────────────
async def ingest(ctx: Ctx, user: User, text: str, *, source: str, title: str = "", app: str = "",
                 card_name: str = "", link: CaptureLink | None = None, account: int | None = None,
                 today: date | None = None, notify: bool = True, sent_at: datetime | None = None) -> dict[str, Any]:  # fmt: skip
    """Read one alert and add it. Never raises for an alert that isn't a transaction.
    `sent_at`: when the phone saw the notification (it may reach us much later)."""
    today = today or local_today(ctx, sent_at)
    cid = require_couple(user)
    parsed = alerts.parse(text, title=title, app=app, today=today)
    excerpt = re.sub(r"\s+", " ", f"{title} {text}" if title and title not in text else text).strip()[:140]
    if parsed is None:
        await _remember(link, {"source": source, "result": "ignored", "text": excerpt})
        await ctx.db.commit()
        return {"added": False, "reason": "That doesn't look like a payment or transfer"}
    # Only the user's own (and joint) accounts: an alert from this phone can never
    # land on, or update the balance of, the partner's account.
    raw_accounts = [
        a
        for a in await _visible_items(ctx, user, "account")
        if a.user_id == user.id or (a.data or {}).get("joint")
    ]
    accounts = [_plain(a) for a in raw_accounts]
    cfg = await _cfg(ctx, user)
    base_cur = (cfg.data or {}).get("base_currency") if cfg else None
    country = alerts_country(parsed) or inst.COUNTRY_OF_CURRENCY.get(base_cur or "")
    if account:
        acc = next((a for a in accounts if a["id"] == account), None)
        why = "the account you picked" if acc else ""
    else:
        acc, why = _pick_account(parsed, card_name, accounts, link.account_id if link else None, country)
    acc_id = acc["id"] if acc else 0
    ref = _ref(user.id, parsed)
    expenses = await _visible_items(ctx, user, "expense")
    existing = [_plain(i) for i in expenses]
    now = utcnow()
    at = parsed.get("at") or sent_at or now
    # An account found by its bank's name keeps that bank, so later alerts find it directly.
    found_inst = (inst.of_account(acc, country) or {}).get("id") if acc and not acc.get("inst") else None
    synced_inst = found_inst if found_inst and found_inst == parsed.get("inst") else None
    # The same alert again (the notification and the email of one purchase).
    for x in existing:
        if ref in (x.get("capture_ref"), x.get("pair_ref")):
            _mark_synced(raw_accounts, acc_id, text, now, synced_inst)
            await _remember(link, {"source": source, "result": "duplicate", "text": excerpt})
            await ctx.db.commit()
            return {"added": False, "duplicate": True, "id": x["id"], "reason": "Already added"}
    # …or worded differently by another source a few minutes apart.
    soon = utcnow() - timedelta(minutes=30)
    for i in expenses:
        d = i.data or {}
        signed = float(d.get("amount") or 0) * (1 if d.get("type") == "income" else -1)
        if (d.get("captured") and d.get("captured") != source and d.get("date") == parsed["date"].isoformat()
                and abs(signed - parsed["amount"]) < 0.005 and i.created_at and _aware(i.created_at) >= soon):  # fmt: skip
            _mark_synced(raw_accounts, acc_id, text, now, synced_inst)
            await _remember(link, {"source": source, "result": "duplicate", "text": excerpt, "id": i.id})
            await ctx.db.commit()
            return {"added": False, "duplicate": True, "id": i.id, "reason": "Already added"}
    # Money moved between the person's own wallets: one transfer, both sides paired.
    # Money in from your own name ("You've received RM5.00 from LEE JENNSEN") is one too,
    # even when the bank doesn't say "transfer".
    other = _other_account(parsed, acc, accounts, country) if acc else None
    own_card = bool(other and parsed.get("other_card") and parsed["other_card"] in (other.get("cards") or []))
    if (
        acc
        and (parsed.get("transfer") or parsed["amount"] > 0)
        and (own_card or alerts.is_own_name(parsed["merchant"], _own_names(user, cfg, raw_accounts)))
    ):
        return await _self_transfer(ctx, user, cid, parsed, acc, accounts, raw_accounts, expenses, ref, at,
                                    text=text, excerpt=excerpt, source=source, link=link, why=why, cur=base_cur,
                                    inst_id=synced_inst, notify=notify, other=other)  # fmt: skip
    desc = parsed["merchant"] or excerpt
    rules = (cfg.data or {}).get("import_rules", []) if cfg else []
    all_acc = _with_patterns(accounts, acc or {}, country)
    line = {"date": parsed["date"], "desc": desc, "amount": parsed["amount"], "balance": None}
    pv = st.preview([line], existing, acc_id, rules, all_acc)[0]
    # Typed in already (same account, same amount, within 3 days): link, don't add again.
    if acc and pv["status"] == "match" and pv.get("match"):
        x = next(i for i in expenses if i.id == pv["match"]["id"])
        if x.user_id == user.id:  # the partner's own record (on a joint account) is only read, never marked
            x.data = {**(x.data or {}), "capture_ref": ref}
            x.updated_at = now
        _mark_synced(raw_accounts, acc_id, text, now, synced_inst)
        await _remember(link, {"source": source, "result": "linked", "text": excerpt, "id": x.id})
        await ctx.db.commit()
        return {"added": False, "linked": x.id, "reason": "Matched a transaction you already added"}
    amount = parsed["amount"]
    cur = parsed["currency"] or (acc or {}).get("currency") or base_cur
    typ = (
        pv.get("type")
        if pv.get("type") in ("expense", "income", "transfer")
        else ("income" if amount > 0 else "expense")
    )
    doc: dict[str, Any] = {
        "type": typ, "amount": abs(amount), "title": desc[:200], "date": parsed["date"].isoformat(), "cat": pv.get("cat"),
        "split": "mine", "capture_ref": ref, "captured": source, "occurred_at": _iso(at),
    }  # fmt: skip
    if cur:
        doc["currency"] = cur
    acc_private = bool(acc and acc.get("private") and not acc.get("joint"))
    private = acc_private
    to = next((a for a in accounts if a["id"] == pv.get("to_account")), None) if typ == "transfer" else None
    if typ == "transfer" and acc and to:
        doc["account"], doc["to_account"] = (acc_id, to["id"]) if amount < 0 else (to["id"], acc_id)
        doc["cat"] = doc["cat"] or "Savings"
        private = acc_private and bool(to.get("private")) and not to.get("joint")
    else:
        if typ == "transfer":
            doc["type"] = "income" if amount > 0 else "expense"
            doc["cat"] = "Transfer"
        if doc["type"] == "income" and amount < 0:
            doc["type"] = "expense"
        if doc["type"] == "expense" and amount > 0:
            doc["type"] = "income"
        if acc:
            doc["account"] = acc_id
    item = Item(couple_id=cid, user_id=user.id, kind="expense", private=private, data=_check(ctx, "expense", doc),
                created_at=now, updated_at=now)  # fmt: skip
    ctx.db.add(item)
    if link is not None:
        link.count = (link.count or 0) + 1
        link.last_used_at = now
    await ctx.db.flush()
    _mark_synced(raw_accounts, acc_id, text, now, synced_inst)
    await _remember(link, {"source": source, "result": "added", "text": excerpt, "id": item.id})
    await ctx.db.commit()
    await notify_couple(ctx, cid, {"t": "items", "kind": "expense", "by": user.id, "action": "reload"})
    money = f"{cur + ' ' if cur else ''}{abs(amount):,.2f}"
    where = f" · {acc['name']}" if acc else ""
    if notify:
        verb = "Received" if doc["type"] == "income" else "Moved" if doc["type"] == "transfer" else "Spent"
        await push.notify_self(ctx, user, f"{verb} {money}", f"{desc[:60]}{f' · {doc['cat']}' if doc.get('cat') else ''}{where}",
                               url="/#/finance/tx", tag=f"capture-{item.id}")  # fmt: skip
    return {"added": True, "id": item.id, "type": doc["type"], "amount": abs(amount), "currency": cur, "title": doc["title"],
            "cat": doc.get("cat"), "account": acc_id or None, "account_name": acc["name"] if acc else None, "why": why,
            "date": doc["date"]}  # fmt: skip


def _aware(t: Any) -> Any:
    return t if t.tzinfo else t.replace(tzinfo=UTC)


def _iso(t: datetime) -> str:
    return _aware(t).astimezone(UTC).isoformat(timespec="seconds")


def _moved_at(i: Item) -> datetime | None:
    """When a captured transaction happened: the time its alert gave, else when it arrived."""
    raw = (i.data or {}).get("occurred_at")
    if raw:
        try:
            return _aware(datetime.fromisoformat(raw))
        except ValueError:
            pass
    return _aware(i.created_at) if i.created_at else None


def _own_names(user: User, cfg: Item | None, raw_accounts: list[Item]) -> list[str]:
    """The names a bank might print for the person: their name, the names they listed in
    finance settings, and the holder names on their own wallets."""
    prof = user.profile or {}
    names = [user.display_name or "", *(str(prof.get(k) or "") for k in ("full_name", "legal_name"))]
    names += [str(n) for n in ((cfg.data or {}).get("own_names") or [] if cfg else [])]
    names += [str((a.data or {}).get("holder") or "") for a in raw_accounts if a.user_id == user.id]
    return [n for n in names if n.strip()]


async def _self_transfer(ctx: Ctx, user: User, cid: int, parsed: dict[str, Any], acc: dict[str, Any],
                         accounts: list[dict[str, Any]], raw_accounts: list[Item], expenses: list[Item], ref: str,
                         at: datetime, *, text: str, excerpt: str, source: str, link: CaptureLink | None, why: str,
                         cur: str | None, inst_id: str | None, notify: bool,
                         other: dict[str, Any] | None = None) -> dict[str, Any]:  # fmt: skip
    """One side of a move between the person's own wallets. If the other side's alert is
    already here (same amount, within 30 minutes), the two become one transfer; else this
    side is kept as a transfer, with the other side's account when the alert names it
    (`other`), or waiting for the other side's alert.

    Money out always leaves `account` and arrives in `to_account`: the account this alert
    is about is the one side, never the other (its digits are the other side's)."""
    amount, acc_id, now = parsed["amount"], acc["id"], utcnow()
    out = amount < 0
    money = abs(amount)
    for i in expenses:
        d = i.data or {}
        if (
            i.user_id != user.id  # only ever pair with the person's own half
            or not d.get("captured")
            or d.get("type") != "transfer"
            or abs(float(d.get("amount") or 0) - money) >= 0.005
        ):
            continue
        t = _moved_at(i)
        if t is None or abs(t - _aware(at)) > PAIR_WINDOW:
            continue
        # Already complete from the other side's alert, which named this account: this alert
        # is the same money arriving (or leaving), not a second transfer.
        if (
            (d.get("account") if out else d.get("to_account")) == acc_id
            and not d.get("pair_ref")
            and d.get("account")
            and d.get("to_account")
        ):
            i.data = _check(ctx, "expense", {**d, "pair_ref": ref})
            i.updated_at = now
            _mark_synced(raw_accounts, acc_id, text, now, inst_id)
            await _remember(link, {"source": source, "result": "paired", "text": excerpt, "id": i.id})
            await ctx.db.commit()
            return {"added": False, "paired": i.id, "id": i.id, "type": "transfer", "amount": money,
                    "currency": d.get("currency") or cur, "title": d.get("title"), "account": d.get("account"),
                    "to_account": d.get("to_account"), "account_name": acc["name"], "why": why, "date": d.get("date")}  # fmt: skip
        # The other side: money in somewhere else when this is money out, and the reverse.
        waiting = d.get("to_account") if out else d.get("account")
        if not waiting or waiting == acc_id or (d.get("account") if out else d.get("to_account")):
            continue
        pair = {
            **d,
            ("account" if out else "to_account"): acc_id,
            "pair_ref": ref,
            "occurred_at": _iso(min(t, _aware(at))),
        }
        i.data = _check(ctx, "expense", pair)
        i.updated_at = now
        _mark_synced(raw_accounts, acc_id, text, now, inst_id)
        if link is not None:
            link.count, link.last_used_at = (link.count or 0) + 1, now
        await _remember(link, {"source": source, "result": "paired", "text": excerpt, "id": i.id})
        await ctx.db.commit()
        await notify_couple(ctx, cid, {"t": "items", "kind": "expense", "by": user.id, "action": "reload"})
        names = {a["id"]: a["name"] for a in accounts}
        route = f"{names.get(pair.get('account'), '?')} → {names.get(pair.get('to_account'), '?')}"
        c = pair.get("currency") or cur
        if notify:
            await push.notify_self(ctx, user, f"Moved {c + ' ' if c else ''}{money:,.2f}", route, url="/#/finance/tx",
                                   tag=f"capture-{i.id}")  # fmt: skip
        return {"added": False, "paired": i.id, "id": i.id, "type": "transfer", "amount": money, "currency": c,
                "title": pair.get("title"), "account": pair.get("account"), "to_account": pair.get("to_account"),
                "account_name": acc["name"], "why": why, "date": pair.get("date")}  # fmt: skip
    c = parsed["currency"] or acc.get("currency") or cur
    doc: dict[str, Any] = {
        "type": "transfer", "amount": money, "title": f"Transfer · {parsed['merchant']}"[:200],
        "date": parsed["date"].isoformat(), "cat": "Transfer", "split": "mine", "capture_ref": ref, "captured": source,
        "occurred_at": _iso(at), ("account" if out else "to_account"): acc_id,
    }  # fmt: skip
    if other is not None:
        doc["to_account" if out else "account"] = other["id"]
    if c:
        doc["currency"] = c
    private = bool(acc.get("private") and not acc.get("joint"))
    if other is not None:
        private = private and bool(other.get("private")) and not other.get("joint")
    item = Item(couple_id=cid, user_id=user.id, kind="expense", private=private, data=_check(ctx, "expense", doc),
                created_at=now, updated_at=now)  # fmt: skip
    ctx.db.add(item)
    if link is not None:
        link.count, link.last_used_at = (link.count or 0) + 1, now
    await ctx.db.flush()
    _mark_synced(raw_accounts, acc_id, text, now, inst_id)
    await _remember(link, {"source": source, "result": "added", "text": excerpt, "id": item.id})
    await ctx.db.commit()
    await notify_couple(ctx, cid, {"t": "items", "kind": "expense", "by": user.id, "action": "reload"})
    if notify:
        route = (
            f"{acc['name']} → {other['name']}"
            if other and out
            else f"{other['name']} → {acc['name']}"
            if other
            else ""
        )
        await push.notify_self(ctx, user, f"Moved {c + ' ' if c else ''}{money:,.2f}",
                               route or f"{'From' if out else 'Into'} {acc['name']} · your own transfer", url="/#/finance/tx",
                               tag=f"capture-{item.id}")  # fmt: skip
    return {"added": True, "id": item.id, "type": "transfer", "amount": money, "currency": c, "title": doc["title"],
            "cat": "Transfer", "account": acc_id, "to_account": doc.get("to_account"), "account_name": acc["name"], "why": why, "date": doc["date"]}  # fmt: skip


def alerts_country(parsed: dict[str, Any]) -> str | None:
    if parsed.get("inst") and (i := inst.get(parsed["inst"])):
        return i.get("country") or None
    return inst.COUNTRY_OF_CURRENCY.get(parsed.get("currency") or "")


def read_only(text: str, today: date | None = None) -> dict[str, Any] | None:
    """What an alert would add, without adding it (for "Try it")."""
    p = alerts.parse(text, today=today)
    return {**p, "date": p["date"].isoformat()} if p else None


# ── from outside: the link and the email worker ────────────────────────────
async def _by_token(ctx: Ctx, token: str) -> tuple[CaptureLink, User]:
    if not re.fullmatch(r"[a-z0-9]{16,40}", token or ""):
        raise NotFound("Unknown link")
    link = await ctx.db.scalar(select(CaptureLink).where(CaptureLink.token == token))
    user = await ctx.db.get(User, link.user_id) if link else None
    if link is None or user is None or user.disabled or not user.couple_id:
        raise NotFound("Unknown link")
    if not await ctx.limiter.hit(f"capture:{link.id}", limit=PER_HOUR, window_s=3600):
        raise TooMany("Too many alerts this hour")
    return link, user


async def hook(ctx: Ctx, token: str, body: dict[str, Any]) -> dict[str, Any]:
    """POST /hooks/capture/<token>: {text, title?, app?} from the Android app or anything
    else, or {merchant, amount, card} from an iPhone Shortcut's Wallet transaction."""
    link, user = await _by_token(ctx, token)
    if body.get("test") in (True, "1", "true", 1):
        return await record_test(ctx, link, str(body.get("source") or "link"))
    if body.get("source") == "notification":
        link.recent = {**(link.recent or {}), "phone_at": utcnow().timestamp()}
    text = str(body.get("text") or body.get("body") or body.get("message") or "")[:5000]
    card = str(body.get("card") or "")[:60]
    source = str(body.get("source") or "")[:20]
    if not text and (body.get("amount") or body.get("merchant")):
        text, source = alerts.from_wallet(body), source or "wallet"
    if not text.strip():
        raise BadRequest("Send the alert's text")
    return await ingest(ctx, user, text, title=str(body.get("title") or "")[:200], app=str(body.get("app") or "")[:100],
                        card_name=card, source=source or ("notification" if body.get("app") else "link"), link=link,
                        sent_at=_sent_at(body.get("when")))  # fmt: skip


def _sent_at(when: Any) -> datetime | None:
    """The phone's time for the notification (seconds), when it is a believable one."""
    try:
        t = datetime.fromtimestamp(float(when), UTC)
    except (TypeError, ValueError, OverflowError, OSError):
        return None
    return t if abs(t - _aware(utcnow())) < timedelta(days=3) else None


def _mail_text(raw: bytes) -> tuple[str, str, str]:
    """(from, subject, plain text) of an email."""
    msg = email.message_from_bytes(raw, policy=email.policy.default)
    sender = str(msg.get("from") or "")
    subject = str(msg.get("subject") or "")
    part = msg.get_body(preferencelist=("plain", "html"))
    body = ""
    if part is not None:
        try:
            body = part.get_content()
        except (LookupError, ValueError):
            body = (part.get_payload(decode=True) or b"").decode("utf-8", "replace")
        if part.get_content_type() == "text/html":
            body = re.sub(r"(?is)<(script|style|head).*?</\1>", " ", body)
            body = re.sub(r"(?i)<br\s*/?>|</(p|div|tr|li|h\d)>", "\n", body)
            body = re.sub(r"(?i)</t[dh]>", " ", body)
            body = html.unescape(re.sub(r"<[^>]+>", " ", body))
    body = re.sub(r"[ \t\xa0]+", " ", body)
    body = re.sub(r"\n\s*\n+", "\n", body).strip()
    return sender, subject, body[:8000]


async def email_hook(ctx: Ctx, secret: str, to: str, raw: bytes) -> dict[str, Any]:
    """POST /hooks/email from the email worker: an alert forwarded to <token>@domain."""
    want = ctx.settings.email_hook_secret
    if not want or not secrets.compare_digest(secret or "", want):
        raise NotFound("Not found")
    local = (to or "").split("@", 1)[0].lower().split("+", 1)[0]
    link, user = await _by_token(ctx, local)
    sender, subject, body = _mail_text(raw[:2_000_000])
    # Gmail and Outlook first send a confirmation to a new forwarding address: pass it on.
    if re.search(
        r"forwarding-noreply@google\.com|Forwarding Confirmation|confirm.*forward|verify.*forward",
        f"{sender} {subject}",
        re.I,
    ):
        code = re.search(r"\b(\d{6,9})\b", f"{subject} {body}")
        url = re.search(r"https://mail(?:-settings)?\.google\.com/\S+", body)
        note = f"Confirmation code {code.group(1)}" if code else "Open it to confirm forwarding"
        await _remember(link, {"source": "email", "result": "confirm", "text": f"{subject[:80]} · {note}",
                               "link": url.group(0)[:500] if url else None, "code": code.group(1) if code else None})  # fmt: skip
        await ctx.db.commit()
        await push.notify_self(
            ctx,
            user,
            "Email forwarding",
            f"{note} (from {sender[:60]})",
            url="/#/finance/accounts",
            tag="capture-confirm",
        )
        return {"added": False, "confirm": True}
    return await ingest(ctx, user, body, title=subject, source="email", link=link)


async def paste(ctx: Ctx, user: User, text: str, account: int | None) -> dict[str, Any]:
    """Text you pasted or shared into the app (an SMS, a notification, an email)."""
    if not (text or "").strip():
        raise BadRequest("Paste the alert's text")
    res = await ingest(
        ctx, user, text[:5000], source="paste", link=await link_of(ctx, user), account=account, notify=False
    )
    return res
