"""Email: verification codes, password-reset links and new sign-in alerts.

Sent through an ordinary mailbox's SMTP login (e.g. Gmail with an app password),
in a worker thread so the server never waits on it. Tests swap `deliver` out.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import html
import logging
import secrets
import smtplib
import ssl
from datetime import timedelta
from email.message import EmailMessage
from email.utils import formataddr, make_msgid, parseaddr
from typing import Any

from sqlalchemy import delete, select

from meowfee.core.errors import BadRequest, TooMany
from meowfee.core.time import utcnow
from meowfee.db import AuthCode, User

from .context import Ctx

log = logging.getLogger("meowfee.mail")
audit = logging.getLogger("meowfee.audit")
SENT: list[dict[str, str]] = []  # the last few messages, for tests


def configured(settings: Any) -> bool:
    return bool(settings.smtp_host and settings.smtp_user and settings.smtp_password)


def _deliver_sync(
    settings: Any, to: str, subject: str, text: str, html_body: str, headers: dict[str, str] | None = None
) -> None:
    msg = EmailMessage()
    name, addr = parseaddr(settings.smtp_from or settings.smtp_user)
    msg["From"] = formataddr((name or "Meowfee", addr or settings.smtp_user))
    msg["To"] = to
    msg["Subject"] = subject
    msg["Message-ID"] = make_msgid(domain=(addr or "meowfee.local").split("@")[-1])
    for k, v in (headers or {}).items():
        msg[k] = v
    msg.set_content(text)
    msg.add_alternative(html_body, subtype="html")
    password = (settings.smtp_password or "").replace(" ", "")  # app passwords are shown with spaces
    ctx = ssl.create_default_context()
    if int(settings.smtp_port) == 465:
        with smtplib.SMTP_SSL(settings.smtp_host, 465, context=ctx, timeout=20) as s:
            s.login(settings.smtp_user, password)
            s.send_message(msg)
    else:
        with smtplib.SMTP(settings.smtp_host, int(settings.smtp_port), timeout=20) as s:
            s.starttls(context=ctx)
            s.login(settings.smtp_user, password)
            s.send_message(msg)


async def deliver(
    settings: Any, to: str, subject: str, text: str, html_body: str, headers: dict[str, str] | None = None
) -> None:
    SENT.append({"to": to, "subject": subject, "text": text, **(headers or {})})
    del SENT[:-20]
    if settings.env == "test":
        return
    if not configured(settings):
        raise BadRequest("Email isn't set up on this server")
    try:
        await asyncio.to_thread(_deliver_sync, settings, to, subject, text, html_body, headers)
    except Exception as e:  # never show SMTP details to people
        log.warning("email to %s failed: %s", to.split("@")[-1], type(e).__name__)
        raise BadRequest("Couldn't send the email right now. Try again in a little while.") from None


def _page(title: str, body_html: str) -> str:
    return f"""<!doctype html><html><body style="margin:0;background:#fdf3f5;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#3b3533">
<div style="max-width:480px;margin:0 auto;padding:28px 20px">
<div style="font-size:22px;font-weight:800;color:#c4687e">🐾☕ Meowfee</div>
<div style="background:#fff;border-radius:16px;padding:22px;margin-top:14px;line-height:1.55">
<h2 style="margin:0 0 10px;font-size:18px">{html.escape(title)}</h2>{body_html}</div>
<p style="font-size:12px;color:#8a7f7a;margin-top:14px">You're getting this because of your Meowfee account. If it wasn't you, you can ignore it.</p>
</div></body></html>"""


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


async def _limit(ctx: Ctx, key: str, n: int, window: int) -> None:
    if not await ctx.limiter.hit(key, limit=n, window_s=window):
        raise TooMany("Too many emails. Wait a while and try again.")


# ── verify your email ───────────────────────────────────────────────────────
async def send_verify_code(ctx: Ctx, user: User) -> dict[str, Any]:
    if not user.email:
        raise BadRequest("Add an email first")
    if user.email_verified:
        return {"ok": True, "verified": True}
    await _limit(ctx, f"mail-verify:{user.id}", 5, 3600)
    code = f"{secrets.randbelow(1_000_000):06d}"
    await ctx.db.execute(delete(AuthCode).where(AuthCode.user_id == user.id, AuthCode.purpose == "verify"))
    ctx.db.add(AuthCode(user_id=user.id, purpose="verify", code_hash=_hash(f"{user.id}:{code}"), target=user.email,
                        attempts=0, expires_at=utcnow() + timedelta(minutes=15)))  # fmt: skip
    await ctx.db.commit()
    await deliver(ctx.settings, user.email, f"Your Meowfee code: {code}",
                  f"Your Meowfee verification code is {code}. It works for 15 minutes.",
                  _page("Verify your email", f'<p>Your code is</p><p style="font-size:30px;font-weight:800;letter-spacing:.25em;margin:8px 0">{code}</p><p>It works for 15 minutes.</p>'))  # fmt: skip
    return {"ok": True, "sent_to": user.email}


async def check_verify_code(ctx: Ctx, user: User, code: str) -> dict[str, Any]:
    row = await ctx.db.scalar(
        select(AuthCode).where(AuthCode.user_id == user.id, AuthCode.purpose == "verify")
    )
    if (
        not row
        or row.expires_at.replace(tzinfo=None) < utcnow().replace(tzinfo=None)
        or row.target != user.email
    ):
        raise BadRequest("That code has expired. Send a new one.")
    row.attempts += 1
    if row.attempts > 5:
        await ctx.db.delete(row)
        await ctx.db.commit()
        raise TooMany("Too many tries. Send a new code.")
    if not secrets.compare_digest(row.code_hash, _hash(f"{user.id}:{code.strip()}")):
        await ctx.db.commit()
        raise BadRequest("That code isn't right")
    user.email_verified = True
    await ctx.db.delete(row)
    await ctx.db.commit()
    audit.info("email verified user=%s", user.id)
    return {"ok": True, "verified": True}


# ── shared: a 6-digit code for an email address ────────────────────────────
def _code_page(title: str, lead: str, code: str) -> str:
    return _page(title, f'<p>{lead}</p><p style="font-size:30px;font-weight:800;letter-spacing:.25em;margin:8px 0">{code}</p>'
                 "<p>It works for 15 minutes. Don't share it with anyone.</p>")  # fmt: skip


CODE_EXPIRED = "That code has expired. Ask for a new one."


async def _issue(ctx: Ctx, purpose: str, email: str, user_id: int | None) -> str:
    code = f"{secrets.randbelow(1_000_000):06d}"
    await ctx.db.execute(delete(AuthCode).where(AuthCode.purpose == purpose, AuthCode.target == email))
    ctx.db.add(AuthCode(user_id=user_id, purpose=purpose, code_hash=_hash(f"{purpose}:{email}:{code}"), target=email,
                        attempts=0, expires_at=utcnow() + timedelta(minutes=15)))  # fmt: skip
    await ctx.db.commit()
    return code


async def _consume(ctx: Ctx, purpose: str, email: str, code: str, field: str = "code") -> AuthCode:
    row = await ctx.db.scalar(select(AuthCode).where(AuthCode.purpose == purpose, AuthCode.target == email))
    if not row or row.expires_at.replace(tzinfo=None) < utcnow().replace(tzinfo=None):
        raise BadRequest(CODE_EXPIRED, field=field)
    row.attempts += 1
    if row.attempts > 5:
        await ctx.db.delete(row)
        await ctx.db.commit()
        raise TooMany("Too many tries. Ask for a new code.", field=field)
    if not secrets.compare_digest(row.code_hash, _hash(f"{purpose}:{email}:{code.strip()}")):
        await ctx.db.commit()
        raise BadRequest("That code isn't right. Check the latest email we sent.", field=field)
    await ctx.db.delete(row)
    return row


# ── sign up: prove the email is yours ───────────────────────────────────────
async def send_signup_code(ctx: Ctx, email: str, client: str) -> dict[str, Any]:
    from . import accounts

    em = accounts.norm_email(email)
    if not em:
        raise BadRequest("Enter your email", field="email")
    await _limit(ctx, f"mail-signup-ip:{client}", 10, 3600)
    await _limit(ctx, f"mail-signup:{em}", 4, 3600)
    if await accounts._taken(ctx, User.email, em):
        raise BadRequest(accounts.EMAIL_TAKEN, field="email")
    code = await _issue(ctx, "signup", em, None)
    await deliver(ctx.settings, em, f"Your Meowfee sign-up code: {code}",
                  f"Your Meowfee sign-up code is {code}. It works for 15 minutes.",
                  _code_page("Welcome to Meowfee", "Here's your code to finish creating your account:", code))  # fmt: skip
    return {"ok": True, "sent_to": em}


async def check_signup_code(ctx: Ctx, email: str, code: str) -> None:
    await _consume(ctx, "signup", email, code, field="email_code")


# ── forgot password: a code to type in ──────────────────────────────────────
async def send_reset(ctx: Ctx, who: str, client: str) -> None:
    """Always looks the same from outside (no 'no such account'), whatever happens."""
    from . import accounts

    await _limit(ctx, f"mail-reset-ip:{client}", 10, 3600)
    user = await accounts.find_login(ctx, who)
    if not user or not user.email or user.disabled:
        audit.info("password reset requested for an unknown or email-less account from %s", client)
        return
    if not await ctx.limiter.hit(f"mail-reset:{user.id}", limit=4, window_s=3600):
        return
    code = await _issue(ctx, "reset", user.email, user.id)
    audit.info("password reset code sent user=%s from %s", user.id, client)
    with contextlib.suppress(BadRequest):  # the response stays the same either way
        await deliver(ctx.settings, user.email, f"Your Meowfee password reset code: {code}",
                      f"Hi {user.display_name},\n\nYour code to reset your Meowfee password is {code}. It works for 15 minutes.\n\n"
                      "If you didn't ask for this, ignore this email: your password stays the same.",
                      _code_page("Reset your password", f"Hi {html.escape(user.display_name)}, here's your code to choose a new password:", code))  # fmt: skip


async def reset_password(ctx: Ctx, who: str, code: str, password: str) -> None:
    from meowfee.core import security
    from meowfee.db import Session

    from . import accounts

    user = await accounts.find_login(ctx, who)
    if not user or not user.email or user.disabled:
        raise BadRequest(CODE_EXPIRED, field="code")
    security.check_password_strength(password, user.username, user.email or "")
    await _consume(ctx, "reset", user.email, code)
    user.password_hash = await security.hash_password(password)
    user.email_verified = True  # they proved they read that inbox
    await ctx.db.execute(delete(Session).where(Session.user_id == user.id))  # signed out everywhere
    await ctx.db.commit()
    audit.info("password reset done user=%s", user.id)


# ── a new device signed in ──────────────────────────────────────────────────
def signin_alert_later(settings: Any, email: str | None, verified: bool, device: str, ip: str) -> None:
    """Fire-and-forget: tell a verified address about a sign-in from a new device."""
    if not email or not verified:
        return
    when = (utcnow() + timedelta(hours=settings.tz_offset_hours)).strftime("%d %b %Y, %H:%M")

    async def go() -> None:
        with contextlib.suppress(BadRequest):
            await deliver(settings, email, "New sign-in to your Meowfee account",
                          f"Your account was signed in on {device} ({ip}) on {when}.\n\nIf this wasn't you, change your password now and sign out other devices in Settings → Sign-in & security.",
                          _page("New sign-in", f"<p>Your account was signed in on <b>{html.escape(device)}</b> ({html.escape(ip)}) on {when}.</p>"
                                "<p>If this wasn't you, change your password now and sign out other devices in <b>Settings → Sign-in &amp; security</b>.</p>"))  # fmt: skip

    asyncio.get_running_loop().create_task(go())
