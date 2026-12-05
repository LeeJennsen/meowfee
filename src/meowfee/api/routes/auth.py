import hmac
import html
import logging
import urllib.parse
from typing import Any

from fastapi import APIRouter, Body, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel, Field

from meowfee.api.deps import (
    COOKIE,
    CtxDep,
    UserDep,
    client_ip,
    cookie_attrs,
    has_app_header,
    session_token,
)
from meowfee.core.errors import AppError, BadRequest, Forbidden, TooMany
from meowfee.db import User
from meowfee.schemas.api import LoginIn, MePatch, RegisterIn
from meowfee.services import accounts, backup, lifecycle, mail, oauth

router = APIRouter(prefix="/api", tags=["auth"])
log = logging.getLogger("meowfee.auth")


def _secure(request: Request) -> bool:
    settings = request.app.state.settings
    return settings.cookie_secure if settings.cookie_secure is not None else request.url.scheme == "https"


def _with_cookie(request: Request, token: str, resp: Response | None = None) -> Response:
    settings = request.app.state.settings
    resp = resp or JSONResponse({"ok": True})
    resp.set_cookie(
        COOKIE, token, httponly=True, max_age=settings.session_days * 86400, path="/", **cookie_attrs(request),
    )  # fmt: skip
    return resp


def _csrf(request: Request) -> None:
    if not has_app_header(request):
        raise Forbidden("Missing request header")


def _signup_mode(settings) -> str:
    """open | code | closed. "code" without a code configured fails safe to closed."""
    if settings.registration == "code" and not settings.registration_code:
        return "closed"
    return settings.registration


@router.get("/signup")
async def signup_mode(request: Request):
    """Tells the sign-up screen whether to ask for an invite code."""
    settings = request.app.state.settings
    return {
        "mode": _signup_mode(settings),
        "providers": oauth.enabled(settings),
        "email": mail.configured(settings),
        "terms_version": accounts.TERMS_VERSION,
    }


# ── Google / Microsoft ───────────────────────────────────────────────────────
OAUTH_COOKIE = "meowfee_oauth"


@router.get("/oauth/{provider}/start")
async def oauth_start(provider: str, request: Request, link: int = 0):
    url, state = oauth.start_url(request.app.state.settings, provider)
    resp = RedirectResponse(url, status_code=303)
    resp.set_cookie(
        OAUTH_COOKIE, f"{provider}:{state}:{1 if link else 0}", httponly=True, samesite="lax",
        secure=_secure(request), max_age=600, path="/api/oauth",
    )  # fmt: skip
    return resp


@router.get("/oauth/{provider}/callback")
async def oauth_callback(
    provider: str, request: Request, ctx: CtxDep, code: str = "", state: str = "", error: str = ""
):
    kept = request.cookies.get(OAUTH_COOKIE, "").split(":")
    link = len(kept) == 3 and kept[2] == "1"
    back = "/#/settings/account" if link else "/"

    def oops(msg: str) -> Response:
        r = RedirectResponse(
            f"{back}{'&' if '?' in back else '?'}signin_error={urllib.parse.quote(msg)}", status_code=303
        )
        r.delete_cookie(OAUTH_COOKIE, path="/api/oauth")
        return r

    if error:
        return oops("Sign-in was cancelled")
    if len(kept) != 3 or kept[0] != provider or not code or not hmac.compare_digest(kept[1], state):
        return oops("That sign-in link expired. Try again.")
    try:
        info = await oauth.claims(ctx, provider, code)
        device = (request.headers.get("user-agent", ""), client_ip(request))
        if link:
            user = await accounts.user_for_token(ctx, session_token(request))
            if not user:
                return oops("Sign in to Meowfee first")
            await oauth.link(ctx, user, provider, info)
            resp = RedirectResponse(back, status_code=303)
        else:
            can = _signup_mode(request.app.state.settings) == "open"
            token = await oauth.sign_in(ctx, provider, info, device, can)
            resp = _with_cookie(request, token, RedirectResponse(back, status_code=303))
    except AppError as e:
        return oops(e.detail)
    except Exception:  # network trouble, odd replies: log it, show something kind
        log.exception("oauth %s sign-in failed", provider)
        return oops(f"Couldn't finish signing in with {oauth.PROVIDERS[provider]['name']}. Try again.")
    resp.delete_cookie(OAUTH_COOKIE, path="/api/oauth")
    return resp


@router.delete("/oauth/{provider}")
async def oauth_unlink(provider: str, request: Request, user: UserDep, ctx: CtxDep):
    _csrf(request)
    await oauth.unlink(ctx, user, provider)
    return await accounts.me(ctx, user)


@router.post("/register")
async def register(body: RegisterIn, request: Request, ctx: CtxDep):
    _csrf(request)
    settings = request.app.state.settings
    mode = _signup_mode(settings)
    if mode == "closed":
        raise Forbidden("Sign-up is closed")
    # a few sign-ups per address per hour, whatever the mode (stops bulk account bots)
    if not await ctx.limiter.hit(
        f"signup-ip:{client_ip(request)}", limit=settings.signups_per_hour, window_s=3600
    ):
        raise TooMany("Too many new accounts from here. Try again later.")
    if mode == "code":
        await _check_invite(request, ctx, body.invite_code)
    if not body.accept_terms:
        raise BadRequest(accounts.TERMS_NEEDED, field="accept_terms")
    device = (request.headers.get("user-agent", ""), client_ip(request))
    # The email must be theirs: a code sent to it (when this server can send email).
    verified = False
    if mail.configured(settings) or (settings.env == "test" and body.email_code):
        if not body.email:
            raise BadRequest("Enter your email", field="email")
        if not body.email_code:
            raise BadRequest("Enter the code we emailed you", field="email_code")
        await mail.check_signup_code(ctx, accounts.norm_email(body.email) or "", body.email_code)
        verified = True
    token = await accounts.register(
        ctx,
        body.username,
        body.password,
        body.display_name,
        device,
        email=body.email,
        email_verified=verified,
        accept_terms=body.accept_terms,
    )
    return _with_cookie(request, token)


async def _check_invite(request: Request, ctx, code: str) -> None:
    settings = request.app.state.settings
    if not await ctx.limiter.hit(f"signup:{client_ip(request)}", limit=10, window_s=600):
        raise TooMany("Too many attempts — wait a few minutes.")
    if not code:
        raise Forbidden("Enter the invite code", field="invite_code")
    if not hmac.compare_digest(code.encode(), settings.registration_code.encode()):
        raise Forbidden(
            "That invite code isn't right. Check it with whoever invited you.", field="invite_code"
        )


@router.post("/login")
async def login(body: LoginIn, request: Request, ctx: CtxDep):
    _csrf(request)
    token = await accounts.login(
        ctx, body.username, body.password, client_ip(request), request.headers.get("user-agent", "")
    )
    return _with_cookie(request, token)


@router.post("/logout")
async def logout(request: Request, user: UserDep, ctx: CtxDep):
    await accounts.logout(ctx, (session_token(request) or ""))
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(COOKIE, path="/", httponly=True, **cookie_attrs(request))
    resp.delete_cookie("voi_session", path="/")  # from before the rename
    return resp


@router.get("/me")
async def me(user: UserDep, ctx: CtxDep):
    return await accounts.me(ctx, user)


class TermsIn(BaseModel):
    accept: bool = False


@router.post("/me/terms")
async def accept_terms(body: TermsIn, request: Request, user: UserDep, ctx: CtxDep):
    """The one-time "I'm 18+ and agree" step for accounts that haven't agreed yet
    (Google/Microsoft sign-ups, accounts from before the terms, new terms)."""
    _csrf(request)
    if not body.accept:
        raise BadRequest(accounts.TERMS_NEEDED, field="accept")
    return await accounts.accept_terms(ctx, user)


@router.patch("/me")
async def update_me(body: MePatch, request: Request, user: UserDep, ctx: CtxDep):
    return await accounts.update_me(ctx, user, body, (session_token(request) or ""))


@router.get("/sessions")
async def list_sessions(request: Request, user: UserDep, ctx: CtxDep):
    return await accounts.sessions(ctx, user, (session_token(request) or ""))


@router.delete("/sessions/{session_id}")
async def revoke_session(session_id: str, user: UserDep, ctx: CtxDep):
    await accounts.revoke_session(ctx, user, session_id)
    return {"ok": True}


@router.post("/sessions/revoke-others")
async def revoke_others(request: Request, user: UserDep, ctx: CtxDep):
    return {"revoked": await accounts.revoke_other_sessions(ctx, user, (session_token(request) or ""))}


@router.delete("/me")
async def delete_me(request: Request, user: UserDep, ctx: CtxDep):
    await accounts.delete_account(ctx, user)
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(COOKIE, path="/", httponly=True, **cookie_attrs(request))
    return resp


@router.get("/export")
async def export(user: UserDep, ctx: CtxDep):
    return JSONResponse(
        await accounts.export(ctx, user),
        headers={"Content-Disposition": 'attachment; filename="meowfee-export.json"'},
    )


@router.post("/import")
async def import_data(user: UserDep, ctx: CtxDep, body: dict[str, Any] = Body(...), dry_run: bool = True):
    """Restore items from a "Download my data" file. A dry run (the default) only counts."""
    return await backup.import_items(ctx, user, body, dry_run=dry_run)


# ── email: verify, forgot password ──────────────────────────────────────────
class CodeIn(BaseModel):
    code: str = Field(min_length=4, max_length=12)


class ForgotIn(BaseModel):
    who: str = Field(min_length=3, max_length=254)


class ResetIn(BaseModel):
    who: str = Field(min_length=3, max_length=254)
    code: str = Field(min_length=4, max_length=12)
    password: str = Field(min_length=8, max_length=256)


class SignupCodeIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    # Optional: the rest of the sign-up form, checked before the email goes out so a
    # taken username or a weak password shows on the form, not after the code.
    username: str = Field(default="", max_length=32)
    password: str = Field(default="", max_length=256)
    invite_code: str = Field(default="", max_length=128)
    accept_terms: bool | None = None


@router.post("/me/email/send-code")
async def email_send_code(user: UserDep, ctx: CtxDep):
    return await mail.send_verify_code(ctx, user)


@router.post("/me/email/verify")
async def email_verify(body: CodeIn, user: UserDep, ctx: CtxDep):
    return await mail.check_verify_code(ctx, user, body.code)


@router.post("/signup/code")
async def signup_code(body: SignupCodeIn, request: Request, ctx: CtxDep):
    """Step 1 of signing up: email a code that proves the address is theirs."""
    _csrf(request)
    mode = _signup_mode(request.app.state.settings)
    if mode == "closed":
        raise Forbidden("Sign-up is closed")
    if mode == "code":
        await _check_invite(request, ctx, body.invite_code)
    await accounts.check_signup(ctx, body.email, body.username, body.password, body.accept_terms)
    return await mail.send_signup_code(ctx, body.email, client_ip(request))


@router.post("/password/forgot")
async def password_forgot(body: ForgotIn, request: Request, ctx: CtxDep):
    _csrf(request)
    await mail.send_reset(ctx, body.who, client_ip(request))
    return {"ok": True}  # the same answer whether or not the account exists


@router.post("/password/reset")
async def password_reset(body: ResetIn, request: Request, ctx: CtxDep):
    _csrf(request)
    if not await ctx.limiter.hit(f"reset-try:{client_ip(request)}", limit=20, window_s=3600):
        raise TooMany("Too many attempts. Try again later.")
    await mail.reset_password(ctx, body.who, body.code, body.password)
    return {"ok": True}


def _emails_page(body: str, status: int = 200) -> HTMLResponse:
    return HTMLResponse(
        '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
        '<title>Meowfee emails</title><body style="font-family:system-ui;text-align:center;padding:60px 20px">'
        f"<h2>Meowfee</h2>{body}</body>",
        status_code=status,
        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
    )


@router.get("/emails/off", response_class=HTMLResponse)
async def emails_off_page(ctx: CtxDep, u: int = 0, t: str = ""):
    """The link at the bottom of our emails. Opening it changes nothing (mail scanners open links):
    it shows a button that confirms with a POST."""
    if not lifecycle.valid_token(await ctx.db.get(User, u) if 0 < u < 2**31 else None, t):
        return _emails_page("<p>This link isn't valid.</p>", 400)
    action = html.escape(f"/api/emails/off?{urllib.parse.urlencode({'u': u, 't': t})}")
    return _emails_page(
        "<p>Stop welcome, tip and reminder emails from Meowfee?</p>"
        f'<form method="post" action="{action}"><button type="submit" style="font:inherit;padding:10px 18px;'
        'border-radius:999px;border:0;background:#c4687e;color:#fff">Turn these emails off</button></form>'
    )


@router.post("/emails/off", response_class=HTMLResponse)
async def emails_off(ctx: CtxDep, u: int = 0, t: str = ""):
    """Confirmed from the page above, or a mail app's one-click unsubscribe (RFC 8058)."""
    ok = 0 < u < 2**31 and await lifecycle.unsubscribe(ctx, u, t)
    if not ok:
        return _emails_page("<p>This link isn't valid.</p>", 400)
    return _emails_page("<p>You won't get these emails any more. 🐾</p>")
