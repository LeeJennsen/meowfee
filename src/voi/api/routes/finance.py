import re
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field

from voi.api.deps import CtxDep, UserDep
from voi.core.errors import BadRequest, NotFound
from voi.core.time import utcnow
from voi.finance import payroll
from voi.finance.rules import RuleError
from voi.services import finance, fx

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
async def exchange_rates(request: Request, user: UserDep, base: str = "USD"):
    if not re.fullmatch(r"[A-Za-z]{3}", base):
        raise BadRequest("base must be a 3-letter currency code")
    return await fx.rates(request.app.state.settings.fx_url, base)


@router.post("/recurring/run")
async def run_recurring(user: UserDep, ctx: CtxDep, today: date | None = None):
    """Post due recurring items. `today` is the phone's own date, so a bill due
    "today" in Kuala Lumpur posts at local midnight rather than 08:00 (UTC). It
    may differ from the server's UTC date by at most a day either way."""
    return await finance.run_recurring(ctx, user, _phone_today(today))


class ReceivedIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    received_on: date | None = None  # the day it actually arrived (early or late); default today
    today: date | None = None  # the phone's date
    amount: Money | None = None  # what actually arrived, if different
    account: int | None = None  # where it actually went, if different


def _phone_today(today: date | None) -> date:
    utc_today = utcnow().date()
    return today if today is not None and abs((today - utc_today).days) <= 1 else utc_today


@router.post("/recurring/{rec_id}/received")
async def recurring_received(rec_id: int, user: UserDep, ctx: CtxDep, body: ReceivedIn | None = None):
    """Record this period's income as received (or bill as paid) on the day it
    actually happened, with its payday transfers; moves on to the next period."""
    b = body or ReceivedIn()
    return await finance.receive_now(ctx, user, rec_id, on=b.received_on, amount=b.amount, account=b.account, today=_phone_today(b.today))
