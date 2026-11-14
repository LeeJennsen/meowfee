"""Singapore: CPF and resident income tax.

CPF (from 1 Jan 2026, citizens and PRs from their 3rd year, wages above $750):
Ordinary Wage ceiling $8,000/month, annual salary ceiling $102,000. The total
is rounded to the nearest dollar, the employee share is rounded down, and the
employer pays the rest. Foreigners don't contribute.

Tax: resident scale from YA2024, earned income relief, CPF relief, other
reliefs capped at $80,000 in total. Singapore has no monthly withholding for
employees; tax is billed the following year, so the app shows what to set
aside each month. Non-residents pay the higher of 15% or the resident scale on
employment income.

Sources: cpf.gov.sg contribution rates (2026), iras.gov.sg individual income
tax rates. The personal tax rebate is a yearly Budget decision, so it is an
input (YA2025 was 60% capped at $200).
"""

from __future__ import annotations

import math

from .common import PayInput, progressive, r2, result
from .rules import bands, merge

YEAR = "2026 (YA2027)"
CURRENCY = "SGD"
RULES = {
    "2026": {
        "meta": {"status": "law", "label": "Income year 2026 (assessed YA2027)", "updated": "2026-11-12",
                 "sources": ["CPF Board contribution rates from 1 Jan 2026", "IRAS individual income tax rates (YA2024 onwards)",
                             "Budget 2026: no personal income tax rebate announced for YA2026/YA2027"]},
        "ow_ceiling": 8_000, "annual_ceiling": 102_000,
        # [age up to and including, employer, employee]
        "cpf_rates": [[55, 0.17, 0.20], [60, 0.16, 0.18], [65, 0.125, 0.125], [70, 0.09, 0.075], [200, 0.075, 0.05]],
        "sdl": {"rate": 0.0025, "min": 2.0, "max": 11.25},
        "relief_cap": 80_000,
        "earned_income": {"below_55": 1_000, "55_to_59": 6_000, "60_plus": 8_000},
        "non_resident_flat": 0.15, "non_resident_other": 0.24,
        "tax_bands": [[20_000, 0.0], [30_000, 0.02], [40_000, 0.035], [80_000, 0.07], [120_000, 0.115], [160_000, 0.15],
                      [200_000, 0.18], [240_000, 0.19], [280_000, 0.195], [320_000, 0.20], [500_000, 0.22],
                      [1_000_000, 0.23], [None, 0.24]],
        "rebate": {"rate": 0.0, "cap": 0.0},
        "reliefs": {
            "earned_income": {"label": "Earned income relief", "cap": 8_000, "kind": "auto", "group": "Personal", "info": "$1,000 below 55, $6,000 at 55–59, $8,000 at 60+."},
            "cpf": {"label": "CPF relief (your contributions)", "cap": 37_740, "kind": "auto", "group": "Personal", "info": "Your compulsory CPF, up to the wage ceilings."},
            "spouse": {"label": "Spouse relief", "cap": 2_000, "kind": "flag", "group": "Family", "info": "Spouse with income of $4,000 or less in the previous year."},
            "child": {"label": "Qualifying child relief (per child)", "cap": 4_000, "kind": "count", "group": "Family", "info": "Unmarried child below 16, or studying full-time, with income $8,000 or less."},
            "wmcr": {"label": "Working mother's child relief", "cap": 50_000, "kind": "amount", "group": "Family", "info": "Fixed $8,000 / $10,000 / $12,000 for the 1st / 2nd / 3rd+ child born from 2024; percentage of earned income for older children. Enter your amount."},
            "parent": {"label": "Parent relief, living with you (per parent)", "cap": 9_000, "kind": "count", "group": "Family", "info": "$9,000 if living with you, $5,500 if not; parent 55+ with income $8,000 or less."},
            "grandparent_caregiver": {"label": "Grandparent caregiver relief", "cap": 3_000, "kind": "flag", "group": "Family", "info": "Working mother whose child (12 or below) is cared for by a grandparent who isn't working."},
            "srs": {"label": "SRS contributions", "cap": 15_300, "kind": "amount", "group": "Savings", "info": "Up to $15,300 for citizens/PRs, $35,700 for foreigners."},
            "cpf_topup_self": {"label": "CPF cash top-up (yourself)", "cap": 8_000, "kind": "amount", "group": "Savings", "info": "Top-ups to your own Special/Retirement or MediSave account."},
            "cpf_topup_family": {"label": "CPF cash top-up (family)", "cap": 8_000, "kind": "amount", "group": "Savings", "info": "Top-ups for parents, grandparents, spouse or siblings."},
            "nsman": {"label": "NSman relief", "cap": 5_000, "kind": "amount", "group": "Personal", "info": "$1,500–$5,000 depending on NS activities and appointment."},
            "life_insurance": {"label": "Life insurance (only if CPF < $5,000)", "cap": 5_000, "kind": "amount", "group": "Insurance", "info": "Only when your compulsory CPF is under $5,000."},
            "disabled": {"label": "Handicapped / disabled family relief", "cap": 7_500, "kind": "amount", "group": "Family", "info": "Handicapped spouse, sibling, parent or child reliefs; enter your total."},
        },
    },
}  # fmt: skip
DEFAULT_YEAR = "2026"


def rules_for(year: str | None = None, overrides: dict | None = None) -> dict:
    return merge(RULES.get(year or DEFAULT_YEAR, RULES[DEFAULT_YEAR]), overrides)


_R = RULES[DEFAULT_YEAR]
OW_CEILING, ANNUAL_CEILING = _R["ow_ceiling"], _R["annual_ceiling"]
TAX_BANDS = bands(_R["tax_bands"])
RELIEFS = {k: (v["label"], v["cap"], v["kind"], v["group"]) for k, v in _R["reliefs"].items()}


def cpf_rates(age: int, R: dict | None = None) -> tuple[float, float]:
    table = (R or rules_for())["cpf_rates"]
    for limit, er, ee in table:
        if age <= limit:
            return er, ee
    return table[-1][1], table[-1][2]


def cpf(wage: float, age: int, R: dict | None = None) -> tuple[int, int]:
    """(employee, employer) CPF on a wage that is already capped."""
    if wage <= 0:
        return 0, 0
    er_rate, ee_rate = cpf_rates(age, R)
    total = math.floor(wage * (er_rate + ee_rate) + 0.5)
    ee = math.floor(wage * ee_rate + 1e-9)
    return ee, total - ee


def sdl(remuneration: float, R: dict | None = None) -> float:
    d = (R or rules_for())["sdl"]
    return r2(min(d["max"], max(d["min"], remuneration * d["rate"]))) if remuneration > 0 else 0.0


def earned_income_relief(age: int, R: dict | None = None) -> float:
    e = (R or rules_for())["earned_income"]
    return e["below_55"] if age < 55 else e["55_to_59"] if age < 60 else e["60_plus"]


def tax_for(
    assessable: float, employment: float, reliefs_total: float, inp: PayInput, R: dict | None = None
) -> dict:
    R = R or rules_for()
    TAX = bands(R["tax_bands"])
    if not inp.resident:
        # Employment income: the higher of 15% flat or the resident scale (no reliefs).
        flat = r2(employment * R["non_resident_flat"])
        scale, rows, marginal = progressive(employment, TAX)
        use_scale = scale >= flat
        tax = r2(max(flat, scale) + (assessable - employment) * R["non_resident_other"])
        return {"chargeable": r2(assessable), "bands": rows if use_scale else [], "tax_before_rebate": tax, "rebate": 0.0,
                "tax_payable": tax, "marginal_rate": marginal if use_scale else R["non_resident_flat"], "reliefs": 0.0}  # fmt: skip
    chargeable = max(0.0, assessable - reliefs_total)
    tax, rows, marginal = progressive(chargeable, TAX)
    rate = inp.rebate_rate or R["rebate"]["rate"]
    cap = inp.rebate_cap or R["rebate"]["cap"]
    rebate = min(tax * rate, cap) if rate else 0.0
    return {"chargeable": r2(chargeable), "bands": rows, "tax_before_rebate": tax, "rebate": r2(rebate),
            "tax_payable": r2(tax - rebate), "marginal_rate": marginal, "reliefs": r2(reliefs_total)}  # fmt: skip


def calculate(inp: PayInput) -> dict:
    R = rules_for(inp.year, inp.overrides)
    from .malaysia import relief_rows as capped_reliefs

    allow = sum(a.amount for a in inp.allowances)
    gross = inp.basic + allow
    ow = inp.basic + sum(a.amount for a in inp.allowances if a.epf)
    taxable_month = inp.basic + sum(a.amount for a in inp.allowances if a.taxable)
    local = inp.local_employer
    in_cpf = inp.citizen and local  # an overseas employer doesn't pay CPF
    ow_capped = min(ow, R["ow_ceiling"])
    ee, er = cpf(ow_capped, inp.age, R) if in_cpf else (0, 0)
    aw_ceiling = max(0.0, R["annual_ceiling"] - ow_capped * 12)
    aw = min(inp.bonus, aw_ceiling)
    bonus_ee, _ = cpf(aw, inp.age, R) if in_cpf and aw else (0, 0)
    cpf_year = ee * 12 + bonus_ee

    employment = taxable_month * 12 + inp.bonus
    assessable = employment + inp.other_income
    reliefs = capped_reliefs(
        R, inp.reliefs, {"earned_income": earned_income_relief(inp.age, R), "cpf": cpf_year}
    )
    total_relief = min(R["relief_cap"], sum(r["allowed"] for r in reliefs)) if inp.resident else 0.0
    t = tax_for(assessable, employment, total_relief, inp, R)

    deductions = [("cpf", "CPF (you)", ee)] if in_cpf else []
    employer = (
        [("CPF (employer)", er), ("Skills Development Levy", sdl(gross, R))]
        if in_cpf
        else [("Skills Development Levy", sdl(gross, R))]
        if local
        else []
    )
    notes = [
        "Singapore doesn't deduct income tax from pay. IRAS bills you the following year, so set aside the monthly amount shown."
    ]
    if not local:
        notes.append(
            "Paid by a company outside Singapore: no CPF. Work done in Singapore is still taxed here; declare it in your yearly return."
        )
    elif not in_cpf:
        notes.append("Foreigners don't pay CPF. Employers may pay foreign worker levy instead.")
    return result(
        country="SG", currency=CURRENCY, year=R["meta"]["label"], gross_month=gross, basic=inp.basic, allowances=allow,
        deductions=deductions, employer=employer, bonus=inp.bonus, bonus_lines=[("cpf", "CPF", bonus_ee)] if bonus_ee else [],
        annual={"taxable": r2(assessable), **t}, reliefs=reliefs, withheld_month=0.0, withheld_bonus=0.0,
        other_income=inp.other_income, withholding="none", notes=notes,
    )  # fmt: skip
