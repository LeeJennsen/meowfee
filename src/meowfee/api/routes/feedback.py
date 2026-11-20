"""Feedback tickets. Everyone sends and sees their own; admins see and answer all."""

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from meowfee.api.deps import CtxDep, UserDep
from meowfee.services import feedback

router = APIRouter(tags=["feedback"])


class FeedbackIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    category: Literal["bug", "idea", "question", "other"] = "other"
    subject: str = Field(min_length=1, max_length=120)
    body: str = Field(min_length=1, max_length=4000)
    context: dict[str, str] = Field(default_factory=dict)


class TicketPatch(BaseModel):
    model_config = ConfigDict(extra="ignore")
    status: Literal["open", "in_progress", "done", "closed"] | None = None
    reply: str | None = Field(default=None, max_length=4000)


@router.post("/api/feedback", status_code=201)
async def send(body: FeedbackIn, user: UserDep, ctx: CtxDep):
    return await feedback.create(ctx, user, body.category, body.subject, body.body, body.context)


@router.get("/api/feedback")
async def mine(user: UserDep, ctx: CtxDep):
    return await feedback.mine(ctx, user)


@router.get("/api/admin/feedback")
async def all_tickets(user: UserDep, ctx: CtxDep, status: str = ""):
    return await feedback.all_tickets(ctx, user, status)


@router.patch("/api/admin/feedback/{ticket_id}")
async def update(ticket_id: int, body: TicketPatch, user: UserDep, ctx: CtxDep):
    return await feedback.update(ctx, user, ticket_id, body.status, body.reply)


@router.post("/api/admin/feedback/claude")
async def send_all_to_claude(user: UserDep, ctx: CtxDep):
    return await feedback.send_all_to_claude(ctx, user)


@router.post("/api/admin/feedback/{ticket_id}/claude")
async def send_to_claude(ticket_id: int, user: UserDep, ctx: CtxDep):
    return await feedback.send_to_claude(ctx, user, ticket_id)
