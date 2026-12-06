"""Validation for each tracker kind.

Every kind is a JSON document. Known fields are type-checked and bounded;
unknown extra fields are allowed so the app can grow without a migration.
"""

from __future__ import annotations

import re
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

DateStr = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
TimeStr = Annotated[str, Field(pattern=r"^(\d{2}:\d{2})?$")]
Text200 = Annotated[str, Field(max_length=200)]
Money = Annotated[float, Field(ge=0, le=1e13)]  # room for rupiah and dong
Currency = Annotated[str, Field(pattern=r"^[A-Z]{3}$")]

RESERVED = {"id", "user_id", "kind", "private", "created_at", "updated_at"}


class _Doc(BaseModel):
    model_config = ConfigDict(extra="allow")


class Event(_Doc):
    title: Text200
    date: DateStr
    time: TimeStr | None = None
    end: TimeStr | None = None
    repeat: Literal["", "daily", "weekly", "monthly", "yearly"] | None = None
    who: Literal["both", "me"] | None = None
    end_date: DateStr | None = None  # last day of a multi-day plan
    every: Annotated[int, Field(ge=1, le=52)] = 1  # repeat every N days/weeks/months/years
    until: DateStr | None = None  # stop repeating after this day
    skip: Annotated[list[DateStr], Field(max_length=200)] = []  # single occurrences removed
    category: Annotated[str, Field(max_length=30)] | None = None
    remind: Annotated[int, Field(ge=0, le=20_160)] | None = (
        None  # minutes before (needs a time; all-day = 9 am)
    )
    reminded: Annotated[
        list[Annotated[str, Field(max_length=10)]], Field(max_length=400)
    ] = []  # occurrence days already notified
    location: Annotated[str, Field(max_length=200)] = ""
    note: Annotated[str, Field(max_length=2_000)] = ""


Tag = Annotated[str, Field(min_length=1, max_length=30)]
Name40 = Annotated[str, Field(min_length=1, max_length=40)]
FieldValue = Annotated[str, Field(max_length=200)] | float | bool | None


class Expense(_Doc):
    """A money movement: spending, income, a transfer between accounts, or settling up."""

    type: Literal["expense", "income", "settle", "transfer"] = "expense"
    amount: Money
    split: Literal["mine", "shared", "for_partner"] | None = None
    payer: Literal["me", "partner"] | None = None
    date: DateStr | None = None
    title: Text200 | None = None
    cat: Annotated[str, Field(max_length=40)] | None = None
    account: int | None = None  # item id of an `account`
    to_account: int | None = None  # transfers only
    goal: int | None = None  # item id of a `goal` this saves towards
    recurring: int | None = None  # the `recurring` item that posted it
    tags: Annotated[list[Tag], Field(max_length=10)] = []
    fields: Annotated[dict[Annotated[str, Field(max_length=40)], FieldValue], Field(max_length=20)] = {}
    currency: Currency | None = None  # None = the household's base currency
    fee_type: Annotated[str, Field(max_length=40)] | None = None  # bank fee, FX markup, late fee, …
    extra: bool = False  # debt payment on top of the scheduled instalment (prepayment)
    # Income only: who earned it, when it isn't the person who recorded it.
    earner: Literal["me", "partner"] | None = None
    import_ref: Annotated[str, Field(max_length=40)] | None = None  # the statement line it came from
    capture_ref: Annotated[str, Field(max_length=40)] | None = None  # the bank alert it came from
    pair_ref: Annotated[str, Field(max_length=40)] | None = None  # the other side's alert (own transfers)
    occurred_at: Annotated[str, Field(max_length=40)] | None = None  # ISO time the alert says it happened
    captured: Annotated[str, Field(max_length=20)] | None = (
        None  # added automatically: notification, email, wallet…
    )
    relief: Annotated[str, Field(max_length=40)] | None = (
        None  # tax relief this spending counts towards (e.g. "lifestyle")
    )

    @field_validator("to_account")
    @classmethod
    def _not_same(cls, v: int | None, info) -> int | None:
        if v is not None and v == info.data.get("account"):
            raise ValueError("can't transfer to the same account")
        return v


LoanKind = Literal["home", "car", "personal", "education", "card", "bnpl", "family", "business", "other"]


class Account(_Doc):
    """Where money sits. Liabilities (cards, loans) carry a negative opening balance."""

    name: Name40
    type: Literal["bank", "cash", "ewallet", "card", "loan", "investment", "retirement", "property", "other"]
    opening: Annotated[float, Field(ge=-1e13, le=1e13)] = 0
    emoji: Annotated[str, Field(max_length=16)] = ""
    archived: bool = False
    currency: Currency | None = None
    rate: Annotated[float, Field(ge=-100, le=100)] | None = None  # interest %/year (savings, FD, loan, card)
    institution: Annotated[str, Field(max_length=60)] = ""
    # Debts: the loan's terms, so the app can work out where it stands.
    loan_kind: LoanKind | None = None
    principal: Annotated[float, Field(ge=0, le=1e13)] | None = None
    tenure: Annotated[int, Field(ge=1, le=600)] | None = None  # months
    start: DateStr | None = None  # first instalment month
    method: Literal["reducing", "flat"] | None = None  # flat = legacy hire purchase (Rule of 78)
    installment: Annotated[float, Field(ge=0, le=1e12)] | None = None
    lock_in: DateStr | None = None
    penalty: Annotated[float, Field(ge=0, le=20)] | None = None  # % early settlement penalty during lock-in
    credit_limit: Annotated[float, Field(ge=0, le=1e12)] | None = None
    min_pct: Annotated[float, Field(ge=0, le=100)] | None = None  # card minimum payment, % of balance
    min_floor: Annotated[float, Field(ge=0, le=1e9)] | None = None
    balance_from: Literal["schedule", "transactions"] | None = None
    due_day: Annotated[int, Field(ge=1, le=31)] | None = None  # repayment due on this day of the month
    joint: bool = False  # shared / joint: both partners' ("ours")
    # Last 4 digits of the cards on this account, so card alerts land here.
    cards: Annotated[list[Annotated[str, Field(pattern=r"^\d{4}$")]], Field(max_length=8)] = []
    # The name the bank prints for this account's holder, so transfers to it read as your own.
    holder: Annotated[str, Field(max_length=60)] = ""


class Goal(_Doc):
    title: Text200
    target: Money
    saved: Money = 0  # saved before tracking started; contributions add to it
    deadline: DateStr | None = None
    emoji: Annotated[str, Field(max_length=16)] = "🎯"
    account: int | None = None
    currency: Currency | None = None
    template: Annotated[str, Field(max_length=20)] = ""  # house, car, wedding, education, retirement, …
    expected_return: Annotated[float, Field(ge=-50, le=50)] = 0  # %/year on money set aside
    monthly: Money = 0  # planned monthly contribution
    budget_cat: Annotated[str, Field(max_length=60)] | None = None  # money moved in counts toward this budget
    accounts: Annotated[list[int], Field(max_length=20)] = []  # balances that count towards it
    holdings: Annotated[list[int], Field(max_length=50)] = []  # investments that count towards it
    done: bool = False
    joint: bool = False  # shared / joint: both partners' ("ours")


class Recurring(_Doc):
    """A bill, subscription or salary that posts itself on schedule."""

    title: Text200
    amount: Money
    type: Literal["expense", "income", "transfer"] = "expense"
    cat: Annotated[str, Field(max_length=40)] | None = None
    split: Literal["mine", "shared", "for_partner"] | None = None
    account: int | None = None
    to_account: int | None = None
    every: Literal["weekly", "monthly", "quarterly", "yearly"] = "monthly"
    currency: Currency | None = None
    fee_type: Annotated[str, Field(max_length=40)] | None = None
    next: DateStr
    until: DateStr | None = None
    auto: bool = True  # post automatically when due; otherwise just remind
    active: bool = True
    earner: Literal["me", "partner"] | None = None  # income only; relative to the author
    # Transfers ("set aside on payday"): run when this repeating income is
    # paid, instead of on their own date; a fixed amount or a percentage of it.
    after: int | None = None
    percent: Annotated[float, Field(gt=0, le=100)] | None = None
    since: DateStr | None = None  # payday transfers start from this date
    goal: int | None = None  # the goal a transfer saves towards
    purpose: Annotated[str, Field(max_length=20)] | None = None  # education, home, emergency…
    hold_until: DateStr | None = None  # "not yet": the payment is late, wait until this date


class Salary(_Doc):
    """Someone's pay setup, used for the take-home and tax calculator."""

    basic: Money
    allowances: Annotated[list[dict[str, Any]], Field(max_length=30)] = []
    bonus: Money = 0
    other_income: Money = 0
    age: Annotated[int, Field(ge=15, le=100)] = 30
    resident: bool = True
    epf_rate: Annotated[float, Field(ge=0, le=0.3)] | None = None  # None = standard rate from the rules
    reliefs: Annotated[dict[str, float], Field(max_length=40)] = {}
    zakat: Money = 0
    employer: Annotated[str, Field(max_length=80)] = ""
    history: Annotated[list[dict[str, Any]], Field(max_length=200)] = []
    country: Literal["MY", "SG", "ID", "XX"] = "MY"
    currency: Currency | None = None
    citizen: bool = True
    married: bool = False
    dependents: Annotated[int, Field(ge=0, le=10)] = 0
    jkk_rate: Annotated[float, Field(ge=0, le=0.02)] = 0.0024
    rebate_rate: Annotated[float, Field(ge=0, le=1)] = 0
    rebate_cap: Money = 0
    custom: Annotated[dict[str, Any], Field(max_length=10)] = {}
    lindung: bool = True
    tp1: bool = False
    tax_year: Annotated[str, Field(max_length=12)] | None = None
    # Where the employer is: "local" runs payroll in `country` (contributions
    # and tax taken from pay); "foreign" is a company abroad / remote work.
    employment: Literal["local", "foreign"] = "local"
    employer_country: Annotated[str, Field(max_length=40)] | None = None
    # Fixed exchange rate: units of the tax country's currency per 1 unit of
    # `currency` (the pay currency). None = use the app's current rates.
    fx_rate: Annotated[float, Field(gt=0, le=1e9)] | None = None


MarketSymbol = Annotated[str, Field(pattern=r"^[A-Za-z0-9.\-=^]{1,24}$")]


class PriceAlert(BaseModel):
    """Tell me when a price goes above or below a level (once; re-arm to repeat)."""

    model_config = ConfigDict(extra="ignore")
    symbol: MarketSymbol
    op: Literal["above", "below"]
    price: Annotated[float, Field(gt=0, le=1e13)]
    note: Annotated[str, Field(max_length=120)] = ""
    fired: bool = False
    fired_at: int | None = None
    fired_price: float | None = None


class Watchlist(_Doc):
    """Someone's market watchlist and price alerts (one each, usually private)."""

    symbols: Annotated[list[MarketSymbol], Field(max_length=60)] = []
    names: Annotated[dict[MarketSymbol, Annotated[str, Field(max_length=120)]], Field(max_length=60)] = {}
    alerts: Annotated[list[PriceAlert], Field(max_length=50)] = []


class Envelope(_Doc):
    """Envelope budgeting: money assigned to a purpose each month, spent from its categories."""

    name: Annotated[str, Field(min_length=1, max_length=60)]
    emoji: Annotated[str, Field(max_length=16)] = ""
    cats: Annotated[list[Annotated[str, Field(max_length=40)]], Field(max_length=40)] = []
    monthly: Money = 0  # the usual amount to assign each month
    assigned: Annotated[
        dict[Annotated[str, Field(pattern=r"^\d{4}-\d{2}$")], Annotated[float, Field(ge=-1e12, le=1e12)]],
        Field(max_length=360),
    ] = {}
    rollover: bool = True  # leftovers (and overspending) carry into next month
    joint: bool = False
    order: int = 0


class MoneyDate(_Doc):
    """A couple's monthly money review: steps each of you ticked, and shared notes."""

    month: Annotated[str, Field(pattern=r"^\d{4}-\d{2}$")]
    ticks: Annotated[
        dict[
            Annotated[str, Field(max_length=12)],
            Annotated[list[Annotated[str, Field(max_length=20)]], Field(max_length=20)],
        ],
        Field(max_length=4),
    ] = {}
    notes: Annotated[
        dict[Annotated[str, Field(max_length=20)], Annotated[str, Field(max_length=2000)]],
        Field(max_length=10),
    ] = {}
    finished: Annotated[dict[Annotated[str, Field(max_length=12)], int], Field(max_length=4)] = {}


class Gift(_Doc):
    """A gift you're getting for your partner from their wishlist. Always private,
    so the surprise stays a surprise."""

    wish: int
    status: Literal["reserved", "bought", "given"] = "reserved"
    paid: Money | None = None
    note: Annotated[str, Field(max_length=500)] = ""


class FinanceSettings(_Doc):
    """Couple-wide money settings: custom categories, custom fields, allocation plan."""

    categories: Annotated[
        list[dict[str, str | int | float | bool | None]], Field(max_length=80)
    ] = []  # plain values only
    fields: Annotated[list[dict[str, Any]], Field(max_length=20)] = []
    plan: Annotated[str, Field(max_length=20)] = "50/30/20"
    plan_custom: dict[str, float] = {}
    emergency_months: Annotated[int, Field(ge=1, le=24)] = 6
    inflation: Annotated[float, Field(ge=0, le=0.5)] = 0.025
    base_currency: Currency | None = None
    fx_manual: Annotated[dict[Annotated[str, Field(pattern=r"^[A-Z]{3}$")], float], Field(max_length=40)] = {}
    fx_live: bool = True  # live market exchange rates (else the ECB's daily ones)
    rules_official: dict[str, Any] = {}  # rule updates applied from the rules file
    rules_feed_version: int = 0
    fx_markup: Annotated[float, Field(ge=0, le=0.2)] = 0.02  # typical card FX mark-up on foreign spending
    fee_watch: Annotated[list[str], Field(max_length=100)] = []
    rules: Annotated[dict[str, Any], Field(max_length=10)] = {}  # {country: {year: overrides}}
    # Your names as banks print them: transfers to or from them are moves between your own wallets.
    own_names: Annotated[list[Annotated[str, Field(max_length=60)]], Field(max_length=5)] = []


class Holding(_Doc):
    """An investment: shares, ETF, unit trust, bond, fixed deposit, crypto, gold, pension…"""

    name: Text200
    asset: Literal[
        "stock",
        "etf",
        "fund",
        "managed",
        "bond",
        "fd",
        "crypto",
        "gold",
        "reit",
        "pension",
        "property",
        "cash",
        "other",
    ] = "etf"
    # "units": units x price (shares, ETFs, crypto). "value": just money in, money
    # out and what it's worth (FD, EPF, a broker or fund-manager account).
    track: Literal["units", "value"] | None = None
    symbol: Annotated[str, Field(max_length=20)] = ""
    currency: Currency | None = None
    platform: Annotated[str, Field(max_length=60)] = ""
    price: Annotated[float, Field(ge=0, le=1e13)] = 0  # latest price per unit
    price_date: DateStr | None = None
    expected_return: Annotated[float, Field(ge=-50, le=100)] = 0  # %/year, for projections
    fee_rate: Annotated[float, Field(ge=0, le=20)] = 0  # annual management fee / expense ratio, %
    rate: Annotated[float, Field(ge=0, le=100)] | None = None  # FD / bond interest %/year
    maturity: DateStr | None = None
    goal: int | None = None
    archived: bool = False
    monthly: Annotated[float, Field(ge=0, le=1e12)] = 0  # regular monthly contribution
    monthly_from_pay: bool = False  # EPF/CPF: take the monthly amount from Pay & tax
    monthly_since: DateStr | None = None  # contributions are counted from this date
    joint: bool = False  # shared / joint: both partners' ("ours")


class Asset(_Doc):
    """Something you own that holds value: a home, car, land, jewellery…

    Its value at any date grows (or shrinks) at `rate` % a year from the most
    recent anchor: the purchase, or a valuation you entered."""

    name: Name40
    type: Literal["home", "car", "motorbike", "land", "jewellery", "electronics", "other"] = "other"
    currency: Currency | None = None
    purchase_price: Money = 0
    purchase_date: DateStr | None = None
    value: Money | None = None  # a valuation (bank, insurer, market), if any
    value_date: DateStr | None = None
    rate: Annotated[float, Field(ge=-90, le=90)] = 0  # % a year; negative = depreciates
    loan: int | None = None  # the debt account (car loan, mortgage) secured on it
    sold: bool = False
    sold_date: DateStr | None = None
    sold_price: Money | None = None
    note: Text200 = ""
    joint: bool = False  # shared / joint: both partners' ("ours")


class InvestTx(_Doc):
    """Something that happened to a holding."""

    holding: int
    type: Literal[
        "buy", "sell", "dividend", "interest", "fee", "tax", "split", "deposit", "withdraw", "value"
    ]
    date: DateStr
    units: Annotated[float, Field(ge=0, le=1e13)] = 0
    price: Annotated[float, Field(ge=0, le=1e13)] = 0
    amount: Annotated[float, Field(ge=0, le=1e13)] = (
        0  # dividends, interest, fees, tax, deposits, withdrawals, value
    )
    fees: Annotated[float, Field(ge=0, le=1e12)] = 0  # brokerage, sales charge, platform fee on this trade
    tax: Annotated[float, Field(ge=0, le=1e12)] = 0  # stamp duty, withholding tax
    ratio: Annotated[float, Field(gt=0, le=1000)] | None = None  # splits: new units per old unit
    # The bank/cash account the money came from (buy, deposit) or went to
    # (sell, withdraw, dividend, interest), so its balance moves too.
    account: int | None = None


class Budget(_Doc):
    cat: Annotated[str, Field(max_length=40)]
    amount: Money


class Food(_Doc):
    name: Text200
    kcal: Annotated[float, Field(ge=0, le=50_000)]
    day: DateStr | None = None
    meal: Literal["Breakfast", "Lunch", "Dinner", "Snack"] | None = None
    protein: Annotated[float, Field(ge=0, le=5_000)] | None = None
    carbs: Annotated[float, Field(ge=0, le=5_000)] | None = None
    fat: Annotated[float, Field(ge=0, le=5_000)] | None = None


class ExerciseSet(BaseModel):
    """One set of a strength workout: an exercise from the library, reps × kg, or a timed hold."""

    model_config = ConfigDict(extra="allow")
    ex: Annotated[str, Field(min_length=1, max_length=40)]
    reps: Annotated[int, Field(ge=0, le=1_000)] | None = None
    kg: Annotated[float, Field(ge=0, le=1_000)] | None = None
    secs: Annotated[float, Field(ge=0, le=36_000)] | None = None
    rpe: Annotated[float, Field(ge=1, le=10)] | None = None
    rest: Annotated[float, Field(ge=0, le=3_600)] | None = None


class Exercise(_Doc):
    type: Text200
    minutes: Annotated[float, Field(gt=0, le=1440)]
    kcal: Annotated[float, Field(ge=0, le=50_000)] | None = None
    day: DateStr | None = None
    distance: Annotated[float, Field(ge=0, le=1_000)] | None = None  # km
    effort: Annotated[int, Field(ge=1, le=10)] | None = None  # how hard it felt
    together: bool = False  # done with your partner
    note: Annotated[str, Field(max_length=2_000)] = ""
    # Activity-specific fields (older entries have none of these and read as plain duration workouts).
    cat: Literal["strength", "cardio", "sport", "flex", "other"] | None = None
    intensity: Literal["light", "moderate", "vigorous"] | None = None
    met: Annotated[float, Field(ge=0, le=30)] | None = None
    sets: Annotated[list[ExerciseSet], Field(max_length=200)] = []
    volume: Annotated[float, Field(ge=0, le=10_000_000)] | None = None  # kg lifted
    unit: Literal["kg", "lb"] | None = None  # how weights are shown; stored in kg
    laps: Annotated[int, Field(ge=0, le=10_000)] | None = None
    pool: Annotated[float, Field(gt=0, le=100)] | None = None  # m
    climb: Annotated[float, Field(ge=0, le=20_000)] | None = None  # m
    hr: Annotated[int, Field(ge=20, le=260)] | None = None  # average bpm
    hr_max: Annotated[int, Field(ge=20, le=260)] | None = None
    holds: Annotated[int, Field(ge=0, le=1_000)] | None = None
    hold_secs: Annotated[float, Field(ge=0, le=36_000)] | None = None


class Sleep(_Doc):
    day: DateStr
    hours: Annotated[float, Field(ge=0, le=24)]
    quality: Annotated[int, Field(ge=1, le=5)] | None = None
    bed: float | None = None  # epoch seconds
    wake: float | None = None
    tags: Annotated[
        list[Annotated[str, Field(max_length=40)]], Field(max_length=12)
    ] = []  # late coffee, screens, alcohol, workout…
    note: Annotated[str, Field(max_length=2_000)] = ""


class Water(_Doc):
    day: DateStr
    glasses: Annotated[int, Field(ge=0, le=100)]
    ml: Annotated[float, Field(ge=0, le=20_000)] | None = None
    drinks: Annotated[list[dict[str, Any]], Field(max_length=80)] = []  # [{t, ml, kind}]


class Weight(_Doc):
    kg: Annotated[float, Field(gt=0, le=700)]
    day: DateStr | None = None
    fat: Annotated[float, Field(ge=1, le=80)] | None = None  # body fat %
    waist: Annotated[float, Field(gt=0, le=300)] | None = None  # cm
    note: Annotated[str, Field(max_length=500)] = ""


class Mood(_Doc):
    day: DateStr
    emoji: Annotated[str, Field(max_length=16)]
    score: Annotated[int, Field(ge=1, le=5)] | None = None
    feelings: Annotated[list[Annotated[str, Field(max_length=40)]], Field(max_length=12)] = []
    factors: Annotated[
        list[Annotated[str, Field(max_length=40)]], Field(max_length=12)
    ] = []  # what affected it: work, sleep, us…
    note: Annotated[str, Field(max_length=2_000)] = ""


class Place(_Doc):
    name: Annotated[str, Field(min_length=1, max_length=60)]
    lat: Annotated[float, Field(ge=-90, le=90)]
    lng: Annotated[float, Field(ge=-180, le=180)]
    radius: Annotated[float, Field(ge=10, le=10_000)] = 150
    emoji: Annotated[str, Field(max_length=8)] = ""


class Countdown(_Doc):
    title: Text200
    date: DateStr
    emoji: Annotated[str, Field(max_length=16)] = "⏳"
    time: TimeStr | None = None
    yearly: bool = False  # birthdays, anniversaries: rolls over to next year
    pinned: bool = False  # shown on Home
    note: Annotated[str, Field(max_length=1_000)] = ""


class Diary(_Doc):
    text: Annotated[str, Field(min_length=1, max_length=20_000)]
    title: Annotated[str, Field(max_length=200)] = ""
    mood: Annotated[str, Field(max_length=16)] = ""
    day: DateStr | None = None  # the day it's about (defaults to when it was written)
    tags: Annotated[list[Annotated[str, Field(max_length=30)]], Field(max_length=12)] = []
    file: Annotated[str, Field(max_length=48)] | None = None  # a photo
    prompt: Annotated[str, Field(max_length=200)] = ""
    reactions: dict[str, Annotated[str, Field(max_length=16)]] = {}  # user id -> emoji (shared entries)


class Memo(_Doc):
    text: Annotated[str, Field(max_length=20_000)] = ""
    title: Annotated[str, Field(max_length=200)] = ""
    color: Annotated[str, Field(max_length=16)] = ""
    pinned: bool = False
    archived: bool = False
    due: DateStr | None = None


class ListDoc(_Doc):
    title: Text200
    items: Annotated[list[dict[str, Any]], Field(max_length=1000)] = []


class Letter(_Doc):
    prompt: Text200
    text: Annotated[str, Field(min_length=1, max_length=20_000)]
    unlock: DateStr | None = None
    opened_at: float | None = None
    reply_to: int | None = None  # a letter this answers
    to_self: bool = False  # a letter to your future self (private until it unlocks)


class Habit(_Doc):
    name: Text200
    done: dict[str, list[DateStr]] = {}
    emoji: Annotated[str, Field(max_length=16)] = "🔥"
    schedule: Literal["daily", "days", "weekly"] = "daily"  # every day, chosen weekdays, or N times a week
    days: Annotated[list[Annotated[int, Field(ge=0, le=6)]], Field(max_length=7)] = []  # 0 = Monday
    times: Annotated[int, Field(ge=1, le=7)] = 3  # for "weekly"
    together: bool = True  # both of you do it (else just the person who made it)
    remind: Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")] | None = None
    reminded: dict[str, DateStr] = {}  # user id -> last day reminded
    paused: bool = False
    note: Annotated[str, Field(max_length=500)] = ""


class Wish(_Doc):
    title: Text200
    price: Money | None = None
    link: Annotated[str, Field(max_length=2000)] | None = None
    priority: Annotated[int, Field(ge=1, le=3)] = 2  # 3 must-have, 2 would love, 1 nice to have
    occasion: Annotated[str, Field(max_length=60)] = ""
    note: Annotated[str, Field(max_length=500)] = ""
    received: DateStr | None = None  # the wisher marks it when they got it

    @field_validator("link")
    @classmethod
    def _http_only(cls, v: str | None) -> str | None:
        if v and not v.startswith(("http://", "https://")):
            raise ValueError("link must start with http:// or https://")
        return v

    emoji: Annotated[str, Field(max_length=8)] = ""


class Answer(_Doc):
    day: DateStr | None = None
    game: Annotated[str, Field(max_length=20)] | None = None


class Score(_Doc):
    game: Annotated[str, Field(max_length=20)]


class Moment(_Doc):
    """A milestone in the couple's story: first date, moving in, a trip…"""

    title: Text200
    date: DateStr
    emoji: Annotated[str, Field(max_length=16)] = "💞"
    note: Annotated[str, Field(max_length=5_000)] = ""
    file: Annotated[str, Field(max_length=48)] | None = None
    place: Annotated[str, Field(max_length=120)] = ""


class Photo(_Doc):
    file: Annotated[str, Field(max_length=48)]
    caption: Annotated[str, Field(max_length=500)] = ""
    likes: list[int] = []


class Outfit(_Doc):
    day: DateStr
    items: Annotated[list[Annotated[str, Field(max_length=60)]], Field(max_length=16)] = []
    slots: dict[str, Annotated[str, Field(max_length=80)]] = {}  # top, bottom, layer, shoes, accessory, extra
    palette: Annotated[list[Annotated[str, Field(max_length=9)]], Field(max_length=6)] = []  # "#aabbcc"
    occasion: Annotated[str, Field(max_length=40)] = ""
    weather: Annotated[str, Field(max_length=60)] = ""
    rating: Annotated[int, Field(ge=0, le=5)] | None = None  # how it felt
    note: Annotated[str, Field(max_length=500)] = ""


class Garment(_Doc):
    """Something in your wardrobe, for outfit suggestions."""

    name: Annotated[str, Field(min_length=1, max_length=60)]
    cat: Literal["top", "bottom", "dress", "layer", "shoes", "accessory"]
    color: Annotated[str, Field(max_length=20)] = ""
    warmth: Literal["light", "medium", "warm"] = "medium"
    occasions: Annotated[list[Annotated[str, Field(max_length=20)]], Field(max_length=14)] = []
    fav: bool = False


class Alarm(_Doc):
    time: Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]
    days: Annotated[
        list[Annotated[int, Field(ge=0, le=6)]], Field(max_length=7)
    ] = []  # 0 = Monday; none = once
    date: DateStr | None = None  # a one-off alarm on this day (none = the next time it comes round)
    label: Annotated[str, Field(max_length=80)] = ""
    note: Annotated[str, Field(max_length=300)] = ""  # shown when it rings
    on: bool = True
    sound: Annotated[str, Field(max_length=60)] = "chimes"  # a built-in tone or "custom:<file>"
    ramp: bool = True  # start quiet, get louder
    vibrate: bool = True
    snooze_min: Annotated[int, Field(ge=1, le=60)] = 10
    max_snooze: Annotated[int, Field(ge=0, le=10)] = 3
    snoozes: Annotated[int, Field(ge=0, le=20)] = 0  # used this time
    challenge: Literal["none", "math", "hold"] = "none"  # to turn it off
    pre: Annotated[int, Field(ge=0, le=120)] = 0  # gentle heads-up this many minutes before
    pre_sent: DateStr | None = None
    skip: DateStr | None = None  # skip the ring on this day
    fired: DateStr | None = None  # last day it rang
    snooze: float | None = None  # epoch seconds: ring again then


HHMM = Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]


class Medicine(_Doc):
    """A medicine or supplement, what it's for, and when to take it."""

    name: Annotated[str, Field(min_length=1, max_length=80)]
    dose: Annotated[str, Field(max_length=60)] = ""  # "500 mg", "1 tablet", "5 ml"
    reason: Annotated[str, Field(max_length=120)] = ""  # what it's for: "fever", "blood pressure"
    form: Annotated[str, Field(max_length=20)] = ""  # tablet, capsule, syrup, drops, inhaler, cream…
    times: Annotated[list[HHMM], Field(max_length=8)] = []  # reminder times; none = only when needed
    days: Annotated[
        list[Annotated[int, Field(ge=0, le=6)]], Field(max_length=7)
    ] = []  # 0 = Monday; none = every day
    with_food: Annotated[str, Field(max_length=12)] = ""  # before, with, after, ""
    start: DateStr | None = None
    end: DateStr | None = None  # a course ends (antibiotics: finish it)
    stock: Annotated[float, Field(ge=0, le=100_000)] | None = None  # doses left
    per_dose: Annotated[float, Field(gt=0, le=100)] = 1
    refill_at: Annotated[float, Field(ge=0, le=10_000)] | None = None
    prn: bool = False  # "as needed" (no schedule)
    min_gap_h: Annotated[float, Field(ge=0, le=72)] | None = None  # e.g. paracetamol: 4–6 h apart
    max_per_day: Annotated[int, Field(ge=0, le=50)] | None = None
    notes: Annotated[str, Field(max_length=1000)] = ""
    emoji: Annotated[str, Field(max_length=8)] = ""
    on: bool = True
    fired: Annotated[str, Field(max_length=16)] = ""  # last reminder slot sent: "YYYY-MM-DDTHH:MM"
    snooze: float | None = None
    snooze_slot: Annotated[str, Field(max_length=5)] = ""


class Dose(_Doc):
    """A dose taken (or skipped)."""

    medicine: int
    name: Annotated[str, Field(max_length=80)] = ""
    day: DateStr
    slot: Annotated[str, Field(max_length=5)] = ""  # the scheduled time it was for; "" = as needed
    at: float  # epoch seconds
    status: Literal["taken", "skipped"] = "taken"


class Symptom(_Doc):
    """A temperature reading and/or how you feel, for tracking a fever or illness."""

    day: DateStr
    at: float | None = None
    temp: Annotated[float, Field(ge=30, le=45)] | None = None  # °C
    symptoms: Annotated[list[Annotated[str, Field(max_length=40)]], Field(max_length=30)] = []
    severity: Annotated[int, Field(ge=0, le=5)] | None = None
    episode: Annotated[str, Field(max_length=60)] = ""  # "Flu, Nov 2026"
    notes: Annotated[str, Field(max_length=2000)] = ""


class Sound(_Doc):
    """Your own audio file, for ringtones, alarms, music and sound effects."""

    name: Annotated[str, Field(min_length=1, max_length=80)]
    file: Annotated[str, Field(pattern=r"^[0-9a-f]{32}\.(weba|ogg|m4a|mp3|aac|wav)$")]
    duration: Annotated[float, Field(ge=0, le=36_000)] | None = None
    in_music: bool = False  # part of "My music" (background music playlist)


class Recording(_Doc):
    """A voice recording you made (Voice memos): always private to you."""

    title: Annotated[str, Field(max_length=80)] = ""
    file: Annotated[str, Field(pattern=r"^[0-9a-f]{32}\.(weba|webm|ogg|m4a|mp3|aac|wav|mp4)$")]
    duration: Annotated[float, Field(ge=0, le=36_000)] | None = None
    peaks: Annotated[list[Annotated[int, Field(ge=0, le=100)]], Field(max_length=64)] = []
    starred: bool = False


class Flashcard(_Doc):
    """A study card in one of your decks (Education → Flashcards), reviewed on a spaced schedule."""

    deck: Annotated[str, Field(min_length=1, max_length=60)]
    front: Annotated[str, Field(min_length=1, max_length=500)]
    back: Annotated[str, Field(min_length=1, max_length=1000)]
    due: DateStr | None = None
    interval: Annotated[int, Field(ge=0, le=3650)] = 0
    ease: Annotated[float, Field(ge=1.3, le=3.0)] = 2.5
    reps: Annotated[int, Field(ge=0, le=100_000)] = 0


class RelativeMedia(BaseModel):
    """A video or voice recording on someone in the family tree."""

    model_config = ConfigDict(extra="ignore")
    file: Annotated[str, Field(pattern=r"^[0-9a-f]{32}\.(weba|webm|ogg|m4a|mp3|aac|wav|mp4|mov)$")]
    kind: Literal["voice", "video"]
    title: Annotated[str, Field(max_length=80)] = ""
    duration: Annotated[float, Field(ge=0, le=36_000)] | None = None
    peaks: Annotated[list[Annotated[int, Field(ge=0, le=100)]], Field(max_length=64)] = []
    at: Annotated[float, Field(ge=0)] | None = None
    by: int | None = None  # who added it (set by the server)


class Relative(_Doc):
    """Someone in your family tree (Life → Family tree), linked to their parents and partners;
    children and siblings follow from those links."""

    name: Annotated[str, Field(min_length=1, max_length=80)]
    gender: Literal["f", "m", "x"] | None = None
    born: Annotated[str, Field(pattern=r"^(\d{4}(-\d{2}(-\d{2})?)?)?$")] = ""
    died: Annotated[str, Field(pattern=r"^(\d{4}(-\d{2}(-\d{2})?)?)?$")] = ""
    place: Annotated[str, Field(max_length=80)] = ""
    note: Annotated[str, Field(max_length=1000)] = ""
    photo: Annotated[str, Field(pattern=r"^([0-9a-f]{32}\.(jpg|png|webp|gif))?$")] = ""
    parents: Annotated[list[int], Field(max_length=2)] = []
    partners: Annotated[list[int], Field(max_length=6)] = []
    me: bool = False  # legacy: this person is you (now `me_user`, kept per person by the server)
    me_user: int | None = None  # the user this person is ("This is me"), set by the server
    born_approx: Literal["", "<", ">", "~"] = ""  # before / after / about the year in `born`
    phone: Annotated[str, Field(pattern=r"^(\+?[\d\s\-().]{3,30})?$")] = ""
    kids_total: Annotated[int, Field(ge=0, le=99)] | None = (
        None  # how many children they had (some may be missing)
    )
    media: Annotated[list[RelativeMedia], Field(max_length=40)] = []  # videos and voice recordings
    friend: int | None = None  # linked to a friend (their user id), checked on the server
    friend_by: int | None = None  # whose friend: set by the server, never by the app
    died_approx: Literal["", "<", ">", "~"] = ""  # before / after / about the date in `died`
    # living, deceased or unknown; "" (older people) means a death date says deceased, else living
    living: Literal["", "living", "deceased", "unknown"] = ""
    # blood: a child of people in this tree; spouse: married in (no parents here); "" = inferred
    lineage: Literal["", "blood", "spouse"] = ""
    about: Annotated[str, Field(max_length=5000)] = ""  # a longer life story, plain text


class CycleDay(_Doc):
    """One day of the period tracker (always private)."""

    day: DateStr
    flow: Literal["", "spotting", "light", "medium", "heavy"] = ""
    symptoms: Annotated[list[Annotated[str, Field(max_length=30)]], Field(max_length=30)] = []
    moods: Annotated[list[Annotated[str, Field(max_length=30)]], Field(max_length=12)] = []
    discharge: Annotated[str, Field(max_length=20)] = ""  # dry, sticky, creamy, watery, egg-white, unusual
    temp: Annotated[float, Field(ge=34, le=40)] | None = None  # basal body temperature, °C
    sex: Literal["", "protected", "unprotected", "none"] = ""
    test: Literal["", "positive", "negative"] = ""  # ovulation test
    pill: bool | None = None  # contraceptive pill taken
    notes: Annotated[str, Field(max_length=1000)] = ""
    ended: bool | None = None  # the period ended early on this day


class Calm(_Doc):
    """The Calm tool (always private): a mood & anxiety check-in, a thought record or worry,
    or a finished exercise (breathing, grounding, relaxation)."""

    type: Literal["checkin", "thought", "exercise"]
    day: DateStr
    mood: Annotated[int, Field(ge=1, le=5)] | None = None  # 1 very low … 5 very good
    anxiety: Annotated[int, Field(ge=0, le=10)] | None = None
    sleep: Annotated[int, Field(ge=1, le=5)] | None = None
    situation: Annotated[str, Field(max_length=2_000)] = ""
    thought: Annotated[str, Field(max_length=2_000)] = ""
    feeling: Annotated[str, Field(max_length=200)] = ""
    before: Annotated[int, Field(ge=0, le=100)] | None = None  # how strong the feeling was, %
    after: Annotated[int, Field(ge=0, le=100)] | None = None
    evidence_for: Annotated[str, Field(max_length=2_000)] = ""
    evidence_against: Annotated[str, Field(max_length=2_000)] = ""
    balanced: Annotated[str, Field(max_length=2_000)] = ""
    exercise: Annotated[str, Field(max_length=40)] = ""
    minutes: Annotated[float, Field(ge=0, le=600)] | None = None
    note: Annotated[str, Field(max_length=2_000)] = ""


# a link in "My apps": https, or an app deep link (whatsapp://, intent://, tel:, mailto:…);
# never javascript:, data:, vbscript:, file: or blob:
_BAD_SCHEMES = ("javascript", "data", "vbscript", "file", "blob", "about", "chrome", "view-source")


def check_link(v: str) -> str:
    v = (v or "").strip()
    m = re.match(r"^([a-zA-Z][a-zA-Z0-9+.\-]{0,30}):", v)
    if not m or any(c in v for c in '\x00\r\n\t<>"`') or " " in v:
        raise ValueError("Enter a full link, like https://… or whatsapp://…")
    scheme = m.group(1).lower()
    if scheme in _BAD_SCHEMES:
        raise ValueError("That kind of link isn't allowed")
    if scheme == "http":
        raise ValueError("Use https:// links")
    if scheme == "https" and not re.match(r"^https://[^/\s]+", v, re.I):
        raise ValueError("That link has no website")
    return v


class AppLink(_Doc):
    """A saved link or app in "My apps"."""

    name: Annotated[str, Field(min_length=1, max_length=60)]
    url: Annotated[str, Field(min_length=3, max_length=2000)]
    section: int | None = None  # the appsection item it sits in
    icon: Annotated[str, Field(max_length=90_000)] = ""  # data:image/... from /api/apps/icon
    emoji: Annotated[str, Field(max_length=16)] = ""
    notes: Annotated[str, Field(max_length=1000)] = ""
    pinned: bool = False  # on Home
    order: Annotated[int, Field(ge=0, le=100_000)] = 0

    @field_validator("url")
    @classmethod
    def _url(cls, v: str) -> str:
        return check_link(v)

    @field_validator("icon")
    @classmethod
    def _icon(cls, v: str) -> str:
        if v and not v.startswith(
            (
                "data:image/png;base64,",
                "data:image/x-icon;base64,",
                "data:image/jpeg;base64,",
                "data:image/gif;base64,",
                "data:image/webp;base64,",
                "data:image/vnd.microsoft.icon;base64,",
            )
        ):
            raise ValueError("Bad icon")
        return v


class AppSection(_Doc):
    """A section of "My apps" (Banking, Chat, Work…)."""

    name: Annotated[str, Field(min_length=1, max_length=40)]
    emoji: Annotated[str, Field(max_length=16)] = ""
    color: Annotated[str, Field(pattern=r"^(#[0-9a-fA-F]{6})?$")] = ""
    order: Annotated[int, Field(ge=0, le=100_000)] = 0


class CycleShare(_Doc):
    """Legacy: a summary older versions stored for the partner. Now always private;
    the partner's summary is worked out on the server (services/cycle.py)."""

    phase: Annotated[str, Field(max_length=20)] = ""
    next_period: DateStr | None = None
    late: Annotated[int, Field(ge=0, le=365)] = 0
    fertile_from: DateStr | None = None
    fertile_to: DateStr | None = None
    updated: DateStr | None = None


SCHEMAS: dict[str, type[_Doc]] = {
    "event": Event, "expense": Expense, "budget": Budget, "food": Food, "exercise": Exercise,
    "sleep": Sleep, "water": Water, "weight": Weight, "mood": Mood, "place": Place,
    "countdown": Countdown, "diary": Diary, "memo": Memo, "list": ListDoc, "letter": Letter,
    "habit": Habit, "wish": Wish, "answer": Answer, "score": Score, "photo": Photo,
    "moment": Moment, "account": Account, "goal": Goal, "recurring": Recurring,
    "salary": Salary, "fincfg": FinanceSettings, "holding": Holding, "itx": InvestTx,
    "asset": Asset, "watch": Watchlist, "envelope": Envelope, "moneydate": MoneyDate, "gift": Gift,
    "outfit": Outfit, "garment": Garment, "alarm": Alarm, "medicine": Medicine, "dose": Dose, "symptom": Symptom, "sound": Sound, "cycle": CycleDay, "cycle_share": CycleShare, "calm": Calm,
    "recording": Recording, "flashcard": Flashcard, "relative": Relative,
    "applink": AppLink, "appsection": AppSection,
}  # fmt: skip
KINDS = frozenset(SCHEMAS)
# Kinds only the author may delete, even though both partners can see them.
# Kinds that are always private to their author, whatever the request says
# (a gift you're buying from your partner's wishlist must stay a surprise).
ALWAYS_PRIVATE = frozenset(
    {"gift", "alarm", "sound", "recording", "flashcard", "cycle", "cycle_share", "calm"}
)
AUTHOR_ONLY_DELETE = frozenset({"diary", "photo", "answer", "mood", "letter", "salary"})


class ItemValidationError(ValueError):
    pass


def validate_item(kind: str, data: dict[str, Any]) -> dict[str, Any]:
    """Check a full document for `kind`; returns the cleaned document."""
    doc = {k: v for k, v in data.items() if k not in RESERVED}
    try:
        return SCHEMAS[kind].model_validate(doc).model_dump(exclude_unset=True)
    except ValidationError as e:
        first = e.errors()[0]
        where = ".".join(str(p) for p in first["loc"]) or kind
        raise ItemValidationError(f"{where}: {first['msg']}") from None
