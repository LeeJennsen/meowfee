from fastapi import APIRouter

from voi.api.deps import CtxDep, UserDep
from voi.schemas.api import CouplePatch, JoinIn
from voi.services import couples

router = APIRouter(prefix="/api/couple", tags=["couple"])


@router.post("")
async def create(user: UserDep, ctx: CtxDep):
    return await couples.create(ctx, user)


@router.post("/join")
async def join(body: JoinIn, user: UserDep, ctx: CtxDep):
    return await couples.join(ctx, user, body.code)


@router.patch("")
async def update(body: CouplePatch, user: UserDep, ctx: CtxDep):
    return await couples.update(ctx, user, body)


@router.post("/leave")
async def leave(user: UserDep, ctx: CtxDep):
    return await couples.leave(ctx, user)
