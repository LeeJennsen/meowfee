"""Milestone 8 in a real browser: the Together pill bar comes back after a chat, Tax Reliefs
read across (not one word per line), and pots linked to a budget category count in Budget
vs. Actual and Safe-to-Spend."""

import pytest

pytestmark = pytest.mark.e2e

SUBNAV = """() => { const n = document.querySelector('nav.subnav[aria-label="Together"]');
  if (!n || !n.checkVisibility()) return null;
  return [...n.querySelectorAll('.subnav-pill')].map((p) => p.textContent.trim()); }"""


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
@pytest.mark.parametrize("how", ["history", "button"])
def test_leaving_a_chat_brings_back_the_together_bar(app, viewport, how):
    page = app(viewport, hash="#/together")
    page.wait_for_function(f"({SUBNAV})()")
    assert "Chats" in page.evaluate(SUBNAV)
    page.get_by_text("Notes").first.click()
    page.wait_for_selector(".composer")
    page.wait_for_timeout(400)
    if how == "history":
        page.go_back()
    elif viewport == "mobile":  # (a computer shows the list beside the chat: no back button)
        page.locator(".chat-back").first.click()
    else:  # a computer: leave the chat by the rail's Together link
        page.locator(".rail a[data-k='together']").click()
    page.wait_for_timeout(900)
    # wherever you land (#/together, or the old #/chat list) the Together bar is there
    page.wait_for_function(f"({SUBNAV})()", timeout=5000)
    assert page.evaluate(SUBNAV)[0] == "Chats"
    assert page.problems == []


# Each relief's title block: its width, and the widest single line (a 1-word-per-line column is narrow and tall).
RELIEFS = """() => [...document.querySelectorAll('li.relief')].filter((li) => li.checkVisibility()).map((li) => {
  const g = li.querySelector('.grow'), b = g.querySelector('b'), r = g.getBoundingClientRect(), br = b.getBoundingClientRect();
  const lh = parseFloat(getComputedStyle(b).lineHeight) || 20;
  return { label: b.textContent, w: Math.round(r.width), lines: Math.round(br.height / lh) }; })"""


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_tax_reliefs_read_across_not_one_word_per_line(app, account, viewport):
    c = account["client"]
    c.post("/api/items/salary", json={"basic": 8000, "country": "MY", "reliefs": {}}).raise_for_status()
    page = app(viewport, hash="#/finance/pay")
    page.wait_for_selector("li.relief")
    for d in page.locator("details:not([open]) > summary").all()[:3]:
        d.click()
    rows = page.evaluate(RELIEFS)
    assert rows, "no reliefs shown"
    narrow = [x for x in rows if x["w"] < 140 or x["lines"] > 2]
    assert narrow == [], narrow[:5]
    assert page.evaluate("document.scrollingElement.scrollWidth <= innerWidth")
    assert page.problems == []


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_a_pot_linked_to_a_budget_counts_in_budget_vs_actual_and_safe_to_spend(app, account, viewport):
    from datetime import date

    c, bank = account["client"], account["wallets"]["bank"]
    mk = lambda kind, data: c.post(f"/api/items/{kind}", json=data).raise_for_status().json()  # noqa: E731
    mk("budget", {"cat": "Travel", "amount": 1000})
    pot = mk("goal", {"title": "Bali trip", "target": 3000, "budget_cat": "Travel"})
    mk("goal", {"title": "Rainy day", "target": 5000})  # not linked: changes no budget
    # yesterday (the daily pace counts from the start of today), unless that's last month
    d = date.today()
    today = (d.replace(day=d.day - 1) if d.day > 1 else d).isoformat()
    mk("expense", {"type": "transfer", "amount": 300, "goal": pot["id"], "account": bank["id"], "cat": "Savings",
                   "title": "To Bali trip", "date": today, "split": "mine"})  # fmt: skip
    page = app(viewport, hash="#/finance")
    page.wait_for_selector(".cmd-bva-row")
    row = page.locator(".cmd-bva-row", has_text="Travel")
    assert row.count() == 1
    text = row.inner_text()
    assert "300.00" in text and "1,000.00" in text, text
    assert "700.00" in page.locator(".cmd-left").inner_text()  # Budget Left
    # Safe-to-Spend paces what's left of the budget: less a day with the pot counted than without
    pace_n = "() => parseFloat((document.querySelector('.cmd-pace-n')?.firstChild?.textContent || '').replace(/[^0-9.]/g, ''))"
    linked = page.evaluate(pace_n)
    c.patch(f"/api/items/goal/{pot['id']}", json={"budget_cat": None}).raise_for_status()
    page.reload()
    page.wait_for_selector(".cmd-pace-n")
    unlinked = page.evaluate(pace_n)
    if d.day > 1:
        assert linked < unlinked, (linked, unlinked)
    c.patch(f"/api/items/goal/{pot['id']}", json={"budget_cat": "Travel"}).raise_for_status()
    page.reload()
    page.wait_for_selector(".cmd-bva-row")
    # Plan › Budgets counts it too, and links across to the pots page (and back)
    page.evaluate("location.hash = '#/finance/plan'")
    page.wait_for_selector(".k-helper a[href='#/finance/envelopes']")
    page.click(".k-helper a[href='#/finance/envelopes']")
    page.wait_for_selector(".env-helper")
    assert "linked pots sync with your monthly budget" in page.locator(".env-helper").inner_text()
    assert "Bali trip → Travel" in page.locator(".env-helper").inner_text()
    assert page.locator(".env-helper a[href='#/finance/plan']").count() == 1
    assert page.problems == []
