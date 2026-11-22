"""Accounts and sessions."""

from __future__ import annotations

import logging
import re
import secrets
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, select

from meowfee.core import security, uploads
from meowfee.core.errors import BadRequest, Conflict, Forbidden, NotFound, TooMany, Unauthorized
from meowfee.core.time import epoch, utcnow
from meowfee.db import AuthEvent, Item, LocationPoint, Media, Message, Session, User
from meowfee.schemas.api import MePatch

from . import analytics, live
from .context import Ctx
from .people import notify_partner, partner_of
from .serialize import couple_out, item_out, message_out, user_out
from .sharing import DEFAULT_SHARING, sharing_of

audit = logging.getLogger("meowfee.audit")  # security events: sign-ins, password changes, admin actions

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
# The Terms of use + Privacy policy people agree to (and that they're 18 or older).
# Change it when those pages change: everyone is asked to agree again, once.
TERMS_VERSION = "2026-11-19"  # adds the Community


def norm_email(v: str) -> str | None:
    v = (v or "").strip().lower()
    if not v:
        return None
    if not EMAIL_RE.match(v):
        raise BadRequest("That email doesn't look right. Check it and try again.", field="email")
    return v


async def _taken(ctx: Ctx, col: Any, value: str, me: int | None = None) -> bool:
    q = select(User.id).where(col == value)
    if me:
        q = q.where(User.id != me)
    return bool(await ctx.db.scalar(q))


async def free_username(ctx: Ctx, base: str) -> str:
    """A unique username from an email or name: "lee.j" → "lee.j", "lee.j2", …"""
    base = re.sub(r"[^a-z0-9_.]", "", base.lower())[:24] or "Meowfee"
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
    email_verified: bool = False,
    accept_terms: bool = False,
) -> str:
    if not accept_terms:
        raise BadRequest(TERMS_NEEDED, field="accept_terms")
    user = await create_user(
        ctx, username, password, display_name, email=email, email_verified=email_verified
    )
    accept_terms_now(user)
    return await _new_session(ctx, user, device, how=("signup", "password"))


TERMS_NEEDED = "Please confirm you're 18 or older and agree to the Terms of use and Privacy policy"


def accept_terms_now(user: User) -> None:
    """Record that this person agreed to today's terms (and confirmed they're 18+)."""
    user.terms_accepted_at = utcnow()
    user.terms_version = TERMS_VERSION


async def accept_terms(ctx: Ctx, user: User) -> dict[str, Any]:
    accept_terms_now(user)
    await ctx.db.commit()
    audit.info("terms %s accepted user=%s", TERMS_VERSION, user.id)
    return await me(ctx, user)


async def check_signup(
    ctx: Ctx, email: str, username: str = "", password: str = "", accept_terms: bool | None = None
) -> str:
    """Before emailing a sign-up code: catch what would fail at the last step (taken
    username, weak password, terms not ticked) while the form is still on screen."""
    em = norm_email(email)
    if not em:
        raise BadRequest("Enter your email", field="email")
    if accept_terms is False:
        raise BadRequest(TERMS_NEEDED, field="accept_terms")
    if username and await _taken(ctx, User.username, username.lower()):
        raise Conflict(USERNAME_TAKEN, field="username")
    if password:
        security.check_password_strength(password, username, em)
    return em


USERNAME_TAKEN = "That username is taken. Try adding a number or a dot."


async def create_user(
    ctx: Ctx,
    username: str,
    password: str | None,
    display_name: str,
    email: str = "",
    email_verified: bool = False,
) -> User:
    em = norm_email(email)
    username = (username or "").lower()
    if not (username or em):
        raise BadRequest("Choose a username and enter your email", field="username")
    if username and await _taken(ctx, User.username, username):
        raise Conflict(USERNAME_TAKEN, field="username")
    if em and await _taken(ctx, User.email, em):
        raise Conflict(EMAIL_TAKEN, field="email")
    if not username:
        username = await free_username(ctx, em.split("@")[0] if em else (display_name or "Meowfee"))
    user = User(
        username=username,
        email=em,
        email_verified=bool(em and email_verified),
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


EMAIL_TAKEN = "That email already has an account. Sign in instead."


async def _strong_hash(password: str, username: str, email: str) -> str:
    security.check_password_strength(password, username, email)
    return await security.hash_password(password)


async def find_login(ctx: Ctx, who: str) -> User | None:
    """Username or email."""
    who = who.strip()
    if "@" in who:
        return await ctx.db.scalar(select(User).where(User.email == who.lower()))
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
        # Never say which one was wrong: that would tell a stranger the account exists.
        raise Unauthorized(
            "That email or username and password don't match. Check both and try again.",
            field="password",
        )
    if user.disabled:
        audit.info("login refused (suspended) user=%s from %s", user.id, client)
        raise Forbidden("This account is suspended. Contact whoever runs this meowfee.")
    if security.needs_rehash(user.password_hash):  # quietly move old hashes to today's cost
        user.password_hash = await security.hash_password(password)
    audit.info("login ok user=%s from %s", user.id, client)
    known = await ctx.db.scalar(
        select(Session.token_hash)
        .where(Session.user_id == user.id, Session.user_agent == (user_agent or "")[:200])
        .limit(1)
    )
    token = await _new_session(ctx, user, (user_agent, client), how=("signin", "password"))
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


async def session_for(
    ctx: Ctx, user: User, device: tuple[str, str] = ("", ""), how: tuple[str, str] = ("signin", "other")
) -> str:
    return await _new_session(ctx, user, device, how)


async def _new_session(
    ctx: Ctx, user: User, device: tuple[str, str] = ("", ""), how: tuple[str, str] = ("signin", "other")
) -> str:
    token, token_hash = security.new_session_token()
    user_agent, ip = device
    ctx.db.add(AuthEvent(user_id=user.id, kind=how[0], method=how[1][:16]))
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
    await analytics.seen(ctx, user.id, session.user_agent or "")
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
    from meowfee.db import Couple

    couple = await ctx.db.get(Couple, user.couple_id) if user.couple_id else None
    partner = await partner_of(ctx, user)
    from meowfee.db import Identity

    links = (await ctx.db.scalars(select(Identity).where(Identity.user_id == user.id))).all()
    return {
        "user": user_out(user),
        # only ever sent to yourself (your partner gets user_out without these)
        "account": {
            "email": user.email or "",
            "has_password": not user.password_hash.startswith("!"),
            "email_verified": bool(user.email_verified),
            "linked": [{"provider": i.provider, "email": i.email or ""} for i in links],
            "prefs": (user.profile or {}).get("prefs"),  # None until first saved
            "role": user.role or "user",
            # which terms they agreed to; the app asks again when it isn't terms_current
            "terms_version": user.terms_version,
            "terms_current": TERMS_VERSION,
        },
        "sharing": sharing_of(user),
        "couple": couple_out(couple) if couple else None,
        "partner": user_out(partner, partner=True) if partner else None,
        "features": {
            "community": bool(ctx.settings.community),
            "mapbox_token": ctx.settings.mapbox_token or "",  # public by design (pk.*); the TomTom key isn't
            "traffic": bool(ctx.settings.tomtom_key),
            "limits": uploads.limits(ctx.settings),  # upload sizes in MB, the same the server checks
        },
    }


async def update_me(ctx: Ctx, user: User, body: MePatch, current_token: str = "") -> dict[str, Any]:
    if body.display_name:
        user.display_name = body.display_name
    if body.profile is not None:
        # consent is recorded by the server (POST /api/cycle/tracking), not written by the client
        # so are the pet's looks: animals, accessories and outfits are bought (POST /api/pet/looks)
        hidden = ("cycle_consent", "cat_acc", "cat_outfit", "cat_species", "cat_coat", "mail_log")
        given = {k: v for k, v in body.profile.items() if k not in hidden}
        prof = {**(user.profile or {}), **given}
        user.profile = prof
    if body.sharing is not None:
        sharing = sharing_of(user)
        sharing.update(body.sharing.model_dump(exclude_none=True))
        user.sharing = sharing
        if not sharing["location"] and not sharing.get("friends_location"):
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
    # Your own app settings (theme, sounds, recent emoji…) are yours alone: your partner's
    # screen only needs a refresh when something they can see changed.
    only_prefs = set((body.profile or {}).keys()) <= {"prefs"} and not (
        body.display_name or body.sharing or body.username or body.email is not None or body.password
    )
    if not only_prefs:
        await notify_partner(ctx, user, {"t": "profile"})
        await live.push_to_partner(ctx, user)
    if body.profile and "bio" in body.profile:
        from . import social

        await social.sync_avatar(ctx, user, picture=False)  # friends see your "About me" too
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
