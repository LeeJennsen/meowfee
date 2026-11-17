from typing import Any

from fastapi import APIRouter, Body

from meowfee.api.deps import CtxDep, UserDep
from meowfee.services import items

router = APIRouter(prefix="/api/items", tags=["items"])


@router.get("/{kind}")
async def list_items(kind: str, user: UserDep, ctx: CtxDep, since: float = 0, limit: int = 2000):
    return await items.list_(ctx, user, kind, since, limit)


@router.post("/{kind}")
async def create(kind: str, user: UserDep, ctx: CtxDep, body: dict[str, Any] = Body(...)):
    return await items.create(ctx, user, kind, body)


@router.patch("/{kind}/{item_id}")
async def update(kind: str, item_id: int, user: UserDep, ctx: CtxDep, body: dict[str, Any] = Body(...)):
    return await items.update(ctx, user, item_id, body)


@router.delete("/{kind}/{item_id}")
async def delete(kind: str, item_id: int, user: UserDep, ctx: CtxDep):
    await items.remove(ctx, user, item_id)
    return {"ok": True}
