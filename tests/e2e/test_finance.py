"""Finance in a real browser: the keypad, Expense/Income/Transfer, edit, delete + Undo, the wallet
focus across Overview → Activity → Insights, the category drill-down, and Mark paid + Undo."""

import pytest

from .conftest import go

pytestmark = pytest.mark.e2e


def keys(page, seq):
    for k in seq:
        label = {"+": "plus", "-": "minus", "*": "times", "/": "divide"}.get(k, k)
        page.locator(f".np-key[aria-label='{label}']").first.click()


def open_sheet(page):
    page.locator("#fab-layer .fab").click()
    page.wait_for_selector(".sheet-bg.open .tx-sheet")


def latest_text(page):
    return page.locator("#view").inner_text()


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_add_expense_with_keypad_maths(app, viewport):
    page = app(viewport, hash="#/finance")
    open_sheet(page)
    keys(page, "18.90+2.50")
    page.locator(".np-key.eq").click()
    assert "21.40" in page.locator(".np-display").inner_text()
    # switching kind keeps the amount
    page.locator(
        ".tx-sheet [role=radio]:has-text('Income'), .tx-sheet button:has-text('Income')"
    ).first.click()
    assert "21.40" in page.locator(".np-display").inner_text()
    page.locator(
        ".tx-sheet [role=radio]:has-text('Expense'), .tx-sheet button:has-text('Expense')"
    ).first.click()
    page.locator(".tx-note").fill("E2E Lunch")
    save = page.locator(".tx-save")
    assert (
        save.is_visible()
        and save.bounding_box()["y"] + save.bounding_box()["height"] <= page.viewport_size["height"]
    )
    save.click()
    page.wait_for_selector(".sheet-bg", state="detached")
    page.wait_for_function("document.querySelector('#view').innerText.includes('E2E Lunch')")
    assert "21.40" in latest_text(page)
    assert page.problems == []


def test_transfer_never_offers_the_same_wallet_on_both_sides(app):
    page = app("mobile", hash="#/finance")
    open_sheet(page)
    page.locator(
        ".tx-sheet button:has-text('Transfer'), .tx-sheet [role=radio]:has-text('Transfer')"
    ).first.click()
    sides = page.evaluate(
        """() => { const box = document.querySelector('.tx-transfer');
                   const groups = [...box.querySelectorAll('.pills')].map((g) => ({
                     names: [...g.querySelectorAll('.pill')].map((p) => p.textContent.trim()),
                     on: [...g.querySelectorAll('.pill.on, .pill[aria-pressed=true], .pill[aria-checked=true]')].map((p) => p.textContent.trim()) }));
                   return groups; }"""
    )
    assert len(sides) == 2, sides
    picked = sides[0]["on"][0]
    assert picked != "Outside Meowfee" and picked not in sides[1]["names"], sides
    keys(page, "25")
    page.locator(".tx-save").click()
    page.wait_for_selector(".sheet-bg", state="detached")
    page.wait_for_function("document.querySelector('#view').innerText.includes('→')")
    assert page.problems == []


def test_edit_then_delete_with_undo(app):
    page = app("mobile", hash="#/finance")
    page.locator("#view .ledger-row:has-text('Kopi'), #view [class*=ledger] :text('Kopi')").first.click()
    page.wait_for_selector(".sheet-bg.open .tx-sheet")
    page.locator(".tx-note").fill("Kopi O")
    page.locator(".tx-save").click()
    page.wait_for_selector(".sheet-bg", state="detached")
    page.wait_for_function("document.querySelector('#view').innerText.includes('Kopi O')")
    page.locator("#view :text('Kopi O')").first.click()
    page.wait_for_selector(".sheet-bg.open .tx-sheet")
    page.locator(".sheet button:has-text('Delete')").first.click()
    toast = page.locator("#toasts .toast:has-text('deleted')")
    toast.wait_for()
    assert "Undo" in toast.inner_text()
    page.wait_for_function("!document.querySelector('#view').innerText.includes('Kopi O')")
    toast.locator("button:has-text('Undo')").click()
    page.wait_for_function("document.querySelector('#view').innerText.includes('Kopi O')", timeout=6000)
    assert page.problems == []


def test_wallet_focus_carries_to_activity_and_insights_and_the_drill_down(app):
    page = app("mobile", hash="#/finance")
    page.locator(".cmd-wallet:has-text('Maybank')").click()
    page.wait_for_function("document.querySelector('#view').innerText.includes('in this wallet')")
    page.locator(".k-tab:visible:has-text('Activity')").click()
    page.wait_for_timeout(800)
    pills = page.locator("#view .pill:visible").all_inner_texts()
    assert any("Maybank" in p and "×" in p for p in pills), pills
    text = page.locator("#view .ledger").inner_text()
    assert "Groceries" in text and "Kopi" not in text and "Grab" not in text
    page.locator(".k-tab:visible:has-text('Wealth')").click()  # Insights lives under Wealth now
    page.locator("#view .hub-tools button.k-row-main:visible:has-text('Insights')").first.click()
    page.wait_for_selector("#view .filter-pills:has-text('Maybank')")
    page.locator("#view .ins-cat:visible").first.click()
    page.wait_for_timeout(800)
    assert page.evaluate("location.hash") == "#/finance/tx"
    pills = page.locator("#view .pill:visible").all_inner_texts()
    assert any("Groceries" in p for p in pills) and any("Maybank" in p for p in pills), pills
    # removing the wallet pill widens it again
    page.locator(
        "#view .pill:visible:has-text('Maybank') .pill-x, #view .pill:visible:has-text('Maybank') button"
    ).first.click()
    page.wait_for_timeout(600)
    assert not any("Maybank" in p and "×" in p for p in page.locator("#view .pill:visible").all_inner_texts())
    assert page.problems == []


def test_mark_bill_paid_then_undo(app, account):
    page = app("mobile", hash="#/finance")
    bills = page.locator("#view :text('Electricity')").first
    bills.wait_for()
    page.locator("#view button:visible:has-text('Mark paid')").first.click()
    toast = page.locator("#toasts .toast:has-text('Electricity')")
    toast.wait_for()
    c = account["client"]
    rec = next(r for r in c.get("/api/items/recurring").json() if r["title"] == "Electricity")
    posted = [x for x in c.get("/api/items/expense").json() if x.get("recurring") == rec["id"]]
    assert len(posted) == 1  # recorded
    toast.locator("button:has-text('Undo')").click()
    page.wait_for_timeout(1500)
    rec2 = next(r for r in c.get("/api/items/recurring").json() if r["title"] == "Electricity")
    assert rec2["next"] == rec["next"] or rec2["next"] < rec["next"]  # due again on its old date
    assert [x for x in c.get("/api/items/expense").json() if x.get("recurring") == rec["id"]] == []
    assert page.problems == []


def test_privacy_eye_hides_amounts_everywhere(app):
    page = app("mobile", hash="#/finance")
    page.locator("#view [aria-label*='amounts' i]").first.click()
    page.wait_for_timeout(300)
    for h in ["#/finance", "#/finance/tx", "#/finance/insights"]:
        go(page, h)
        shown = page.evaluate(
            "[...document.querySelectorAll('#view [data-sensitive]')].filter((e) => e.offsetParent).map((e) => e.textContent)"
        )
        assert shown and not any(ch.isdigit() for t in shown for ch in t), (h, shown[:5])


def test_investments_and_currency_pickers_load(app, account):
    """Regression: life/money/shared.js used CURRENCIES and ASSETS without importing them, so the
    Investments list and every form with a currency picker crashed ("CURRENCIES is not defined")."""
    c = account["client"]
    inv = c.post("/api/items/account", json={"name": "StashAway", "type": "investment"}).json()
    for asset, name, extra in [("stock", "AAPL", {"units": 10, "price": 190, "currency": "USD"}),
                               ("fd", "FD 12m", {"value": 10000, "rate": 3.5, "track": "value"})]:  # fmt: skip
        c.post(
            "/api/items/holding", json={"asset": asset, "name": name, "account": inv["id"], **extra}
        ).raise_for_status()
    page = app("mobile", hash="#/finance/invest")
    page.locator("#view :text('AAPL')").first.wait_for()
    assert page.locator("#view :text('FD 12m')").count()
    page.locator(
        "#fab-layer .fab:visible, #view button:visible:has-text('Add investment')"
    ).first.click()  # (the + on a phone)
    sel = page.locator(".sheet-bg.open select[name=currency]")
    sel.wait_for()
    assert {"MYR", "USD", "SGD"} <= set(sel.locator("option").evaluate_all("(os) => os.map((o) => o.value)"))
    page.go_back()
    page.wait_for_selector(".sheet-bg", state="detached")
    go(page, "#/finance/accounts")
    page.locator("#view :text('Maybank')").first.click()
    page.locator(".sheet-bg.open button:has-text('Edit')").first.click()
    page.locator(".sheet-bg.open select[name=currency] option[value=USD]").wait_for(state="attached")
    assert page.problems == []


FINANCE_TABS = ["Overview", "Activity", "Plan", "Wealth", "Auto-Sync"]
TOOL_ROUTES = {
    # every section's address still opens it, under the tab it belongs to
    "#/finance/bills": ("Plan", "Bills & paydays"),
    "#/finance/pay": ("Plan", "Salary & tax"),
    "#/finance/envelopes": ("Plan", "Savings pots & envelopes"),
    "#/finance/goals": ("Plan", "Goals"),
    "#/finance/debts": ("Plan", "Debts"),
    "#/finance/flow": ("Plan", "Cash-flow forecast"),
    "#/finance/accounts": ("Wealth", "Wallets & accounts"),
    "#/finance/invest": ("Wealth", "Investments"),
    "#/finance/insights": ("Wealth", "Insights"),
    "#/finance/reports": ("Wealth", "Reports"),
    "#/finance/fees": ("Wealth", "Fees & charges"),
    "#/finance/live": ("Wealth", "Live markets"),
    "#/finance/calc": ("Auto-Sync", "Calculators"),
    "#/finance/coach": ("Auto-Sync", "Money coach"),
    "#/finance/garden": ("Auto-Sync", "Savings garden"),
}


def _finance_state(page):
    return page.evaluate(
        """() => { const bar = [...document.querySelectorAll('.k-page.money')].find((p) => p.offsetParent !== null) || document;
                   return { tabs: [...bar.querySelectorAll('.k-tab')].map((t) => t.textContent.trim()),
                            on: bar.querySelector('.k-tab[aria-selected=true]')?.textContent.trim(),
                            title: bar.querySelector('.k-title')?.textContent.trim() || '',
                            fit: [...bar.querySelectorAll('.k-tab')].every((t) => { const b = t.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth; }),
                            overflow: document.scrollingElement.scrollWidth - innerWidth }; }"""
    )


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_overview_month_summary_and_budget_vs_actual(app, account, viewport):
    account["client"].post("/api/items/budget", json={"cat": "Groceries", "amount": 50}).raise_for_status()
    page = app(viewport, hash="#/finance")
    page.wait_for_selector("#view .cmd-month")
    text = page.locator("#view .cmd-month").inner_text()
    for label in ["Income", "Spent", "Budget Left", "Net Savings"]:
        assert label in text, text
    bva = page.locator("#view .cmd-bva")
    assert "Budget vs. Actual" in bva.inner_text()
    row = bva.locator(".cmd-bva-row:has-text('Groceries')")
    assert "90%" in row.inner_text() and "t-warn" in row.get_attribute("class")  # RM45 of RM50
    assert row.locator(".cmd-bva-bar > i").count() == 1
    row.click()
    page.wait_for_timeout(800)
    assert page.evaluate("location.hash") == "#/finance/tx"
    assert any("Groceries" in p for p in page.locator("#view .pill:visible").all_inner_texts())
    assert page.problems == []


def test_month_year_picker_jumps_two_years_back_in_two_taps(app):
    page = app("mobile", hash="#/finance/tx")
    page.wait_for_selector("#view .k-month-pick:visible")
    before = page.locator("#view .k-month-pick:visible b").inner_text()
    year = int(before.split()[-1])
    page.locator("#view .k-month-pick:visible").click()  # tap 1
    page.locator(f".sheet-bg.open .k-mpick-y[data-year='{year - 2}']").click()  # tap 2
    page.wait_for_timeout(500)
    assert page.locator("#view .k-month-pick:visible b").inner_text() == before.replace(
        str(year), str(year - 2)
    )
    page.locator(".sheet-bg.open .k-mpick-m").nth(0).click()  # optional: pick January
    page.wait_for_timeout(500)
    assert page.locator(".sheet-bg.open").count() == 0
    assert str(year - 2) in page.locator("#view .k-month-pick:visible b").inner_text()
    page.locator("#view .k-month-pick:visible").click()
    page.locator(".sheet-bg.open .k-mpick-today").click()
    page.wait_for_timeout(500)
    assert page.locator("#view .k-month-pick:visible b").inner_text() == before
    assert page.problems == []


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_five_finance_tabs_and_every_old_tool_link(app, viewport):
    page = app(viewport, hash="#/finance")
    for tab in FINANCE_TABS:
        page.locator(f".k-tab:visible:has-text('{tab}')").click()
        page.wait_for_function(
            "(t) => [...document.querySelectorAll('.k-tab[aria-selected=true]')].some((e) => e.offsetParent && e.textContent.trim() === t)",
            arg=tab,
        )
        page.wait_for_timeout(300)
        s = _finance_state(page)
        assert s["tabs"] == FINANCE_TABS and s["on"] == tab and s["fit"] and s["overflow"] <= 0, (tab, s)
    for hash_, (tab, title) in TOOL_ROUTES.items():
        go(page, hash_)
        s = _finance_state(page)
        assert page.evaluate("location.hash") == hash_ and s["on"] == tab and s["title"].endswith(title), (
            hash_,
            s,
        )
    for old, new in [
        ("#/finance/more", "#/finance/more"),
        ("#/life/budget/bills", "#/finance/bills"),
        ("#/life/money/goals", "#/finance/goals"),
    ]:
        go(page, old)
        assert page.evaluate("location.hash") == new
    assert not page.locator("text=Couldn't load").count()
    assert page.problems == []


def test_auto_sync_setup_cards(app):
    page = app("mobile", hash="#/finance/sync")
    page.wait_for_selector("#view .sync-notify")
    assert (
        "Android app only" in page.locator("#view .sync-status").inner_text()
        or "Open in the Meowfee app" in page.locator("#view .sync-status").inner_text()
    )
    assert page.locator("#view .sync-wallet").count() == 3
    page.locator("#view .sync-email button:has-text('Turn on Auto-Sync')").click()
    page.wait_for_selector("#view .sync-email .k-row, #view .sync-email button:has-text('Copy private link')")
    assert page.locator("#view .sync-drop input[type=file]").count() == 1
    # map TNG eWallet's alerts to the TNG app, and follow its balance
    page.locator("#view").get_by_label("App that sends TNG eWallet's alerts").select_option("tng")
    page.locator("#view").get_by_label("Auto-update TNG eWallet's balance").evaluate("(e) => e.click()")
    page.wait_for_timeout(600)
    go(page, "#/finance")
    page.locator("#view .sync-pill").click()
    page.wait_for_timeout(700)
    assert page.evaluate("location.hash") == "#/finance/sync"
    assert page.locator("#view").get_by_label("App that sends TNG eWallet's alerts").input_value() == "tng"
    assert page.locator("#view").get_by_label("Auto-update TNG eWallet's balance").is_checked()
    assert page.problems == []


def _link_partner(server, account):
    """A partner, Lee, linked to this space, with a bank, an e-wallet and a visible lunch of their own."""
    import uuid

    import httpx

    c = httpx.Client(base_url=server, headers={"x-meowfee": "1"}, timeout=10)
    r = c.post("/api/register", json={"username": "e2ep" + uuid.uuid4().hex[:10], "password": "tulip-garden-42",
                                      "display_name": "Lee", "accept_terms": True})  # fmt: skip
    assert r.status_code == 200, r.text
    got = account["client"].post("/api/couple/code").json()
    code = got.get("code") or got.get("invite_code") or (got.get("couple") or {}).get("invite_code")
    assert c.post("/api/couple/join", json={"code": code}).status_code == 200
    mk = lambda kind, data: c.post(f"/api/items/{kind}", json=data).raise_for_status().json()  # noqa: E731
    rhb = mk("account", {"name": "Lee RHB", "type": "bank", "opening": 500, "private": False})
    mk("account", {"name": "Lee Boost", "type": "ewallet", "opening": 50, "private": False})
    mk(
        "expense",
        {
            "type": "expense",
            "amount": 9,
            "title": "Lee lunch",
            "cat": "Food",
            "account": rhb["id"],
            "split": "mine",
        },
    )
    return c


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_partner_money_is_view_only_and_never_in_my_pickers(app, server, account, viewport):
    partner = _link_partner(server, account)
    page = app(viewport, hash="#/finance")
    theirs = ("Lee RHB", "Lee Boost")
    # Add Expense / Income / Transfer: only my wallets, never Lee's
    open_sheet(page)
    for kind in ("Expense", "Income", "Transfer"):
        page.locator(
            f".tx-sheet button:has-text('{kind}'), .tx-sheet [role=radio]:has-text('{kind}')"
        ).first.click()
        page.wait_for_timeout(200)
        text = page.locator(".tx-sheet").inner_text()
        assert "Maybank" in text and not any(n in text for n in theirs), (kind, text)
    page.keyboard.press("Escape")
    page.wait_for_selector(".sheet-bg", state="detached")

    # Auto-Sync: only my wallets can be mapped or follow alerts
    go(page, "#/finance/sync")
    page.wait_for_selector("#view .sync-wallet")
    assert page.locator("#view .sync-wallet").count() == 3
    assert not any(n in page.locator("#view .sync-wallets").inner_text() for n in theirs)

    # Wealth: Lee's account is listed (badged), opens view only; mine can import a statement
    go(page, "#/finance/wealth")
    page.locator("#view .k-row:has-text('Lee RHB')").first.click()
    page.wait_for_selector(".sheet-bg.open")
    sheet = page.locator(".sheet-bg.open").inner_text()
    assert "View only" in sheet and "Lee's" in sheet
    for word in ("Edit", "Import a statement", "Update the balance", "Archive"):
        assert word not in sheet, (word, sheet)
    page.keyboard.press("Escape")
    page.wait_for_selector(".sheet-bg", state="detached")
    page.locator("#view .k-row:has-text('Maybank')").first.click()
    page.locator(".sheet-bg.open button:has-text('Import a statement')").click()
    page.wait_for_selector(".sheet-bg.open select")
    options = page.evaluate(
        "[...document.querySelectorAll('.sheet-bg.open select option')].map((o) => o.textContent)"
    )
    assert any("Maybank" in o for o in options) and not any(n in o for o in options for n in theirs), options
    page.keyboard.press("Escape")
    page.wait_for_selector(".sheet-bg", state="detached")

    # Activity: Lee's lunch shows, and opens read-only (no Edit, Delete or Save)
    go(page, "#/finance/tx")
    page.locator("#view .ledger-row:has-text('Lee lunch')").first.click()
    page.wait_for_selector(".sheet-bg.open [data-view-only]")
    sheet = page.locator(".sheet-bg.open")
    assert "View only" in sheet.inner_text()
    assert sheet.locator("button:has-text('Delete'), button:has-text('Edit'), .tx-save").count() == 0
    assert page.problems == []
    partner.close()
