"""Chat messages: send, edit, react, pin, star, polls, view once, receipts,
disappearing messages, scheduling and export.

Rules follow what people expect from WhatsApp:
* edit your own text for 15 minutes; delete for everyone for 48 hours;
  "delete for me" just hides it on your side
* ✓ sent, ✓✓ delivered (the partner's device received it), read (they opened
  the chat). Turning read receipts off hides them both ways.
* pins last 24 hours, 7 days or 30 days; stars are private to each person
* disappearing messages: new messages expire after the chat's timer; "keep in
  chat" saves one
* view once: the recipient can open the file a single time; afterwards nobody
  can load it
"""

from __future__ import annotations

import re
from datetime import timedelta
from typing import Any

from sqlalchemy import and_, delete, or_, select, update
from sqlalchemy.exc import IntegrityError

from meowfee.core import textsearch
from meowfee.core.errors import BadRequest, Forbidden, NotFound
from meowfee.core.time import aware, epoch, from_epoch, utcnow
from meowfee.db import Couple, Media, Message, ScheduledMessage, User
from meowfee.schemas.api import MessageIn, MessagePatch

from .context import Ctx
from .people import member_ids, partner_of, require_couple

EDIT_WINDOW = timedelta(minutes=15)
UNSEND_WINDOW = timedelta(hours=48)
PIN_DURATIONS = {"24h": timedelta(hours=24), "7d": timedelta(days=7), "30d": timedelta(days=30)}
DISAPPEAR_CHOICES = (0, 86_400, 7 * 86_400, 90 * 86_400)
FILE_KINDS = {"voice": ("audio/",), "video": ("video/",), "file": ("",), "photo": ("image/",)}
URL_RE = re.compile(r"https?://[^\s<>\"']+", re.I)
EFFECTS = ("confetti", "hearts", "fireworks", "balloons", "snow", "kisses", "stars", "petals")
TEXT_STICKER_STYLES = re.compile(r"^[a-z0-9-]{1,20}$")
STICKER_ID = re.compile(r"^[a-z0-9_-]{1,30}$")
ALBUM_ID = re.compile(r"^[A-Za-z0-9_-]{4,40}$")
MAX_PINS = 3  # like WhatsApp: pinning a fourth replaces the oldest
LIBRARY_MAX = 300
SEARCH_KINDS = (
    "text",
    "photo",
    "video",
    "file",
    "poll",
    "event",
    "checklist",
    "gif",
    "sticker",
    "location",
    "nudge",
)


# ── output ─────────────────────────────────────────────────────────────────
def _receipts_on(u: User | None) -> bool:
    return u is None or (u.profile or {}).get("read_receipts", True) is not False


def out(m: Message, viewer_id: int, show_read: bool = True) -> dict[str, Any]:
    """A message as `viewer_id` sees it."""
    meta = dict(m.meta or {})
    starred = viewer_id in (meta.pop("starred", None) or [])
    meta.pop("hidden", None)
    pin = meta.get("pin")
    if pin and pin.get("until", 0) < utcnow().timestamp():
        meta.pop("pin")
    return {
        "id": m.id,
        "couple_id": m.couple_id,
        "user_id": m.user_id,
        "kind": m.kind,
        "body": m.body,
        "meta": meta,
        "starred": starred,
        "created_at": epoch(m.created_at),
        "delivered_at": epoch(m.delivered_at),
        "read_at": epoch(m.read_at) if show_read else None,
        "expires_at": epoch(m.expires_at),
        "client_id": m.client_id,
    }


async def _people(ctx: Ctx, couple_id: int) -> list[User]:
    return list(await ctx.db.scalars(select(User).where(User.couple_id == couple_id)))


async def broadcast(ctx: Ctx, m: Message, t: str) -> None:
    """Send `m` to each member, shaped for them (receipts, stars, hidden)."""
    people = await _people(ctx, m.couple_id)
    both_receipts = all(_receipts_on(p) for p in people)
    for p in people:
        if p.id in ((m.meta or {}).get("hidden") or []):
            await ctx.hub.send([p.id], {"t": "msg_hide", "id": m.id})
            continue
        await ctx.hub.send([p.id], {"t": t, "msg": out(m, p.id, both_receipts)})


async def _get(ctx: Ctx, user: User, message_id: int) -> Message:
    m = await ctx.db.scalar(
        select(Message).where(Message.id == message_id, Message.couple_id == require_couple(user))
    )
    if not m or (m.expires_at and aware(m.expires_at) <= utcnow()):
        raise NotFound("Message not found")
    return m


def _visible(user: User):
    now = utcnow()
    return (
        Message.couple_id == require_couple(user),
        or_(Message.expires_at.is_(None), Message.expires_at > now),
    )


def _like_escape(q: str) -> str:
    return q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


# ── reading ────────────────────────────────────────────────────────────────
def _in_thread(m: Message, user: User, thread: str, single: bool) -> bool:
    """Notes are your own private thread; the partner chat never shows them. On your own
    the chat *is* your notes (older notes from then aren't marked)."""
    note = bool((m.meta or {}).get("note"))
    if thread == "notes":
        return m.user_id == user.id and (note or single)
    return single or not note


async def _single(ctx: Ctx, user: User) -> bool:
    return len(await _people(ctx, require_couple(user))) < 2


async def page(
    ctx: Ctx,
    user: User,
    before: int,
    limit: int,
    q: str,
    *,
    after: int = 0,
    kind: str = "",
    starred: bool = False,
    sender: str = "",
    thread: str = "chat",
) -> list[dict[str, Any]]:
    """Messages newest-first window, returned oldest-first.

    kind: media (photos & videos) | voice | file | link | pinned. Filters skip hidden messages.
    thread: "chat" (with your partner) or "notes" (your private notes to yourself).
    """
    limit = max(1, min(limit, 200))
    stmt = select(Message).where(*_visible(user))
    if before:
        stmt = stmt.where(Message.id < before)
    if after:
        stmt = stmt.where(Message.id > after)
    if q:
        alternatives = []
        for words in textsearch.terms(q):
            alternatives.append(
                and_(*(Message.search_text.like(f"%{_like_escape(w)}%", escape="\\") for w in words))
            )
        if not alternatives:
            return []
        stmt = stmt.where(Message.kind.in_(SEARCH_KINDS), or_(*alternatives))
    if sender == "me":
        stmt = stmt.where(Message.user_id == user.id)
    elif sender == "them":
        stmt = stmt.where(Message.user_id != user.id)
    if kind == "media":
        stmt = stmt.where(Message.kind.in_(("photo", "video")))
    elif kind in ("voice", "file", "poll", "event", "checklist", "gif", "sticker"):
        stmt = stmt.where(Message.kind == kind)
    elif kind == "link":
        stmt = stmt.where(
            Message.kind == "text", or_(Message.body.ilike("%http://%"), Message.body.ilike("%https://%"))
        )
    order = Message.id.asc() if after else Message.id.desc()
    people = await _people(ctx, user.couple_id)
    single = len(people) < 2
    if thread == "notes" and not single:
        stmt = stmt.where(Message.user_id == user.id)
    # Over-fetch so hidden/starred/thread filtering still fills the page.
    rows = list(
        await ctx.db.scalars(
            stmt.order_by(order).limit(
                limit * 3 if (starred or kind) else limit * 4 + 50 if not single else limit + 50
            )
        )
    )
    show_read = all(_receipts_on(p) for p in people)
    keep = []
    now = utcnow().timestamp()
    for m in rows:
        meta = m.meta or {}
        if user.id in (meta.get("hidden") or []):
            continue
        if not _in_thread(m, user, thread, single):
            continue
        if starred and user.id not in (meta.get("starred") or []):
            continue
        if kind == "pinned" and not (meta.get("pin") and meta["pin"].get("until", 0) > now):
            continue
        keep.append(m)
        if len(keep) >= limit:
            break
    if not after:
        keep.reverse()
    return [out(m, user.id, show_read) for m in keep]


async def around(
    ctx: Ctx, user: User, message_id: int, span: int = 30, thread: str = "chat"
) -> list[dict[str, Any]]:
    """Messages around one (for jumping to a reply, a pin or a search result)."""
    target = await _get(ctx, user, message_id)
    older = await page(ctx, user, target.id + 1, span, "", thread=thread)
    newer = await page(ctx, user, 0, span, "", after=target.id, thread=thread)
    return older + newer


async def at_date(ctx: Ctx, user: User, ts: float, thread: str = "chat") -> int | None:
    """The first visible message on or after a moment (for "jump to date")."""
    when = from_epoch(ts)
    single = await _single(ctx, user)
    rows = await ctx.db.scalars(
        select(Message).where(*_visible(user), Message.created_at >= when).order_by(Message.id).limit(200)
    )
    for m in rows:
        if user.id not in ((m.meta or {}).get("hidden") or []) and _in_thread(m, user, thread, single):
            return m.id
    last = await ctx.db.scalar(select(Message.id).where(*_visible(user)).order_by(Message.id.desc()).limit(1))
    return last


# ── sending ────────────────────────────────────────────────────────────────
async def _couple_settings(ctx: Ctx, cid: int) -> dict[str, Any]:
    c = await ctx.db.get(Couple, cid)
    return dict((c.settings if c else None) or {})


def _clean_preview(p: Any, body: str) -> dict[str, Any] | None:
    if not isinstance(p, dict) or not isinstance(p.get("url"), str) or p["url"] not in URL_RE.findall(body):
        return None
    out = {"url": p["url"][:600]}
    for k, n in (("title", 200), ("description", 300), ("site", 80)):
        if isinstance(p.get(k), str) and p[k].strip():
            out[k] = p[k].strip()[:n]
    return out if len(out) > 1 else None


async def _attach(ctx: Ctx, user: User, kind: str, meta: dict[str, Any]) -> dict[str, Any]:
    """Check a file belongs to this couple and matches the kind; return safe meta.

    Stickers and GIFs may reuse a file from the couple's shared library (so
    either of you can send it); everything else must be your own upload."""
    name = meta.get("file")
    if not isinstance(name, str):
        raise BadRequest("Missing file")
    media = await ctx.db.get(Media, name)
    if not media or media.couple_id != user.couple_id:
        raise BadRequest("Unknown file")
    if media.user_id != user.id and not (
        kind in ("sticker", "gif") and await _in_library(ctx, media.couple_id, name)
    ):
        raise BadRequest("Unknown file")
    if not media.content_type.startswith(FILE_KINDS.get(kind, ("image/",))):
        raise BadRequest("That file doesn't match the message type")
    safe: dict[str, Any] = {
        "file": name,
        "mime": media.content_type,
        "size": media.size,
        "name": media.name or "",
    }
    if kind in ("voice", "video") and isinstance(meta.get("duration"), int | float):
        safe["duration"] = max(0.0, min(float(meta["duration"]), 6 * 3600))
    if kind == "voice" and isinstance(meta.get("peaks"), list):
        safe["peaks"] = [max(0, min(100, int(x))) for x in meta["peaks"][:96] if isinstance(x, int | float)]
    if (
        kind in ("photo", "video", "gif", "sticker")
        and isinstance(meta.get("w"), int)
        and isinstance(meta.get("h"), int)
    ):
        safe["w"], safe["h"] = max(1, min(meta["w"], 10_000)), max(1, min(meta["h"], 10_000))
    if kind in ("photo", "video") and isinstance(meta.get("album"), str) and ALBUM_ID.match(meta["album"]):
        safe["album"] = meta["album"]
    if kind == "photo" and meta.get("hd"):
        safe["hd"] = True
    if kind == "photo" and meta.get("doodle"):
        safe["doodle"] = True
    if kind == "video" and meta.get("round"):
        safe["round"] = True
    if kind == "gif" and isinstance(meta.get("title"), str):
        safe["title"] = meta["title"].strip()[:100]
    if meta.get("once") and kind in ("photo", "video", "voice"):
        safe["once"] = True
        media.once = True
    return safe


def _poll(meta: dict[str, Any]) -> dict[str, Any]:
    opts = [str(o).strip()[:100] for o in (meta.get("options") or []) if str(o).strip()]
    if not 2 <= len(opts) <= 12:
        raise BadRequest("A poll needs 2 to 12 options")
    if len(set(opts)) != len(opts):
        raise BadRequest("Poll options must be different")
    return {"options": opts, "multi": bool(meta.get("multi")), "votes": {}}


async def _sticker(ctx: Ctx, user: User, text: str, raw: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """Three kinds of sticker: a built-in pack sticker, a text sticker, or an
    image from the shared library. Plain emoji stickers (body only) still work."""
    if isinstance(raw.get("pack"), str) and isinstance(raw.get("id"), str):
        if not (STICKER_ID.match(raw["pack"]) and STICKER_ID.match(raw["id"])):
            raise BadRequest("Unknown sticker")
        label = text[:60]
        return label, {"pack": raw["pack"], "id": raw["id"]}
    if isinstance(raw.get("text"), str):
        words = raw["text"].strip()[:40]
        style = raw.get("style") if isinstance(raw.get("style"), str) else "bubble"
        if not words or not TEXT_STICKER_STYLES.match(style):
            raise BadRequest("Write something for the text sticker")
        return words, {"text": words, "style": style}
    if raw.get("file"):
        return text[:60], await _attach(ctx, user, "sticker", raw)
    if not text:
        raise BadRequest("Pick a sticker")
    return text[:16], {}


def _event(text: str, raw: dict[str, Any]) -> dict[str, Any]:
    if not text:
        raise BadRequest("Give the event a name")
    try:
        at = float(raw["at"])
    except (KeyError, TypeError, ValueError):
        raise BadRequest("Pick a date and time") from None
    meta: dict[str, Any] = {"at": at, "rsvp": {}}
    if raw.get("end") is not None:
        try:
            end = float(raw["end"])
        except (TypeError, ValueError):
            raise BadRequest("Bad end time") from None
        if end < at:
            raise BadRequest("The event ends before it starts")
        meta["end"] = end
    for k, n in (("place", 200), ("note", 1000)):
        if isinstance(raw.get(k), str) and raw[k].strip():
            meta[k] = raw[k].strip()[:n]
    if raw.get("all_day"):
        meta["all_day"] = True
    return meta


def _checklist(text: str, raw: dict[str, Any]) -> dict[str, Any]:
    if not text:
        raise BadRequest("Give the list a name")
    items = [str(i).strip()[:120] for i in (raw.get("items") or []) if str(i).strip()]
    if not 1 <= len(items) <= 50:
        raise BadRequest("A list needs 1 to 50 items")
    return {"items": [{"t": t, "done": None} for t in items]}


async def post(
    ctx: Ctx,
    user: User,
    kind: str,
    body: str,
    meta: dict[str, Any],
    *,
    client_id: str | None = None,
    push: bool = True,
) -> dict[str, Any]:
    cid = require_couple(user)
    if client_id:
        existing = await ctx.db.scalar(
            select(Message).where(Message.user_id == user.id, Message.client_id == client_id)
        )
        if existing:
            return out(existing, user.id)
    settings = await _couple_settings(ctx, cid)
    note = bool(meta.get("note"))
    ttl = 0 if note else int(settings.get("disappear") or 0)  # notes to yourself never disappear
    msg = Message(
        couple_id=cid,
        user_id=user.id,
        kind=kind,
        body=body[:4000],
        meta=meta,
        search_text=textsearch.message_text(kind, body[:4000], meta),
        client_id=client_id,
        expires_at=utcnow() + timedelta(seconds=ttl) if ttl and kind not in ("system", "call") else None,
    )
    if note:
        # Only you ever see a note: hidden from everyone else in the space, read already.
        others = [p.id for p in await _people(ctx, cid) if p.id != user.id]
        if others:
            msg.meta = {**meta, "hidden": sorted({*(meta.get("hidden") or []), *others})}
        msg.delivered_at = msg.read_at = utcnow()
        push = False
    ctx.db.add(msg)
    try:
        await ctx.db.commit()
    except IntegrityError:  # the same retry raced us
        await ctx.db.rollback()
        existing = await ctx.db.scalar(
            select(Message).where(Message.user_id == user.id, Message.client_id == client_id)
        )
        if existing:
            return out(existing, user.id)
        raise
    await broadcast(ctx, msg, "msg")
    if push:
        from . import push as pushes

        await pushes.notify_message(ctx, user, msg)
    return out(msg, user.id)


async def send(ctx: Ctx, user: User, body: MessageIn) -> dict[str, Any]:
    text = body.body.strip()
    kind = body.kind
    meta: dict[str, Any] = {}
    raw = dict(body.meta)
    if kind == "text":
        if not text:
            raise BadRequest("Empty message")
        if preview := _clean_preview(raw.get("preview"), text):
            meta["preview"] = preview
    elif kind in FILE_KINDS or kind == "gif":
        meta = await _attach(ctx, user, kind, raw)
    elif kind == "sticker":
        text, meta = await _sticker(ctx, user, text, raw)
    elif kind == "event":
        meta = _event(text, raw)
    elif kind == "checklist":
        meta = _checklist(text, raw)
    elif kind == "poll":
        if not text:
            raise BadRequest("Ask a question")
        meta = _poll(raw)
    elif kind == "location":
        try:
            meta = {"lat": float(raw["lat"]), "lng": float(raw["lng"])}
        except (KeyError, TypeError, ValueError):
            raise BadRequest("Missing location") from None
    elif kind == "call":
        meta = {k: raw[k] for k in ("video", "seconds", "missed") if k in raw}
    if body.reply_to:
        rid = body.reply_to.get("id")
        target = (
            await ctx.db.scalar(select(Message).where(Message.id == rid, Message.couple_id == user.couple_id))
            if isinstance(rid, int)
            else None
        )
        if target:
            meta["reply_to"] = {
                "id": target.id,
                "user_id": target.user_id,
                "kind": target.kind,
                "body": (target.body or "")[:120],
            }
    if body.forwarded:
        meta["forwarded"] = True
    if raw.get("effect") in EFFECTS and kind in ("text", "sticker", "gif", "photo", "nudge"):
        meta["effect"] = raw["effect"]
    # Your notes to yourself (on your own, everything you write here is one).
    if raw.get("note") or await _single(ctx, user):
        if kind in ("call", "nudge", "poll"):
            raise BadRequest("That doesn't go in your notes")
        meta["note"] = True
    return await post(ctx, user, kind, text, meta, client_id=body.client_id)


# ── changing ───────────────────────────────────────────────────────────────
async def change(ctx: Ctx, user: User, message_id: int, body: MessagePatch) -> dict[str, Any]:
    msg = await _get(ctx, user, message_id)
    meta = dict(msg.meta or {})
    now = utcnow()
    mine = msg.user_id == user.id
    if body.react is not None:
        reactions = dict(meta.get("reactions") or {})
        key = str(user.id)
        if body.react and reactions.get(key) != body.react:
            reactions[key] = body.react
        else:
            reactions.pop(key, None)
        meta["reactions"] = reactions
    if body.body is not None:
        if not mine or msg.kind != "text":
            raise Forbidden("You can only edit your own text messages")
        if now - aware(msg.created_at) > EDIT_WINDOW:
            raise Forbidden("Messages can be edited for 15 minutes after sending")
        if not body.body.strip():
            raise BadRequest("Empty message")
        msg.body = body.body.strip()[:4000]
        meta["edited"] = epoch(now)
        meta.pop("preview", None)
    if body.unsend:
        if not mine:
            raise Forbidden("Only the sender can delete for everyone")
        if now - aware(msg.created_at) > UNSEND_WINDOW:
            raise Forbidden("Messages can be deleted for everyone for 48 hours")
        if meta.get("file") and not await _in_library(ctx, msg.couple_id, meta["file"]):
            from . import media as media_svc

            await media_svc.delete_file(ctx, meta["file"])
        msg.kind, msg.body, meta = "unsent", "", {}
    if body.star is not None:
        stars = set(meta.get("starred") or [])
        stars.add(user.id) if body.star else stars.discard(user.id)
        meta["starred"] = sorted(stars)
    if body.hide:
        meta["hidden"] = sorted({*(meta.get("hidden") or []), user.id})
    if body.pin is not None:
        if body.pin:
            if body.pin not in PIN_DURATIONS:
                raise BadRequest("Pin for 24h, 7d or 30d")
            meta["pin"] = {"by": user.id, "until": epoch(now + PIN_DURATIONS[body.pin]), "at": epoch(now)}
            await _make_room_for_pin(ctx, msg)
        else:
            meta.pop("pin", None)
    if body.keep is not None:
        meta["kept"] = bool(body.keep)
        if body.keep:
            msg.expires_at = None
        else:
            ttl = int((await _couple_settings(ctx, msg.couple_id)).get("disappear") or 0)
            msg.expires_at = aware(msg.created_at) + timedelta(seconds=ttl) if ttl else None
    if body.vote is not None:
        if msg.kind != "poll":
            raise BadRequest("Not a poll")
        n = len(meta.get("options") or [])
        picks = sorted({i for i in body.vote if 0 <= i < n})
        if not meta.get("multi") and len(picks) > 1:
            raise BadRequest("Pick one option")
        votes = dict(meta.get("votes") or {})
        if picks:
            votes[str(user.id)] = picks
        else:
            votes.pop(str(user.id), None)
        meta["votes"] = votes
    if body.played and msg.kind == "voice" and not mine:
        meta["played"] = epoch(now)
    if body.rsvp is not None:
        if msg.kind != "event":
            raise BadRequest("Not an event")
        rsvp = dict(meta.get("rsvp") or {})
        if body.rsvp:
            rsvp[str(user.id)] = body.rsvp
        else:
            rsvp.pop(str(user.id), None)
        meta["rsvp"] = rsvp
    if body.check is not None or body.add_item is not None:
        if msg.kind != "checklist":
            raise BadRequest("Not a checklist")
        items = [dict(i) for i in meta.get("items") or []]
        if body.check is not None:
            if body.check >= len(items):
                raise BadRequest("No such item")
            it = items[body.check]
            it["done"] = None if it.get("done") else user.id
        if body.add_item is not None:
            if len(items) >= 50:
                raise BadRequest("A list can have up to 50 items")
            items.append({"t": body.add_item.strip()[:120], "done": None})
        meta["items"] = items
    msg.meta = meta
    msg.search_text = textsearch.message_text(msg.kind, msg.body, meta)
    await ctx.db.commit()
    await broadcast(ctx, msg, "msg_update")
    return out(msg, user.id)


async def _make_room_for_pin(ctx: Ctx, msg: Message) -> None:
    """Keep at most MAX_PINS live pins: unpin the oldest ones."""
    now = utcnow().timestamp()
    rows = list(
        await ctx.db.scalars(
            select(Message)
            .where(*_visible_couple(msg.couple_id), Message.id != msg.id)
            .order_by(Message.id.desc())
            .limit(2000)
        )
    )
    pinned = [m for m in rows if ((m.meta or {}).get("pin") or {}).get("until", 0) > now]
    pinned.sort(key=lambda m: (m.meta["pin"].get("at") or 0, m.id), reverse=True)
    for old in pinned[MAX_PINS - 1 :]:
        meta = dict(old.meta)
        meta.pop("pin", None)
        old.meta = meta
        await ctx.db.flush()
        await broadcast(ctx, old, "msg_update")


def _visible_couple(cid: int):
    return (Message.couple_id == cid, or_(Message.expires_at.is_(None), Message.expires_at > utcnow()))


async def info(ctx: Ctx, user: User, message_id: int) -> dict[str, Any]:
    m = await _get(ctx, user, message_id)
    people = await _people(ctx, m.couple_id)
    show = all(_receipts_on(p) for p in people)
    return {
        "sent": epoch(m.created_at),
        "delivered": epoch(m.delivered_at),
        "read": epoch(m.read_at) if show else None,
        "played": (m.meta or {}).get("played"),
        "edited": (m.meta or {}).get("edited"),
        "expires": epoch(m.expires_at),
        "receipts_hidden": not show,
    }


# ── receipts ───────────────────────────────────────────────────────────────
async def mark_delivered(ctx: Ctx, user: User, upto: int) -> None:
    res = await ctx.db.execute(
        update(Message)
        .where(
            Message.couple_id == require_couple(user),
            Message.user_id != user.id,
            Message.id <= upto,
            Message.delivered_at.is_(None),
        )
        .values(delivered_at=utcnow())
    )
    await ctx.db.commit()
    if res.rowcount:
        p = await partner_of(ctx, user)
        if p:
            await ctx.hub.send([p.id], {"t": "delivered", "upto": upto, "at": epoch(utcnow())})


async def mark_read(ctx: Ctx, user: User, upto: int) -> None:
    now = utcnow()
    await ctx.db.execute(
        update(Message)
        .where(
            Message.couple_id == require_couple(user),
            Message.user_id != user.id,
            Message.id <= upto,
            Message.delivered_at.is_(None),
        )
        .values(delivered_at=now)
    )
    await ctx.db.execute(
        update(Message)
        .where(
            Message.couple_id == require_couple(user),
            Message.user_id != user.id,
            Message.id <= upto,
            Message.read_at.is_(None),
        )
        .values(read_at=now)
    )
    await ctx.db.commit()
    p = await partner_of(ctx, user)
    if p:
        # Without read receipts on both sides, the partner only learns it was delivered.
        if _receipts_on(p) and _receipts_on(user):
            await ctx.hub.send([p.id], {"t": "read", "upto": upto, "at": epoch(now)})
        else:
            await ctx.hub.send([p.id], {"t": "delivered", "upto": upto, "at": epoch(now)})


async def unread_count(ctx: Ctx, user: User) -> int:
    from sqlalchemy import func

    return int(
        await ctx.db.scalar(
            select(func.count())
            .select_from(Message)
            .where(*_visible(user), Message.user_id != user.id, Message.read_at.is_(None))
        )
        or 0
    )


# ── chat settings ──────────────────────────────────────────────────────────
THEMES = ("", "berry", "ocean", "matcha", "lavender", "sunset", "mono", "midnight")
WALLPAPER_RE = re.compile(r"^(|[a-z]{1,20}|img:[0-9a-f]{32}\.(jpg|png|webp|gif))$")


def _public_settings(s: dict[str, Any]) -> dict[str, Any]:
    return {
        "disappear": int(s.get("disappear") or 0),
        "wallpaper": s.get("wallpaper") or "",
        "theme": s.get("theme") or "",
        "dim": int(s.get("dim") or 0),
    }


async def get_settings(ctx: Ctx, user: User) -> dict[str, Any]:
    return _public_settings(await _couple_settings(ctx, require_couple(user)))


async def update_settings(
    ctx: Ctx,
    user: User,
    disappear: int | None,
    wallpaper: str | None,
    theme: str | None = None,
    dim: int | None = None,
) -> dict[str, Any]:
    c = await ctx.db.get(Couple, require_couple(user))
    s = dict(c.settings or {})
    changed_timer = disappear is not None and disappear != int(s.get("disappear") or 0)
    if disappear is not None:
        if disappear not in DISAPPEAR_CHOICES:
            raise BadRequest("Choose off, 24 hours, 7 days or 90 days")
        s["disappear"] = disappear
    if wallpaper is not None:
        if not WALLPAPER_RE.match(wallpaper):
            raise BadRequest("Unknown wallpaper")
        if wallpaper.startswith("img:"):
            media = await ctx.db.get(Media, wallpaper[4:])
            if not media or media.couple_id != c.id or not media.content_type.startswith("image/"):
                raise BadRequest("Upload the wallpaper photo first")
        s["wallpaper"] = wallpaper
    if theme is not None:
        if theme not in THEMES:
            raise BadRequest("Unknown theme")
        s["theme"] = theme
    if dim is not None:
        s["dim"] = dim
    c.settings = s
    await ctx.db.commit()
    if changed_timer:
        span = {86_400: "24 hours", 7 * 86_400: "7 days", 90 * 86_400: "90 days"}
        label = (
            f"turned on disappearing messages: {span[disappear]}"
            if disappear
            else "turned off disappearing messages"
        )
        await post(
            ctx,
            user,
            "system",
            f"{user.display_name} {label}",
            {"event": "disappear", "seconds": disappear},
            push=False,
        )
    for uid in await member_ids(ctx, c.id):
        await ctx.hub.send(
            [uid],
            {"t": "chat_settings", "settings": _public_settings(s)},
        )
    return await get_settings(ctx, user)


# ── scheduled ──────────────────────────────────────────────────────────────
async def schedule(ctx: Ctx, user: User, body: str, send_at: float, *, note: bool = False) -> dict[str, Any]:
    when = from_epoch(send_at)
    if when <= utcnow() + timedelta(seconds=30):
        raise BadRequest("Pick a time at least a minute from now")
    if when > utcnow() + timedelta(days=365):
        raise BadRequest("Pick a time within a year")
    if not body.strip():
        raise BadRequest("Empty message")
    s = ScheduledMessage(
        couple_id=require_couple(user),
        user_id=user.id,
        kind="text",
        body=body.strip()[:4000],
        send_at=when,
        meta={"note": True} if note else {},
    )
    ctx.db.add(s)
    await ctx.db.commit()
    return _sched_out(s)


def _sched_out(s: ScheduledMessage) -> dict[str, Any]:
    return {
        "id": s.id,
        "kind": s.kind,
        "body": s.body,
        "message_id": (s.meta or {}).get("message_id"),
        "send_at": epoch(s.send_at),
        "created_at": epoch(s.created_at),
    }


async def remind(ctx: Ctx, user: User, message_id: int, at: float) -> dict[str, Any]:
    """ "Remind me" about a message: only you get a notification at that time."""
    m = await _get(ctx, user, message_id)
    when = from_epoch(at)
    if when <= utcnow() + timedelta(seconds=30):
        raise BadRequest("Pick a time at least a minute from now")
    if when > utcnow() + timedelta(days=365):
        raise BadRequest("Pick a time within a year")
    snippet = (
        m.body
        or {"photo": "📷 Photo", "video": "🎥 Video", "voice": "🎤 Voice message", "file": "📄 Document"}.get(
            m.kind, "Message"
        )
    )[:200]
    s = ScheduledMessage(
        couple_id=m.couple_id,
        user_id=user.id,
        kind="reminder",
        body=snippet,
        meta={"message_id": m.id},
        send_at=when,
    )
    ctx.db.add(s)
    await ctx.db.commit()
    return _sched_out(s)


async def scheduled(ctx: Ctx, user: User) -> list[dict[str, Any]]:
    rows = await ctx.db.scalars(
        select(ScheduledMessage).where(ScheduledMessage.user_id == user.id).order_by(ScheduledMessage.send_at)
    )
    return [_sched_out(s) for s in rows]


async def cancel_scheduled(ctx: Ctx, user: User, sid: int) -> None:
    res = await ctx.db.execute(
        delete(ScheduledMessage).where(ScheduledMessage.id == sid, ScheduledMessage.user_id == user.id)
    )
    await ctx.db.commit()
    if not res.rowcount:
        raise NotFound("Not found")


async def send_due(ctx: Ctx) -> int:
    """Post scheduled messages that are due. Safe with several app instances:
    each row is claimed by deleting it, and only the deleter posts it."""
    due = list(
        await ctx.db.scalars(select(ScheduledMessage).where(ScheduledMessage.send_at <= utcnow()).limit(100))
    )
    sent = 0
    for s in due:
        snap = (s.id, s.user_id, s.kind, s.body, dict(s.meta or {}))
        res = await ctx.db.execute(delete(ScheduledMessage).where(ScheduledMessage.id == snap[0]))
        await ctx.db.commit()
        if res.rowcount != 1:
            continue
        user = await ctx.db.get(User, snap[1])
        if not (user and user.couple_id):
            continue
        if snap[2] == "reminder":
            await ctx.hub.send(
                [user.id], {"t": "reminder", "body": snap[3], "message_id": snap[4].get("message_id")}
            )
            from . import push as pushes

            await pushes.notify_self(ctx, user, "⏰ Reminder", snap[3])
        else:
            await post(ctx, user, snap[2], snap[3], {**snap[4], "scheduled": True})
        sent += 1
    return sent


async def purge_expired(ctx: Ctx) -> int:
    """Delete disappeared messages and their files."""
    rows = list(
        await ctx.db.scalars(
            select(Message).where(Message.expires_at.is_not(None), Message.expires_at <= utcnow()).limit(500)
        )
    )
    if not rows:
        return 0
    files = [
        f for m in rows if (f := (m.meta or {}).get("file")) and not await _in_library(ctx, m.couple_id, f)
    ]
    by_couple: dict[int, list[int]] = {}
    for m in rows:
        by_couple.setdefault(m.couple_id, []).append(m.id)
    await ctx.db.execute(delete(Message).where(Message.id.in_([m.id for m in rows])))
    await ctx.db.commit()
    from . import media as media_svc

    for f in files:
        if f:
            await media_svc.delete_file(ctx, f)
    for cid, ids in by_couple.items():
        for uid in await member_ids(ctx, cid):
            await ctx.hub.send([uid], {"t": "msg_gone", "ids": ids})
    return len(rows)


# ── export ─────────────────────────────────────────────────────────────────
async def export_text(ctx: Ctx, user: User) -> str:
    people = {p.id: p.display_name for p in await _people(ctx, require_couple(user))}
    rows = await ctx.db.scalars(select(Message).where(*_visible(user)).order_by(Message.id))
    lines = []
    for m in rows:
        if user.id in ((m.meta or {}).get("hidden") or []):
            continue
        when = m.created_at.strftime("%d/%m/%Y, %H:%M")
        who = people.get(m.user_id, "?")
        body = {
            "photo": f"<photo> {m.body}".strip(),
            "video": "<video>",
            "voice": "<voice message>",
            "file": f"<file: {(m.meta or {}).get('name', '')}>",
            "location": f"<location: {(m.meta or {}).get('lat')}, {(m.meta or {}).get('lng')}>",
            "unsent": "<deleted>",
            "poll": f"<poll> {m.body}: " + " / ".join((m.meta or {}).get("options") or []),
            "gif": "<GIF>",
            "sticker": f"<sticker> {m.body}".strip(),
            "event": f"<event> {m.body}",
            "checklist": f"<list> {m.body}: "
            + " / ".join(
                ("✓ " if i.get("done") else "") + i.get("t", "") for i in (m.meta or {}).get("items") or []
            ),
        }.get(m.kind, m.body)
        lines.append(f"{when} - {who}: {body}" if m.kind != "system" else f"{when} - {m.body}")
    return "\n".join(lines) + "\n"


# ── sticker & GIF library (shared by the couple) ───────────────────────────
async def _in_library(ctx: Ctx, cid: int, name: str) -> bool:
    lib = (await _couple_settings(ctx, cid)).get("library") or []
    return any(x.get("file") == name for x in lib)


async def library(ctx: Ctx, user: User) -> list[dict[str, Any]]:
    return list((await _couple_settings(ctx, require_couple(user))).get("library") or [])


async def library_add(ctx: Ctx, user: User, name: str, kind: str) -> list[dict[str, Any]]:
    """Save an image (a received photo, GIF or sticker) to your stickers/GIFs.

    The file is copied, so deleting or disappearing the original message
    doesn't take the sticker with it."""
    import uuid

    cid = require_couple(user)
    media = await ctx.db.get(Media, name)
    if (
        not media
        or media.couple_id != cid
        or not media.content_type.startswith("image/")
        or media.once
        or (media.private and media.user_id != user.id)
    ):
        raise BadRequest("That can't be saved as a sticker")
    c = await ctx.db.get(Couple, cid)
    s = dict(c.settings or {})
    lib = [x for x in (s.get("library") or []) if x.get("src") != name]
    if len(lib) >= LIBRARY_MAX:
        raise BadRequest(f"You can keep up to {LIBRARY_MAX} stickers and GIFs. Remove some first.")
    src = ctx.storage.path(name)
    if not src:
        raise NotFound("File not found")
    ext = name.rsplit(".", 1)[-1]
    copy = f"{uuid.uuid4().hex}.{ext}"
    await ctx.storage.save(copy, src.read_bytes())
    ctx.db.add(
        Media(
            id=copy,
            couple_id=cid,
            user_id=user.id,
            content_type=media.content_type,
            size=media.size,
            private=False,
            name="",
        )
    )
    w, h = None, None
    for m in await ctx.db.scalars(
        select(Message).where(Message.couple_id == cid).order_by(Message.id.desc()).limit(500)
    ):
        if (m.meta or {}).get("file") == name:
            w, h = m.meta.get("w"), m.meta.get("h")
            break
    lib.insert(
        0, {"file": copy, "src": name, "kind": kind, "w": w, "h": h, "by": user.id, "at": epoch(utcnow())}
    )
    s["library"] = lib
    c.settings = s
    await ctx.db.commit()
    for uid in await member_ids(ctx, cid):
        await ctx.hub.send([uid], {"t": "library"})
    return lib


async def library_remove(ctx: Ctx, user: User, name: str) -> list[dict[str, Any]]:
    cid = require_couple(user)
    c = await ctx.db.get(Couple, cid)
    s = dict(c.settings or {})
    lib = list(s.get("library") or [])
    keep = [x for x in lib if x.get("file") != name]
    if len(keep) == len(lib):
        raise NotFound("Not in your stickers")
    s["library"] = keep
    c.settings = s
    await ctx.db.commit()
    # Delete the copy unless a message still shows it.
    shown = await ctx.db.scalars(
        select(Message).where(Message.couple_id == cid, Message.kind.in_(("sticker", "gif")))
    )
    if not any((m.meta or {}).get("file") == name for m in shown):
        from . import media as media_svc

        await media_svc.delete_file(ctx, name)
        await ctx.db.commit()
    for uid in await member_ids(ctx, cid):
        await ctx.hub.send([uid], {"t": "library"})
    return keep


# ── insights ───────────────────────────────────────────────────────────────
EMOJI_RE = re.compile("[\U0001f300-\U0001faff☀-➿\U0001f1e6-\U0001f1ff❤❣]️?", re.UNICODE)


async def stats(ctx: Ctx, user: User, tz_offset_min: int = 0) -> dict[str, Any]:
    """Chat insights: who sends what, busiest hours and days, top emoji, streaks."""
    from collections import Counter

    cid = require_couple(user)
    people = await _people(ctx, cid)
    rows = (
        await ctx.db.execute(
            select(Message.user_id, Message.kind, Message.body, Message.created_at, Message.meta)
            .where(*_visible(user), Message.kind.not_in(("system", "unsent")))
            .order_by(Message.id)
        )
    ).all()
    shift = timedelta(minutes=max(-14 * 60, min(14 * 60, tz_offset_min)))
    per: dict[int, dict[str, Any]] = {
        p.id: {"name": p.display_name, "messages": 0, "words": 0, "kinds": Counter(), "reply_secs": []}
        for p in people
    }
    hours, weekdays, emoji, days = [0] * 24, [0] * 7, Counter(), set()
    reacts = Counter()
    prev = None
    for uid, kind, body, created, meta in rows:
        if user.id in ((meta or {}).get("hidden") or []):
            continue  # deleted for you, or someone's private notes to self
        local = aware(created) + shift
        days.add(local.date())
        hours[local.hour] += 1
        weekdays[local.weekday()] += 1
        p = per.get(uid)
        if p is None:
            continue
        p["messages"] += 1
        p["kinds"][kind] += 1
        if kind == "text" and body:
            p["words"] += len(body.split())
            emoji.update(e.rstrip("️") for e in EMOJI_RE.findall(body))
        for r in ((meta or {}).get("reactions") or {}).values():
            reacts[r] += 1
        if prev and prev[0] != uid:
            gap = (aware(created) - aware(prev[1])).total_seconds()
            if gap < 6 * 3600:
                p["reply_secs"].append(gap)
        prev = (uid, created)
    ordered = sorted(days)
    best = cur = 0
    for i, d in enumerate(ordered):
        cur = cur + 1 if i and (d - ordered[i - 1]).days == 1 else 1
        best = max(best, cur)
    today = (utcnow() + shift).date()
    streak = 0
    if ordered and (today - ordered[-1]).days <= 1:
        streak = 1
        for i in range(len(ordered) - 1, 0, -1):
            if (ordered[i] - ordered[i - 1]).days == 1:
                streak += 1
            else:
                break
    people_out = []
    for uid, p in per.items():
        secs = sorted(p["reply_secs"])
        people_out.append(
            {
                "user_id": uid,
                "name": p["name"],
                "messages": p["messages"],
                "words": p["words"],
                "kinds": dict(p["kinds"]),
                "median_reply_secs": secs[len(secs) // 2] if secs else None,
            }
        )
    return {
        "total": len(rows),
        "first": epoch(rows[0][3]) if rows else None,
        "active_days": len(days),
        "streak": streak,
        "best_streak": best,
        "people": people_out,
        "hours": hours,
        "weekdays": weekdays,
        "top_emoji": emoji.most_common(10),
        "top_reactions": reacts.most_common(6),
    }


# ── export with media ──────────────────────────────────────────────────────
async def export_zip(ctx: Ctx, user: User):
    """A ZIP with chat.txt and every photo, video, voice note and file still on
    the server (view-once files are left out). Returns a temporary file."""
    import tempfile
    import zipfile

    text = await export_text(ctx, user)
    tmp = tempfile.TemporaryFile()  # noqa: SIM115 — handed to the response, which closes it
    rows = await ctx.db.scalars(select(Message).where(*_visible(user)).order_by(Message.id))
    seen: set[str] = set()
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("chat.txt", text)
        for m in rows:
            meta = m.meta or {}
            f = meta.get("file")
            if not f or f in seen or meta.get("once") or user.id in (meta.get("hidden") or []):
                continue
            seen.add(f)
            path = ctx.storage.path(f)
            if path and path.exists():
                stamp = m.created_at.strftime("%Y%m%d-%H%M%S")
                z.write(
                    path,
                    f"media/{stamp}-{m.id}-{(meta.get('name') or f)[:80]}",
                    compress_type=zipfile.ZIP_STORED,
                )
    tmp.seek(0)
    return tmp
