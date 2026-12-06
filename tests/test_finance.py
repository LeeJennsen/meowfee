"""Malaysian payroll/tax maths, recurring bills and the finance API."""

from datetime import date, timedelta

import pytest

from meowfee.finance import malaysia as my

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
from meowfee.finance import indonesia as idn  # noqa: E402
from meowfee.finance import singapore as sg  # noqa: E402
from meowfee.finance.payroll import calculate  # noqa: E402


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

    from meowfee.services import fx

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
    from meowfee.finance.rules import RuleError, merge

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


def test_value_tracked_investments_and_linked_accounts(pair):
    """FD / EPF / fund-manager accounts: money in, money out and what it's worth,
    optionally moving a bank account's balance."""
    a, _ = pair
    bank = a.post(
        "/api/items/account", json={"name": "Maybank", "type": "bank", "opening": 5000}, headers=H
    ).json()
    epf = a.post(
        "/api/items/holding",
        json={
            "name": "EPF",
            "asset": "pension",
            "track": "value",
            "rate": 6.15,
            "monthly": 1495,
            "monthly_from_pay": True,
            "monthly_since": "2026-11-01",
        },
        headers=H,
    )
    assert epf.status_code == 200, epf.text
    hid = epf.json()["id"]
    for t in (
        {"type": "deposit", "amount": 1000, "account": bank["id"]},
        {"type": "value", "amount": 43000},
        {"type": "withdraw", "amount": 200, "account": bank["id"]},
    ):
        r = a.post("/api/items/itx", json={"holding": hid, "date": "2026-11-12", **t}, headers=H)
        assert r.status_code == 200, r.text
    assert (
        a.post(
            "/api/items/holding", json={"name": "x", "asset": "managed", "track": "nope"}, headers=H
        ).status_code
        == 400
    )


def test_shared_accounts_yours_ours_theirs(pair):
    """Joint accounts are both partners' to update; private ones stay unseen;
    only the owner can make something private."""
    a, b = pair
    joint = a.post(
        "/api/items/account",
        json={"name": "Home", "type": "bank", "opening": 8000, "private": False, "joint": True},
        headers=H,
    ).json()
    mine = a.post(
        "/api/items/account",
        json={"name": "Secret", "type": "bank", "opening": 100, "private": True},
        headers=H,
    ).json()
    assert joint["joint"] is True
    seen = {x["name"] for x in b.get("/api/items/account").json()}
    assert seen == {"Home"}  # the private one never reaches the partner
    r = b.patch(
        f"/api/items/account/{joint['id']}", json={"name": "Home (joint)", "private": True}, headers=H
    )
    assert r.status_code == 200
    assert r.json()["name"] == "Home (joint)" and r.json()["private"] is False  # partner can't hide it
    assert b.patch(f"/api/items/account/{mine['id']}", json={"name": "x"}, headers=H).status_code == 404


def test_things_you_own(pair):
    a, b = pair
    loan = a.post(
        "/api/items/account",
        json={"name": "Car loan", "type": "loan", "opening": -40000, "private": False},
        headers=H,
    ).json()
    car = a.post(
        "/api/items/asset",
        json={
            "name": "Myvi",
            "type": "car",
            "purchase_price": 60000,
            "purchase_date": "2024-01-01",
            "rate": -15,
            "loan": loan["id"],
            "private": False,
        },
        headers=H,
    )
    assert car.status_code == 200, car.text
    home = a.post(
        "/api/items/asset",
        json={
            "name": "Condo",
            "type": "home",
            "value": 500000,
            "value_date": "2026-11-01",
            "rate": 3,
            "private": False,
            "joint": True,
        },
        headers=H,
    )
    assert home.status_code == 200 and home.json()["joint"] is True
    assert {x["name"] for x in b.get("/api/items/asset").json()} == {"Myvi", "Condo"}
    assert a.post("/api/items/asset", json={"name": "x", "type": "spaceship"}, headers=H).status_code == 400
    assert a.post("/api/items/asset", json={"name": "x", "rate": -95}, headers=H).status_code == 400


# ── cross-border pay: an employer abroad runs no local payroll ─────────────
@pytest.mark.parametrize("country", ["MY", "SG", "ID", "XX"])
def test_foreign_employer_takes_nothing_from_pay_and_reserves_the_tax(country):
    rules = {"currency": "THB", "deductions": [{"name": "SSO", "employee": 0.05, "employer": 0.05}],
             "brackets": [{"upto": 150_000, "rate": 0}, {"upto": None, "rate": 0.1}], "withholding": True}  # fmt: skip
    basic = {"MY": 8_000, "SG": 8_000, "ID": 30_000_000, "XX": 50_000}[country]
    local = calculate(country, my.PayInput(basic=basic, custom=rules))
    remote = calculate(country, my.PayInput(basic=basic, custom=rules, local_employer=False))
    mo = remote["monthly"]
    assert remote["local_employer"] is False and local["local_employer"] is True
    assert mo["lines"] == [] and mo["net"] == mo["gross"] == basic  # the full pay lands in the bank
    assert remote["employer"]["lines"] == [] and remote["employer"]["total_cost"] == basic
    assert remote["withholding"] == "none"
    tax = remote["annual"]["tax_payable"]
    assert tax > 0 and mo["tax_reserve"] == pytest.approx(tax / 12, abs=0.01)
    assert remote["annual"]["take_home"] == pytest.approx(basic * 12 - tax, abs=0.05)


def test_foreign_employer_tax_has_no_contribution_relief():
    # Without EPF / BPJS deducted there's no relief for them, so the tax is higher.
    for country, basic in (("MY", 8_000), ("ID", 30_000_000)):
        local = calculate(country, my.PayInput(basic=basic, lindung=False))["annual"]["tax_payable"]
        remote = calculate(country, my.PayInput(basic=basic, local_employer=False))["annual"]["tax_payable"]
        assert remote > local, country


def test_payroll_endpoint_takes_local_employer(pair):
    a, _ = pair
    r = a.post(
        "/api/finance/payroll/id", json={"basic": 8_800_000, "local_employer": False}, headers=H
    ).json()
    assert r["monthly"]["net"] == 8_800_000 and r["withholding"] == "none" and r["local_employer"] is False
    s = a.post("/api/items/salary", json={"basic": 2500, "country": "ID", "currency": "MYR", "employment": "foreign",
                                          "employer_country": "Singapore", "fx_rate": 3520.5}, headers=H)  # fmt: skip
    assert s.status_code == 200 and s.json()["fx_rate"] == 3520.5 and s.json()["employment"] == "foreign"
    assert a.post("/api/items/salary", json={"basic": 1, "fx_rate": 0}, headers=H).status_code == 400


def test_recurring_income_keeps_currency_and_whose_it_is(pair):
    a, b = pair
    start = (date.today() - timedelta(days=1)).isoformat()
    a.post("/api/items/recurring", json={"title": "Partner's salary", "amount": 4200, "currency": "SGD", "type": "income",
                                         "cat": "Salary", "earner": "partner", "every": "monthly", "next": start}, headers=H)  # fmt: skip
    a.post("/api/items/recurring", json={"title": "Spotify", "amount": 9.99, "currency": "USD", "fee_type": None,
                                         "every": "monthly", "next": start}, headers=H)  # fmt: skip
    posted = {x["title"]: x for x in a.post("/api/finance/recurring/run", headers=H).json()["posted"]}
    pay = posted["Partner's salary"]
    assert pay["type"] == "income" and pay["currency"] == "SGD" and pay["earner"] == "partner"
    assert posted["Spotify"]["currency"] == "USD" and "earner" not in posted["Spotify"]
    # The partner sees it as theirs (earner is relative to the author).
    seen = next(x for x in b.get("/api/items/expense").json() if x["id"] == pay["id"])
    assert seen["user_id"] == pay["user_id"] and seen["earner"] == "partner"
    assert seen["user_id"] == a.get("/api/items/recurring").json()[0]["user_id"]


def test_recurring_run_uses_the_phones_date_within_a_day(pair, client):
    from meowfee.core.time import utcnow

    a, _ = pair
    # the server's local day (its home time zone), which a far-off phone date falls back to
    utc = (utcnow() + timedelta(hours=client.app.state.settings.tz_offset_hours)).date()
    tomorrow = (utc + timedelta(days=1)).isoformat()
    a.post(
        "/api/items/recurring",
        json={"title": "Rent", "amount": 1800, "every": "monthly", "next": tomorrow},
        headers=H,
    )
    # A date too far from the server's is ignored (clamped to its local today): nothing due.
    far = (utc + timedelta(days=5)).isoformat()
    assert a.post(f"/api/finance/recurring/run?today={far}", headers=H).json()["posted"] == []
    # Already "tomorrow" on the phone (e.g. after midnight in Kuala Lumpur): posts now.
    posted = a.post(f"/api/finance/recurring/run?today={tomorrow}", headers=H).json()["posted"]
    assert [x["date"] for x in posted] == [tomorrow]


# ── set aside on payday: transfers that run when a salary comes in ─────────
def _acc(c, name, **kw):
    return c.post("/api/items/account", json={"name": name, "type": "bank", **kw}, headers=H).json()["id"]


def test_payday_transfers_post_with_the_salary_once(pair):
    a, b = pair
    pay_acc, edu, home = (
        _acc(a, "Maybank"),
        _acc(a, "Edu fund", joint=True),
        _acc(a, "Home loan acc", joint=True),
    )
    goal = a.post("/api/items/goal", json={"title": "Kids' education", "target": 100000}, headers=H).json()[
        "id"
    ]
    start = date.today() - timedelta(days=35)  # two paydays to catch up
    sal = a.post("/api/items/recurring", json={"title": "Salary", "type": "income", "amount": 6000, "currency": "MYR",
                                               "account": pay_acc, "every": "monthly", "next": start.isoformat()}, headers=H).json()  # fmt: skip
    a.post("/api/items/recurring", json={"title": "Education", "type": "transfer", "amount": 500, "account": pay_acc, "to_account": edu,
                                         "goal": goal, "after": sal["id"], "next": start.isoformat()}, headers=H)  # fmt: skip
    a.post("/api/items/recurring", json={"title": "Home loan", "type": "transfer", "amount": 1, "percent": 25, "account": pay_acc,
                                         "to_account": home, "after": sal["id"], "next": start.isoformat()}, headers=H)  # fmt: skip
    posted = a.post("/api/finance/recurring/run", headers=H).json()["posted"]
    by = lambda t: [x for x in posted if x["title"] == t]  # noqa: E731
    assert len(by("Salary")) == 2 and len(by("Education")) == 2 and len(by("Home loan")) == 2
    assert {x["date"] for x in by("Education")} == {x["date"] for x in by("Salary")}
    edu_tx = by("Education")[0]
    assert (
        edu_tx["type"] == "transfer"
        and edu_tx["account"] == pay_acc
        and edu_tx["to_account"] == edu
        and edu_tx["goal"] == goal
    )
    assert by("Home loan")[0]["amount"] == 1500 and by("Home loan")[0]["currency"] == "MYR"  # 25% of 6,000
    # Nothing twice, from either phone.
    assert a.post("/api/finance/recurring/run", headers=H).json()["posted"] == []
    assert b.post("/api/finance/recurring/run", headers=H).json()["posted"] == []


def test_partner_sets_aside_from_a_salary_recorded_for_them(pair):
    a, b = pair
    lee_acc, joint = _acc(b, "Lee DBS"), _acc(a, "Joint", joint=True)
    yday = (date.today() - timedelta(days=1)).isoformat()
    # Recording Lee's salary straight into Lee's own account isn't Jen's to do: it's Lee's account.
    assert a.post("/api/items/recurring", json={"title": "Lee salary", "type": "income", "earner": "partner", "amount": 4000,
                                                "account": lee_acc, "every": "monthly", "next": yday}, headers=H).status_code == 403  # fmt: skip
    sal = a.post("/api/items/recurring", json={"title": "Lee salary", "type": "income", "earner": "partner", "amount": 4000,
                                               "account": joint, "every": "monthly", "next": yday}, headers=H).json()  # fmt: skip
    b.post("/api/items/recurring", json={"title": "Household", "type": "transfer", "amount": 1000, "account": joint,
                                         "to_account": lee_acc, "after": sal["id"], "next": yday}, headers=H)  # fmt: skip
    posted = a.post("/api/finance/recurring/run", headers=H).json()["posted"]
    move = next(x for x in posted if x["title"] == "Household")
    lee_rec = next(x for x in b.get("/api/items/recurring").json() if x["title"] == "Household")
    salary = next(x for x in posted if x["title"] == "Lee salary")
    assert (
        move["user_id"] == lee_rec["user_id"] != salary["user_id"]
    )  # Lee's own transfer, Jen recorded the salary
    assert move["account"] == joint and move["to_account"] == lee_acc


def test_received_now_posts_reminder_income_with_its_transfers(pair):
    a, b = pair
    acc, save = _acc(a, "Maybank"), _acc(a, "Savings", joint=True)
    day = (date.today() - timedelta(days=2)).isoformat()
    sal = a.post("/api/items/recurring", json={"title": "Freelance", "type": "income", "amount": 2000, "auto": False,
                                               "account": acc, "every": "monthly", "next": day}, headers=H).json()  # fmt: skip
    a.post("/api/items/recurring", json={"title": "Save 10%", "type": "transfer", "amount": 1, "percent": 10, "account": acc,
                                         "to_account": save, "after": sal["id"], "next": day}, headers=H)  # fmt: skip
    assert a.post("/api/finance/recurring/run", headers=H).json()["posted"] == []  # a reminder: not automatic
    # Jen's payday is view only for Lee
    assert (
        b.post(
            f"/api/finance/recurring/{sal['id']}/received", json={"received_on": day}, headers=H
        ).status_code
        == 403
    )
    posted = a.post(
        f"/api/finance/recurring/{sal['id']}/received", json={"received_on": day}, headers=H
    ).json()["posted"]
    assert sorted((x["title"], x["amount"], x["date"]) for x in posted) == [
        ("Freelance", 2000, day),
        ("Save 10%", 200, day),
    ]
    inc = next(x for x in posted if x["title"] == "Freelance")
    assert inc.get("earner") is None  # Jen's own income
    nxt = next(x for x in a.get("/api/items/recurring").json() if x["id"] == sal["id"])["next"]
    assert nxt > day


# ── salary that comes early or late ────────────────────────────────────────
def _salary(c, next_day, **kw):
    acc = _acc(c, "Maybank")
    save = _acc(c, "Savings", joint=True)
    sal = c.post("/api/items/recurring", json={"title": "Salary", "type": "income", "amount": 5000, "account": acc, "every": "monthly",
                                               "next": next_day.isoformat(), **kw}, headers=H).json()  # fmt: skip
    c.post("/api/items/recurring", json={"title": "Save 10%", "type": "transfer", "amount": 1, "percent": 10, "account": acc,
                                         "to_account": save, "after": sal["id"], "next": next_day.isoformat()}, headers=H)  # fmt: skip
    return sal


def _rec(c, rid):
    return next(x for x in c.get("/api/items/recurring").json() if x["id"] == rid)


def test_salary_received_early_moves_to_next_months_payday(pair):
    a, _ = pair
    today = date.today()
    payday = today + timedelta(days=4)
    sal = _salary(a, payday, auto=False)
    r = a.post(
        f"/api/finance/recurring/{sal['id']}/received",
        json={"amount": 5300, "today": today.isoformat()},
        headers=H,
    ).json()["posted"]
    inc = next(x for x in r if x["type"] == "income")
    assert (
        inc["date"] == today.isoformat() and inc["amount"] == 5300
    )  # on the day it came, the amount that came
    assert next(x for x in r if x["type"] == "transfer")["amount"] == 530  # 10% of what actually arrived
    nxt = date.fromisoformat(_rec(a, sal["id"])["next"])
    assert nxt > payday and nxt.day == payday.day  # next month's payday, same day of the month
    # An automatic run doesn't add it again for this month.
    assert a.post("/api/finance/recurring/run", headers=H).json()["posted"] == []


def test_salary_late_not_yet_then_received(pair):
    a, b = pair
    today = date.today()
    payday = today - timedelta(days=2)
    sal = _salary(a, payday)  # automatic
    # "Not yet": hold it until tomorrow; the automatic run waits.
    a.patch(
        f"/api/items/recurring/{sal['id']}",
        json={"hold_until": (today + timedelta(days=1)).isoformat()},
        headers=H,
    )
    # pass the day explicitly: the server's "today" is in local time (UTC+8), the runner's is UTC
    run_today = f"/api/finance/recurring/run?today={today.isoformat()}"
    assert a.post(run_today, headers=H).json()["posted"] == []
    assert b.post(run_today, headers=H).json()["posted"] == []
    # The day after the hold, it posts on that day and the delay is cleared.
    posted = a.post(
        f"/api/finance/recurring/run?today={(today + timedelta(days=1)).isoformat()}", headers=H
    ).json()["posted"]
    assert [x["date"] for x in posted if x["type"] == "income"] == [(today + timedelta(days=1)).isoformat()]
    rec = _rec(a, sal["id"])
    assert rec["hold_until"] is None and date.fromisoformat(rec["next"]).day == payday.day


def test_received_dates_are_checked(pair):
    a, _ = pair
    today = date.today()
    sal = _salary(a, today + timedelta(days=3), auto=False)
    tomorrow = (today + timedelta(days=2)).isoformat()
    assert (
        a.post(
            f"/api/finance/recurring/{sal['id']}/received", json={"received_on": tomorrow}, headers=H
        ).status_code
        == 400
    )
    old = (today - timedelta(days=90)).isoformat()
    assert (
        a.post(
            f"/api/finance/recurring/{sal['id']}/received", json={"received_on": old}, headers=H
        ).status_code
        == 400
    )
    late = (today + timedelta(days=3) - timedelta(days=1)).isoformat()
    ok = a.post(
        f"/api/finance/recurring/{sal['id']}/received",
        json={"received_on": min(late, today.isoformat())},
        headers=H,
    )
    assert ok.status_code == 200
    # Tapping twice records it once: the second is for next month (and too early by more than two months is refused only past 62 days).
    assert len(a.get("/api/items/expense").json()) == 2  # salary + its 10% transfer


def test_gift_reservations_stay_private(pair):
    a, b = pair
    wish = a.post("/api/items/wish", json={"title": "Camera", "price": 1200}, headers=H).json()
    g = b.post(
        "/api/items/gift", json={"wish": wish["id"], "status": "reserved", "private": False}, headers=H
    ).json()
    assert g["private"] is True
    b.patch(f"/api/items/gift/{g['id']}", json={"private": False, "status": "bought"}, headers=H)
    assert a.get("/api/items/gift").json() == []  # the wisher never sees it
    assert b.get("/api/items/gift").json()[0]["status"] == "bought"


def test_a_savings_pot_can_count_toward_a_budget_category():
    c = user("pot")
    c.post("/api/couple", headers=H)
    g = c.post("/api/items/goal", json={"title": "Bali", "target": 3000, "budget_cat": "Travel"}, headers=H)
    assert g.status_code == 200, g.text
    gid = g.json()["id"]
    got = next(x for x in c.get("/api/items/goal").json() if x["id"] == gid)
    assert got["budget_cat"] == "Travel"
    assert c.patch(f"/api/items/goal/{gid}", json={"budget_cat": None}, headers=H).status_code == 200
    assert (
        c.post(
            "/api/items/goal", json={"title": "x", "target": 1, "budget_cat": "c" * 61}, headers=H
        ).status_code
        == 400
    )
