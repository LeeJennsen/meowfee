"""Malaysian payroll/tax maths, recurring bills and the finance API."""

from datetime import date, timedelta

import pytest

from voi.finance import malaysia as my

from .conftest import H, user


# ── pure maths, checked against the published tables ──────────────────────
@pytest.mark.parametrize(
    ("chargeable", "tax"),
    [(5_000, 0), (20_000, 150), (35_000, 600), (50_000, 1_500), (70_000, 3_700), (100_000, 9_400),
     (400_000, 84_400), (600_000, 136_400), (2_000_000, 528_400), (2_100_000, 558_400)],
)  # fmt: skip
def test_tax_scale(chargeable, tax):
    assert my.tax_on(chargeable)[0] == tax


def test_epf_third_schedule_rounding():
    assert my.epf(3_000, 0.11) == 330  # top of the RM20 band
    assert my.epf(3_010, 0.11) == 333  # 3,020 × 11% = 332.2 → 333
    assert my.epf(6_050, 0.11) == 671  # RM100 bands above 5k: 6,100 × 11%
    assert my.employer_epf_rate(5_000, 30) == 0.13 and my.employer_epf_rate(5_001, 30) == 0.12
    assert my.employer_epf_rate(3_000, 61) == 0.04


def test_socso_eis_tables_and_ceiling():
    assert my.socso(3_000, 30) == (14.75, 51.65)
    assert my.socso(5_000, 30) == (24.75, 86.65)
    assert my.socso(9_000, 30) == my.socso(6_000, 30) == (29.75, 104.15)  # capped at RM6,000
    assert my.eis(6_000, 30) == (11.9, 11.9)
    assert my.eis(6_000, 60) == (0, 0) and my.socso(4_000, 60)[0] == 0


def test_rm5000_salary_breakdown():
    r = my.calculate(my.PayInput(basic=5_000, lindung=False))
    m = r["monthly"]
    assert (m["epf"], m["socso"], m["eis"], m["pcb"]) == (550, 24.75, 9.9, 108.25)
    assert m["net"] == 4307.1
    assert r["annual"]["chargeable"] == 60_000 - 9_000 - 4_000 - 350
    assert r["annual"]["filing_balance"] == 0  # steady salary: PCB covers the tax
    assert r["employer"]["epf"] == 650 and r["employer"]["total_cost"] == 5746.55


def test_reliefs_are_capped_and_lower_tax():
    base = my.calculate(my.PayInput(basic=8_000))
    more = my.calculate(my.PayInput(basic=8_000, reliefs={"lifestyle": 9_999, "prs": 3_000, "child_u18": 2}))
    reliefs = {x["key"]: x["allowed"] for x in more["reliefs"]}
    assert reliefs["lifestyle"] == 2_500 and reliefs["child_u18"] == 4_000
    assert more["annual"]["tax_payable"] < base["annual"]["tax_payable"]
    # Reliefs the employer doesn't know about come back as a refund at filing time.
    assert more["annual"]["filing_balance"] < 0 and more["monthly"]["pcb"] < base["monthly"]["pcb"]


def test_rebate_zakat_and_non_resident():
    low = my.calculate(my.PayInput(basic=3_000))
    assert low["annual"]["chargeable"] <= 35_000 and low["annual"]["rebate"] > 0
    assert low["annual"]["tax_payable"] == 0
    z = my.calculate(my.PayInput(basic=10_000, zakat=500))
    assert z["annual"]["zakat"] == 500
    nr = my.calculate(my.PayInput(basic=10_000, resident=False))
    assert nr["annual"]["tax_payable"] == 36_000 and nr["annual"]["reliefs"] == 0


def test_bonus_and_non_epf_allowance():
    r = my.calculate(
        my.PayInput(
            basic=6_000, bonus=12_000, allowances=[my.Allowance("Travel", 500, taxable=False, epf=False)]
        )
    )
    assert r["monthly"]["gross"] == 6_500 and r["monthly"]["epf"] == my.epf(6_000, 0.11)
    assert r["bonus"]["epf"] > 0 and r["bonus"]["pcb"] > 0
    assert r["annual"]["taxable"] == 6_000 * 12 + 12_000


# ── API ────────────────────────────────────────────────────────────────────
def test_payroll_endpoint(pair):
    a, _ = pair
    body = {"basic": 5000, "reliefs": {"bogus": 1}, "lindung": False}
    r = a.post("/api/finance/payroll/my", json=body, headers=H)
    assert r.status_code == 200 and r.json()["monthly"]["net"] == 4307.1
    rules = a.get("/api/finance/rules/my").json()
    assert rules["default_year"] == "YA2026" and "prs" in rules["years"]["YA2026"]["reliefs"]
    assert rules["years"]["YA2027"]["meta"]["status"] == "proposal"
    assert a.post("/api/finance/payroll/my", json={"basic": -1}, headers=H).status_code == 422


def test_salary_is_private_and_author_only(pair):
    a, b = pair
    s = a.post("/api/items/salary", json={"basic": 7000, "private": True}, headers=H).json()
    assert b.get("/api/items/salary").json() == []
    a.patch(f"/api/items/salary/{s['id']}", json={"private": False}, headers=H)
    assert len(b.get("/api/items/salary").json()) == 1
    assert b.delete(f"/api/items/salary/{s['id']}", headers=H).status_code == 403


def test_transfer_validation_and_custom_fields(pair):
    a, _ = pair
    acc = a.post(
        "/api/items/account", json={"name": "Maybank", "type": "bank", "opening": 1000}, headers=H
    ).json()
    bad = a.post(
        "/api/items/expense",
        json={"type": "transfer", "amount": 5, "account": acc["id"], "to_account": acc["id"]},
        headers=H,
    )
    assert bad.status_code == 400
    ok = a.post(
        "/api/items/expense",
        json={
            "amount": 20,
            "title": "Lunch",
            "account": acc["id"],
            "tags": ["work"],
            "fields": {"Receipt no": "=A1"},
        },
        headers=H,
    )
    assert ok.status_code == 200, ok.text
    csv = a.get("/api/export/expense.csv").text
    assert "Receipt no" in csv.splitlines()[0] and "'=A1" in csv and "work" in csv


def test_recurring_posts_once_and_catches_up(pair):
    a, b = pair
    start = (date.today() - timedelta(days=40)).isoformat()
    rec = a.post(
        "/api/items/recurring",
        json={"title": "Netflix", "amount": 55, "cat": "Bills", "every": "monthly", "next": start},
        headers=H,
    ).json()
    first = a.post("/api/finance/recurring/run", headers=H).json()["posted"]
    assert len(first) == 2 and all(x["recurring"] == rec["id"] for x in first)
    assert b.post("/api/finance/recurring/run", headers=H).json()["posted"] == []  # already posted
    nxt = next(x for x in a.get("/api/items/recurring").json() if x["id"] == rec["id"])["next"]
    assert nxt > date.today().isoformat()


def test_recurring_until_stops_it():
    a = user("rec")
    b = user("rec")
    code = a.post("/api/couple", headers=H).json()["couple"]["invite_code"]
    b.post("/api/couple/join", json={"code": code}, headers=H)
    start = date.today() - timedelta(days=21)
    a.post(
        "/api/items/recurring",
        json={
            "title": "Gym",
            "amount": 10,
            "every": "weekly",
            "next": start.isoformat(),
            "until": (start + timedelta(days=7)).isoformat(),
        },
        headers=H,
    )
    assert len(a.post("/api/finance/recurring/run", headers=H).json()["posted"]) == 2
    assert a.get("/api/items/recurring").json()[0]["active"] is False


# ── Singapore, Indonesia, custom ───────────────────────────────────────────
from voi.finance import indonesia as idn  # noqa: E402
from voi.finance import singapore as sg  # noqa: E402
from voi.finance.payroll import calculate  # noqa: E402


@pytest.mark.parametrize(
    ("chargeable", "tax"),
    [(20_000, 0), (30_000, 200), (40_000, 550), (80_000, 3_350), (120_000, 7_950), (160_000, 13_950),
     (200_000, 21_150), (320_000, 44_550), (500_000, 84_150), (1_000_000, 199_150)],
)  # fmt: skip
def test_singapore_tax_scale(chargeable, tax):
    assert round(sg.progressive(chargeable, sg.TAX_BANDS)[0], 2) == tax


def test_singapore_cpf_ceilings_and_age_bands():
    assert sg.cpf(6_000, 30) == (1_200, 1_020)
    r = calculate("SG", my.PayInput(basic=10_000, bonus=30_000))
    assert r["monthly"]["lines"][0]["amount"] == 1_600  # capped at the $8,000 OW ceiling
    assert r["bonus"]["lines"][0]["amount"] == 1_200  # AW ceiling: 102,000 - 96,000 = 6,000
    assert sg.cpf_rates(58) == (0.16, 0.18) and sg.cpf_rates(63) == (0.125, 0.125)
    foreigner = calculate("SG", my.PayInput(basic=6_000, citizen=False))
    assert foreigner["monthly"]["lines"] == [] and foreigner["monthly"]["net"] == 6_000


def test_singapore_tax_is_set_aside_not_withheld():
    r = calculate("SG", my.PayInput(basic=6_000))
    assert r["withholding"] == "none" and r["annual"]["chargeable"] == 72_000 - 1_000 - 14_400
    assert r["annual"]["tax_payable"] == 1_712 and r["monthly"]["tax_reserve"] == round(1_712 / 12, 2)
    rebated = calculate("SG", my.PayInput(basic=6_000, rebate_rate=0.6, rebate_cap=200))
    assert rebated["annual"]["tax_payable"] == 1_512
    nr = calculate("SG", my.PayInput(basic=3_000, resident=False, citizen=False))
    assert nr["annual"]["tax_payable"] == 36_000 * 0.15  # 15% beats the resident scale here


def test_indonesia_bpjs_and_pph21():
    r = calculate("ID", my.PayInput(basic=10_000_000, married=True, dependents=1))
    lines = {x["key"]: x["amount"] for x in r["monthly"]["lines"]}
    assert (lines["jht"], lines["jp"], lines["kes"]) == (200_000, 100_000, 100_000)
    assert r["annual"]["chargeable"] == 52_848_000 and r["annual"]["tax_payable"] == 2_642_400
    assert idn.ptkp(False, 0) == 54_000_000 and idn.ptkp(True, 5) == 72_000_000
    big = calculate("ID", my.PayInput(basic=30_000_000))
    assert {x["key"]: x["amount"] for x in big["monthly"]["lines"]}["kes"] == 120_000  # Rp12m cap
    nr = calculate("ID", my.PayInput(basic=10_000_000, resident=False))["annual"]
    assert nr["tax_payable"] == round(nr["taxable"] * 0.20, 2)  # PPh 26: flat 20%


def test_custom_country_rules():
    sso = {"name": "SSO", "employee": 0.05, "employer": 0.05, "cap": 15_000, "deductible": True}
    brackets = [(150_000, 0), (300_000, 0.05), (500_000, 0.1), (None, 0.15)]
    rules = {
        "currency": "thb",
        "allowance": 160_000,
        "deductions": [sso],
        "brackets": [{"upto": u, "rate": r} for u, r in brackets],
    }
    r = calculate("XX", my.PayInput(basic=50_000, custom=rules))
    assert r["currency"] == "THB" and r["monthly"]["lines"][0]["amount"] == 750
    assert r["annual"]["tax_payable"] == 20_600


def test_countries_and_payroll_api(pair):
    a, _ = pair
    codes = [c["code"] for c in a.get("/api/finance/countries").json()]
    assert codes == ["MY", "SG", "ID", "XX"]
    r = a.post("/api/finance/payroll/sg", json={"basic": 6000}, headers=H).json()
    assert r["currency"] == "SGD" and r["monthly"]["net"] == 4800
    assert a.post("/api/finance/payroll/zz", json={"basic": 1}, headers=H).status_code == 404


# ── exchange rates ─────────────────────────────────────────────────────────
def test_fx_cache_and_fallback():
    import asyncio

    from voi.services import fx

    fx._cache.clear()
    calls = []

    def ok(url, base):
        calls.append(base)
        return {"base": base, "date": "2026-11-11", "rates": {"SGD": 0.31, "IDR": 4461.7}}

    def down(url, base):
        raise OSError("offline")

    first = asyncio.run(fx.rates("https://x", "myr", fetch=ok))
    assert first["rates"]["MYR"] == 1.0 and first["rates"]["SGD"] == 0.31 and not first["stale"]
    asyncio.run(fx.rates("https://x", "MYR", fetch=ok))
    assert calls == ["MYR"]  # cached
    fx._cache["MYR"] = (0, first)  # expire it
    stale = asyncio.run(fx.rates("https://x", "MYR", fetch=down))
    assert stale["stale"] and stale["rates"]["SGD"] == 0.31
    none = asyncio.run(fx.rates("https://x", "EUR", fetch=down))
    assert none["source"] == "unavailable" and none["rates"] == {"EUR": 1.0}


def test_investment_kinds(pair):
    a, _ = pair
    hold = a.post(
        "/api/items/holding",
        json={"name": "VWRA", "asset": "etf", "currency": "USD", "price": 140, "fee_rate": 0.22},
        headers=H,
    )
    assert hold.status_code == 200, hold.text
    tx = a.post(
        "/api/items/itx",
        json={
            "holding": hold.json()["id"],
            "type": "buy",
            "date": "2026-01-05",
            "units": 10,
            "price": 120,
            "fees": 1.5,
        },
        headers=H,
    )
    assert tx.status_code == 200
    assert a.post("/api/items/holding", json={"name": "x", "currency": "usd"}, headers=H).status_code == 400
    r = a.post(
        "/api/items/account", json={"name": "DBS", "type": "bank", "currency": "SGD", "rate": 0.05}, headers=H
    )
    assert r.status_code == 200


# ── 2026 updates ───────────────────────────────────────────────────────────
def test_resident_rm3500_pays_almost_nothing_but_non_resident_pays_30pct():
    res = my.calculate(my.PayInput(basic=3_500))
    assert res["monthly"]["pcb"] == 0 and res["annual"]["tax_payable"] < 50
    nr = my.calculate(my.PayInput(basic=3_500, resident=False))
    assert nr["annual"]["tax_payable"] == 42_000 * 0.30 and "NON-RESIDENT" in nr["notes"][0]


def test_lindung_24_jam():
    r = my.calculate(my.PayInput(basic=5_000))
    line = next(x for x in r["monthly"]["lines"] if x["key"] == "lindung")
    assert line["amount"] == 37.15  # 0.75% of the RM4,950 band midpoint, up to 5 sen
    assert my.lindung(9_000) == my.lindung(6_000)  # same RM6,000 ceiling


def test_foreign_worker_epf_2pct_and_no_eis():
    r = my.calculate(my.PayInput(basic=3_000, citizen=False, lindung=False))
    lines = {x["key"]: x["amount"] for x in r["monthly"]["lines"]}
    assert lines["epf"] == 60 and lines["socso"] == 0 and lines["eis"] == 0
    assert r["employer"]["epf"] == 60 and r["employer"]["socso"] > 0


def test_ya2027_budget_proposal_bands_and_relief():
    assert my.tax_on(100_000, my.rules_for("YA2027"))[0] == 3_700 + 30_000 * 0.18
    assert my.tax_on(150_000, my.rules_for("YA2027"))[0] == 3_700 + 5_400 + 50_000 * 0.24
    assert my.tax_on(1_500_000, my.rules_for("YA2027"))[2] == 0.30  # 30% from RM1m
    r26 = my.calculate(my.PayInput(basic=8_000, lindung=False))
    r27 = my.calculate(my.PayInput(basic=8_000, lindung=False, year="YA2027"))
    assert r27["annual"]["reliefs"] - r26["annual"]["reliefs"] == 3_000
    assert r27["status"] == "proposal" and r27["annual"]["tax_payable"] < r26["annual"]["tax_payable"]


def test_shared_relief_limits():
    def allowed(**rel):
        r = my.calculate(my.PayInput(basic=10_000, reliefs=rel))
        return {x["key"]: x["allowed"] for x in r["reliefs"]}

    assert (
        allowed(medical_serious=2_000, medical_dental=3_000)["medical_dental"] == 1_000
    )  # RM1,000 sub-limit
    got = allowed(medical_serious=9_000, medical_vaccine=800, medical_dental=3_000)
    assert (
        got["medical_serious"] + got["medical_vaccine"] + got["medical_dental"] == 10_000
    )  # one RM10,000 limit
    got = allowed(spouse=1, alimony=4_000)
    assert got["spouse"] + got["alimony"] == 4_000  # spouse and alimony share RM4,000


def test_tp1_moves_relief_into_monthly_pcb():
    rel = {"lifestyle": 2_500, "life_insurance": 3_000, "prs": 3_000}
    plain = my.calculate(my.PayInput(basic=9_000, reliefs=rel))
    tp1 = my.calculate(my.PayInput(basic=9_000, reliefs=rel, tp1=True))
    assert tp1["monthly"]["pcb"] < plain["monthly"]["pcb"]
    assert plain["annual"]["filing_balance"] < -500 and abs(tp1["annual"]["filing_balance"]) < 50


def test_rule_overrides_and_validation(pair):
    from voi.finance.rules import RuleError, merge

    official = my.RULES["YA2026"]
    changed = merge(
        official,
        {
            "epf": {"employee": 0.09},
            "tax_bands": [[50_000, 0], [None, 0.1]],
            "meta": {"status": "x"},
            "nope": 1,
        },
    )
    assert changed["epf"]["employee"] == 0.09 and changed["meta"]["status"] == "law" and "nope" not in changed
    standard = my.calculate(my.PayInput(basic=5_000, lindung=False, overrides={"epf": {"employee": 0.09}}))
    assert standard["monthly"]["epf"] == 450  # the override applies when no voluntary rate is chosen
    chosen = my.calculate(
        my.PayInput(basic=5_000, lindung=False, epf_rate=0.13, overrides={"epf": {"employee": 0.09}})
    )
    assert chosen["monthly"]["epf"] == 650  # a voluntary rate the person chose wins
    with pytest.raises(RuleError):
        merge(official, {"epf": {"employee": 11}})  # a rate, not a percent
    with pytest.raises(RuleError):
        merge(official, {"tax_bands": [[10_000, 2]]})
    a, _ = pair
    body = {"basic": 5000, "lindung": False, "overrides": {"socso": {"ceiling": 4000}}}
    r = a.post("/api/finance/payroll/my", json=body, headers=H).json()
    assert r["monthly"]["socso"] == 19.75  # old RM4,000 ceiling band
    bad = a.post(
        "/api/finance/payroll/my", json={"basic": 5000, "overrides": {"eis": {"employee": "x"}}}, headers=H
    )
    assert bad.status_code == 400


def test_indonesia_jp_cap_march_2026():
    r = calculate("ID", my.PayInput(basic=15_000_000))
    assert {x["key"]: x["amount"] for x in r["monthly"]["lines"]}["jp"] == 110_863
