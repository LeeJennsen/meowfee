"""Web Push: notifications when meowfee is closed.

The server holds a VAPID key pair, made on first use and kept in the media
volume (in a hidden .keys folder that is never served), so it survives
restarts and rebuilds and is shared by every app instance. Each browser
that allows notifications registers a subscription; new messages are pushed
to the partner's subscriptions. The push service (Google, Mozilla, Apple)
only ever sees encrypted payloads.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
from pathlib import Path
from typing import Any

from sqlalchemy import delete, select

from meowfee.db import Message, PushSubscription, User

from .context import Ctx
from .people import partner_of

log = logging.getLogger("meowfee.push")
_vapid: Any = None
_public: str | None = None


def _key_path(ctx: Ctx) -> Path:
    return Path(ctx.settings.media_dir) / ".keys" / "vapid_private.pem"


def keys(ctx: Ctx) -> tuple[Any, str]:
    """(Vapid object, public key as base64url for the browser)."""
    global _vapid, _public
    if _vapid is None:
        from cryptography.hazmat.primitives import serialization
        from py_vapid import Vapid01

        path = _key_path(ctx)
        if path.exists():
            v = Vapid01.from_file(str(path))
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            v = Vapid01()
            v.generate_keys()
            v.save_key(str(path))
            path.chmod(0o600)
        raw = v.public_key.public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
        )
        _vapid, _public = v, base64.urlsafe_b64encode(raw).decode().rstrip("=")
    return _vapid, _public  # type: ignore[return-value]


async def subscribe(ctx: Ctx, user: User, endpoint: str, p256dh: str, auth: str) -> None:
    row = await ctx.db.get(PushSubscription, endpoint)
    if row:
        row.user_id, row.p256dh, row.auth = user.id, p256dh, auth
    else:
        ctx.db.add(PushSubscription(endpoint=endpoint, user_id=user.id, p256dh=p256dh, auth=auth))
    await ctx.db.commit()


async def unsubscribe(ctx: Ctx, user: User, endpoint: str) -> None:
    await ctx.db.execute(
        delete(PushSubscription).where(
            PushSubscription.endpoint == endpoint, PushSubscription.user_id == user.id
        )
    )
    await ctx.db.commit()


def _preview(sender: User, msg: Message) -> str:
    name = (msg.meta or {}).get("name") or "Document"
    labels = {
        "photo": "📷 Photo",
        "video": "🎥 Video",
        "voice": "🎤 Voice message",
        "file": f"📄 {name}",
        "location": "📍 Location",
        "poll": f"📊 Poll: {msg.body}",
        "call": f"📞 {msg.body}",
        "gif": "GIF",
        "sticker": "Sticker",
        "event": f"📅 {msg.body}",
        "checklist": f"📝 {msg.body}",
    }
    return labels.get(msg.kind, msg.body)[:180]


async def notify_message(ctx: Ctx, sender: User, msg: Message) -> None:
    partner = await partner_of(ctx, sender)
    if not partner:
        return
    subs = list(await ctx.db.scalars(select(PushSubscription).where(PushSubscription.user_id == partner.id)))
    if not subs:
        return
    show = (partner.profile or {}).get("push_preview", True) is not False
    once = (msg.meta or {}).get("once")
    payload = {
        "title": sender.display_name if msg.kind != "system" else "Meowfee",
        "body": ("New message" if not show or once else _preview(sender, msg)),
        "tag": f"chat-{msg.couple_id}",
        "url": "/#/chat/partner",
        "id": msg.id,
    }
    targets = [(s.endpoint, s.p256dh, s.auth) for s in subs]
    asyncio.get_running_loop().create_task(_deliver(ctx, targets, payload))


async def notify_self(
    ctx: Ctx, user: User, title: str, body: str, *, url: str = "/#/chat/partner", tag: str = "reminder"
) -> None:
    """A notification to your own devices (message reminders, price alerts)."""
    subs = list(await ctx.db.scalars(select(PushSubscription).where(PushSubscription.user_id == user.id)))
    if not subs:
        return
    show = (user.profile or {}).get("push_preview", True) is not False
    payload = {
        "title": title,
        "body": body[:180] if show else "You asked to be reminded",
        "tag": tag,
        "url": url,
    }
    targets = [(s.endpoint, s.p256dh, s.auth) for s in subs]
    asyncio.get_running_loop().create_task(_deliver(ctx, targets, payload))


async def notify_call(
    ctx: Ctx, caller: User, callee: User, *, video: bool, url: str = "/#/chat/partner"
) -> None:
    """Ring the other phone: a notification that stays until answered or declined."""
    subs = list(await ctx.db.scalars(select(PushSubscription).where(PushSubscription.user_id == callee.id)))
    if not subs:
        return
    payload = {
        "title": f"{'🎥' if video else '📞'} {caller.display_name} is calling",
        "body": f"Incoming {'video' if video else 'voice'} call. Tap to answer.",
        "tag": "call", "url": url, "call": True,
    }  # fmt: skip
    targets = [(s.endpoint, s.p256dh, s.auth) for s in subs]
    asyncio.get_running_loop().create_task(_deliver(ctx, targets, payload, urgency="high", ttl=CALL_PUSH_TTL))


async def notify_call_ended(ctx: Ctx, caller: User, callee: User, *, url: str = "/#/chat/partner") -> None:
    """The caller hung up: replace the ringing notification with a missed call."""
    subs = list(await ctx.db.scalars(select(PushSubscription).where(PushSubscription.user_id == callee.id)))
    if not subs:
        return
    payload = {
        "title": f"Missed call from {caller.display_name}",
        "body": "Tap to call back.",
        "tag": "call",
        "url": url,
        "ended": True,
    }
    targets = [(s.endpoint, s.p256dh, s.auth) for s in subs]
    asyncio.get_running_loop().create_task(_deliver(ctx, targets, payload, urgency="high", ttl=CALL_PUSH_TTL))


CALL_PUSH_TTL = 45  # a ringing notification is useless once the caller has given up


async def notify_alarm(ctx: Ctx, user: User, item_id: int, label: str, at: str, note: str = "") -> None:
    """An alarm going off: stays on screen with Stop / Snooze, long vibration."""
    subs = list(await ctx.db.scalars(select(PushSubscription).where(PushSubscription.user_id == user.id)))
    if not subs:
        return
    payload = {
        "title": f"⏰ {label}",
        "body": f"{at} · {note}" if note else f"{at} · tap to stop",
        "tag": f"alarm-{item_id}",
        "url": "/#/plans/calendar/alarms",
        "alarm": item_id,
    }
    targets = [(s.endpoint, s.p256dh, s.auth) for s in subs]
    asyncio.get_running_loop().create_task(_deliver(ctx, targets, payload, urgency="high", ttl=600))


async def notify_alarm_soon(ctx: Ctx, user: User, item_id: int, label: str, at: str, minutes: int) -> None:
    """The gentle heads-up before an alarm (e.g. 10 minutes before)."""
    subs = list(await ctx.db.scalars(select(PushSubscription).where(PushSubscription.user_id == user.id)))
    if not subs:
        return
    payload = {
        "title": f"🌅 {label} in {minutes} min",
        "body": f"Rings at {at}",
        "tag": f"alarm-pre-{item_id}",
        "url": "/#/plans/calendar/alarms",
    }
    targets = [(s.endpoint, s.p256dh, s.auth) for s in subs]
    asyncio.get_running_loop().create_task(_deliver(ctx, targets, payload, urgency="normal", ttl=900))


async def notify_medicine(ctx: Ctx, user: User, item_id: int, med: dict[str, Any], slot: str) -> None:
    """Time for a medicine: with Taken / Snooze buttons."""
    subs = list(await ctx.db.scalars(select(PushSubscription).where(PushSubscription.user_id == user.id)))
    if not subs:
        return
    how = {"before": "before food", "with": "with food", "after": "after food"}.get(
        med.get("with_food") or "", ""
    )
    left = med.get("stock")
    low = left is not None and med.get("refill_at") is not None and left <= med["refill_at"]
    body = " · ".join(x for x in [med.get("dose") or "", how, f"for {med['reason']}" if med.get("reason") else "",
                                  f"only {left:g} left, time to refill" if low else ""] if x)  # fmt: skip
    payload = {
        "title": f"{med.get('emoji') or '💊'} {med.get('name') or 'Medicine'} · {slot}",
        "body": body or "Time for your medicine",
        "tag": f"med-{item_id}",
        "url": "/#/wellbeing/health",
        "medicine": item_id,
        "slot": slot,
    }
    targets = [(s.endpoint, s.p256dh, s.auth) for s in subs]
    asyncio.get_running_loop().create_task(_deliver(ctx, targets, payload, urgency="high", ttl=3600))


async def notify_simple(
    ctx: Ctx, user: User, title: str, body: str, url: str = "/", tag: str = "meowfee"
) -> None:
    """A plain notification to all of one person's devices."""
    subs = list(await ctx.db.scalars(select(PushSubscription).where(PushSubscription.user_id == user.id)))
    if not subs:
        return
    targets = [(s.endpoint, s.p256dh, s.auth) for s in subs]
    asyncio.get_running_loop().create_task(
        _deliver(ctx, targets, {"title": title, "body": body, "url": url, "tag": tag})
    )


async def _deliver(
    ctx: Ctx,
    targets: list[tuple[str, str, str]],
    payload: dict[str, Any],
    urgency: str = "normal",
    ttl: int = 86400,
) -> None:
    from pywebpush import WebPushException, webpush

    try:
        vapid, _ = keys(ctx)
    except Exception:
        log.exception("push keys unavailable")
        return
    gone: list[str] = []

    def send_all() -> None:
        for endpoint, p256dh, auth in targets:
            try:
                webpush(
                    subscription_info={"endpoint": endpoint, "keys": {"p256dh": p256dh, "auth": auth}},
                    data=json.dumps(payload),
                    vapid_private_key=vapid,
                    vapid_claims={"sub": ctx.settings.push_contact},
                    ttl=ttl,
                    headers={"Urgency": urgency},  # "high" wakes a sleeping phone right away (calls)
                    timeout=10,
                )
            except WebPushException as e:
                status = getattr(e.response, "status_code", None)
                if status in (404, 410):
                    gone.append(endpoint)  # the browser dropped this subscription
                else:
                    log.warning("push failed (%s): %s", status, e)
            except Exception as e:  # network trouble shouldn't break chat
                log.warning("push failed: %s", e)

    await asyncio.to_thread(send_all)
    if gone and DB is not None:
        async with DB.session() as s:
            await s.execute(delete(PushSubscription).where(PushSubscription.endpoint.in_(gone)))
            await s.commit()


DB: Any = None  # set by the app at startup, for cleanup after background sends
