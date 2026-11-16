"""Accounts and sessions."""

from __future__ import annotations

import logging
import re
import secrets
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, select

from kopimew.core import security
from kopimew.core.errors import BadRequest, Conflict, Forbidden, NotFound, TooMany, Unauthorized
from kopimew.core.time import epoch, utcnow
from kopimew.db import Item, LocationPoint, Media, Message, Session, User
from kopimew.schemas.api import MePatch

from . import live
from .context import Ctx
from .people import notify_partner, partner_of
from .serialize import couple_out, item_out, message_out, user_out
from .sharing import DEFAULT_SHARING, sharing_of

audit = logging.getLogger("kopimew.audit")  # security events: sign-ins, password changes, admin actions

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def norm_email(v: str) -> str | None:
    v = (v or "").strip().lower()
    if not v:
        return None
    if not EMAIL_RE.match(v):
        raise BadRequest("That email doesn't look right")
    return v


def norm_phone(v: str) -> str | None:
    """Keep digits and a leading +; a local Malaysian 01x number becomes +601x."""
    v = (v or "").strip()
    if not v:
        return None
    digits = re.sub(r"\D", "", v)
    if v.startswith("+"):
        out = "+" + digits
    elif digits.startswith("00"):
        out = "+" + digits[2:]
    elif digits.startswith("0"):
        out = "+60" + digits[1:]  # local format (KopiMew's home is Malaysia)
    else:
        out = "+" + digits
    if not 8 <= len(out) - 1 <= 15:
        raise BadRequest("That phone number doesn't look right")
    return out


async def _taken(ctx: Ctx, col: Any, value: str, me: int | None = None) -> bool:
    q = select(User.id).where(col == value)
    if me:
        q = q.where(User.id != me)
    return bool(await ctx.db.scalar(q))


async def free_username(ctx: Ctx, base: str) -> str:
    """A unique username from an email or name: "lee.j" → "lee.j", "lee.j2", …"""
    base = re.sub(r"[^a-z0-9_.]", "", base.lower())[:24] or "KopiMew"
    if len(base) < 3:
        base = (base + "user")[:24]
    name, n = base, 1
    while await _taken(ctx, User.username, name):
        n += 1
        name = f"{base}{n}"
    return name


async def register(
    ctx: Ctx,
    username: str,
    password: str | None,
    display_name: str,
    device: tuple[str, str] = ("", ""),
    email: str = "",
    phone: str = "",
) -> str:
    user = await create_user(ctx, username, password, display_name, email=email, phone=phone)
    return await _new_session(ctx, user, device)


async def create_user(
    ctx: Ctx, username: str, password: str | None, display_name: str, email: str = "", phone: str = ""
) -> User:
    em, ph = norm_email(email), norm_phone(phone)
    username = (username or "").lower()
    if not (username or em or ph):
        raise BadRequest("Choose a username, or sign up with your email or phone")
    if username and await _taken(ctx, User.username, username):
        raise Conflict("That username is taken")
    if em and await _taken(ctx, User.email, em):
        raise Conflict("That email already has an account. Sign in instead.")
    if ph and await _taken(ctx, User.phone, ph):
        raise Conflict("That phone number already has an account. Sign in instead.")
    if not username:
        username = await free_username(ctx, em.split("@")[0] if em else (display_name or "KopiMew"))
    user = User(
        username=username,
        email=em,
        phone=ph,
        display_name=(display_name or username)[:40],
        # no password (signed up with Google/Microsoft): "!" never matches a hash
        password_hash=await _strong_hash(password, username, em or "")
        if password
        else "!" + secrets.token_urlsafe(16),
        sharing=dict(DEFAULT_SHARING),
        role="admin"
        if username in {n.strip().lower() for n in (ctx.settings.admins or "").split(",")}
        else "user",
    )
    ctx.db.add(user)
    await ctx.db.flush()
    return user


async def _strong_hash(password: str, username: str, email: str) -> str:
    security.check_password_strength(password, username, email)
    return await security.hash_password(password)


async def find_login(ctx: Ctx, who: str) -> User | None:
    """Username, email or phone number."""
    who = who.strip()
    if "@" in who:
        return await ctx.db.scalar(select(User).where(User.email == who.lower()))
    if re.fullmatch(r"[+\d][\d\s()-]{6,}", who):
        try:
            return await ctx.db.scalar(select(User).where(User.phone == norm_phone(who)))
        except BadRequest:
            return None
    return await ctx.db.scalar(select(User).where(User.username == who.lower()))


async def login(ctx: Ctx, username: str, password: str, client: str, user_agent: str = "") -> str:
    key = username.strip().lower()
    # Three limits: this address + this account, the account from anywhere (slow,
    # spread-out guessing) and this address across accounts (credential stuffing).
    for bucket, limit, window in (
        (f"login:{client}:{key}", 10, 300),
        (f"login-acct:{key}", 30, 3600),
        (f"login-ip:{client}", ctx.settings.logins_per_10min, 600),
    ):
        if not await ctx.limiter.hit(bucket, limit=limit, window_s=window):
            audit.warning("login rate-limited %s from %s", key[:60], client)
            raise TooMany("Too many attempts. Wait a few minutes and try again.")
    user = await find_login(ctx, username)
    ok = (
        bool(user)
        and not user.password_hash.startswith("!")
        and await security.verify_password(password, user.password_hash)
    )
    if not ok:
        audit.info("login failed %s from %s", key[:60], client)
        raise Unauthorized("Wrong sign-in details or password")
    if user.disabled:
        audit.info("login refused (suspended) user=%s from %s", user.id, client)
        raise Forbidden("This account is suspended. Contact whoever runs this kopimew.")
    if security.needs_rehash(user.password_hash):  # quietly move old hashes to today's cost
        user.password_hash = await security.hash_password(password)
    audit.info("login ok user=%s from %s", user.id, client)
    known = await ctx.db.scalar(
        select(Session.token_hash)
        .where(Session.user_id == user.id, Session.user_agent == (user_agent or "")[:200])
        .limit(1)
    )
    token = await _new_session(ctx, user, (user_agent, client))
    if not known:  # a device this account hasn't used before
        from . import mail

        mail.signin_alert_later(
            ctx.settings, user.email, bool(user.email_verified), device_name(user_agent), client
        )
    return token


def device_name(ua: str) -> str:
    ua = ua or ""
    browser = next(
        (
            b
            for k, b in (
                ("Edg/", "Edge"),
                ("OPR/", "Opera"),
                ("Firefox/", "Firefox"),
                ("Chrome/", "Chrome"),
                ("Safari/", "Safari"),
            )
            if k in ua
        ),
        "a browser",
    )
    os_ = next(
        (
            o
            for k, o in (
                ("iPhone", "iPhone"),
                ("iPad", "iPad"),
                ("Android", "Android"),
                ("Windows", "Windows"),
                ("Mac OS X", "Mac"),
                ("Linux", "Linux"),
            )
            if k in ua
        ),
        "",
    )
    return f"{browser} on {os_}" if os_ else browser


async def session_for(ctx: Ctx, user: User, device: tuple[str, str] = ("", "")) -> str:
    return await _new_session(ctx, user, device)


async def _new_session(ctx: Ctx, user: User, device: tuple[str, str] = ("", "")) -> str:
    token, token_hash = security.new_session_token()
    user_agent, ip = device
    ctx.db.add(
        Session(
            token_hash=token_hash,
            user_id=user.id,
            expires_at=utcnow() + timedelta(days=ctx.settings.session_days),
            user_agent=(user_agent or "")[:200] or None,
            ip=(ip or "")[:64] or None,
        )
    )
    # Housekeeping: drop this user's expired sessions.
    await ctx.db.execute(delete(Session).where(Session.user_id == user.id, Session.expires_at < utcnow()))
    await ctx.db.commit()
    return token


async def user_for_token(ctx: Ctx, token: str | None) -> User | None:
    if not token:
        return None
    row = await ctx.db.execute(
        select(User, Session)
        .join(Session, Session.user_id == User.id)
        .where(Session.token_hash == security.hash_token(token))
    )
    found = row.first()
    if not found:
        return None
    user, session = found
    if user.disabled:
        return None
    now = utcnow()
    if epoch(session.expires_at) < now.timestamp():
        return None
    # Sliding expiry, written at most once an hour.
    if now.timestamp() - (epoch(session.last_used_at) or 0) > 3600:
        session.last_used_at = now
        session.expires_at = now + timedelta(days=ctx.settings.session_days)
        await ctx.db.commit()
    return user


async def logout(ctx: Ctx, token: str) -> None:
    await ctx.db.execute(delete(Session).where(Session.token_hash == security.hash_token(token)))
    await ctx.db.commit()


# ── signed-in devices ──────────────────────────────────────────────────────
# A session is shown by a short public id (the first 16 hex chars of its
# token hash). The hash is already one-way, so the prefix reveals nothing.
SESSION_ID_LEN = 16


async def sessions(ctx: Ctx, user: User, current_token: str) -> list[dict[str, Any]]:
    current = security.hash_token(current_token) if current_token else ""
    rows = await ctx.db.scalars(
        select(Session)
        .where(Session.user_id == user.id, Session.expires_at > utcnow())
        .order_by(Session.last_used_at.desc())
    )
    return [
        {
            "id": s.token_hash[:SESSION_ID_LEN],
            "user_agent": s.user_agent or "",
            "ip": s.ip or "",
            "created_at": epoch(s.created_at),
            "last_used_at": epoch(s.last_used_at),
            "current": s.token_hash == current,
        }
        for s in rows
    ]


async def revoke_session(ctx: Ctx, user: User, session_id: str) -> None:
    if len(session_id) != SESSION_ID_LEN or any(c not in "0123456789abcdef" for c in session_id):
        raise BadRequest("Bad session id")
    result = await ctx.db.execute(
        delete(Session).where(Session.user_id == user.id, Session.token_hash.startswith(session_id))
    )
    if not result.rowcount:
        raise NotFound("Session not found")
    await ctx.db.commit()


async def revoke_other_sessions(ctx: Ctx, user: User, current_token: str) -> int:
    keep = security.hash_token(current_token) if current_token else ""
    result = await ctx.db.execute(
        delete(Session).where(Session.user_id == user.id, Session.token_hash != keep)
    )
    await ctx.db.commit()
    return result.rowcount or 0


async def me(ctx: Ctx, user: User) -> dict[str, Any]:
    from kopimew.db import Couple

    couple = await ctx.db.get(Couple, user.couple_id) if user.couple_id else None
    partner = await partner_of(ctx, user)
    from kopimew.db import Identity

    links = (await ctx.db.scalars(select(Identity).where(Identity.user_id == user.id))).all()
    return {
        "user": user_out(user),
        # only ever sent to yourself (your partner gets user_out without these)
        "account": {
            "email": user.email or "",
            "phone": user.phone or "",
            "has_password": not user.password_hash.startswith("!"),
            "email_verified": bool(user.email_verified),
            "linked": [{"provider": i.provider, "email": i.email or ""} for i in links],
            "prefs": (user.profile or {}).get("prefs"),  # None until first saved
            "role": user.role or "user",
        },
        "sharing": sharing_of(user),
        "couple": couple_out(couple) if couple else None,
        "partner": user_out(partner, partner=True) if partner else None,
    }


async def update_me(ctx: Ctx, user: User, body: MePatch, current_token: str = "") -> dict[str, Any]:
    if body.display_name:
        user.display_name = body.display_name
    if body.profile is not None:
        user.profile = {**(user.profile or {}), **body.profile}
    if body.sharing is not None:
        sharing = sharing_of(user)
        sharing.update(body.sharing.model_dump(exclude_none=True))
        user.sharing = sharing
        if not sharing["location"]:
            await live.forget_location(ctx, user.id)  # turning it off also forgets it
    if body.username and body.username.lower() != user.username:
        if await _taken(ctx, User.username, body.username.lower(), user.id):
            raise Conflict("That username is taken")
        user.username = body.username.lower()
    if body.email is not None:
        em = norm_email(body.email)
        if em and await _taken(ctx, User.email, em, user.id):
            raise Conflict("That email is used by another account")
        if em != user.email:
            user.email_verified = False  # a new address has to be verified again
        user.email = em
    if body.phone is not None:
        ph = norm_phone(body.phone)
        if ph and await _taken(ctx, User.phone, ph, user.id):
            raise Conflict("That phone number is used by another account")
        user.phone = ph
    if body.password:
        has_password = not user.password_hash.startswith("!")
        if has_password and not await security.verify_password(body.old_password or "", user.password_hash):
            raise Forbidden("Current password is wrong")
        security.check_password_strength(body.password, user.username, user.email or "")
        user.password_hash = await security.hash_password(body.password)
        audit.info("password changed user=%s", user.id)
        # A new password signs out every other device.
        keep = security.hash_token(current_token) if current_token else ""
        await ctx.db.execute(delete(Session).where(Session.user_id == user.id, Session.token_hash != keep))
    elif body.old_password:
        raise BadRequest("Enter a new password")
    await ctx.db.commit()
    await notify_partner(ctx, user, {"t": "profile"})
    await live.push_to_partner(ctx, user)
    return await me(ctx, user)


async def delete_account(ctx: Ctx, user: User) -> None:
    """Delete the user and everything they wrote (cascades), including files."""
    names = list(await ctx.db.scalars(select(Media.id).where(Media.user_id == user.id)))
    await notify_partner(ctx, user, {"t": "unpaired"})
    await ctx.db.delete(user)
    await ctx.db.commit()
    for name in names:
        await ctx.storage.delete(name)


async def export(ctx: Ctx, user: User) -> dict[str, Any]:
    items = await ctx.db.scalars(select(Item).where(Item.user_id == user.id).order_by(Item.id))
    msgs = await ctx.db.scalars(select(Message).where(Message.user_id == user.id).order_by(Message.id))
    locs = await ctx.db.scalars(
        select(LocationPoint).where(LocationPoint.user_id == user.id).order_by(LocationPoint.id)
    )
    return {
        "exported_at": utcnow().timestamp(),
        "user": user_out(user),
        "sharing": sharing_of(user),
        "items": [item_out(i) for i in items],
        "messages": [message_out(m) for m in msgs],
        "locations": [
            {"lat": p.lat, "lng": p.lng, "acc": p.accuracy, "at": epoch(p.recorded_at)} for p in locs
        ],
    }
