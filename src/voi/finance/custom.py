"""Any other country: you describe the deductions and the tax scale.

custom = {
  "currency": "THB",
  "deductions": [{"name": "Social security", "employee": 0.05, "employer": 0.05, "cap": 15000, "deductible": true}],
  "brackets": [{"upto": 150000, "rate": 0}, {"upto": 300000, "rate": 0.05}, {"upto": null, "rate": 0.1}],
  "allowance": 60000,          # standard deduction per year
  "withholding": true          # is tax taken from each payslip?
}
"""

from __future__ import annotations

import math
from typing import Any

from .common import PayInput, progressive, r2, result


def _bands(brackets: list[dict[str, Any]]) -> list[tuple[float, float]]:
    rows = sorted(
        (
            (
                math.inf if b.get("upto") in (None, "", 0) else float(b["upto"]),
                max(0.0, min(1.0, float(b.get("rate") or 0))),
            )
            for b in brackets
        ),
        key=lambda x: x[0],
    )
    if not rows or rows[-1][0] != math.inf:
        rows.append((math.inf, rows[-1][1] if rows else 0.0))
    return rows


def calculate(inp: PayInput) -> dict:
    c = inp.custom or {}
    allow = sum(a.amount for a in inp.allowances)
    gross = inp.basic + allow
    wage = inp.basic + sum(a.amount for a in inp.allowances if a.epf)
    taxable_month = inp.basic + sum(a.amount for a in inp.allowances if a.taxable)
    ded, er, deductible = [], [], 0.0
    local = inp.local_employer
    for i, d in enumerate((c.get("deductions") or [])[:10] if local else []):
        base = min(wage, float(d["cap"])) if d.get("cap") else wage
        ee_amt = base * float(d.get("employee") or 0)
        ded.append((f"d{i}", str(d.get("name") or f"Deduction {i + 1}")[:40], ee_amt))
        if d.get("employer"):
            er.append((f"{d.get('name') or 'Contribution'} (employer)", base * float(d["employer"])))
        if d.get("deductible"):
            deductible += ee_amt * 12
    bands = _bands(c.get("brackets") or [])
    allowance = max(0.0, float(c.get("allowance") or 0))

    def tax_on(income: float) -> dict:
        chargeable = max(0.0, income - deductible - allowance)
        tax, rows, marginal = progressive(chargeable, bands)
        return {"taxable": r2(income), "reliefs": r2(deductible + allowance), "chargeable": r2(chargeable), "bands": rows,
                "tax_before_rebate": tax, "rebate": 0.0, "tax_payable": tax, "marginal_rate": marginal}  # fmt: skip

    regular = tax_on(taxable_month * 12 + inp.other_income)
    full = tax_on(taxable_month * 12 + inp.other_income + inp.bonus)
    withholding = "monthly" if c.get("withholding", True) and local else "none"
    tax_month = regular["tax_payable"] / 12 if withholding == "monthly" else 0.0
    tax_bonus = max(0.0, full["tax_payable"] - regular["tax_payable"]) if withholding == "monthly" else 0.0
    lines = [*ded, ("tax", "Income tax", tax_month)] if withholding == "monthly" else ded
    return result(
        country="XX", currency=str(c.get("currency") or "USD")[:3].upper(), year="custom", gross_month=gross,
        basic=inp.basic, allowances=allow, deductions=lines, employer=er, bonus=inp.bonus,
        bonus_lines=[("tax", "Income tax", tax_bonus)] if tax_bonus else [], annual=full, reliefs=[],
        withheld_month=tax_month, withheld_bonus=tax_bonus, other_income=inp.other_income, withholding=withholding,
        notes=["Custom rules you entered. Check them against your country's tax authority."]
        + ([] if local else ["Paid by a company abroad: no contributions or tax are taken from pay; set the tax aside and pay it yourself."]),
    )  # fmt: skip
