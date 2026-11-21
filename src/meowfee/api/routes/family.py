"""Family trees: trees and their members, people, trash and history, copies, export and import."""

from typing import Any

from fastapi import APIRouter, Body, Request
from fastapi.responses import Response

from meowfee.api.deps import CtxDep, UserDep
from meowfee.core.errors import TooLarge
from meowfee.services import family

router = APIRouter(prefix="/api/family", tags=["family"])
JSON = Body(...)


@router.get("/trees")
async def list_trees(user: UserDep, ctx: CtxDep):
    return await family.list_trees(ctx, user)


@router.post("/trees")
async def create_tree(user: UserDep, ctx: CtxDep, body: dict[str, Any] = JSON):
    return await family.create_tree(ctx, user, body)


@router.post("/trees/import")
async def import_json(user: UserDep, ctx: CtxDep, body: dict[str, Any] = JSON):
    """A new tree from a JSON export."""
    return await family.import_json(ctx, user, body)


@router.get("/trees/{tree_id}")
async def get_tree(tree_id: int, user: UserDep, ctx: CtxDep):
    return await family.get_tree(ctx, user, tree_id)


@router.patch("/trees/{tree_id}")
async def update_tree(tree_id: int, user: UserDep, ctx: CtxDep, body: dict[str, Any] = JSON):
    return await family.update_tree(ctx, user, tree_id, body)


@router.delete("/trees/{tree_id}")
async def delete_tree(tree_id: int, user: UserDep, ctx: CtxDep):
    await family.delete_tree(ctx, user, tree_id)
    return {"ok": True}


@router.get("/trees/{tree_id}/members")
async def list_members(tree_id: int, user: UserDep, ctx: CtxDep):
    return await family.list_members(ctx, user, tree_id)


@router.post("/trees/{tree_id}/members")
async def add_member(tree_id: int, user: UserDep, ctx: CtxDep, body: dict[str, Any] = JSON):
    return await family.add_member(ctx, user, tree_id, body)


@router.patch("/trees/{tree_id}/members/{uid}")
async def update_member(tree_id: int, uid: int, user: UserDep, ctx: CtxDep, body: dict[str, Any] = JSON):
    return await family.update_member(ctx, user, tree_id, uid, body)


@router.delete("/trees/{tree_id}/members/{uid}")
async def remove_member(tree_id: int, uid: int, user: UserDep, ctx: CtxDep):
    return await family.remove_member(ctx, user, tree_id, uid)


@router.post("/trees/{tree_id}/people")
async def add_person(tree_id: int, user: UserDep, ctx: CtxDep, body: dict[str, Any] = JSON):
    return await family.add_person(ctx, user, tree_id, body)


@router.patch("/trees/{tree_id}/people/{pid}")
async def update_person(tree_id: int, pid: int, user: UserDep, ctx: CtxDep, body: dict[str, Any] = JSON):
    return await family.update_person(ctx, user, tree_id, pid, body)


@router.delete("/trees/{tree_id}/people/{pid}")
async def remove_person(tree_id: int, pid: int, user: UserDep, ctx: CtxDep):
    """Into the trash (restore it from there)."""
    await family.remove_person(ctx, user, tree_id, pid)
    return {"ok": True}


@router.post("/trees/{tree_id}/people/{pid}/restore")
async def restore_person(tree_id: int, pid: int, user: UserDep, ctx: CtxDep):
    return await family.restore_person(ctx, user, tree_id, pid)


@router.get("/trees/{tree_id}/trash")
async def trash(tree_id: int, user: UserDep, ctx: CtxDep):
    return await family.trash(ctx, user, tree_id)


@router.delete("/trees/{tree_id}/trash")
async def empty_trash(tree_id: int, user: UserDep, ctx: CtxDep):
    return await family.empty_trash(ctx, user, tree_id)


@router.get("/trees/{tree_id}/history")
async def history(tree_id: int, user: UserDep, ctx: CtxDep, limit: int = 200):
    return await family.history(ctx, user, tree_id, limit)


@router.post("/trees/{tree_id}/history/{change_id}/revert")
async def revert(tree_id: int, change_id: int, user: UserDep, ctx: CtxDep):
    return await family.revert(ctx, user, tree_id, change_id)


@router.post("/trees/{tree_id}/fork")
async def fork(tree_id: int, user: UserDep, ctx: CtxDep, body: dict[str, Any] | None = Body(default=None)):
    """Keep a copy: a new tree of your own with everyone in this one."""
    return await family.fork(ctx, user, tree_id, body or {})


@router.get("/trees/{tree_id}/export.{fmt}")
async def export(tree_id: int, fmt: str, user: UserDep, ctx: CtxDep):
    if fmt not in ("ged", "json"):
        return Response(status_code=404)
    body, ctype, name = await family.export(ctx, user, tree_id, fmt)
    return Response(
        body.encode(),
        media_type=ctype,
        headers={"content-disposition": f'attachment; filename="{name}"', "cache-control": "no-store"},
    )


@router.get("/trees/{tree_id}/friends")
async def linked_friends(tree_id: int, user: UserDep, ctx: CtxDep):
    return await family.linked_friends(ctx, user, tree_id)


async def _body(request: Request) -> bytes:
    limit = family.MAX_IMPORT_BYTES
    too_big = TooLarge(f"Files can be up to {limit // (1024 * 1024)} MB")
    if int(request.headers.get("content-length") or 0) > limit:
        raise too_big
    chunks, size = [], 0
    async for chunk in request.stream():  # stop reading as soon as it's too big
        size += len(chunk)
        if size > limit:
            raise too_big
        chunks.append(chunk)
    return b"".join(chunks)


@router.post("/import")
async def preview_new(request: Request, user: UserDep, ctx: CtxDep):
    """Upload a family file (Word, GEDCOM or JSON; the raw file as the body) for a new tree:
    who's in it, nothing saved yet."""
    return await family.preview_import(ctx, user, None, await _body(request))


@router.post("/import/confirm")
async def confirm_new(user: UserDep, ctx: CtxDep, body: dict[str, Any] = JSON):
    """A new tree (`name`) with the previewed people."""
    return await family.confirm_import(ctx, user, None, body)


@router.post("/trees/{tree_id}/import")
async def preview_import(tree_id: int, request: Request, user: UserDep, ctx: CtxDep):
    """Upload a family file (the raw file as the body): who's in it, nothing saved yet."""
    return await family.preview_import(ctx, user, tree_id, await _body(request))


@router.post("/trees/{tree_id}/import/confirm")
async def confirm_import(tree_id: int, user: UserDep, ctx: CtxDep, body: dict[str, Any] = JSON):
    """Add the previewed people (optionally leaving some out) to the tree."""
    return await family.confirm_import(ctx, user, tree_id, body)


@router.get("/trees/{tree_id}/merge/{src_id}")
async def merge_preview(tree_id: int, src_id: int, user: UserDep, ctx: CtxDep):
    """Who'd match whom if tree `src_id` were merged into this one."""
    return await family.merge_preview(ctx, user, tree_id, src_id)


@router.post("/trees/{tree_id}/merge")
async def merge(tree_id: int, user: UserDep, ctx: CtxDep, body: dict[str, Any] = JSON):
    return await family.merge(ctx, user, tree_id, body)
