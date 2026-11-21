"""Family tree extras: import a tree from a Word file, and the friends people are linked to."""

from typing import Any

from fastapi import APIRouter, Body, Request

from meowfee.api.deps import CtxDep, UserDep
from meowfee.core.errors import TooLarge
from meowfee.services import family, family_docx

router = APIRouter(prefix="/api/family", tags=["family"])


@router.post("/import")
async def preview_import(request: Request, user: UserDep, ctx: CtxDep):
    """Upload a .docx (the raw file as the body): who's in it, nothing saved yet."""
    limit = family_docx.MAX_DOCX_BYTES
    too_big = TooLarge(f"Word files can be up to {limit // (1024 * 1024)} MB")
    if int(request.headers.get("content-length") or 0) > limit:
        raise too_big
    chunks, size = [], 0
    async for chunk in request.stream():  # stop reading as soon as it's too big
        size += len(chunk)
        if size > limit:
            raise too_big
        chunks.append(chunk)
    return await family.preview_import(ctx, user, b"".join(chunks))


@router.post("/import/confirm")
async def confirm_import(user: UserDep, ctx: CtxDep, body: dict[str, Any] = Body(...)):
    """Add the previewed people (optionally leaving some out) to the tree."""
    return await family.confirm_import(ctx, user, body)


@router.get("/friends")
async def linked_friends(user: UserDep, ctx: CtxDep):
    return await family.linked_friends(ctx, user)
