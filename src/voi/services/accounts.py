"""Accounts and sessions."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import delete, select

from voi.core import security
from voi.core.errors import BadRequest, Conflict, Forbidden, NotFound, TooMany, Unauthorized
from voi.core.time import epoch, utcnow
from voi.db import Item, LocationPoint, Media, Message, Session, User
from voi.schemas.api import MePatch

from . import live
from .context import Ctx
from .people import notify_partner, partner_of
from .serialize import couple_out, item_out, message_out, user_out
from .sharing import DEFAULT_SHARING, sharing_of


async def register(
    ctx: Ctx, username: str, password: str, display_name: str, device: tuple[str, str] = ("", "")
) -> str:
    username = username.lower()
    if await ctx.db.scalar(select(User.id).where(User.username == username)):
        raise Conflict("That username is taken")
    user = User(
        username=username,
        display_name=(display_name or username)[:40],
        password_hash=await security.hash_password(password),
        sharing=dict(DEFAULT_SHARING),
    )
    ctx.db.add(user)
    await ctx.db.flush()
    return await _new_session(ctx, user, device)


async def login(ctx: Ctx, username: str, password: str, client: str, user_agent: str = "") -> str:
    username = username.lower()
    if not await ctx.limiter.hit(f"login:{client}:{username}", limit=10, window_s=300):
        raise TooMany("Too many attempts — wait a few minutes.")
    user = await ctx.db.scalar(select(User).where(User.username == username))
    if not user or not await security.verify_password(password, user.password_hash):
        raise Unauthorized("Wrong username or password")
    return await _new_session(ctx, user, (user_agent, client))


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
    from voi.db import Couple

    couple = await ctx.db.get(Couple, user.couple_id) if user.couple_id else None
    partner = await partner_of(ctx, user)
    return {
        "user": user_out(user),
        "sharing": sharing_of(user),
        "couple": couple_out(couple) if couple else None,
        "partner": user_out(partner) if partner else None,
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
    if body.password:
        if not await security.verify_password(body.old_password or "", user.password_hash):
            raise Forbidden("Current password is wrong")
        user.password_hash = await security.hash_password(body.password)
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
