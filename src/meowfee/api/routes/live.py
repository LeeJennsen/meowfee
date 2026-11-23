from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from meowfee.api.deps import CtxDep, UserDep
from meowfee.services import live, mapshare

router = APIRouter(prefix="/api", tags=["live"])


@router.get("/live")
async def snapshot(user: UserDep, ctx: CtxDep):
    return await live.snapshot(ctx, user)


class StateIn(BaseModel):
    battery: dict | None = None
    location: dict | None = None
    app_state: str | None = None
    display: dict | None = None


@router.post("/live/state")
async def post_state(body: StateIn, user: UserDep, ctx: CtxDep):
    """A device's state, for when the app's WebSocket isn't open (the Android background service)."""
    await live.update(ctx, user, body.model_dump(exclude_none=True))
    return {"ok": True}


@router.get("/locations")
async def locations(user: UserDep, ctx: CtxDep, who: str = "partner", hours: float = 24):
    return await live.history(ctx, user, who, hours)


class ShareIn(BaseModel):
    mode: Literal["once", "live"]
    to: Literal["friends"] | Annotated[list[int], Field(max_length=50)]
    minutes: int | None = None
    lat: float | None = None
    lng: float | None = None
    acc: float | None = None


@router.get("/map/people")
async def map_people(user: UserDep, ctx: CtxDep):
    """Friends (and anyone sharing with you) to show on your map."""
    return await mapshare.people(ctx, user)


@router.get("/map/shares")
async def my_shares(user: UserDep, ctx: CtxDep):
    return await mapshare.mine(ctx, user)


@router.post("/map/shares")
async def share_location(body: ShareIn, user: UserDep, ctx: CtxDep):
    return await mapshare.share(ctx, user, body.model_dump())


@router.delete("/map/shares")
async def stop_all_shares(user: UserDep, ctx: CtxDep):
    return await mapshare.stop(ctx, user)


@router.delete("/map/shares/{sid}")
async def stop_share(sid: int, user: UserDep, ctx: CtxDep):
    return await mapshare.stop(ctx, user, sid)
