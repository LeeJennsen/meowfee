"""Android home-screen widgets: one snapshot, and one-tap actions (water, medicine, pet, heart)."""

from typing import Literal

from fastapi import APIRouter, Request

from meowfee.api.deps import CtxDep, UserDep
from meowfee.api.routes import health
from meowfee.services import widget

router = APIRouter(prefix="/api/widget", tags=["widget"])


@router.get("/summary")
async def summary(user: UserDep, ctx: CtxDep):
    return await widget.summary(ctx, user)


@router.post("/water")
async def water(user: UserDep, ctx: CtxDep):
    return await widget.add_water(ctx, user)


@router.post("/med/{item_id}/take")
async def take_med(item_id: int, request: Request, user: UserDep, ctx: CtxDep, slot: str = ""):
    return await health.dose(item_id, request, user, ctx, health.DoseIn(slot=slot))


@router.post("/pet/care")
async def pet_care(user: UserDep, ctx: CtxDep):
    return await widget.care_pet(ctx, user)


@router.post("/ping")
async def ping(user: UserDep, ctx: CtxDep):
    return await widget.ping(ctx, user)


@router.post("/pet/{action}")
async def pet_act(action: Literal["feed", "pet"], user: UserDep, ctx: CtxDep):
    return await widget.pet_act(ctx, user, action)
