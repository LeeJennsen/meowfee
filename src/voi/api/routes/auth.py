from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse

from voi.api.deps import COOKIE, CtxDep, UserDep, client_ip
from voi.core.errors import Forbidden
from voi.schemas.api import LoginIn, MePatch, RegisterIn
from voi.services import accounts

router = APIRouter(prefix="/api", tags=["auth"])


def _with_cookie(request: Request, token: str) -> Response:
    settings = request.app.state.settings
    secure = settings.cookie_secure if settings.cookie_secure is not None else request.url.scheme == "https"
    resp = JSONResponse({"ok": True})
    resp.set_cookie(
        COOKIE, token, httponly=True, samesite="lax", secure=secure,
        max_age=settings.session_days * 86400, path="/",
    )  # fmt: skip
    return resp


def _csrf(request: Request) -> None:
    if request.headers.get("x-voi") != "1":
        raise Forbidden("Missing request header")


@router.post("/register")
async def register(body: RegisterIn, request: Request, ctx: CtxDep):
    _csrf(request)
    token = await accounts.register(ctx, body.username, body.password, body.display_name)
    return _with_cookie(request, token)


@router.post("/login")
async def login(body: LoginIn, request: Request, ctx: CtxDep):
    _csrf(request)
    token = await accounts.login(ctx, body.username, body.password, client_ip(request))
    return _with_cookie(request, token)


@router.post("/logout")
async def logout(request: Request, user: UserDep, ctx: CtxDep):
    await accounts.logout(ctx, request.cookies.get(COOKIE, ""))
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(COOKIE, path="/")
    return resp


@router.get("/me")
async def me(user: UserDep, ctx: CtxDep):
    return await accounts.me(ctx, user)


@router.patch("/me")
async def update_me(body: MePatch, user: UserDep, ctx: CtxDep):
    return await accounts.update_me(ctx, user, body)


@router.delete("/me")
async def delete_me(user: UserDep, ctx: CtxDep):
    await accounts.delete_account(ctx, user)
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(COOKIE, path="/")
    return resp


@router.get("/export")
async def export(user: UserDep, ctx: CtxDep):
    return JSONResponse(
        await accounts.export(ctx, user),
        headers={"Content-Disposition": 'attachment; filename="voi-export.json"'},
    )
