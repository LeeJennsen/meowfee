from typing import Any

from fastapi import APIRouter, Body

from meowfee.api.deps import CtxDep, UserDep
from meowfee.services import daylog

router = APIRouter(prefix="/api/day", tags=["daily log"])


@router.get("/{day}")
async def get_day(day: str, user: UserDep, ctx: CtxDep):
    return await daylog.get_day(ctx, user, day)


@router.post("/{day}/batch")
async def save_batch(day: str, user: UserDep, ctx: CtxDep, body: dict[str, Any] = Body(...)):
    return await daylog.save_batch(ctx, user, day, body)
