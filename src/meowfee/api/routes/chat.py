from urllib.parse import quote

from fastapi import APIRouter, Request, Response
from fastapi.responses import PlainTextResponse, StreamingResponse

from meowfee.api.deps import CtxDep, UserDep
from meowfee.core import uploads
from meowfee.core.errors import BadRequest
from meowfee.schemas.api import (
    ChatSettingsIn,
    FcmTokenIn,
    GifSaveIn,
    LibraryIn,
    PushSubscriptionIn,
    ReminderIn,
    ScheduleIn,
)
from meowfee.services import gifs, media, messages, preview, push

router = APIRouter(prefix="/api/chat", tags=["chat"])
# The Android app's notifications (FCM): same payloads as Web Push, another delivery
push_router = APIRouter(prefix="/api/push", tags=["chat"])


@router.get("/settings")
async def settings(user: UserDep, ctx: CtxDep):
    return await messages.get_settings(ctx, user)


@router.patch("/settings")
async def update_settings(body: ChatSettingsIn, user: UserDep, ctx: CtxDep):
    return await messages.update_settings(ctx, user, body.disappear, body.wallpaper, body.theme, body.dim)


@router.post("/files")
async def upload(request: Request, user: UserDep, ctx: CtxDep, private: int = 0):
    """Upload an attachment (raw body). Then send a message that refers to it."""
    body = await uploads.read_body(
        request, uploads.limit_mb(ctx.settings, request.headers.get("content-type", ""), "file")
    )
    from urllib.parse import unquote

    name = unquote(request.headers.get("x-file-name", ""))[:200]
    return await media.upload_chat_file(
        ctx, user, request.headers.get("content-type", ""), body, name, private=bool(private)
    )


@router.get("/preview")
async def link_preview(url: str, user: UserDep):
    if len(url) > 600:
        raise BadRequest("Link is too long")
    return {"preview": await preview.preview(url)}


@router.get("/scheduled")
async def scheduled(user: UserDep, ctx: CtxDep):
    return await messages.scheduled(ctx, user)


@router.post("/scheduled")
async def schedule(body: ScheduleIn, user: UserDep, ctx: CtxDep):
    return await messages.schedule(ctx, user, body.body, body.send_at, note=body.note)


@router.delete("/scheduled/{sid}")
async def cancel(sid: int, user: UserDep, ctx: CtxDep):
    await messages.cancel_scheduled(ctx, user, sid)
    return {"ok": True}


@router.get("/export")
async def export(user: UserDep, ctx: CtxDep):
    return PlainTextResponse(
        await messages.export_text(ctx, user),
        headers={"Content-Disposition": 'attachment; filename="meowfee-chat.txt"'},
    )


@router.get("/unread")
async def unread(user: UserDep, ctx: CtxDep):
    return {"unread": await messages.unread_count(ctx, user)}


@router.get("/push/key")
async def push_key(user: UserDep, ctx: CtxDep):
    return {"key": push.keys(ctx)[1]}


@router.post("/push/subscribe")
async def push_subscribe(body: PushSubscriptionIn, user: UserDep, ctx: CtxDep):
    if not body.keys.get("p256dh") or not body.keys.get("auth"):
        raise BadRequest("Missing keys")
    await push.subscribe(ctx, user, body.endpoint, body.keys["p256dh"], body.keys["auth"])
    return {"ok": True}


@router.post("/push/unsubscribe")
async def push_unsubscribe(body: PushSubscriptionIn, user: UserDep, ctx: CtxDep):
    await push.unsubscribe(ctx, user, body.endpoint)
    return {"ok": True}


@push_router.post("/fcm")
async def push_fcm(body: FcmTokenIn, user: UserDep, ctx: CtxDep):
    await push.subscribe_fcm(ctx, user, body.token)
    return {"ok": True, "sending": push.fcm_credentials(ctx) is not None}


@push_router.post("/fcm/remove")
async def push_fcm_remove(body: FcmTokenIn, user: UserDep, ctx: CtxDep):
    await push.unsubscribe_fcm(ctx, user, body.token)
    return {"ok": True}


@router.post("/reminders")
async def remind(body: ReminderIn, user: UserDep, ctx: CtxDep):
    return await messages.remind(ctx, user, body.message_id, body.at)


@router.get("/stats")
async def stats(user: UserDep, ctx: CtxDep, tz: int = 0):
    """Chat insights. tz: minutes east of UTC (so hours and days are local)."""
    return await messages.stats(ctx, user, tz)


@router.get("/export.zip")
async def export_zip(user: UserDep, ctx: CtxDep):
    tmp = await messages.export_zip(ctx, user)

    def chunks():
        with tmp:
            while block := tmp.read(256 * 1024):
                yield block

    return StreamingResponse(
        chunks(),
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="meowfee-chat.zip"'},
    )


# ── stickers & GIFs ──
@router.get("/library")
async def library(user: UserDep, ctx: CtxDep):
    return await messages.library(ctx, user)


@router.post("/library")
async def library_add(body: LibraryIn, user: UserDep, ctx: CtxDep):
    return await messages.library_add(ctx, user, body.file, body.kind)


@router.delete("/library/{name}")
async def library_remove(name: str, user: UserDep, ctx: CtxDep):
    return await messages.library_remove(ctx, user, name)


@router.get("/gifs")
async def gif_search(user: UserDep, ctx: CtxDep, q: str = "", kind: str = "gifs", page: int = 1):
    if not gifs.enabled(ctx):
        return {"enabled": False, "items": []}
    items = await gifs.search(ctx, kind, q, page)
    for i in items:
        i["thumb"] = f"/api/chat/gifs/thumb?u={quote(i['thumb'], safe='')}"
    return {"enabled": True, "provider": ctx.settings.gif_provider, "items": items}


@router.get("/gifs/thumb")
async def gif_thumb(u: str, user: UserDep, ctx: CtxDep):
    if len(u) > 800 or not u.startswith("https://"):
        raise BadRequest("Bad link")
    ctype, body = await gifs.thumb(ctx, u)
    return Response(body, media_type=ctype, headers={"Cache-Control": "private, max-age=86400"})


@router.post("/gifs/save")
async def gif_save(body: GifSaveIn, user: UserDep, ctx: CtxDep):
    """Download a chosen GIF/sticker into your chat media; then send it as a message."""
    ctype, data = await gifs.download(ctx, body.url)
    return await media.upload_chat_file(ctx, user, ctype, data, "gif." + ctype.split("/")[1])
