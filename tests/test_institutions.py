"""Banks and e-wallets: the list, finding them in statement lines, their logos, and
accounts the import notices are missing (GO+) or were added after an import."""

from meowfee.services import institutions as inst

from .conftest import H
from .test_import import TNG_TWO_TABLES, _pdf

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200


def test_list_and_matching():
    ids = {x["id"] for x in inst.public()}
    assert {"maybank", "tng", "tng-goplus", "dbs", "bca"} <= ids
    assert all("_re" not in x for x in inst.public())
    assert [x["id"] for x in inst.find("RELOAD QUICK RELOAD PAYMENT (VIA GO+ BALANCE)", "MY")] == [
        "tng-goplus"
    ]
    assert not inst.find("PAYMENT BOOST JUICE BAR", "MY")  # a juice bar, not the Boost e-wallet
    assert inst.of_account({"name": "TNG GO+"}, "MY")["id"] == "tng-goplus"  # the pot, not the app
    assert inst.of_account({"name": "Touch n Go eWallet"}, "MY")["id"] == "tng"
    assert inst.of_account({"name": "Savings", "inst": "maybank"})["id"] == "maybank"
    assert inst.of_account({"name": "Cash"}, "MY") is None


def test_logo_parsing_and_types():
    html = b"""<link rel="icon" href="/f.ico"><link rel="apple-touch-icon" sizes="180x180" href="/t.png">
               <link rel="mask-icon" href="/m.svg"><link rel="icon" href="/x.svg">"""
    assert inst._declared_icons("https://bank.example/", html) == [
        "https://bank.example/t.png",
        "https://bank.example/f.ico",
    ]
    assert inst._image_type(PNG) == "image/png"
    assert inst._image_type(b"<svg onload=alert(1)>") is None  # never served: it could run script


def test_logo_endpoint_fetches_once_then_serves_from_disk(pair, monkeypatch):
    a, _ = pair
    calls = []
    monkeypatch.setattr(inst, "_fetch_logo", lambda site: calls.append(site) or (PNG, "image/png"))
    inst._failed.clear()
    r = a.get("/api/finance/logo/ryt")
    assert r.status_code == 200 and r.headers["content-type"] == "image/png" and r.content == PNG
    assert a.get("/api/finance/logo/ryt").status_code == 200 and len(calls) == 1  # cached
    assert a.get("/api/finance/logo/nope").status_code == 404
    assert a.get("/api/finance/institutions").json()["institutions"][0]["id"] == "maybank"


def _wallet(a):
    a.post("/api/items/fincfg", json={"base_currency": "MYR"}, headers=H)
    return a.post(
        "/api/items/account",
        json={"name": "Touch n Go", "type": "ewallet", "inst": "tng", "currency": "MYR"},
        headers=H,
    ).json()["id"]


def _preview(a, acc, table=""):
    q = f"/api/finance/import/preview?account={acc}&name=t.pdf&today=2026-11-19" + (
        f"&table={table}" if table else ""
    )
    r = a.post(q, content=_pdf(TNG_TWO_TABLES), headers=H)
    assert r.status_code == 200, r.text
    return r.json()


def test_import_offers_the_missing_go_plus_account_then_makes_transfers(pair):
    a, _ = pair
    tng = _wallet(a)
    pv = _preview(a, tng)
    assert pv["missing"] == [{"inst": "tng-goplus", "name": "GO+", "type": "ewallet", "lines": 2, "table": "GO+",
                              "table_lines": 2, "opening": 500.0}]  # fmt: skip
    go = a.post(
        "/api/items/account",
        json={"name": "GO+", "type": "ewallet", "inst": "tng-goplus", "opening": 500},
        headers=H,
    ).json()["id"]
    pv = _preview(a, tng)
    assert pv["missing"] == []
    by = {r["desc"]: r for r in pv["rows"]}
    assert (
        by["eWallet Cash Out Via eWallet to GO+"]["type"] == "transfer"
        and by["eWallet Cash Out Via eWallet to GO+"]["to_account"] == go
    )
    assert by["Reload Quick Reload Payment (via GO+ Balance)"]["to_account"] == go
    # Import the wallet, then GO+'s own table: its Cash In is the same money as the
    # wallet's Cash Out, so it's linked rather than counted twice.
    c = a.post("/api/finance/import/commit", json={"account": tng, "rows": pv["rows"]}, headers=H).json()
    assert c["added"] == 4
    gp = _preview(a, go)
    assert gp["table"] == "GO+"
    st = {r["desc"]: r["status"] for r in gp["rows"]}
    assert st == {"GO+ Daily Earnings Daily Interest": "new", "GO+ Cash In Via eWallet to GO+": "match"}
    rows = [{**r, "link": r["match"]["id"] if r["match"] else None} for r in gp["rows"]]
    res = a.post("/api/finance/import/commit", json={"account": go, "rows": rows}, headers=H).json()
    assert (res["added"], res["linked"]) == (1, 1)
    assert (
        len(a.get("/api/items/expense").json()) == 5
    )  # 4 from the wallet + GO+'s earnings; the cash-in once
    # Importing either table again adds nothing.
    assert _preview(a, tng)["counts"] == {"new": 0, "match": 0, "imported": 4, "covered": 0}
    assert _preview(a, go)["counts"] == {"new": 0, "match": 0, "imported": 2, "covered": 0}


def test_account_added_after_the_import_links_what_was_imported(pair):
    a, b = pair
    tng = _wallet(a)
    pv = _preview(a, tng)
    rows = [{**r, "type": "expense" if r["amount"] < 0 else "income", "cat": None} for r in pv["rows"]]
    assert (
        a.post("/api/finance/import/commit", json={"account": tng, "rows": rows}, headers=H).json()["added"]
        == 4
    )
    # GO+ added by hand afterwards, without picking it from the list: the name is enough.
    go = a.post("/api/items/account", json={"name": "GO+", "type": "ewallet"}, headers=H).json()["id"]
    found = a.get(f"/api/finance/relink?account={go}").json()
    assert found["count"] == 2 and {x["title"] for x in found["examples"]} == {
        "eWallet Cash Out Via eWallet to GO+", "Reload Quick Reload Payment (via GO+ Balance)"}  # fmt: skip
    assert a.post(
        "/api/finance/relink", json={"account": go, "ids": found["ids"] + [999999]}, headers=H
    ).json() == {"linked": 2}
    ex = {x["title"]: x for x in a.get("/api/items/expense").json()}
    out, back = ex["eWallet Cash Out Via eWallet to GO+"], ex["Reload Quick Reload Payment (via GO+ Balance)"]
    assert (out["type"], out["account"], out["to_account"]) == ("transfer", tng, go)  # wallet -> GO+
    assert (back["type"], back["account"], back["to_account"]) == ("transfer", go, tng)  # GO+ -> wallet
    assert ex["Payment KEDAI MAMAK ALI"]["type"] == "expense"  # untouched
    assert a.get(f"/api/finance/relink?account={go}").json()["count"] == 0
    # Someone else's account can't be used to rewrite your transactions.
    lee = b.post("/api/items/account", json={"name": "Lee GO+", "type": "ewallet"}, headers=H).json()["id"]
    assert b.post("/api/finance/relink", json={"account": lee, "ids": found["ids"]}, headers=H).json() == {
        "linked": 0
    }


def test_generic_account_names_dont_catch_lines():
    from meowfee.services import statements as st

    accs = [{"id": 2, "name": "Cash"}, {"id": 3, "name": "My savings"}, {"id": 4, "name": "GO+"}]
    assert (
        st.suggest("eWallet Cash Out Via eWallet to GO+", -100, [], accs, 1)["to_account"] == 4
    )  # not "Cash"
    assert st.suggest("CASH DEPOSIT TRANSFER", 10, [], accs, 1)["type"] != "transfer"
    maybank = {
        "id": 5,
        "name": "Savings",
        "inst": "maybank",
        "_pats": inst.account_patterns({"inst": "maybank"}),
    }
    assert st.suggest("Reload Maybank FPX", 50, [], [maybank], 1)["to_account"] == 5  # by its bank's name


def test_southeast_asia_and_worldwide_are_listed():
    by = {x["id"]: x for x in inst.public()}
    for i in ("dana", "ovo", "gopay", "linkaja", "gcash", "maya", "momo", "zalopay", "truemoney", "kbank"):
        assert i in by, i
    malaysia = ("gxbank", "aeonbank", "boostbank", "kaf", "tng", "grabpay", "boost", "shopeepay", "bigpay")
    for i in (*malaysia, "mae"):
        assert by[i]["country"] == "MY", i
    for i in ("paypal", "wise", "revolut", "applepay", "googlepay"):
        assert by[i].get("country", "") == "", i
    assert len(by) == len(inst.public())  # ids are unique
    assert inst.find("TRANSFER TO GCASH 0917", "PH")[0]["id"] == "gcash"


def test_no_logo_without_an_official_site(pair):
    a, _ = pair
    assert a.get("/api/finance/logo/kaf").status_code == 404  # the app shows initials instead
