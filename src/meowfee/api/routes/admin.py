"""Admin-only endpoints (role = admin). No access to anyone's content."""

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from meowfee.api.deps import CtxDep, UserDep
from meowfee.services import admin

router = APIRouter(prefix="/api/admin", tags=["admin"])


class SuspendIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    suspended: bool = True
    reason: str = Field(default="", max_length=200)


@router.get("/overview")
async def overview(user: UserDep, ctx: CtxDep):
    admin.require_admin(user)
    return await admin.overview(ctx)


@router.get("/users")
async def users(user: UserDep, ctx: CtxDep, q: str = "", limit: int = 100):
    admin.require_admin(user)
    return await admin.users(ctx, q[:60], limit)


@router.post("/users/{user_id}/suspend")
async def suspend(user_id: int, body: SuspendIn, user: UserDep, ctx: CtxDep):
    admin.require_admin(user)
    return await admin.set_suspended(ctx, user, user_id, body.suspended, body.reason)
