import re
from datetime import date, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from meowfee.api.deps import CtxDep, UserDep
from meowfee.core.errors import BadRequest, NotFound
from meowfee.core.time import utcnow
from meowfee.finance import payroll
from meowfee.finance.rules import RuleError
from meowfee.services import checkin, finance, fx, imports, institutions, receipts, rules_feed

router = APIRouter(prefix="/api/finance", tags=["finance"])

Money = Annotated[float, Field(ge=0, le=1e13)]  # rupiah salaries need room


class AllowanceIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: Annotated[str, Field(max_length=60)] = ""
    amount: Money = 0
    taxable: bool = True
    epf: bool = True


class PayrollIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    basic: Money
    allowances: Annotated[list[AllowanceIn], Field(max_length=30)] = []
    bonus: Money = 0
    other_income: Money = 0
    age: Annotated[int, Field(ge=15, le=100)] = 30
    resident: bool = True
    epf_rate: Annotated[float, Field(ge=0, le=0.3)] | None = None
    reliefs: Annotated[dict[str, float], Field(max_length=40)] = {}
    zakat: Money = 0
    citizen: bool = True
    local_employer: bool = True
    rebate_rate: Annotated[float, Field(ge=0, le=1)] = 0
    rebate_cap: Money = 0
    married: bool = False
    dependents: Annotated[int, Field(ge=0, le=10)] = 0
    jkk_rate: Annotated[float, Field(ge=0, le=0.02)] = 0.0024
    lindung: bool = True
    tp1: bool = False
    custom: dict[str, Any] = {}
    year: Annotated[str, Field(max_length=12)] | None = None
    overrides: dict[str, Any] = {}


def _input(body: PayrollIn) -> payroll.PayInput:
    data = body.model_dump()
    data["allowances"] = [payroll.Allowance(**a) for a in data["allowances"]]
    data["reliefs"] = {k: float(v) for k, v in data["reliefs"].items()}
    return payroll.PayInput(**data)


@router.get("/countries")
async def countries(user: UserDep):
    return payroll.catalogue()


@router.post("/payroll/{country}")
async def calculate(country: str, body: PayrollIn, user: UserDep):
    """Take-home pay, employer cost and income tax for a salary in `country`."""
    code = country.upper()
    if code not in payroll.COUNTRIES:
        raise NotFound("No payroll rules for that country yet. Use XX to enter your own.")
    if code == "XX" and len(str(body.custom)) > 4000:
        raise BadRequest("Custom rules are too large")
    if len(str(body.overrides)) > 20_000:
        raise BadRequest("Rule overrides are too large")
    try:
        return payroll.calculate(code, _input(body))
    except RuleError as e:
        raise BadRequest(f"Your rule changes: {e}") from None


@router.get("/rules/{country}")
async def country_rules(country: str, user: UserDep):
    """The official numbers behind the calculator, with their sources and status."""
    code = country.upper()
    if code not in payroll.COUNTRIES or code == "XX":
        raise NotFound("No official rules for that country")
    return payroll.rules(code)


@router.get("/fx")
async def exchange_rates(request: Request, user: UserDep, base: str = "USD", live: bool = True):
    """Rates for `base`. live=1 (default): live market rates, ECB for the rest; live=0: ECB daily only."""
    if not re.fullmatch(r"[A-Za-z]{3}", base):
        raise BadRequest("base must be a 3-letter currency code")
    st = request.app.state.settings
    return await fx.rates(st.fx_url, base, live=live, market_url=st.market_url)


@router.post("/recurring/run")
async def run_recurring(user: UserDep, ctx: CtxDep, today: date | None = None):
    """Post due recurring items. `today` is the phone's own date, so a bill due
    "today" in Kuala Lumpur posts at local midnight rather than 08:00 (UTC). It
    may differ from the server's UTC date by at most a day either way."""
    return await finance.run_recurring(ctx, user, _phone_today(today, ctx.settings.tz_offset_hours))


class ReceivedIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    received_on: date | None = None  # the day it actually arrived (early or late); default today
    today: date | None = None  # the phone's date
    amount: Money | None = None  # what actually arrived, if different
    account: int | None = None  # where it actually went, if different


def _phone_today(today: date | None, tz_hours: float = 0) -> date:
    local = (utcnow() + timedelta(hours=tz_hours)).date()  # this server's home time zone
    return today if today is not None and abs((today - local).days) <= 1 else local


@router.post("/recurring/{rec_id}/received")
async def recurring_received(rec_id: int, user: UserDep, ctx: CtxDep, body: ReceivedIn | None = None):
    """Record this period's income as received (or bill as paid) on the day it
    actually happened, with its payday transfers; moves on to the next period."""
    b = body or ReceivedIn()
    return await finance.receive_now(
        ctx,
        user,
        rec_id,
        on=b.received_on,
        amount=b.amount,
        account=b.account,
        today=_phone_today(b.today, ctx.settings.tz_offset_hours),
    )


@router.get("/rules-feed")
async def rules_updates(request: Request, user: UserDep):
    """The latest checked tax-rule updates (applied only when someone taps Apply)."""
    st = request.app.state.settings
    return await rules_feed.latest(st.rules_feed_url, st.rules_feed_token)


@router.post("/import/preview")
async def import_preview(
    request: Request,
    user: UserDep,
    ctx: CtxDep,
    account: int,
    name: str = "",
    mapping: str = "",
    today: date | None = None,
    table: str = "",
):
    """Read a statement file (raw body: CSV, Excel or PDF) and show what importing it would do."""
    import json

    from meowfee.core.errors import TooLarge
    from meowfee.services.statements import MAX_BYTES

    if int(request.headers.get("content-length") or 0) > MAX_BYTES:
        raise TooLarge("The file is larger than 5 MB")
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BYTES:
            raise TooLarge("The file is larger than 5 MB")
        chunks.append(chunk)
    try:
        cols = json.loads(mapping) if mapping else None
    except ValueError as e:
        raise BadRequest("mapping must be JSON") from e
    return await imports.preview(
        ctx,
        user,
        account,
        b"".join(chunks),
        name,
        cols if isinstance(cols, dict) else None,
        _phone_today(today, ctx.settings.tz_offset_hours),
        table[:40] or None,
        # A PDF's password rides in a header, never the URL (URLs end up in logs).
        (request.headers.get("x-pdf-password") or "")[:128] or None,
    )


@router.get("/institutions")
async def institution_list(user: UserDep):
    """Banks, e-wallets and platforms for the account picker."""
    return {"institutions": institutions.public()}


@router.get("/logo/{inst_id}")
async def institution_logo(inst_id: str, user: UserDep, ctx: CtxDep):
    """An institution's official logo, read from its website once and kept on this server."""
    got = await institutions.logo(inst_id[:40], ctx.settings.media_dir.parent / "logos")
    if got is None:
        raise NotFound("No logo")
    return Response(
        got[0],
        media_type=got[1],
        headers={"Cache-Control": "private, max-age=604800", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/relink")
async def relink_preview(account: int, user: UserDep, ctx: CtxDep):
    """Transactions already saved elsewhere that moved money to or from this account."""
    return await imports.relink_candidates(ctx, user, account)


class RelinkIn(BaseModel):
    account: int
    ids: Annotated[list[int], Field(max_length=5000)]


@router.post("/relink")
async def relink_apply(body: RelinkIn, user: UserDep, ctx: CtxDep):
    """Turn them into transfers with this account."""
    return await imports.relink(ctx, user, body.account, body.ids)


class ImportLine(BaseModel):
    model_config = ConfigDict(extra="ignore")
    ref: Annotated[str, Field(max_length=40)]
    date: Annotated[str, Field(max_length=10)]
    desc: Annotated[str, Field(max_length=200)] = ""
    amount: float
    type: Annotated[str, Field(max_length=10)] = ""
    cat: Annotated[str, Field(max_length=40)] | None = None
    to_account: int | None = None
    link: int | None = None
    earner: Annotated[str, Field(max_length=10)] | None = None


class ImportIn(BaseModel):
    account: int
    rows: Annotated[list[ImportLine], Field(max_length=2000)]
    learn: Annotated[list[dict[str, Any]], Field(max_length=100)] = []


@router.post("/import/commit")
async def import_commit(body: ImportIn, user: UserDep, ctx: CtxDep):
    """Add the lines you kept; matched ones link to what you typed in, repeats are skipped."""
    return await imports.commit(ctx, user, body.account, [r.model_dump() for r in body.rows], body.learn)


@router.get("/checkin")
async def weekly_checkin(user: UserDep, ctx: CtxDep):
    """This week's money check-in for you (the same as the Sunday notification)."""
    d = await checkin.digest(ctx, user)
    return {**d, "summary": checkin.summary(d)}


@router.post("/receipt")
async def read_receipt(request: Request, user: UserDep):
    """Read a receipt photo (raw image body): shop, date, total and tax. A suggestion to check."""
    from meowfee.core.errors import TooLarge

    if int(request.headers.get("content-length") or 0) > receipts.MAX_BYTES:
        raise TooLarge("The photo is larger than 10 MB")
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > receipts.MAX_BYTES:
            raise TooLarge("The photo is larger than 10 MB")
        chunks.append(chunk)
    try:
        text = await receipts.read_text(b"".join(chunks))
    except receipts.ReceiptError as e:
        raise BadRequest(str(e)) from e
    return {**receipts.parse(text), "chars": len(text)}
