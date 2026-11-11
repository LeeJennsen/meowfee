from fastapi import APIRouter, Request
from fastapi.responses import FileResponse

from voi.api.deps import COOKIE, CtxDep, UserDep
from voi.core.errors import NotFound, TooLarge
from voi.services import accounts, media

router = APIRouter(tags=["media"])


@router.post("/api/photos")
async def upload(
    request: Request, user: UserDep, ctx: CtxDep,
    caption: str = "", album: str = "", to_chat: int = 0, private: int = 0,
):  # fmt: skip
    limit = ctx.settings.max_upload_mb * 1024 * 1024
    if int(request.headers.get("content-length") or 0) > limit:
        raise TooLarge(f"Photo is larger than {ctx.settings.max_upload_mb} MB")
    chunks, size = [], 0
    async for chunk in request.stream():  # stop reading as soon as it's too big
        size += len(chunk)
        if size > limit:
            raise TooLarge(f"Photo is larger than {ctx.settings.max_upload_mb} MB")
        chunks.append(chunk)
    return await media.upload_photo(
        ctx, user, request.headers.get("content-type", ""), b"".join(chunks),
        caption=caption, album=album, to_chat=bool(to_chat), private=bool(private),
    )  # fmt: skip


@router.get("/media/{name}")
async def get_media(name: str, request: Request, ctx: CtxDep):
    # <img> tags can't send our header, so this only needs the cookie.
    user = await accounts.user_for_token(ctx, request.cookies.get(COOKIE))
    if not user or not user.couple_id:
        raise NotFound("Not found")
    path, content_type = await media.file_for(ctx, user, name)
    return FileResponse(
        path, media_type=content_type, headers={"Cache-Control": "private, max-age=31536000, immutable"}
    )
