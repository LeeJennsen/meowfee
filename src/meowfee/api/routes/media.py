from fastapi import APIRouter, Request
from fastapi.responses import FileResponse

from meowfee.api.deps import CtxDep, UserDep, has_app_header, session_token
from meowfee.core.errors import Forbidden, NotFound, TooLarge
from meowfee.services import accounts, media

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


@router.post("/api/me/picture/{kind}")
async def set_picture(kind: str, request: Request, user: UserDep, ctx: CtxDep):
    """Your profile picture (kind=avatar) or app background (kind=wallpaper)."""
    _csrf(request)
    limit = ctx.settings.max_upload_mb * 1024 * 1024
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > limit:
            raise TooLarge(f"Photo is larger than {ctx.settings.max_upload_mb} MB")
        chunks.append(chunk)
    return {
        "profile": await media.set_picture(
            ctx, user, kind, request.headers.get("content-type", ""), b"".join(chunks)
        )
    }


@router.delete("/api/me/picture/{kind}")
async def clear_picture(kind: str, request: Request, user: UserDep, ctx: CtxDep):
    _csrf(request)
    return {"profile": await media.clear_picture(ctx, user, kind)}


def _csrf(request: Request) -> None:
    if not has_app_header(request):
        raise Forbidden("Missing request header")


@router.get("/media/{name}")
async def get_media(name: str, request: Request, ctx: CtxDep):
    # <img> tags can't send our header, so this only needs the cookie.
    user = await accounts.user_for_token(ctx, session_token(request))
    if not user or not user.couple_id:
        raise NotFound("Not found")
    path, content_type, original = await media.file_for(ctx, user, name)
    inline = content_type.startswith(("image/", "audio/", "video/")) or content_type == "application/pdf"
    # sandbox: even if a file were opened directly, it can't run scripts as meowfee
    headers = {
        "Cache-Control": "private, max-age=31536000, immutable",
        "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'",
    }
    if name in await _once_names(ctx, name):
        headers["Cache-Control"] = "no-store"
    if not inline or original:
        from urllib.parse import quote

        disp = "inline" if inline else "attachment"
        headers["Content-Disposition"] = f"{disp}; filename*=UTF-8''{quote(original or name)}"
    return FileResponse(path, media_type=content_type, headers=headers)


async def _once_names(ctx, name: str) -> set[str]:
    from meowfee.db import Media

    m = await ctx.db.get(Media, name)
    return {name} if m and m.once else set()
