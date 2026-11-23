"""Request-scoped dependencies: database session, service context, current user."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request

from meowfee.core.errors import Forbidden, Unauthorized
from meowfee.db import User
from meowfee.services import accounts
from meowfee.services.context import Ctx

COOKIE = "meowfee_session"
LEGACY_COOKIE = "voi_session"  # before the rename to Meowfee; upgraded on the next response


def session_token(conn) -> str | None:
    """The session cookie (new name, or the old one from before the rename)."""
    return conn.cookies.get(COOKIE) or conn.cookies.get(LEGACY_COOKIE)


def from_native_app(conn) -> bool:
    """The request comes from the Android app's WebView (https://localhost), not a meowfee page."""
    origin = (conn.headers.get("origin") or "").rstrip("/")
    return bool(origin) and origin in conn.app.state.settings.native_origin_list


def cookie_attrs(request) -> dict:
    """SameSite/Secure for the session cookie. Web pages: Lax, as always. The app calls meowfee
    from another origin (its own https://localhost), where a Lax cookie is never sent: None + Secure."""
    if from_native_app(request):
        return {"samesite": "none", "secure": True}
    settings = request.app.state.settings
    secure = settings.cookie_secure if settings.cookie_secure is not None else request.url.scheme == "https"
    return {"samesite": "lax", "secure": secure}


def has_app_header(request) -> bool:
    """CSRF guard: only Meowfee's own pages send this (x-voi from copies cached before the rename)."""
    return request.headers.get("x-meowfee") == "1" or request.headers.get("x-voi") == "1"


async def get_ctx(request: Request) -> AsyncIterator[Ctx]:
    st = request.app.state
    async with st.db.session() as session:
        yield Ctx(db=session, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter)


CtxDep = Annotated[Ctx, Depends(get_ctx)]


async def current_user(request: Request, ctx: CtxDep) -> User:
    user = await accounts.user_for_token(ctx, session_token(request))
    if not user:
        raise Unauthorized("Not signed in")
    # CSRF guard: a cross-site form or image can't add this header.
    if request.method not in ("GET", "HEAD", "OPTIONS") and not has_app_header(request):
        raise Forbidden("Missing request header")
    return user


UserDep = Annotated[User, Depends(current_user)]


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "?"
