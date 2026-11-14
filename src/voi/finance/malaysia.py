"""Malaysia: EPF, SOCSO, EIS, LINDUNG 24 Jam, PCB and resident income tax.

Rules are dated rule sets (see rules.py). How each piece is computed:

* EPF (KWSP) follows the Third Schedule: wages rounded up to the top of the
  band (RM20 bands to RM5,000, RM100 bands to RM20,000), contribution rounded
  up to the next ringgit. Foreign workers: 2% + 2% from October 2025 wages.
* SOCSO (PERKESO) and EIS: rate × middle of the RM100 wage band, capped at the
  insured wage ceiling, rounded up to 5 sen. Foreign workers: employment
  injury only (employer), no EIS.
* LINDUNG 24 Jam: employee-paid non-employment-injury cover from 1 June 2026,
  same ceiling; people can opt out, so it is a switch.
* Income tax: resident scale, reliefs with their caps and shared limits,
  RM400 rebate at or below RM35,000, zakat; non-residents pay a flat 30%.
* PCB: the year's tax on regular pay spread over 12 months, using the reliefs
  an employer knows about. Reliefs you declare on form TP1 are included when
  `tp1` is on. The official MTD formula gives the same figure for a steady
  salary.
"""

from __future__ import annotations

import math
from typing import Any

from .common import Allowance, PayInput  # noqa: F401  (re-exported for callers)
from .rules import bands, merge

YEAR = "YA2026"
CURRENCY = "MYR"

_RELIEFS_2026: dict[str, dict[str, Any]] = {
    # ── personal ──
    "self": {"label": "Yourself and dependent relatives", "cap": 9_000, "kind": "auto", "group": "Personal", "info": "Every resident individual gets this automatically."},
    "epf": {"label": "EPF (mandatory + voluntary)", "cap": 4_000, "kind": "auto", "group": "Personal", "info": "Your own EPF contributions, worked out from your pay."},
    "socso_eis": {"label": "SOCSO + EIS contributions", "cap": 350, "kind": "auto", "group": "Personal", "info": "Your share of SOCSO and EIS, worked out from your pay."},
    "disabled_self": {"label": "You are registered disabled (OKU)", "cap": 7_000, "kind": "flag", "group": "Personal", "info": "Additional relief for an individual registered with the Department of Social Welfare (JKM)."},
    "disabled_equipment": {"label": "Support equipment for a disabled family member", "cap": 6_000, "kind": "amount", "group": "Personal", "info": "Basic supporting equipment for yourself, spouse, child or parents with disabilities (not for business use)."},
    # ── family ──
    "spouse": {"label": "Spouse with no income (or joint assessment)", "cap": 4_000, "kind": "flag", "group": "Family", "within": "spouse_alimony", "info": "Your spouse has no income, or elects joint assessment."},
    "alimony": {"label": "Alimony to a former wife", "cap": 4_000, "kind": "amount", "group": "Family", "within": "spouse_alimony", "info": "Formal alimony payments. Shares one RM4,000 limit with spouse relief."},
    "disabled_spouse": {"label": "Spouse is registered disabled", "cap": 6_000, "kind": "flag", "group": "Family", "info": "Additional relief for a disabled spouse."},
    "child_u18": {"label": "Children under 18", "cap": 2_000, "kind": "count", "group": "Family", "info": "Per unmarried child under 18."},
    "child_preu": {"label": "Children 18+ in A-level, matriculation or pre-degree", "cap": 2_000, "kind": "count", "group": "Family", "info": "Per unmarried child 18 or older in full-time pre-university education."},
    "child_tertiary": {"label": "Children 18+ in diploma or degree", "cap": 8_000, "kind": "count", "group": "Family", "info": "In Malaysia: diploma and above. Overseas: degree and above. Also children serving articles or indentures."},
    "child_disabled": {"label": "Disabled children", "cap": 8_000, "kind": "count", "group": "Family", "info": "Per unmarried disabled child of any age."},
    "child_disabled_tertiary": {"label": "Disabled children in diploma or degree", "cap": 16_000, "kind": "count", "group": "Family", "info": "Per disabled child 18+ in higher education (RM8,000 + RM8,000)."},
    "childcare": {"label": "Registered childcare, kindergarten or after-school centre", "cap": 3_000, "kind": "amount", "group": "Family", "info": "Fees for children aged 12 and below at registered centres. Only one parent can claim for the same child."},
    "breastfeeding": {"label": "Breastfeeding equipment", "cap": 1_000, "kind": "amount", "group": "Family", "info": "For your own child aged 2 and below. Claimable once every 2 years of assessment."},
    "sspn": {"label": "SSPN net savings", "cap": 8_000, "kind": "amount", "group": "Family", "info": "Deposits minus withdrawals in the National Education Savings Scheme during the year."},
    "parents": {"label": "Parents' and grandparents' medical, dental and care", "cap": 8_000, "kind": "amount", "group": "Family", "within": "parents_all", "info": "Medical treatment, dental, special needs and carer expenses for parents or grandparents (receipts / certified by a doctor)."},
    "parents_checkup": {"label": "Parents' check-ups and vaccination", "cap": 1_000, "kind": "amount", "group": "Family", "within": "parents_all", "info": "Full medical examination including vaccination, within the RM8,000 parents limit."},
    # ── medical (one RM10,000 limit) ──
    "medical_serious": {"label": "Serious illness treatment", "cap": 10_000, "kind": "amount", "group": "Medical", "within": "medical", "info": "Treatment of serious diseases for yourself, spouse or child."},
    "medical_fertility": {"label": "Fertility treatment", "cap": 10_000, "kind": "amount", "group": "Medical", "within": "medical", "info": "For yourself or your spouse."},
    "medical_vaccine": {"label": "Vaccination", "cap": 1_000, "kind": "amount", "group": "Medical", "within": "medical", "info": "Vaccines registered with the Ministry of Health, for yourself, spouse or child."},
    "medical_dental": {"label": "Dental examination and treatment", "cap": 1_000, "kind": "amount", "group": "Medical", "within": "medical", "info": "Not cosmetic. For yourself, spouse or child, at registered dental practitioners."},
    "medical_checkup": {"label": "Check-ups, mental health, disease detection tests and self-test kits", "cap": 1_000, "kind": "amount", "group": "Medical", "within": "medical", "info": "Full medical check-up, mental health consultation, COVID/disease self-test devices."},
    "medical_learning": {"label": "Child's learning disability assessment and therapy", "cap": 10_000, "kind": "amount", "group": "Medical", "within": "medical", "info": "Children aged 18 and below: autism, ADHD, global developmental delay, Down syndrome and similar."},
    # ── insurance & savings ──
    "life_insurance": {"label": "Life insurance / family takaful / voluntary EPF", "cap": 3_000, "kind": "amount", "group": "Insurance & savings", "info": "Premiums for yourself, your spouse and (from YA2026) your children."},
    "edu_medical_insurance": {"label": "Education and medical insurance", "cap": 4_000, "kind": "amount", "group": "Insurance & savings", "info": "Premiums for yourself, spouse or child."},
    "prs": {"label": "Private Retirement Scheme and deferred annuity", "cap": 3_000, "kind": "amount", "group": "Insurance & savings", "info": "Contributions to approved PRS funds (until YA2030)."},
    # ── education & lifestyle ──
    "education_self": {"label": "Your own course fees", "cap": 7_000, "kind": "amount", "group": "Education & lifestyle", "within": "education", "info": "Law, accounting, Islamic finance, technical, vocational, industrial, scientific or technology courses (diploma and above), or Master's / doctorate in any field."},
    "upskilling": {"label": "Upskilling and self-enhancement courses", "cap": 2_000, "kind": "amount", "group": "Education & lifestyle", "within": "education", "info": "Courses recognised by the Department of Skills Development, within the RM7,000 education limit."},
    "lifestyle": {"label": "Lifestyle: books, phone, computer, internet", "cap": 2_500, "kind": "amount", "group": "Education & lifestyle", "info": "Reading materials, personal computer, smartphone or tablet, internet subscription in your name, and skill courses."},
    "sports": {"label": "Sports equipment, gym, facility and competition fees", "cap": 1_000, "kind": "amount", "group": "Education & lifestyle", "info": "Sports equipment, rental or entry fees for sports facilities, gym membership, registration for sports competitions, training fees."},
    "green_home": {"label": "EV charging, composting machine, food-waste grinder, home CCTV", "cap": 2_500, "kind": "amount", "group": "Education & lifestyle", "info": "Installation, rental or purchase of EV charging equipment; household food-waste composting machine (once every 3 years); grinder and CCTV claimable once across YA2026–YA2027."},
    "tourism": {"label": "Domestic tourism: attraction, arts and culture entrance fees", "cap": 1_000, "kind": "amount", "group": "Education & lifestyle", "info": "Entrance fees to tourist attractions and arts or cultural programmes in Malaysia. YA2026."},
    # ── home ──
    "housing_500": {"label": "First home loan interest (home up to RM500,000)", "cap": 7_000, "kind": "amount", "group": "Home", "within": "housing", "info": "Sale and purchase agreement signed 1 Jan 2025 – 31 Dec 2027; claim for 3 consecutive years."},
    "housing_750": {"label": "First home loan interest (RM500,001 – RM750,000)", "cap": 5_000, "kind": "amount", "group": "Home", "within": "housing", "info": "Same conditions; for homes priced above RM500,000 up to RM750,000."},
}  # fmt: skip

_GROUPS = {
    "medical": {"label": "Medical (yourself, spouse, child)", "cap": 10_000},
    "parents_all": {"label": "Parents and grandparents", "cap": 8_000},
    "education": {"label": "Education fees", "cap": 7_000},
    "spouse_alimony": {"label": "Spouse / alimony", "cap": 4_000},
    "housing": {"label": "First home loan interest", "cap": 7_000},
}

RULES: dict[str, dict[str, Any]] = {
    "YA2026": {
        "meta": {
            "status": "law", "label": "YA2026 (income earned in 2026)", "updated": "2026-11-12",
            "sources": ["LHDN TP1 form (1/2026)", "LHDN tax rates", "KWSP Third Schedule", "PERKESO contribution tables (ceiling RM6,000 from Oct 2024)",
                        "PERKESO LINDUNG 24 Jam (from 1 Jun 2026)", "Budget 2026 tax measures"],
        },
        "tax_bands": [[5_000, 0], [20_000, 0.01], [35_000, 0.03], [50_000, 0.06], [70_000, 0.11], [100_000, 0.19],
                      [400_000, 0.25], [600_000, 0.26], [2_000_000, 0.28], [None, 0.30]],
        "rebate": {"limit": 35_000, "amount": 400},
        "non_resident_rate": 0.30,
        "epf": {"employee": 0.11, "employer_low": 0.13, "employer_high": 0.12, "switch": 5_000, "employee_60": 0.0, "employer_60": 0.04,
                "foreign_employee": 0.02, "foreign_employer": 0.02},
        "socso": {"ceiling": 6_000, "employee": 0.005, "employer": 0.0175, "employer_60": 0.0125, "foreign_employer": 0.0125},
        "eis": {"ceiling": 6_000, "employee": 0.002, "employer": 0.002, "max_age": 60},
        "lindung": {"rate": 0.0075, "ceiling": 6_000},
        "pcb_minimum": 10,
        "reliefs": _RELIEFS_2026,
        "relief_groups": _GROUPS,
    },
}  # fmt: skip

# Budget 2027 (tabled 9 Oct 2026): proposals until the Finance Act is passed.
_r27 = {k: dict(v) for k, v in _RELIEFS_2026.items()}
_r27["self"] = {
    **_r27["self"],
    "cap": 12_000,
    "info": "Raised from RM9,000 to RM12,000 under Budget 2027 (proposal).",
}
_r27["parents"] = {
    **_r27["parents"],
    "label": "Care for parents and grandparents",
    "info": "Expanded to all care-related expenses, not only healthcare (Budget 2027 proposal).",
}
_r27["medical_serious"] = {
    **_r27["medical_serious"],
    "info": "Now also covers postnatal care services (Budget 2027 proposal).",
}
_r27["education_self"] = {
    **_r27["education_self"],
    "label": "Education and skills fees (any field, children's tuition)",
    "info": "Expanded to all fields of study and children's tuition fees (Budget 2027 proposal).",
}
_r27["lifestyle"] = {
    **_r27["lifestyle"],
    "info": "Adds AI subscriptions, pet vaccination and adoption (Budget 2027 proposal).",
}
_r27["sports"] = {**_r27["sports"], "info": "Adds sports shoes (Budget 2027 proposal)."}
_r27["tourism"] = {**_r27["tourism"], "info": "Reported as extended to YA2027; confirm in the Finance Act."}
_r27["lindung"] = {
    "label": "Voluntary LINDUNG 24 Jam / LINDUNG KENDIRI",
    "cap": 150,
    "kind": "amount",
    "group": "Insurance & savings",
    "info": "Additional relief for voluntary contributions (Budget 2027 proposal).",
}
RULES["YA2027"] = {
    **RULES["YA2026"],
    "meta": {"status": "proposal", "label": "YA2027 (Budget 2027 proposal)", "updated": "2026-11-12",
             "sources": ["Budget 2027 speech, 9 Oct 2026", "EY Tax Snapshots: Malaysia Budget 2027"]},
    "tax_bands": [[5_000, 0], [20_000, 0.01], [35_000, 0.03], [50_000, 0.06], [70_000, 0.11], [100_000, 0.18],
                  [150_000, 0.24], [400_000, 0.25], [600_000, 0.26], [1_000_000, 0.28], [None, 0.30]],
    "reliefs": _r27,
}  # fmt: skip
DEFAULT_YEAR = "YA2026"


def rules_for(year: str | None = None, overrides: dict | None = None) -> dict[str, Any]:
    return merge(RULES.get(year or DEFAULT_YEAR, RULES[DEFAULT_YEAR]), overrides)


# ── helpers (default to the current year's rules) ──────────────────────────
def _up(x: float, step: float) -> float:
    return math.ceil(round(x / step, 6)) * step


def _r2(x: float) -> float:
    return round(x + 1e-9, 2)


def epf(wage: float, rate: float) -> int:
    """EPF on a month's EPF-able wage, Third Schedule style (whole ringgit)."""
    if wage <= 0 or rate <= 0:
        return 0
    if wage <= 5_000:
        base = _up(wage, 20)
    elif wage <= 20_000:
        base = _up(wage, 100)
    else:
        base = wage
    return math.ceil(round(base * rate, 6))


def employer_epf_rate(wage: float, age: int, R: dict | None = None, citizen: bool = True) -> float:
    e = (R or rules_for())["epf"]
    if not citizen:
        return e["foreign_employer"]
    if age >= 60:
        return e["employer_60"]
    return e["employer_low"] if wage <= e["switch"] else e["employer_high"]


def _band_mid(wage: float, ceiling: float) -> float:
    return max(0.0, _up(min(wage, ceiling), 100) - 50)


def socso(wage: float, age: int, R: dict | None = None, citizen: bool = True) -> tuple[float, float]:
    """(employee, employer) SOCSO for a month."""
    s = (R or rules_for())["socso"]
    if wage <= 0:
        return 0.0, 0.0
    mid = _band_mid(wage, s["ceiling"])
    if not citizen:  # employment injury scheme only
        return 0.0, _r2(_up(mid * s["foreign_employer"], 0.05))
    if age >= 60:  # second category: employment injury only
        return 0.0, _r2(_up(mid * s["employer_60"], 0.05))
    return _r2(_up(mid * s["employee"], 0.05)), _r2(_up(mid * s["employer"], 0.05))


def eis(wage: float, age: int, R: dict | None = None, citizen: bool = True) -> tuple[float, float]:
    e = (R or rules_for())["eis"]
    if wage <= 0 or age >= e["max_age"] or not citizen:
        return 0.0, 0.0
    mid = _band_mid(wage, e["ceiling"])
    return _r2(_up(mid * e["employee"], 0.05)), _r2(_up(mid * e["employer"], 0.05))


def lindung(wage: float, R: dict | None = None) -> float:
    lg = (R or rules_for())["lindung"]
    if wage <= 0:
        return 0.0
    return _r2(_up(_band_mid(wage, lg["ceiling"]) * lg["rate"], 0.05))


def tax_on(chargeable: float, R: dict | None = None) -> tuple[float, list[dict[str, Any]], float]:
    """Resident tax before rebates: (tax, per-band breakdown, marginal rate)."""
    tax, lower, rows, marginal = 0.0, 0.0, [], 0.0
    for upper, rate in bands((R or rules_for())["tax_bands"]):
        if chargeable <= lower:
            break
        part = min(chargeable, upper) - lower
        tax += part * rate
        rows.append(
            {
                "from": lower,
                "to": None if upper == math.inf else upper,
                "rate": rate,
                "amount": part,
                "tax": _r2(part * rate),
            }
        )
        marginal = rate
        lower = upper
    return _r2(tax), rows, marginal


def relief_rows(R: dict, given: dict[str, float], auto: dict[str, float]) -> list[dict[str, Any]]:
    """Caps per relief, then shared group limits (e.g. one RM10,000 medical limit)."""
    out = []
    for key, r in R["reliefs"].items():
        cap, kind = float(r["cap"]), r["kind"]
        if kind == "auto":
            claimed = auto.get(key, 0.0)
        elif kind == "flag":
            claimed = cap if given.get(key) else 0
        elif kind == "count":
            claimed = cap * max(0, int(given.get(key) or 0))
        else:
            claimed = max(0.0, float(given.get(key) or 0))
        allowed = claimed if kind == "count" else min(claimed, cap)
        out.append({"key": key, "label": r["label"], "group": r["group"], "kind": kind, "cap": cap, "info": r.get("info", ""),
                    "within": r.get("within"), "claimed": _r2(claimed), "allowed": _r2(allowed)})  # fmt: skip
    for g, spec in R.get("relief_groups", {}).items():
        members = [x for x in out if x["within"] == g]
        room = float(spec["cap"])
        for x in members:  # first come, first served within the shared limit
            x["allowed"] = _r2(min(x["allowed"], room))
            room -= x["allowed"]
    return out


# Reliefs an employer knows about without form TP1: what PCB is based on by default.
PCB_RELIEFS = ("self", "epf", "socso_eis", "spouse", "child_u18", "child_preu", "child_tertiary", "child_disabled",
               "child_disabled_tertiary", "disabled_self", "disabled_spouse")  # fmt: skip


def _annual_tax(chargeable: float, resident: bool, zakat: float, R: dict) -> dict[str, Any]:
    if not resident:
        gross_tax = _r2(chargeable * R["non_resident_rate"])
        rows = [
            {"from": 0, "to": None, "rate": R["non_resident_rate"], "amount": chargeable, "tax": gross_tax}
        ]
        marginal, rebate = R["non_resident_rate"], 0.0
    else:
        gross_tax, rows, marginal = tax_on(chargeable, R)
        rebate = R["rebate"]["amount"] if chargeable <= R["rebate"]["limit"] else 0.0
    after_rebate = max(0.0, gross_tax - rebate)
    zakat_used = min(zakat, after_rebate)
    return {
        "tax_before_rebate": gross_tax, "rebate": _r2(min(rebate, gross_tax)), "zakat": _r2(zakat_used),
        "tax_payable": _r2(after_rebate - zakat_used), "bands": rows, "marginal_rate": marginal,
    }  # fmt: skip


def calculate(inp: PayInput) -> dict[str, Any]:
    R = rules_for(inp.year, inp.overrides)
    e = R["epf"]
    allow_total = sum(a.amount for a in inp.allowances)
    gross_month = inp.basic + allow_total
    epf_wage = inp.basic + sum(a.amount for a in inp.allowances if a.epf)
    taxable_month = inp.basic + sum(a.amount for a in inp.allowances if a.taxable)
    citizen = inp.citizen
    if not citizen:
        ee_rate = e["foreign_employee"]
    elif inp.age >= 60:
        ee_rate = e["employee_60"]
    else:
        ee_rate = e["employee"] if inp.epf_rate is None else max(0.0, inp.epf_rate)

    local = inp.local_employer
    use_lindung = inp.lindung and local
    if local:
        epf_ee = epf(epf_wage, ee_rate)
        er_rate = employer_epf_rate(epf_wage, inp.age, R, citizen)
        epf_er = epf(epf_wage, er_rate)
        socso_ee, socso_er = socso(gross_month, inp.age, R, citizen)
        eis_ee, eis_er = eis(gross_month, inp.age, R, citizen)
        lindung_ee = lindung(gross_month, R) if use_lindung else 0.0
        bonus_epf_ee = epf(epf_wage + inp.bonus, ee_rate) - epf_ee if inp.bonus else 0
        bonus_er_rate = employer_epf_rate(epf_wage + inp.bonus, inp.age, R, citizen)
        bonus_epf_er = epf(epf_wage + inp.bonus, bonus_er_rate) - epf_er if inp.bonus else 0
    else:
        # A company abroad doesn't run Malaysian payroll: no EPF, SOCSO, EIS or PCB.
        ee_rate = er_rate = 0.0
        epf_ee = epf_er = socso_ee = socso_er = eis_ee = eis_er = lindung_ee = 0.0
        bonus_epf_ee = bonus_epf_er = 0.0

    epf_year = epf_ee * 12 + bonus_epf_ee
    socso_eis_year = (socso_ee + eis_ee) * 12
    gross_year = gross_month * 12 + inp.bonus + inp.other_income
    taxable_year = taxable_month * 12 + inp.bonus + inp.other_income

    reliefs = relief_rows(
        R, inp.reliefs, {"self": R["reliefs"]["self"]["cap"], "epf": epf_year, "socso_eis": socso_eis_year}
    )
    total_relief = sum(r["allowed"] for r in reliefs) if inp.resident else 0.0
    chargeable = max(0.0, taxable_year - total_relief)
    annual = _annual_tax(chargeable, inp.resident, inp.zakat, R)

    # PCB: regular pay, with the reliefs the employer knows about (all of them if you filed TP1).
    known = (lambda r: True) if inp.tp1 else (lambda r: r["key"] in PCB_RELIEFS)
    epf_cap = R["reliefs"]["epf"]["cap"]
    pcb_relief = (
        sum(r["allowed"] for r in reliefs if known(r) and r["key"] != "epf") + min(epf_cap, epf_ee * 12)
        if inp.resident
        else 0.0
    )
    regular_chargeable = max(0.0, taxable_month * 12 - pcb_relief)
    regular_tax = _annual_tax(regular_chargeable, inp.resident, inp.zakat if inp.tp1 else 0, R)["tax_payable"]
    pcb_month = _up(regular_tax / 12, 0.05)
    if pcb_month < R["pcb_minimum"]:
        pcb_month = 0.0
    with_bonus = _annual_tax(
        max(
            0.0,
            taxable_month * 12
            + inp.bonus
            - pcb_relief
            - (min(epf_cap, epf_year) - min(epf_cap, epf_ee * 12)),
        ),
        inp.resident,
        0,
        R,
    )["tax_payable"]
    pcb_bonus = _up(max(0.0, with_bonus - regular_tax), 0.05) if inp.bonus else 0.0
    if not local:
        pcb_month = pcb_bonus = 0.0
    pcb_year = pcb_month * 12 + pcb_bonus

    net_month = gross_month - epf_ee - socso_ee - eis_ee - lindung_ee - pcb_month
    net_bonus = inp.bonus - bonus_epf_ee - pcb_bonus
    balance = _r2(annual["tax_payable"] - pcb_year)
    tax_reserve = 0.0 if local else _r2(annual["tax_payable"] / 12)
    cost_month = gross_month + epf_er + socso_er + eis_er

    lines = (
        [
            {"key": "epf", "label": f"EPF ({round(ee_rate * 100)}%)", "amount": epf_ee},
            {"key": "socso", "label": "SOCSO", "amount": socso_ee},
            {"key": "eis", "label": "EIS", "amount": eis_ee},
        ]
        if local
        else []
    )
    if use_lindung:
        lines.append(
            {
                "key": "lindung",
                "label": f"LINDUNG 24 Jam ({R['lindung']['rate'] * 100:g}%)",
                "amount": lindung_ee,
            }
        )
    if local:
        lines.append({"key": "pcb", "label": "Monthly tax (PCB)", "amount": _r2(pcb_month)})
    notes = (
        [
            "PCB follows the official formula for a steady salary; it can differ a little in months when pay changes."
        ]
        if local
        else [
            "Paid by a company outside Malaysia: no EPF, SOCSO, EIS or PCB is taken. You still owe Malaysian tax on work done here. "
            "Register with LHDN, pay by instalments (CP500) or set the monthly amount aside, and file by 30 April (form BE).",
            "EPF is optional for you: contribute voluntarily (i-Saraan or self-contribution) and it still counts for the EPF tax relief.",
        ]
    )
    if not inp.resident:
        notes.insert(
            0,
            "You're set as a NON-RESIDENT: a flat 30% with no reliefs. Anyone in Malaysia 182 days or more in the year is a resident.",
        )
    if not citizen:
        notes.append(
            "Foreign worker: EPF 2% + 2% (from October 2025 wages), SOCSO employment injury paid by the employer, no EIS."
        )
    if R["meta"]["status"] == "proposal":
        notes.append(f"{R['meta']['label']}: these are proposals until the Finance Act is passed.")
    if local and not inp.tp1:
        notes.append(
            "Declare your other reliefs to your employer on form TP1 to have less PCB taken each month instead of waiting for a refund."
        )

    return {
        "year": R["meta"]["label"],
        "status": R["meta"]["status"],
        "monthly": {
            "basic": _r2(inp.basic), "allowances": _r2(allow_total), "gross": _r2(gross_month),
            "epf": epf_ee, "socso": socso_ee, "eis": eis_ee, "lindung": lindung_ee, "pcb": _r2(pcb_month),
            "deductions": _r2(epf_ee + socso_ee + eis_ee + lindung_ee + pcb_month), "net": _r2(net_month),
            "lines": lines, "tax_reserve": tax_reserve,
        },
        "employer": {
            "epf": epf_er, "epf_rate": er_rate, "socso": socso_er, "eis": eis_er,
            "lines": [{"label": f"EPF ({er_rate * 100:g}%)", "amount": epf_er}, {"label": "SOCSO", "amount": socso_er}, {"label": "EIS", "amount": eis_er}] if local else [],
            "total_cost": _r2(cost_month), "total_cost_year": _r2(cost_month * 12 + inp.bonus + bonus_epf_er),
        },
        "bonus": {
            "gross": _r2(inp.bonus), "epf": bonus_epf_ee, "pcb": _r2(pcb_bonus), "net": _r2(net_bonus),
            "lines": [{"key": "epf", "label": "EPF", "amount": bonus_epf_ee}, {"key": "pcb", "label": "Tax (PCB)", "amount": _r2(pcb_bonus)}],
        },
        "annual": {
            "gross": _r2(gross_year), "taxable": _r2(taxable_year), "reliefs": _r2(total_relief),
            "chargeable": _r2(chargeable), **annual,
            "effective_rate": round(annual["tax_payable"] / gross_year, 4) if gross_year else 0.0,
            "epf_employee": epf_year, "epf_employer": epf_er * 12 + bonus_epf_er,
            "pcb_withheld": _r2(pcb_year), "withheld": _r2(pcb_year), "filing_balance": balance,
            "take_home": _r2(net_month * 12 + net_bonus + inp.other_income - (0 if local else annual["tax_payable"])),
        },
        "reliefs": reliefs,
        "relief_groups": R.get("relief_groups", {}),
        "epf_rate": ee_rate,
        "country": "MY", "currency": CURRENCY, "withholding": "monthly" if local else "none", "local_employer": local, "notes": notes,
    }  # fmt: skip


# Back-compat for older imports/tests.
RELIEFS = {k: (v["label"], v["cap"], v["kind"], v["group"]) for k, v in _RELIEFS_2026.items()}
TAX_BANDS = bands(RULES[DEFAULT_YEAR]["tax_bands"])
EPF_EMPLOYEE_RATE = 0.11
SOCSO_CEILING = 6_000
