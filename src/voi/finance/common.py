"""Shared pieces for every country's payroll: inputs, tax scales, result shape."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any


@dataclass
class Allowance:
    name: str
    amount: float
    taxable: bool = True
    epf: bool = True  # counts as wages for the pension scheme (EPF / CPF / BPJS)


@dataclass
class PayInput:
    basic: float
    allowances: list[Allowance] = field(default_factory=list)
    bonus: float = 0.0  # per year
    other_income: float = 0.0  # per year, taxable, no pension
    age: int = 30
    resident: bool = True
    epf_rate: float | None = (
        None  # Malaysia: a voluntary employee EPF rate; None = the rule set's standard rate
    )
    reliefs: dict[str, float] = field(default_factory=dict)
    zakat: float = 0.0  # Malaysia only
    # Singapore
    citizen: bool = True  # citizen / PR (CPF applies) vs foreigner
    rebate_rate: float = 0.0  # personal tax rebate, e.g. 0.6 in YA2025
    rebate_cap: float = 0.0
    # Indonesia
    married: bool = False
    dependents: int = 0
    jkk_rate: float = 0.0024
    # Malaysia
    lindung: bool = True  # LINDUNG 24 Jam from June 2026 (people can opt out)
    tp1: bool = False  # reliefs declared to the employer on form TP1 count in PCB
    # Who pays you: an employer in the country you're taxed in (local payroll,
    # statutory contributions, tax taken from pay) or one abroad / remote
    # (no local payroll: no mandatory contributions, you pay the tax yourself).
    local_employer: bool = True
    # Custom country
    custom: dict[str, Any] = field(default_factory=dict)
    # Rules: which year's official set, and the person's own overrides
    year: str | None = None
    overrides: dict[str, Any] = field(default_factory=dict)


def r2(x: float) -> float:
    return round(x + 1e-9, 2)


def up(x: float, step: float) -> float:
    return math.ceil(round(x / step, 6)) * step


def progressive(amount: float, bands: list[tuple[float, float]]) -> tuple[float, list[dict[str, Any]], float]:
    """Tax on `amount` with [(upper limit, rate)…]: (tax, per-band rows, marginal rate)."""
    tax, lower, rows, marginal = 0.0, 0.0, [], 0.0
    for upper, rate in bands:
        if amount <= lower:
            break
        part = min(amount, upper) - lower
        tax += part * rate
        rows.append(
            {
                "from": lower,
                "to": None if upper == math.inf else upper,
                "rate": rate,
                "amount": part,
                "tax": r2(part * rate),
            }
        )
        marginal = rate
        lower = upper
    return r2(tax), rows, marginal


def relief_rows(
    catalogue: dict[str, tuple[str, float, str, str]], given: dict[str, float], auto: dict[str, float]
) -> list[dict[str, Any]]:
    """Apply caps to claimed reliefs. kinds: auto | flag | count | amount."""
    out = []
    for key, (label, cap, kind, group) in catalogue.items():
        if kind == "auto":
            claimed = auto.get(key, 0.0)
        elif kind == "flag":
            claimed = cap if given.get(key) else 0
        elif kind == "count":
            claimed = cap * max(0, int(given.get(key) or 0))
        else:
            claimed = max(0.0, float(given.get(key) or 0))
        allowed = claimed if kind == "count" else min(claimed, cap)
        out.append(
            {
                "key": key,
                "label": label,
                "group": group,
                "kind": kind,
                "cap": cap,
                "claimed": r2(claimed),
                "allowed": r2(allowed),
            }
        )
    return out


def result(
    *,
    country: str,
    currency: str,
    year: str,
    gross_month: float,
    basic: float,
    allowances: float,
    deductions: list[tuple[str, str, float]],
    employer: list[tuple[str, float]],
    bonus: float,
    bonus_lines: list[tuple[str, str, float]],
    annual: dict[str, Any],
    reliefs: list[dict[str, Any]],
    withheld_month: float,
    withheld_bonus: float,
    other_income: float,
    withholding: str,
    notes: list[str],
) -> dict[str, Any]:
    """The one shape every country returns; the app renders it the same way."""
    ded_total = sum(a for _, _, a in deductions)
    net = gross_month - ded_total
    bonus_net = bonus - sum(a for _, _, a in bonus_lines)
    er_total = sum(a for _, a in employer)
    withheld_year = withheld_month * 12 + withheld_bonus
    tax = annual["tax_payable"]
    gross_year = gross_month * 12 + bonus + other_income
    if withholding == "none":  # tax is paid later, not deducted from pay
        take_home = net * 12 + bonus_net + other_income - tax
        balance = r2(tax)
    else:
        take_home = net * 12 + bonus_net + other_income
        balance = r2(tax - withheld_year)
    return {
        "country": country, "currency": currency, "year": year, "withholding": withholding, "notes": notes,
        "monthly": {
            "basic": r2(basic), "allowances": r2(allowances), "gross": r2(gross_month),
            "lines": [{"key": k, "label": lb, "amount": r2(a)} for k, lb, a in deductions],
            "deductions": r2(ded_total), "net": r2(net),
            "tax_reserve": r2(tax / 12) if withholding == "none" else 0.0,
        },
        "employer": {
            "lines": [{"label": lb, "amount": r2(a)} for lb, a in employer],
            "total_cost": r2(gross_month + er_total),
            "total_cost_year": r2((gross_month + er_total) * 12 + bonus),
        },
        "bonus": {"gross": r2(bonus), "lines": [{"key": k, "label": lb, "amount": r2(a)} for k, lb, a in bonus_lines], "net": r2(bonus_net)},
        "annual": {
            **annual, "gross": r2(gross_year),
            "effective_rate": round(tax / gross_year, 4) if gross_year else 0.0,
            "withheld": r2(withheld_year), "filing_balance": balance, "take_home": r2(take_home),
        },
        "reliefs": reliefs,
    }  # fmt: skip
