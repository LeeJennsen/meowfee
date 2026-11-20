"""Sign in with Google or Microsoft (OpenID Connect, authorization-code flow).

Each provider switches on when its client id and secret are configured. The id
token comes straight from the provider's token endpoint over TLS, so its claims
are trusted without checking the signature (OpenID Connect Core 3.1.3.7).
"""

from __future__ import annotations

import asyncio
import base64
import json
import secrets
import urllib.parse
import urllib.request
from typing import Any

from sqlalchemy import select

from meowfee.core.errors import BadRequest, Conflict, Forbidden
from meowfee.db import Identity, User

from . import accounts
from .context import Ctx

PROVIDERS = {
    "google": {
        "name": "Google",
        "auth": "https://accounts.google.com/o/oauth2/v2/auth",
        "token": "https://oauth2.googleapis.com/token",
    },
    "microsoft": {
        "name": "Microsoft",
        "auth": "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        "token": "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    },
}


def _creds(settings: Any, provider: str) -> tuple[str, str] | None:
    cid = getattr(settings, f"{provider}_client_id", None)
    sec = getattr(settings, f"{provider}_client_secret", None)
    return (cid, sec) if cid and sec and settings.public_url else None


def enabled(settings: Any) -> list[dict[str, str]]:
    return [{"key": k, "name": v["name"]} for k, v in PROVIDERS.items() if _creds(settings, k)]


def redirect_uri(settings: Any, provider: str) -> str:
    return f"{settings.public_url.rstrip('/')}/api/oauth/{provider}/callback"


def start_url(settings: Any, provider: str) -> tuple[str, str]:
    """(provider sign-in URL, state to keep in a cookie)."""
    if provider not in PROVIDERS or not (c := _creds(settings, provider)):
        raise BadRequest("That sign-in isn't set up on this server")
    state = secrets.token_urlsafe(24)
    q = {
        "client_id": c[0], "redirect_uri": redirect_uri(settings, provider), "response_type": "code",
        "scope": "openid email profile", "state": state, "prompt": "select_account",
    }  # fmt: skip
    return f"{PROVIDERS[provider]['auth']}?{urllib.parse.urlencode(q)}", state


def _exchange_sync(settings: Any, provider: str, code: str) -> dict[str, Any]:
    cid, sec = _creds(settings, provider)  # type: ignore[misc]
    body = urllib.parse.urlencode({
        "code": code, "client_id": cid, "client_secret": sec,
        "redirect_uri": redirect_uri(settings, provider), "grant_type": "authorization_code",
    }).encode()  # fmt: skip
    req = urllib.request.Request(PROVIDERS[provider]["token"], data=body, method="POST")  # noqa: S310 (fixed https URL)
    req.add_header("Content-Type", "application/x-www-form-urlencoded")
    with urllib.request.urlopen(req, timeout=12) as r:  # noqa: S310
        tok = json.load(r)
    idt = tok.get("id_token") or ""
    try:
        payload = idt.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    except (IndexError, ValueError) as e:
        raise BadRequest("The sign-in didn't return an identity") from e


async def claims(ctx: Ctx, provider: str, code: str) -> dict[str, Any]:
    c = await asyncio.to_thread(_exchange_sync, ctx.settings, provider, code)
    email = (c.get("email") or c.get("preferred_username") or "").lower()
    # Google says whether it checked the email; a Microsoft work/school or personal
    # account's email isn't guaranteed, so it never merges into an existing account.
    verified = provider == "google" and c.get("email_verified") in (True, "true")
    return {"sub": str(c.get("sub") or ""), "email": email if "@" in email else "", "verified": verified,
            "name": (c.get("name") or c.get("given_name") or "")[:40]}  # fmt: skip


async def link(ctx: Ctx, user: User, provider: str, info: dict[str, Any]) -> None:
    row = await ctx.db.scalar(
        select(Identity).where(Identity.provider == provider, Identity.subject == info["sub"])
    )
    if row and row.user_id != user.id:
        raise Conflict(f"That {PROVIDERS[provider]['name']} account is linked to someone else")
    if not row:
        ctx.db.add(
            Identity(user_id=user.id, provider=provider, subject=info["sub"], email=info["email"] or None)
        )
    if info["verified"] and not user.email and not await accounts._taken(ctx, User.email, info["email"]):
        user.email = info["email"]
    await ctx.db.commit()


async def unlink(ctx: Ctx, user: User, provider: str) -> None:
    rows = (await ctx.db.scalars(select(Identity).where(Identity.user_id == user.id))).all()
    if user.password_hash.startswith("!") and len(rows) <= 1:
        raise Forbidden("Set a password first, so you can still sign in")
    for r in rows:
        if r.provider == provider:
            await ctx.db.delete(r)
    await ctx.db.commit()


async def sign_in(
    ctx: Ctx, provider: str, info: dict[str, Any], device: tuple[str, str], can_signup: bool
) -> str:
    """A session token: the account this sign-in is linked to, else a new account."""
    if not info["sub"]:
        raise BadRequest("The sign-in didn't return an identity")
    row = await ctx.db.scalar(
        select(Identity).where(Identity.provider == provider, Identity.subject == info["sub"])
    )
    user = await ctx.db.get(User, row.user_id) if row else None
    if user and user.disabled:
        raise Forbidden("This account is suspended")
    if user:
        return await accounts.session_for(ctx, user, device, how=("signin", provider))
    # meowfee doesn't verify the emails people type in, so an account showing this email
    # proves nothing: never sign into it from Google (that would let someone set up an
    # account with your email in advance and catch your Google sign-in).
    if info["email"] and await accounts._taken(ctx, User.email, info["email"]):
        raise Conflict(
            f"An account with {info['email']} already exists. Sign in with its password, then link "
            f"{PROVIDERS[provider]['name']} in Settings → Sign-in & security."
        )
    if not can_signup:
        raise Forbidden("Sign-up is closed on this server")
    email = (
        info["email"]
        if info["verified"] and not await accounts._taken(ctx, User.email, info["email"])
        else ""
    )
    new = await accounts.create_user(ctx, "", None, info["name"], email=email)
    ctx.db.add(Identity(user_id=new.id, provider=provider, subject=info["sub"], email=info["email"] or None))
    return await accounts.session_for(ctx, new, device, how=("signup", provider))  # commits
