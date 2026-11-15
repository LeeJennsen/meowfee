from fastapi import APIRouter

from kopimew.api.deps import CtxDep, UserDep
from kopimew.services import live

router = APIRouter(prefix="/api", tags=["live"])


@router.get("/live")
async def snapshot(user: UserDep, ctx: CtxDep):
    return await live.snapshot(ctx, user)


@router.get("/locations")
async def locations(user: UserDep, ctx: CtxDep, who: str = "partner", hours: float = 24):
    return await live.history(ctx, user, who, hours)
