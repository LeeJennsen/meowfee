"""Request-scoped dependencies: database session, service context, current user."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request

from voi.core.errors import Forbidden, Unauthorized
from voi.db import User
from voi.services import accounts
from voi.services.context import Ctx

COOKIE = "voi_session"


async def get_ctx(request: Request) -> AsyncIterator[Ctx]:
    st = request.app.state
    async with st.db.session() as session:
        yield Ctx(db=session, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter)


CtxDep = Annotated[Ctx, Depends(get_ctx)]


async def current_user(request: Request, ctx: CtxDep) -> User:
    user = await accounts.user_for_token(ctx, request.cookies.get(COOKIE))
    if not user:
        raise Unauthorized("Not signed in")
    # CSRF guard: a cross-site form or image can't add this header.
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("x-voi") != "1":
        raise Forbidden("Missing request header")
    return user


UserDep = Annotated[User, Depends(current_user)]


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "?"
