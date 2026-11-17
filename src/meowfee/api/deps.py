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
