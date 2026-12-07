"""Application factory: builds the FastAPI app and its shared resources."""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from meowfee import __version__
from meowfee.api.routes import (
    admin,
    appbundle,
    auth,
    bodyplan,
    capture,
    chat,
    couple,
    cycle,
    daylog,
    family,
    feedback,
    finance,
    health,
    items,
    live,
    market,
    media,
    mediatool,
    messages,
    overview,
    pets,
    rooms,
    social,
    system,
    tools,
    vision,
    widget,
    ws,
)
from meowfee.config import Settings, get_settings
from meowfee.core.errors import AppError
from meowfee.core.logging import request_id, setup_logging
from meowfee.core.ratelimit import MemoryRateLimiter, RedisRateLimiter
from meowfee.db import Database
from meowfee.realtime.hub import build_hub
from meowfee.storage import LocalStorage

log = logging.getLogger("meowfee")
STATIC = Path(__file__).parent / "static"

UPLOAD_PATHS = (
    "/api/photos",
    "/api/me/picture",
    "/api/chat/files",
    "/api/finance/import",
    "/api/finance/receipt",
    "/api/media/convert",
)
FETCH_PATHS = (
    "/api/rooms/search",
    "/api/chat/gifs",
    "/api/chat/gif",
    "/api/chat/preview",
    "/api/food/search",
    "/api/weather",
    "/api/nav",
    "/api/apps/icon",
    "/api/holidays",
    "/api/market",
)

# Tiles come from OpenStreetMap; fonts from Google Fonts; everything else is local.
CSP = "; ".join([
    "default-src 'self'",
    "script-src 'self' https://open.spotify.com https://w.soundcloud.com https://api.mapbox.com",
    "frame-src https://www.youtube-nocookie.com https://www.youtube.com https://open.spotify.com"
    " https://w.soundcloud.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://api.mapbox.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.fr https://server.arcgisonline.com"
    " https://upload.wikimedia.org https://www.gutenberg.org https://archive.org https://*.archive.org"
    " https://i.ytimg.com https://i.scdn.co https://i1.sndcdn.com https://api.mapbox.com",
    "media-src 'self' blob: https:",
    "connect-src 'self' ws: wss: https://open.spotify.com https://*.spotify.com"
    " https://api.mapbox.com https://events.mapbox.com https://*.tiles.mapbox.com",
    "worker-src 'self' blob:",  # Mapbox GL runs its workers from blob: URLs
    "child-src blob:",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
])  # fmt: skip


async def _background_jobs(app: FastAPI, every: float = 15) -> None:
    """Send scheduled messages and clear disappeared ones. Safe to run on every instance."""
    from meowfee.services import alerts, checkin, lifecycle, messages, pets, reminders
    from meowfee.services.context import Ctx

    st = app.state
    tick = 0
    while True:
        await asyncio.sleep(every)
        tick += 1
        try:
            async with st.db.session() as s:
                ctx = Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter)
                await messages.send_due(ctx)
                await messages.purge_expired(ctx)
                st.media_jobs.purge()  # finished media jobs and their files, after an hour
                await reminders.check_alarms(ctx)  # every tick (~15 s), so alarms ring on time
                await reminders.check_medicines(ctx)
                await reminders.check_cycles(ctx)
                # Price alerts every ~2 minutes (prices are cached for a minute).
                if tick % max(1, int(120 // every)) == 0:
                    await alerts.check(ctx)
                # Calendar reminders, every minute.
                if tick % max(1, int(60 // every)) == 0:
                    await reminders.check(ctx)
                # The Sunday-evening money check-in (checked every ~10 minutes, sent once a week).
                if tick % max(1, int(600 // every)) == 0:
                    await checkin.send_weekly(ctx)
                    await pets.check_reminders(ctx)  # opt-in, at most one gentle note a day
                    await lifecycle.run(ctx)  # welcome, tips and a nudge after a week away
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("background job failed")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    setup_logging(settings.log_level, settings.log_json)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        db = Database(settings.database_url)
        if settings.auto_migrate:
            await db.migrate()
        redis = None
        if settings.redis_url:
            from redis.asyncio import from_url

            redis = from_url(settings.redis_url, decode_responses=True)
            await redis.ping()
        hub = build_hub(redis)
        await hub.start()
        app.state.settings = settings
        app.state.db = db
        app.state.redis = redis
        app.state.hub = hub
        app.state.storage = LocalStorage(settings.media_dir)
        app.state.limiter = RedisRateLimiter(redis) if redis else MemoryRateLimiter()
        from meowfee.services.mediajobs import MediaJobs

        app.state.media_jobs = MediaJobs(settings)
        from meowfee.services import push

        push.DB = db
        from meowfee.services import admin as admin_svc
        from meowfee.services.context import Ctx

        async with db.session() as s0:  # MEOWFEE_ADMINS → admin role
            await admin_svc.apply_admins(
                Ctx(db=s0, hub=hub, settings=settings, storage=app.state.storage, limiter=app.state.limiter)
            )
        jobs = asyncio.create_task(_background_jobs(app)) if settings.env != "test" else None
        log.info(
            "meowfee %s started (db=%s, realtime=%s)",
            __version__, db.engine.dialect.name, "redis" if redis else "memory",
        )  # fmt: skip
        try:
            yield
        finally:
            if jobs:
                jobs.cancel()
            await hub.stop()
            if redis is not None:
                await redis.aclose()
            await db.dispose()

    app = FastAPI(
        title="meowfee",
        version=__version__,
        lifespan=lifespan,
        docs_url="/api/docs" if settings.env != "prod" else None,
        redoc_url=None,
        openapi_url="/api/openapi.json" if settings.env != "prod" else None,
    )

    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError):
        body = {"detail": exc.detail}
        if exc.field:
            body["field"] = exc.field
        return JSONResponse(body, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError):
        first = exc.errors()[0] if exc.errors() else {"loc": [], "msg": "Invalid request"}
        # ("body", "username", "constrained-str") → "username": drop the request part
        # and pydantic's union-member tags, keep real names and list indexes.
        field = ".".join(
            str(p)
            for p in first["loc"]
            if p not in ("body", "query") and (isinstance(p, int) or str(p).isidentifier())
        )
        if not field:
            return JSONResponse({"detail": first["msg"]}, 422)
        return JSONResponse({"detail": f"{field}: {first['msg']}", "field": field}, 422)

    @app.middleware("http")
    async def _request_context(request: Request, call_next):
        # Refuse oversized JSON / form bodies early. File uploads (raw bytes or multipart:
        # photos, videos, the media converter…) are never caught here: each upload route has
        # its own, larger limit and says how big the file was.
        ctype = request.headers.get("content-type", "").split(";")[0].strip().lower()
        if (
            request.method in ("POST", "PUT", "PATCH")
            and ctype in ("application/json", "application/x-www-form-urlencoded")
            and not request.url.path.startswith(
                ("/hooks/email", "/api/finance/import", "/api/finance/statement")
            )
        ):
            size = request.headers.get("content-length")
            if size and size.isdigit() and int(size) > settings.max_body_kb * 1024:
                return JSONResponse({"detail": "Request is too large"}, status_code=413)
        # App-wide rate limits per address (sign-in, sign-up and partner codes have
        # their own stricter ones).
        path = request.url.path
        if path.startswith("/api/") and hasattr(request.app.state, "limiter"):
            ip = request.client.host if request.client else "?"
            lim = request.app.state.limiter
            checks = [(f"api:{ip}", settings.api_per_minute, 60)]
            if request.method == "POST" and path.startswith(UPLOAD_PATHS):
                checks.append((f"upload:{ip}", settings.uploads_per_10min, 600))
            if path.startswith(FETCH_PATHS) and not path.startswith(
                "/api/chat/gifs/thumb"
            ):  # thumbnails load in dozens
                checks.append((f"fetch:{ip}", settings.fetches_per_minute, 60))
            for key, limit, window in checks:
                if not await lim.hit(key, limit=limit, window_s=window):
                    return JSONResponse(
                        {"detail": "Slow down a little and try again in a moment."},
                        status_code=429,
                        headers={"Retry-After": str(window)},
                    )
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
        token = request_id.set(rid)
        start = time.perf_counter()
        try:
            resp = await call_next(request)
        except Exception:
            log.exception("unhandled error on %s %s", request.method, request.url.path)
            resp = JSONResponse({"detail": "Something went wrong"}, status_code=500)
        finally:
            request_id.reset(token)
        ms = (time.perf_counter() - start) * 1000
        if request.url.path.startswith("/api"):
            log.info("%s %s %s %.0fms", request.method, request.url.path, resp.status_code, ms)
        h = resp.headers
        h["X-Request-ID"] = rid
        # Sessions from before the rename: move the cookie to its new name, so nobody
        # is signed out (the old name is still accepted until then).
        from meowfee.api.deps import COOKIE, LEGACY_COOKIE

        old = request.cookies.get(LEGACY_COOKIE)
        if old and not request.cookies.get(COOKIE) and "set-cookie" not in h:
            secure = (
                settings.cookie_secure
                if settings.cookie_secure is not None
                else request.url.scheme == "https"
            )
            resp.set_cookie(
                COOKIE,
                old,
                httponly=True,
                samesite="lax",
                secure=secure,
                max_age=settings.session_days * 86400,
                path="/",
            )
            resp.delete_cookie(LEGACY_COOKIE, path="/")
        if request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https":
            h.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        h.setdefault("Cross-Origin-Opener-Policy", "same-origin")
        h.setdefault("X-Frame-Options", "DENY")
        h.setdefault("X-Content-Type-Options", "nosniff")
        h.setdefault("Referrer-Policy", "same-origin")
        h.setdefault("Permissions-Policy", "geolocation=(self), camera=(self), microphone=(self)")
        h.setdefault("Content-Security-Policy", CSP)
        if request.url.path in ("/", "/sw.js") or request.url.path.endswith((".js", ".css", ".html")):
            h["Cache-Control"] = "no-cache"
        elif request.url.path.startswith("/api"):
            h.setdefault("Cache-Control", "no-store")
        return resp

    for r in (
        auth,
        admin,
        bodyplan,
        couple,
        live,
        items,
        daylog,
        messages,
        chat,
        media,
        mediatool,
        overview,
        finance,
        capture,
        health,
        cycle,
        market,
        pets,
        rooms,
        feedback,
        family,
        social,
        system,
        tools,
        vision,
        widget,
        ws,
    ):
        app.include_router(r.router)
    app.include_router(admin.public)  # announcements and usage counts
    app.include_router(chat.push_router)  # the Android app's notification token (FCM)
    app.include_router(appbundle.router)  # the Android app's web code, for over-the-air updates
    app.mount("/static", StaticFiles(directory=STATIC), name="static")
    # The Android app runs the web code from its own origin (https://localhost) and calls meowfee
    # across origins: allowed for those origins only, with the session cookie. Added last, so it
    # runs first: preflights are answered before the rate limits and the CSRF header check.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.native_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["content-type", "x-meowfee", "x-file-name", "x-request-id", "range", "x-pdf-password"],
        expose_headers=["content-disposition", "content-length", "x-request-id", "retry-after"],
        max_age=600,
    )
    return app
