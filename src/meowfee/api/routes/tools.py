"""Life tools with a server side: Devices (remote shutter with consent) and My apps (site icons)."""

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from meowfee.api.deps import CtxDep, UserDep
from meowfee.services import apps, devices

router = APIRouter(prefix="/api", tags=["tools"])


class AskIn(BaseModel):
    owner: int
    mode: Literal["photo", "video"] = "photo"


class ConsentIn(BaseModel):
    controller: int
    allow: bool = False


@router.post("/devices/shutter/ask")
async def shutter_ask(body: AskIn, user: UserDep, ctx: CtxDep):
    return await devices.ask(ctx, user, body.owner, body.mode)


@router.post("/devices/shutter/consent")
async def shutter_consent(body: ConsentIn, user: UserDep, ctx: CtxDep):
    return await devices.consent(ctx, user, body.controller, body.allow)


@router.post("/devices/shutter/fire")
async def shutter_fire(body: AskIn, user: UserDep, ctx: CtxDep):
    return await devices.fire(ctx, user, body.owner)


@router.get("/apps/icon")
async def app_icon(user: UserDep, url: str):
    """The icon of an https site, as a small data: URL (or null)."""
    return await apps.favicon(url[:500])
