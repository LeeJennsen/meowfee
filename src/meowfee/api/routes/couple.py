from fastapi import APIRouter, Request

from meowfee.api.deps import CtxDep, UserDep, client_ip
from meowfee.core.errors import TooMany
from meowfee.schemas.api import CouplePatch, JoinIn
from meowfee.services import couples

router = APIRouter(prefix="/api/couple", tags=["couple"])


@router.post("")
async def create(user: UserDep, ctx: CtxDep):
    return await couples.create(ctx, user)


@router.post("/join")
async def join(body: JoinIn, request: Request, user: UserDep, ctx: CtxDep):
    # codes can't be guessed from many accounts at one address either
    if not await ctx.limiter.hit(
        f"join-ip:{client_ip(request)}", limit=ctx.settings.joins_per_hour, window_s=3600
    ):
        raise TooMany("Too many attempts from here. Try again later.")
    return await couples.join(ctx, user, body.code)


@router.post("/code")
async def code(user: UserDep, ctx: CtxDep):
    """A code to link a partner (starting a fresh space if yours has an ex's history)."""
    return await couples.link_code(ctx, user)


@router.patch("")
async def update(body: CouplePatch, user: UserDep, ctx: CtxDep):
    return await couples.update(ctx, user, body)


@router.post("/leave")
async def leave(user: UserDep, ctx: CtxDep):
    return await couples.leave(ctx, user)
