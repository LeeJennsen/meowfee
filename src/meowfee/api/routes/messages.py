from fastapi import APIRouter

from meowfee.api.deps import CtxDep, UserDep
from meowfee.schemas.api import MessageIn, MessagePatch, ReadIn
from meowfee.services import messages

router = APIRouter(prefix="/api/messages", tags=["messages"])


@router.get("")
async def page(
    user: UserDep,
    ctx: CtxDep,
    before: int = 0,
    after: int = 0,
    limit: int = 50,
    q: str = "",
    kind: str = "",
    starred: bool = False,
    sender: str = "",
    thread: str = "chat",
):
    """sender: "me" or "them" narrows a search to one person. thread: chat | notes."""
    return await messages.page(
        ctx,
        user,
        before,
        limit,
        q,
        after=after,
        kind=kind,
        starred=starred,
        sender=sender,
        thread="notes" if thread == "notes" else "chat",
    )


@router.get("/date")
async def at_date(ts: float, user: UserDep, ctx: CtxDep, thread: str = "chat"):
    """The first message on or after a time (for jump to date)."""
    return {"id": await messages.at_date(ctx, user, ts, "notes" if thread == "notes" else "chat")}


@router.get("/around/{message_id}")
async def around(message_id: int, user: UserDep, ctx: CtxDep, thread: str = "chat"):
    return await messages.around(ctx, user, message_id, thread="notes" if thread == "notes" else "chat")


@router.post("")
async def send(body: MessageIn, user: UserDep, ctx: CtxDep):
    return await messages.send(ctx, user, body)


@router.patch("/{message_id}")
async def change(message_id: int, body: MessagePatch, user: UserDep, ctx: CtxDep):
    return await messages.change(ctx, user, message_id, body)


@router.get("/{message_id}/info")
async def info(message_id: int, user: UserDep, ctx: CtxDep):
    return await messages.info(ctx, user, message_id)


@router.post("/delivered")
async def delivered(body: ReadIn, user: UserDep, ctx: CtxDep):
    await messages.mark_delivered(ctx, user, body.upto)
    return {"ok": True}


@router.post("/read")
async def read(body: ReadIn, user: UserDep, ctx: CtxDep):
    await messages.mark_read(ctx, user, body.upto)
    return {"ok": True}
