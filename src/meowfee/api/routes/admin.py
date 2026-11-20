"""Admin-only endpoints (role = admin). No access to anyone's content."""

from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from meowfee.api.deps import CtxDep, UserDep
from meowfee.services import admin, analytics, announce

router = APIRouter(prefix="/api/admin", tags=["admin"])
public = APIRouter(tags=["updates"])
Kind = Literal["feature", "update", "fix", "plan", "notice"]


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


@router.get("/analytics")
async def get_analytics(user: UserDep, ctx: CtxDep, span: int = 60):
    """The dashboard: active people, sign-ups and sign-ins, retention, devices, usage."""
    admin.require_admin(user)
    return await analytics.dashboard(ctx, span)


# ── announcements: everyone reads, admins write ──────────────────────────────
class AnnounceIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    title: Annotated[str, Field(min_length=1, max_length=120)]
    body: Annotated[str, Field(max_length=5000)] = ""
    kind: Kind = "feature"
    pinned: bool = False


class AnnounceEdit(BaseModel):
    model_config = ConfigDict(extra="ignore")
    title: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    body: Annotated[str, Field(max_length=5000)] | None = None
    kind: Kind | None = None
    pinned: bool | None = None


class UsageIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    areas: dict[str, int]


@public.get("/api/announcements")
async def announcements(user: UserDep, ctx: CtxDep):
    return {"items": await announce.listing(ctx)}


@public.post("/api/announcements")
async def add_announcement(body: AnnounceIn, user: UserDep, ctx: CtxDep):
    admin.require_admin(user)
    return await announce.create(ctx, user, body.title, body.body, body.kind, body.pinned)


@public.patch("/api/announcements/{aid}")
async def edit_announcement(aid: int, body: AnnounceEdit, user: UserDep, ctx: CtxDep):
    admin.require_admin(user)
    return await announce.update(ctx, aid, body.model_dump())


@public.delete("/api/announcements/{aid}")
async def delete_announcement(aid: int, user: UserDep, ctx: CtxDep):
    admin.require_admin(user)
    await announce.remove(ctx, aid)
    return {"ok": True}


@public.post("/api/usage")
async def usage(body: UsageIn, user: UserDep, ctx: CtxDep):
    """Which parts of the app you opened (counts only), for the admin dashboard."""
    return {"recorded": await analytics.record_usage(ctx, user.id, body.areas)}
