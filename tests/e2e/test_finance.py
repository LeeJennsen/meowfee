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
    page.locator(".k-tab:visible:has-text('Insights')").click()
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
