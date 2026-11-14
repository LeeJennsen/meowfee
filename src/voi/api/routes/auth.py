import hmac

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse

from voi.api.deps import COOKIE, CtxDep, UserDep, client_ip
from voi.core.errors import Forbidden, TooMany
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


def _signup_mode(settings) -> str:
    """open | code | closed. "code" without a code configured fails safe to closed."""
    if settings.registration == "code" and not settings.registration_code:
        return "closed"
    return settings.registration


@router.get("/signup")
async def signup_mode(request: Request):
    """Tells the sign-up screen whether to ask for an invite code."""
    return {"mode": _signup_mode(request.app.state.settings)}


@router.post("/register")
async def register(body: RegisterIn, request: Request, ctx: CtxDep):
    _csrf(request)
    settings = request.app.state.settings
    mode = _signup_mode(settings)
    if mode == "closed":
        raise Forbidden("Sign-up is closed")
    if mode == "code":
        if not await ctx.limiter.hit(f"signup:{client_ip(request)}", limit=10, window_s=600):
            raise TooMany("Too many attempts — wait a few minutes.")
        if not hmac.compare_digest(body.invite_code.encode(), settings.registration_code.encode()):
            raise Forbidden("That invite code isn't right")
    device = (request.headers.get("user-agent", ""), client_ip(request))
    token = await accounts.register(ctx, body.username, body.password, body.display_name, device)
    return _with_cookie(request, token)


@router.post("/login")
async def login(body: LoginIn, request: Request, ctx: CtxDep):
    _csrf(request)
    token = await accounts.login(
        ctx, body.username, body.password, client_ip(request), request.headers.get("user-agent", "")
    )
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
async def update_me(body: MePatch, request: Request, user: UserDep, ctx: CtxDep):
    return await accounts.update_me(ctx, user, body, request.cookies.get(COOKIE, ""))


@router.get("/sessions")
async def list_sessions(request: Request, user: UserDep, ctx: CtxDep):
    return await accounts.sessions(ctx, user, request.cookies.get(COOKIE, ""))


@router.delete("/sessions/{session_id}")
async def revoke_session(session_id: str, user: UserDep, ctx: CtxDep):
    await accounts.revoke_session(ctx, user, session_id)
    return {"ok": True}


@router.post("/sessions/revoke-others")
async def revoke_others(request: Request, user: UserDep, ctx: CtxDep):
    return {"revoked": await accounts.revoke_other_sessions(ctx, user, request.cookies.get(COOKIE, ""))}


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
