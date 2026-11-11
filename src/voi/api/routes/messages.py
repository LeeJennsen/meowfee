from fastapi import APIRouter

from voi.api.deps import CtxDep, UserDep
from voi.schemas.api import MessageIn, MessagePatch, ReadIn
from voi.services import messages

router = APIRouter(prefix="/api/messages", tags=["messages"])


@router.get("")
async def page(user: UserDep, ctx: CtxDep, before: int = 0, limit: int = 50, q: str = ""):
    return await messages.page(ctx, user, before, limit, q)


@router.post("")
async def send(body: MessageIn, user: UserDep, ctx: CtxDep):
    return await messages.send(ctx, user, body)


@router.patch("/{message_id}")
async def change(message_id: int, body: MessagePatch, user: UserDep, ctx: CtxDep):
    return await messages.change(ctx, user, message_id, body)


@router.post("/read")
async def read(body: ReadIn, user: UserDep, ctx: CtxDep):
    await messages.mark_read(ctx, user, body.upto)
    return {"ok": True}
