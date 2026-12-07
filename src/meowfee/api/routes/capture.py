"""Automatic transactions: your capture link, and the endpoints alerts arrive at."""

from typing import Annotated, Any

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field

from meowfee.api.deps import CtxDep, UserDep
from meowfee.core.errors import BadRequest
from meowfee.services import capture

router = APIRouter(tags=["capture"])


def _base(request: Request) -> str:
    public = request.app.state.settings.public_url
    if public:
        return public.rstrip("/")
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}"


class LinkIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    account: int | None = None


class PasteIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    text: Annotated[str, Field(max_length=5000)]
    account: int | None = None
    dry: bool = False


@router.get("/api/capture")
async def get_capture(request: Request, ctx: CtxDep, user: UserDep) -> dict[str, Any]:
    return await capture.status(ctx, user, _base(request))


@router.post("/api/capture/link")
async def new_link(body: LinkIn, request: Request, ctx: CtxDep, user: UserDep) -> dict[str, Any]:
    return await capture.make_link(ctx, user, _base(request), body.account)


@router.patch("/api/capture")
async def set_capture(body: LinkIn, request: Request, ctx: CtxDep, user: UserDep) -> dict[str, Any]:
    return await capture.update(ctx, user, _base(request), body.account)


@router.delete("/api/capture/link")
async def stop_capture(ctx: CtxDep, user: UserDep) -> dict[str, Any]:
    await capture.remove(ctx, user)
    return {"on": False}


@router.delete("/api/capture/alerts")
async def clear_alerts(request: Request, ctx: CtxDep, user: UserDep) -> dict[str, Any]:
    """Empty the captured-alert log (the transactions it added stay)."""
    return await capture.clear_events(ctx, user, _base(request))


@router.post("/api/capture/paste")
async def paste(body: PasteIn, ctx: CtxDep, user: UserDep) -> dict[str, Any]:
    if body.dry:
        return {"parsed": capture.read_only(body.text)}
    return await capture.paste(ctx, user, body.text, body.account)


@router.post("/api/capture/test")
async def test_alert(ctx: CtxDep, user: UserDep) -> dict[str, Any]:
    return await capture.test_alert(ctx, user)


# ── from outside (no session: the token in the address is the key) ──────────
@router.post("/hooks/capture/{token}")
async def hook(token: str, request: Request, ctx: CtxDep) -> dict[str, Any]:
    raw = await request.body()
    if len(raw) > 64_000:
        raise BadRequest("Too large")
    kind = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    body: dict[str, Any]
    if kind == "application/json":
        try:
            import json

            data = json.loads(raw or b"{}")
        except ValueError as e:
            raise BadRequest("Not valid JSON") from e
        body = data if isinstance(data, dict) else {"text": str(data)}
    elif kind in ("application/x-www-form-urlencoded", "multipart/form-data"):
        body = {k: v for k, v in (await request.form()).items() if isinstance(v, str)}
    else:
        body = {"text": raw.decode("utf-8", "replace")}
    res = await capture.hook(ctx, token, body)
    # Shortcuts and phone automations only need to know it arrived.
    return {
        k: res.get(k)
        for k in (
            "added",
            "duplicate",
            "linked",
            "paired",
            "type",
            "reason",
            "title",
            "amount",
            "currency",
            "cat",
            "account_name",
            "test",
            "ok",
        )
    }


@router.post("/hooks/email")
async def email_hook(request: Request, ctx: CtxDep) -> dict[str, Any]:
    raw = await request.body()
    if len(raw) > 2_000_000:
        raise BadRequest("Too large")
    res = await capture.email_hook(
        ctx,
        request.headers.get("x-meowfee-hook", ""),
        request.headers.get("x-meowfee-to", "") or request.query_params.get("to", ""),
        raw,
    )
    return {k: res.get(k) for k in ("added", "duplicate", "linked", "confirm")}
