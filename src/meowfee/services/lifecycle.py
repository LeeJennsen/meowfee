"""Friendly emails after sign-up: a welcome, a few "did you know?" tips, and a nudge after a
week away. Only to verified addresses, never to someone who switched them off (Settings →
Sound & notifications, or the link at the bottom of each email), at most one email per
person per day, and never more than `BATCH` per run.

The welcome and tips only go to accounts made after this feature went live (`LIVE_FROM`) and
still inside `NEW_WINDOW`; each tip waits a few days after the previous email, so nobody gets
a burst. The nudge goes to anyone (of any age) away for a week, once per absence.

What was sent is remembered in the person's profile under `mail_log` (written by the server
only, never sent to a partner; its unsubscribe token never leaves the server); the opt-out is
the plain profile flag `emails_off`.
"""

from __future__ import annotations

import contextlib
import hmac
import html
import secrets
import urllib.parse
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm.attributes import flag_modified

from meowfee.core.errors import BadRequest
from meowfee.core.time import utcnow
from meowfee.db import ActivityDay, Session, User

from . import mail
from .context import Ctx

BATCH = 25
# Accounts made before this never get the welcome or tips (they're not new to Meowfee).
LIVE_FROM = datetime(2026, 11, 20)
NEW_WINDOW = timedelta(days=30)  # only people who signed up recently get welcome and tips
AWAY = timedelta(days=7)
GIVE_UP = timedelta(days=60)  # after two months of quiet, stop writing
DAILY = timedelta(days=1)  # at most one of these emails per person per day
SENT_KEYS = ("welcome", "tip1", "tip2", "tip3", "inactive")

# (key, days after the previous email, subject, heading, text)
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
        3,
        "🐱 Chat, call and look after your pet",
        "More than a chat",
        "Send voice notes, photos and stickers, start a call, or watch something together. "
        "Your pet grows the more you both use Meowfee, so say hi to it on the home screen.",
    ),
    (
        "tip3",
        4,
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
    query = urllib.parse.urlencode({"u": user.id, "t": _token(user)})
    return f"{settings.public_url.rstrip('/')}/api/emails/off?{query}"


def valid_token(user: User | None, token: str) -> bool:
    return bool(user and token and hmac.compare_digest(str(_log(user).get("unsub", "")), token))


async def unsubscribe(ctx: Ctx, uid: int, token: str) -> bool:
    user = await ctx.db.get(User, uid)
    if not user or not valid_token(user, token):
        return False
    user.profile = {**(user.profile or {}), "emails_off": True}
    flag_modified(user, "profile")
    await ctx.db.commit()
    return True


def _compose(
    ctx: Ctx, user: User, subject: str, heading: str, text: str
) -> tuple[str, str, str, dict[str, str]]:
    link = unsubscribe_link(ctx.settings, user)
    # RFC 8058 one-click: mail apps POST to the link; a plain visit only shows a confirm button
    headers = {"List-Unsubscribe": f"<{link}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}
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
    return subject, f"Hi {user.display_name},\n\n{text}{foot_t}", body, headers if link else {}


async def _send(ctx: Ctx, user: User, key: str, subject: str, heading: str, text: str, now: datetime) -> bool:
    subj, plain, page, headers = _compose(ctx, user, subject, heading, text)  # (may create the token)
    log = _log(user)
    log[key] = now.timestamp()  # recorded first: a failing address is not retried every run
    _save(user, log)
    await ctx.db.commit()
    with contextlib.suppress(BadRequest):
        await mail.deliver(ctx.settings, user.email, subj, plain, page, headers)
        return True
    return False


def _at(log: dict[str, Any], key: str) -> float:
    try:
        return float(log.get(key) or 0)
    except (TypeError, ValueError):
        return 0.0


async def run(ctx: Ctx, now: datetime | None = None) -> int:
    """Send whatever is due. Returns how many emails went out."""
    if ctx.settings.env != "test" and not mail.configured(ctx.settings):
        return 0
    now = (now or utcnow()).replace(tzinfo=None)
    # Last time they used Meowfee: the newest session use, or the newest active day (kept after
    # signing out, unlike sessions; a day counts until its end).
    last_used = (
        select(Session.user_id, func.max(Session.last_used_at).label("seen"))
        .group_by(Session.user_id)
        .subquery()
    )
    last_day = (
        select(ActivityDay.user_id, func.max(ActivityDay.day).label("day"))
        .group_by(ActivityDay.user_id)
        .subquery()
    )
    rows = (
        await ctx.db.execute(
            select(User, last_used.c.seen, last_day.c.day)
            .outerjoin(last_used, last_used.c.user_id == User.id)
            .outerjoin(last_day, last_day.c.user_id == User.id)
            .where(User.email.is_not(None), User.email_verified.is_(True), User.disabled.is_(False))
            .order_by(User.id)
        )
    ).all()
    sent = 0
    for user, used, day in rows:
        if sent >= BATCH:
            break
        if not wants_email(user):
            continue
        made = user.created_at.replace(tzinfo=None)
        seen = made
        if used:
            seen = max(seen, used.replace(tzinfo=None))
        if day:
            with contextlib.suppress(ValueError):
                seen = max(seen, datetime.fromisoformat(day) + timedelta(days=1))
        log = _log(user)
        last_mail = max(_at(log, k) for k in SENT_KEYS)
        if last_mail and now.timestamp() - last_mail < DAILY.total_seconds():
            continue  # one email a day at most
        name = user.display_name
        new = made >= LIVE_FROM and now - made < NEW_WINDOW
        if "welcome" not in log and new:
            sent += await _send(
                ctx, user, "welcome", "Welcome to Meowfee 🐾☕", f"Welcome, {name}!",
                "Your account is ready. Meowfee is your private place to share where you are and how "
                "you're doing, chat, plan, and keep track of life together. Over the next days we'll "
                "send a few short tips.", now,
            )  # fmt: skip
            continue
        away = now - seen
        if AWAY <= away < GIVE_UP and _at(log, "inactive") < seen.timestamp():
            sent += await _send(
                ctx, user, "inactive", "We miss you 🐾", f"It's been a while, {name}",
                f"You haven't opened Meowfee for {away.days} days. Your pet and your people are waiting: "
                "come back and say hi.", now,
            )  # fmt: skip
            continue
        if away >= AWAY or not new or not _at(log, "welcome"):
            continue  # tips: only for new accounts that really got the welcome, while they're around
        prev = _at(log, "welcome")
        for key, gap, subject, heading, text in TIPS:
            if key in log:
                prev = _at(log, key)
                continue
            if prev and now.timestamp() - prev >= timedelta(days=gap).total_seconds():
                sent += await _send(ctx, user, key, subject, heading, text, now)
            break  # one tip at a time, in order
    return sent
