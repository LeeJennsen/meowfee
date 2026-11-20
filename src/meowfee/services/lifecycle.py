"""Friendly emails after sign-up: a welcome, a few "did you know?" tips, and a nudge after a
week away. Only to verified addresses, never to someone who switched them off (Settings →
Sound & notifications, or the link at the bottom of each email), at most one email per run
per person, and never more than `BATCH` per run.

What was sent is remembered in the person's profile under `mail_log` (written by the server
only); the opt-out is the plain profile flag `emails_off`.
"""

from __future__ import annotations

import contextlib
import hmac
import html
import secrets
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm.attributes import flag_modified

from meowfee.core.errors import BadRequest
from meowfee.core.time import utcnow
from meowfee.db import Session, User

from . import mail
from .context import Ctx

BATCH = 25
NEW_WINDOW = timedelta(days=30)  # only people who signed up recently get welcome and tips
AWAY = timedelta(days=7)
GIVE_UP = timedelta(days=60)  # after two months of quiet, stop writing

# (key, days after signing up, subject, heading, text)
TIPS: list[tuple[str, int, str, str, str]] = [
    (
        "tip1",
        2,
        "📍 Share where you are, in one tap",
        "Let them know you got home safe",
        "Tap the 📍 button at the top of Meowfee to share your live location with your partner, and tap it "
        "again to stop. In Settings you can also choose to share battery, status and last seen.",
    ),
    (
        "tip2",
        5,
        "🐱 Chat, call and look after your pet",
        "More than a chat",
        "Send voice notes, photos and stickers, start a call, or watch something together. "
        "Your pet grows the more you both use Meowfee, so say hi to it on the home screen.",
    ),
    (
        "tip3",
        9,
        "💰 Plan your life together",
        "Money, health and plans in one place",
        "Track spending and budgets, log water, sleep and workouts, and keep a shared calendar. "
        "Everything stays on your own Meowfee server.",
    ),
]


def _log(user: User) -> dict[str, Any]:
    return dict((user.profile or {}).get("mail_log") or {})


def _save(user: User, log: dict[str, Any]) -> None:
    user.profile = {**(user.profile or {}), "mail_log": log}
    flag_modified(user, "profile")


def wants_email(user: User) -> bool:
    return bool(
        user.email
        and user.email_verified
        and not user.disabled
        and not (user.profile or {}).get("emails_off")
    )


def _token(user: User) -> str:
    """A private random token (kept in the profile) that proves an unsubscribe link is theirs."""
    log = _log(user)
    if not log.get("unsub"):
        log["unsub"] = secrets.token_urlsafe(16)
        _save(user, log)
    return log["unsub"]


def unsubscribe_link(settings: Any, user: User) -> str | None:
    if not settings.public_url:
        return None
    return f"{settings.public_url.rstrip('/')}/api/emails/off?u={user.id}&t={_token(user)}"


async def unsubscribe(ctx: Ctx, uid: int, token: str) -> bool:
    user = await ctx.db.get(User, uid)
    if not user or not token or not hmac.compare_digest(str(_log(user).get("unsub", "")), token):
        return False
    user.profile = {**(user.profile or {}), "emails_off": True}
    flag_modified(user, "profile")
    await ctx.db.commit()
    return True


def _compose(ctx: Ctx, user: User, subject: str, heading: str, text: str) -> tuple[str, str, str]:
    link = unsubscribe_link(ctx.settings, user)
    foot_t = (
        f"\n\nDon't want these? Turn them off here: {link}"
        if link
        else ("\n\nDon't want these? Turn them off in Settings → Sound & notifications.")
    )
    foot_h = (
        f'<p style="font-size:12px;color:#8a7f7a">Don\'t want these emails? <a href="{html.escape(link)}">Turn them off</a>.</p>'
        if link
        else '<p style="font-size:12px;color:#8a7f7a">Don\'t want these emails? Turn them off in Settings → Sound &amp; notifications.</p>'
    )
    name = html.escape(user.display_name)
    body = mail._page(heading, f"<p>Hi {name},</p><p>{html.escape(text)}</p>{foot_h}")
    return subject, f"Hi {user.display_name},\n\n{text}{foot_t}", body


async def _send(ctx: Ctx, user: User, key: str, subject: str, heading: str, text: str, now: datetime) -> bool:
    subj, plain, page = _compose(ctx, user, subject, heading, text)  # (may create the unsubscribe token)
    log = _log(user)
    log[key] = now.timestamp()  # recorded first: a failing address is not retried every run
    _save(user, log)
    await ctx.db.commit()
    with contextlib.suppress(BadRequest):
        await mail.deliver(ctx.settings, user.email, subj, plain, page)
        return True
    return False


async def run(ctx: Ctx, now: datetime | None = None) -> int:
    """Send whatever is due. Returns how many emails went out."""
    if ctx.settings.env != "test" and not mail.configured(ctx.settings):
        return 0
    now = (now or utcnow()).replace(tzinfo=None)
    last_used = (
        select(Session.user_id, func.max(Session.last_used_at).label("seen"))
        .group_by(Session.user_id)
        .subquery()
    )
    rows = (
        await ctx.db.execute(
            select(User, last_used.c.seen)
            .outerjoin(last_used, last_used.c.user_id == User.id)
            .where(User.email.is_not(None), User.email_verified.is_(True), User.disabled.is_(False))
            .where(User.created_at > now - GIVE_UP - AWAY)
        )
    ).all()
    sent = 0
    for user, seen in rows:
        if sent >= BATCH:
            break
        if not wants_email(user):
            continue
        made = user.created_at.replace(tzinfo=None)
        seen = (seen or user.created_at).replace(tzinfo=None)
        log = _log(user)
        name = user.display_name
        if "welcome" not in log:
            if now - made < NEW_WINDOW:
                sent += await _send(
                    ctx, user, "welcome", "Welcome to Meowfee 🐾☕", f"Welcome, {name}!",
                    "Your account is ready. Meowfee is your private place to share where you are and how "
                    "you're doing, chat, plan, and keep track of life together. Over the next days we'll "
                    "send a few short tips.", now,
                )  # fmt: skip
            else:  # an older account: never send a "welcome" now
                log["welcome"] = 0
                _save(user, log)
                await ctx.db.commit()
            continue
        away = now - seen
        if AWAY <= away < GIVE_UP and float(log.get("inactive", 0)) < seen.timestamp():
            sent += await _send(
                ctx, user, "inactive", "We miss you 🐾", f"It's been a while, {name}",
                f"You haven't opened Meowfee for {away.days} days. Your pet and your people are waiting: "
                "come back and say hi.", now,
            )  # fmt: skip
            continue
        if away >= AWAY:
            continue  # away: tips wait until they're back
        for key, days, subject, heading, text in TIPS:
            if key in log:
                continue
            if now - made >= timedelta(days=days) and now - datetime.fromtimestamp(
                float(log["welcome"])
            ) >= timedelta(days=1):
                sent += await _send(ctx, user, key, subject, heading, text, now)
            break  # one tip at a time, in order
    return sent
