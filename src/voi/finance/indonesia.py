"""Indonesia: BPJS and PPh 21.

BPJS Ketenagakerjaan: JHT 2% employee + 3.7% employer (no cap); JP 1% + 2%
up to the JP wage cap; JKK (0.24–1.74% by risk) and JKM 0.3%, employer only.
BPJS Kesehatan: 1% employee + 4% employer, wages capped at Rp12,000,000.

PPh 21 (UU HPP): annual gross ("bruto") includes the employer-paid JKK, JKM
and BPJS Kesehatan premiums. Deduct biaya jabatan (5%, max Rp6,000,000 a
year) and the employee's JHT and JP, then PTKP (Rp54 juta, +Rp4.5 juta if
married, +Rp4.5 juta per dependant up to 3). Taxable income is rounded down
to the thousand and taxed 5/15/25/30/35%. Monthly withholding since 2024 uses
TER tables with December reconciling to this annual figure; the app shows the
year's tax spread evenly. Non-residents: 20% (PPh 26).

Sources: pajak.go.id (PP 58/2023, PMK 168/2023), bpjsketenagakerjaan.go.id.
The JP wage cap is revised every March; it lives in RULES.
"""

from __future__ import annotations

import math

from .common import PayInput, progressive, r2, result
from .rules import bands, merge

YEAR = "2026"
CURRENCY = "IDR"
RULES = {
    "2026": {
        "meta": {"status": "law", "label": "2026", "updated": "2026-11-12",
                 "sources": ["BPJS Ketenagakerjaan SE No. B/1226/022026: JP wage cap Rp11,086,300 from 1 Mar 2026",
                             "UU HPP (UU 7/2021) Pasal 17 rates", "PMK 168/2023 (biaya jabatan, TER)", "PTKP per PMK 101/2016 (unchanged)",
                             "Perpres 64/2020 (BPJS Kesehatan, Rp12 juta cap)"]},
        "jp_cap": 11_086_300, "kes_cap": 12_000_000,
        "jht_employee": 0.02, "jht_employer": 0.037, "jp_employee": 0.01, "jp_employer": 0.02, "jkm_employer": 0.003,
        "kes_employee": 0.01, "kes_employer": 0.04,
        "biaya_jabatan": {"rate": 0.05, "max": 6_000_000},
        "ptkp": {"self": 54_000_000, "married": 4_500_000, "dependent": 4_500_000, "max_dependents": 3},
        "non_resident_rate": 0.20,
        "tax_bands": [[60_000_000, 0.05], [250_000_000, 0.15], [500_000_000, 0.25], [5_000_000_000, 0.30], [None, 0.35]],
    },
}  # fmt: skip
DEFAULT_YEAR = "2026"


def rules_for(year: str | None = None, overrides: dict | None = None) -> dict:
    return merge(RULES.get(year or DEFAULT_YEAR, RULES[DEFAULT_YEAR]), overrides)


_R = RULES[DEFAULT_YEAR]
JP_CAP, KES_CAP = _R["jp_cap"], _R["kes_cap"]
TAX_BANDS = bands(_R["tax_bands"])


def ptkp(married: bool, dependents: int, R: dict | None = None) -> int:
    p = (R or rules_for())["ptkp"]
    return int(
        p["self"]
        + (p["married"] if married else 0)
        + p["dependent"] * max(0, min(int(p["max_dependents"]), dependents))
    )


def bpjs(
    wage: float, jkk_rate: float, R: dict | None = None
) -> tuple[list[tuple[str, str, float]], list[tuple[str, float]], float]:
    """Employee lines, employer lines, and the employer premiums that count as taxable income."""
    R = R or rules_for()
    jp_wage, kes_wage = min(wage, R["jp_cap"]), min(wage, R["kes_cap"])

    def pc(x: float) -> str:
        return f"{x * 100:g}%"

    ee = [
        ("jht", f"BPJS JHT ({pc(R['jht_employee'])})", wage * R["jht_employee"]),
        ("jp", f"BPJS JP ({pc(R['jp_employee'])})", jp_wage * R["jp_employee"]),
        ("kes", f"BPJS Kesehatan ({pc(R['kes_employee'])})", kes_wage * R["kes_employee"]),
    ]
    jkk, jkm, kes = wage * jkk_rate, wage * R["jkm_employer"], kes_wage * R["kes_employer"]
    er = [
        (f"BPJS JHT ({pc(R['jht_employer'])})", wage * R["jht_employer"]),
        (f"BPJS JP ({pc(R['jp_employer'])})", jp_wage * R["jp_employer"]),
        ("BPJS JKK", jkk),
        (f"BPJS JKM ({pc(R['jkm_employer'])})", jkm),
        (f"BPJS Kesehatan ({pc(R['kes_employer'])})", kes),
    ]
    return [(k, lb, round(a)) for k, lb, a in ee], [(lb, round(a)) for lb, a in er], round(jkk + jkm + kes)


def annual_tax(
    bruto: float, pension_ee: float, married: bool, dependents: int, resident: bool, R: dict | None = None
) -> dict:
    R = R or rules_for()
    if not resident:
        tax = r2(bruto * R["non_resident_rate"])
        return {"taxable": r2(bruto), "reliefs": 0.0, "chargeable": r2(bruto), "bands": [], "tax_before_rebate": tax, "rebate": 0.0,
                "tax_payable": tax, "marginal_rate": R["non_resident_rate"]}  # fmt: skip
    jabatan = min(bruto * R["biaya_jabatan"]["rate"], R["biaya_jabatan"]["max"])
    neto = bruto - jabatan - pension_ee
    allowance = ptkp(married, dependents, R)
    pkp = max(0, math.floor((neto - allowance) / 1000) * 1000)
    tax, rows, marginal = progressive(pkp, bands(R["tax_bands"]))
    return {"taxable": r2(bruto), "reliefs": r2(jabatan + pension_ee + allowance), "chargeable": float(pkp), "bands": rows,
            "tax_before_rebate": float(round(tax)), "rebate": 0.0, "tax_payable": float(round(tax)), "marginal_rate": marginal,
            "biaya_jabatan": r2(jabatan), "ptkp": allowance}  # fmt: skip


def calculate(inp: PayInput) -> dict:
    R = rules_for(inp.year, inp.overrides)
    allow = sum(a.amount for a in inp.allowances)
    gross = inp.basic + allow
    wage = inp.basic + sum(a.amount for a in inp.allowances if a.epf)
    taxable_month = inp.basic + sum(a.amount for a in inp.allowances if a.taxable)
    local = inp.local_employer
    # A company abroad isn't registered with BPJS and doesn't withhold PPh 21.
    ee_lines, er_lines, er_taxable = bpjs(wage, inp.jkk_rate, R) if local else ([], [], 0)
    pension_ee_year = sum(a for k, _, a in ee_lines if k in ("jht", "jp")) * 12
    regular_bruto = (taxable_month + er_taxable) * 12 + inp.other_income
    regular = annual_tax(regular_bruto, pension_ee_year, inp.married, inp.dependents, inp.resident, R)
    full = annual_tax(
        regular_bruto + inp.bonus, pension_ee_year, inp.married, inp.dependents, inp.resident, R
    )
    pph_month = round(regular["tax_payable"] / 12) if local else 0
    pph_bonus = max(0, round(full["tax_payable"] - regular["tax_payable"])) if local else 0
    status = f"{'K' if inp.married else 'TK'}/{min(int(R['ptkp']['max_dependents']), max(0, inp.dependents))}"
    reliefs = [] if not inp.resident else [
        {"key": "ptkp", "label": f"PTKP ({status})", "group": "Allowances", "kind": "auto", "cap": full.get("ptkp", 0), "claimed": full.get("ptkp", 0), "allowed": full.get("ptkp", 0)},
        {"key": "jabatan", "label": "Biaya jabatan (5%, max Rp6 juta)", "group": "Allowances", "kind": "auto", "cap": R["biaya_jabatan"]["max"], "claimed": full.get("biaya_jabatan", 0), "allowed": full.get("biaya_jabatan", 0)},
        *([{"key": "pension", "label": "Your JHT + JP", "group": "Allowances", "kind": "auto", "cap": pension_ee_year, "claimed": pension_ee_year, "allowed": pension_ee_year}] if local else []),
    ]  # fmt: skip
    notes = (
        [
            "Paid by a company outside Indonesia: no BPJS and no PPh 21 is taken from pay. As an Indonesian tax resident you "
            "still owe tax on it: pay it yourself (PPh 25 instalments) and report it in your annual SPT by 31 March.",
            "BPJS Kesehatan is still compulsory for residents: register as an independent member (PBPU) and pay it yourself.",
        ]
        if not local
        else [
            "Monthly PPh 21 uses the TER tables, so January–November can differ a little from this even split; December settles the year.",
            "The taxable gross includes the JKK, JKM and BPJS Kesehatan premiums your employer pays.",
            f"JP wage cap Rp{R['jp_cap']:,.0f} (from 1 March 2026). It changes every March.",
        ]
    )
    return result(
        country="ID", currency=CURRENCY, year=R["meta"]["label"], gross_month=gross, basic=inp.basic, allowances=allow,
        deductions=[*ee_lines, ("pph21", "PPh 21", pph_month)] if local else [], employer=er_lines, bonus=inp.bonus,
        bonus_lines=[("pph21", "PPh 21", pph_bonus)] if inp.bonus and local else [], annual=full, reliefs=reliefs,
        withheld_month=pph_month, withheld_bonus=pph_bonus, other_income=inp.other_income,
        withholding="monthly" if local else "none", notes=notes,
    )  # fmt: skip
