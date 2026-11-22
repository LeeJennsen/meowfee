"""Media tool: download audio/video from a link, convert files. Temporary, owner-only."""

from __future__ import annotations

import asyncio
import hashlib
import mimetypes
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from meowfee.api.deps import CtxDep, UserDep
from meowfee.core.errors import AppError, BadRequest, NotFound, TooLarge, TooMany, Unsupported
from meowfee.services import mediatool as mt
from meowfee.services import mediaunlock as mu
from meowfee.services.mediajobs import MediaJobs

router = APIRouter(tags=["media tool"])


def _jobs(request: Request) -> MediaJobs:
    return request.app.state.media_jobs


def _enabled(ctx) -> None:
    if not ctx.settings.media_tool:
        raise NotFound("Not found")


def _caps() -> dict:
    ff, yt, pdf, pil = mt.have_ffmpeg(), mt.have_ytdlp(), mt.have_pdf(), mt.have_pillow()
    audio = [f for f in mt.TARGETS["audio"]] if ff else []
    video = list(mt.TARGETS["video"]) if ff else []
    image = list(mt.TARGETS["image"]) if pil else []
    document = list(mt.TARGETS["document"]) if pil else []
    return {
        "ffmpeg": ff, "yt_dlp": yt, "pdf": pdf, "pillow": pil,
        "audio": audio, "video": video, "image": image, "document": document,
        "pdf_to_image": pdf and pil,
    }  # fmt: skip


async def _claim(request: Request, ctx, user) -> MediaJobs:
    """Checks every new job needs: the tool is on, there's room, and the hourly limit isn't used up."""
    _enabled(ctx)
    jobs = _jobs(request)
    jobs.check_room(user.id)
    if not await ctx.limiter.hit(f"media:{user.id}", limit=ctx.settings.media_jobs_per_hour, window_s=3600):
        raise TooMany(
            f"You can start {ctx.settings.media_jobs_per_hour} jobs an hour. Try again a bit later."
        )
    return jobs


@router.get("/api/media/info")
async def info(request: Request, user: UserDep, ctx: CtxDep):
    s = ctx.settings
    if not s.media_tool:
        return {"enabled": False, "download": False, "convert": False, "unlock": False}
    c = _caps()
    download = c["ffmpeg"] and c["yt_dlp"]
    return {
        "enabled": True,
        "download": download,
        "convert": bool(c["audio"] or c["video"] or c["image"]),
        "unlock": True,
        "available": c,
        "download_formats": {
            "audio": [f for f in mt.TARGETS["audio"]] if download else [],
            "video": list(mt.DOWNLOAD_VIDEO) if download else [],
        },
        "targets": {
            "audio": [f for f in mt.possible_targets("audio") if f in c["audio"]],
            "video": [f for f in mt.possible_targets("video") if f in c["audio"] + c["video"]],
            "image": [f for f in mt.possible_targets("image") if f in c["image"] + c["document"]],
            "document": mt.possible_targets("document") if c["pdf_to_image"] else [],
        },
        "sites": mt.SITES,
        "limits": {
            "max_mb": s.media_max_mb,
            "max_video_min": s.media_max_video_min,
            "max_audio_min": s.media_max_audio_min,
            "timeout_min": s.media_timeout_min,
            "keep_minutes": s.media_ttl_min,
            "jobs_per_hour": s.media_jobs_per_hour,
        },
    }


class DownloadIn(BaseModel):
    url: str = Field(max_length=2000)
    mode: Literal["audio", "video"] = "audio"
    format: str = Field(default="", max_length=10)


@router.post("/api/media/download")
async def start_download(body: DownloadIn, request: Request, user: UserDep, ctx: CtxDep):
    _enabled(ctx)
    c = _caps()
    if not (c["ffmpeg"] and c["yt_dlp"]):
        raise BadRequest("Downloading isn't available on this server")
    fmt = (body.format or ("mp3" if body.mode == "audio" else "mp4")).lower()
    allowed = mt.AUDIO if body.mode == "audio" else set(mt.DOWNLOAD_VIDEO)
    if fmt not in allowed:
        raise BadRequest("Pick one of the listed formats", field="format")
    try:  # the link is checked (and its host resolved) before anything is queued
        url = await asyncio.to_thread(mt.check_url, body.url)
    except mt.MediaError as e:
        raise BadRequest(str(e), field=e.field) from e
    jobs = await _claim(request, ctx, user)
    host = (url.split("//", 1)[-1].split("/", 1)[0].split("@")[-1])[:60]
    job = jobs.new_job(user.id, "download", host, fmt, body.mode)

    def work(guard: mt.Guard):
        kw = {"audio_format": fmt} if body.mode == "audio" else {"video_format": fmt}
        path, title = mt.download(url, body.mode, job.dir / "out", guard=guard, **kw)
        return path, f"{mt.clean_name(title.replace('/', ' ').replace('\\', ' '), 'download')}{path.suffix}"

    jobs.start(job, work)
    return {"job": jobs.out(job)}


MAX_TEXT_FIELD = 1024  # bytes: the longest "format" or password we accept


class _TooBig(Exception):
    pass


async def _read_upload(
    request: Request, dest: Path, limit: int, text_fields: tuple[str, ...] = ("format",)
) -> tuple[str, dict[str, str]]:
    """Stream a multipart body to `dest` (never in memory), stopping at `limit` bytes.
    Returns (original file name, the short text fields asked for, e.g. "format" or "password")."""
    from python_multipart.multipart import MultipartParser, parse_options_header

    ctype, params = parse_options_header(request.headers.get("content-type", ""))
    if ctype != b"multipart/form-data" or b"boundary" not in params:
        raise BadRequest("Send the file as a form upload", field="file")
    st = {"hname": b"", "hval": b"", "headers": {}, "disp": {}, "size": 0, "filename": "", "text": {}}
    out = dest.open("wb")
    target: dict = {"w": None}

    def on_part_begin():
        st["headers"], st["disp"], target["w"] = {}, {}, None

    def on_header_field(data, start, end):
        st["hname"] += data[start:end]

    def on_header_value(data, start, end):
        st["hval"] += data[start:end]

    def on_header_end():
        st["headers"][st["hname"].lower()] = st["hval"]
        st["hname"] = st["hval"] = b""

    def on_headers_finished():
        _, opts = parse_options_header(st["headers"].get(b"content-disposition", b""))
        name = opts.get(b"name", b"").decode("utf-8", "replace")
        if name == "file":
            st["filename"] = opts.get(b"filename", b"").decode("utf-8", "replace")
            target["w"] = "file"
        elif name in text_fields:
            target["w"] = name
            st["text"].setdefault(name, bytearray())

    def on_part_data(data, start, end):
        chunk = data[start:end]
        if target["w"] == "file":
            st["size"] += len(chunk)
            if st["size"] > limit:
                raise _TooBig
            out.write(chunk)
        elif target["w"]:
            buf = st["text"][target["w"]]
            if len(buf) <= MAX_TEXT_FIELD:
                buf += chunk

    parser = MultipartParser(
        params[b"boundary"],
        {
            "on_part_begin": on_part_begin, "on_header_field": on_header_field,
            "on_header_value": on_header_value, "on_header_end": on_header_end,
            "on_headers_finished": on_headers_finished, "on_part_data": on_part_data,
        },
        max_size=limit + 1024 * 1024,
    )  # fmt: skip
    try:
        async for chunk in request.stream():
            parser.write(chunk)
        parser.finalize()
    except _TooBig as e:
        raise TooLarge(f"That file is larger than {limit // 1024 // 1024} MB", field="file") from e
    except Exception as e:  # a malformed body or the parser's own size cap
        if isinstance(e, TooLarge):
            raise
        raise BadRequest("That upload couldn't be read", field="file") from e
    finally:
        out.close()
    if not st["size"]:
        raise BadRequest("Choose a file first", field="file")
    fields = {}
    for k, buf in st["text"].items():
        if len(buf) > MAX_TEXT_FIELD:
            raise BadRequest("That is too long", field=k)
        fields[k] = buf.decode("utf-8", "replace")
    return st["filename"], fields


@router.post("/api/media/convert")
async def start_convert(request: Request, user: UserDep, ctx: CtxDep):
    """Multipart form: `file` and `format` (the target). The file is streamed to disk with a size cap,
    then its real type is found by looking inside it."""
    _enabled(ctx)
    jobs = await _claim(request, ctx, user)
    limit = jobs.max_bytes
    if int(request.headers.get("content-length") or 0) > limit + 1024 * 1024:
        raise TooLarge(f"That file is larger than {ctx.settings.media_max_mb} MB", field="file")
    job = jobs.new_job(user.id, "convert", "file", "")
    src = job.dir / "input"
    try:
        filename, fields = await _read_upload(request, src, limit)
        to = mt.normalise_target(fields.get("format", "").strip())
        orig = Path(filename.replace("\\", "/")).name
        job.label = mt.clean_name(orig, "file")[:80]
        c = _caps()
        usable = set(c["audio"] + c["video"] + c["image"] + c["document"])
        if to not in usable:
            raise BadRequest("Pick one of the listed formats", field="format")
        try:
            kind, _ = await asyncio.to_thread(mt.detect_kind, src)
        except mt.MediaError as e:
            raise Unsupported(str(e), field="file") from e
        if kind == "document" and not c["pdf_to_image"]:
            raise Unsupported("PDF conversion isn't available on this server", field="file")
        ext = Path(orig).suffix
        if to not in mt.possible_targets(kind, ext):
            raise BadRequest(f"A {kind} file can't be converted to .{to}", field="format")
    except BaseException:
        jobs.delete(user.id, job.id)
        raise
    job.to = to
    stem = Path(mt.clean_name(orig, "file")).stem or "file"

    def work(guard: mt.Guard):
        path, _kind = mt.convert(src, to, job.dir / "out", stem=stem, src_ext=ext, guard=guard)
        return path, path.name

    jobs.start(job, work)
    return {"job": jobs.out(job)}


@router.post("/api/media/compress")
async def start_compress(request: Request, user: UserDep, ctx: CtxDep):
    """Multipart form: `file` and `level` (low | medium | high). The result's note says how
    much smaller it got ("12.4 MB → 3.1 MB, 75% smaller")."""
    _enabled(ctx)
    jobs = await _claim(request, ctx, user)
    limit = jobs.max_bytes
    declared = int(request.headers.get("content-length") or 0)
    if declared > limit + 1024 * 1024:
        raise TooLarge(
            f"File ({declared / 1048576:.1f} MB) exceeds {ctx.settings.media_max_mb} MB limit", field="file"
        )
    job = jobs.new_job(user.id, "compress", "file", "")
    src = job.dir / "input"
    try:
        filename, fields = await _read_upload(request, src, limit, ("level",))
        level = fields.get("level", "medium").strip().lower()
        if level not in mt.COMPRESS_LEVELS:
            raise BadRequest("Pick low, medium or high", field="level")
        orig = Path(filename.replace("\\", "/")).name
        job.label = mt.clean_name(orig, "file")[:80]
    except BaseException:
        jobs.delete(user.id, job.id)
        raise
    job.to = level
    stem = Path(mt.clean_name(orig, "file")).stem or "file"
    ext = Path(orig).suffix
    before = src.stat().st_size

    def work(guard: mt.Guard):
        path, _kind = mt.compress(src, level, job.dir / "out", stem=stem, src_ext=ext, guard=guard)
        after = path.stat().st_size
        saved = round((1 - after / before) * 100) if before else 0
        job.note = f"{before / 1048576:.1f} MB → {after / 1048576:.1f} MB, " + (
            f"{saved}% smaller" if saved > 0 else "already as small as it gets"
        )
        return path, path.name

    jobs.start(job, work)
    return {"job": {**jobs.out(job), "before": before}}


def _unlock_error(e: mt.MediaError) -> AppError:
    """A friendly HTTP error for something that went wrong while looking at / unlocking a file."""
    if isinstance(e, mt.UnsupportedFormatError):
        return Unsupported(str(e), field="file")
    if isinstance(e, mt.LimitError):
        return TooLarge(str(e), field="file")
    return BadRequest(str(e), field=e.field or "file")


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(1 << 20):
            h.update(chunk)
    return h.hexdigest()


@router.post("/api/media/unlock")
async def start_unlock(request: Request, user: UserDep, ctx: CtxDep):
    """Multipart form: `file` and `password`. Makes an unlocked copy of a PDF, Office or ZIP file with the
    password the person typed (one try; never a guess). The password is only held in memory until the job
    has used it: it is not logged, stored, or sent back."""
    _enabled(ctx)
    s = ctx.settings
    jobs = _jobs(request)
    jobs.check_room(user.id)
    limit = jobs.max_bytes
    if int(request.headers.get("content-length") or 0) > limit + 1024 * 1024:
        raise TooLarge(f"That file is larger than {s.media_max_mb} MB", field="file")
    job = jobs.new_job(user.id, "unlock", "file", "")
    src = job.dir / "input"
    box: dict[str, str] = {}  # holds the password until the job has used it
    try:
        filename, fields = await _read_upload(request, src, limit, ("password",))
        box["pw"] = fields.get("password", "")
        orig = Path(filename.replace("\\", "/")).name
        job.label = mt.clean_name(orig, "file")[:80]
        ext = Path(orig).suffix.lstrip(".")
        try:
            info = await asyncio.to_thread(mu.inspect, src, ext, limit)
        except mt.MediaError as e:
            raise _unlock_error(e) from e
        job.to = info.ext
        if info.needs_password:
            # wrong passwords are limited per uploaded file (its content) and per person
            fkey = f"unlock-file:{user.id}:{await asyncio.to_thread(_sha256, src)}"
            ukey = f"unlock-user:{user.id}"
            if (
                await ctx.limiter.used(fkey, 3600) >= s.media_unlock_tries_per_file
                or await ctx.limiter.used(ukey, 3600) >= s.media_unlock_wrong_per_hour
            ):
                raise TooMany("Too many wrong passwords. Try again later.", field="password")
            try:
                await asyncio.to_thread(mu.check_password, src, info, box["pw"])
            except mu.WrongPasswordError as e:
                if box["pw"]:  # leaving it empty is a reminder, not a guess
                    await ctx.limiter.hit(fkey, s.media_unlock_tries_per_file, 3600)
                    await ctx.limiter.hit(ukey, s.media_unlock_wrong_per_hour, 3600)
                raise _unlock_error(e) from e
            except mt.MediaError as e:
                raise _unlock_error(e) from e
        if not await ctx.limiter.hit(f"media:{user.id}", limit=s.media_jobs_per_hour, window_s=3600):
            raise TooMany(f"You can start {s.media_jobs_per_hour} jobs an hour. Try again a bit later.")
    except BaseException:
        box.clear()
        jobs.delete(user.id, job.id)
        raise
    stem = Path(job.label).stem or "file"

    def work(guard: mt.Guard):
        try:
            path, name, note = mu.unlock(src, job.dir / "out", info, box.get("pw", ""), stem, guard)
        finally:
            box.clear()  # the password is not needed any more
        job.note = note
        return path, name

    jobs.start(job, work)
    return {"job": jobs.out(job)}


@router.get("/api/media/jobs")
async def my_jobs(request: Request, user: UserDep, ctx: CtxDep):
    _enabled(ctx)
    jobs = _jobs(request)
    return {"jobs": [jobs.out(j) for j in jobs.mine(user.id)]}


@router.get("/api/media/jobs/{job_id}/file")
async def job_file(job_id: str, request: Request, user: UserDep, ctx: CtxDep):
    _enabled(ctx)
    job = _jobs(request).get(user.id, job_id)
    if job.status != "done" or not job.path or not job.path.is_file():
        raise NotFound("Not found")
    ctype = mimetypes.guess_type(job.name or "")[0] or "application/octet-stream"
    return FileResponse(
        job.path,
        media_type=ctype,
        filename=job.name,
        content_disposition_type="attachment",
        headers={
            "Cache-Control": "private, no-store",
            "Content-Security-Policy": "sandbox; default-src 'none'; media-src 'self'; img-src 'self'; style-src 'unsafe-inline'",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.delete("/api/media/jobs/{job_id}")
async def delete_job(job_id: str, request: Request, user: UserDep, ctx: CtxDep):
    _enabled(ctx)
    _jobs(request).delete(user.id, job_id)
    return {"ok": True}
