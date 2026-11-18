"""Period tracker: consent, your partner's shared summary, deleting your cycle data."""

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict

from meowfee.api.deps import CtxDep, UserDep
from meowfee.services import accounts, cycle

router = APIRouter(prefix="/api/cycle", tags=["cycle"])


class TrackingIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    on: bool


@router.post("/tracking")
async def tracking(body: TrackingIn, user: UserDep, ctx: CtxDep):
    """Turn tracking on (records your consent) or off."""
    await cycle.set_tracking(ctx, user, body.on)
    return await accounts.me(ctx, user)


@router.get("/partner")
async def partner(user: UserDep, ctx: CtxDep, day: date | None = None):
    """What your partner chose to share about their cycle (null when nothing is shared)."""
    return {"share": await cycle.partner_view(ctx, user, day)}


@router.delete("/data")
async def delete_data(user: UserDep, ctx: CtxDep):
    deleted = await cycle.delete_all(ctx, user)
    return {"deleted": deleted, **(await accounts.me(ctx, user))}
