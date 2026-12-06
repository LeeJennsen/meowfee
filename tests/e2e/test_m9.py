"""Milestone 9 in a real browser: "Total balance" sits next to its eye, Auto-Sync offers Ryt Bank
and turns your own DuitNow transfers into transfers, and a newer Android release shows the
"New Meowfee APK Update Available" banner."""

import pytest

from .conftest import go

pytestmark = pytest.mark.e2e

# Space between the "Total balance" label and the eye icon drawn beside it.
EYE_GAP = """() => { const top = document.querySelector('.cmd-hero-top'); if (!top || !top.checkVisibility()) return null;
  const l = top.querySelector('small').getBoundingClientRect(), i = (top.querySelector('.cmd-eye svg') || top.querySelector('.cmd-eye')).getBoundingClientRect();
  const card = top.parentElement.getBoundingClientRect();
  return { gap: Math.round(i.left - l.right), dy: Math.round(Math.abs((i.top + i.bottom) / 2 - (l.top + l.bottom) / 2)),
           eyeRight: Math.round(card.right - i.right) }; }"""


@pytest.mark.parametrize("mode", ["light", "dark", "holiday"])
@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_total_balance_and_its_eye_sit_together(app, account, viewport, mode):
    c = account["client"]
    c.post("/api/items/account", json={"name": "Maybank", "type": "bank", "opening": 1200}).raise_for_status()
    page = app(viewport, mode=mode, hash="#/finance/overview")
    page.wait_for_function(f"({EYE_GAP})()")
    g = page.evaluate(EYE_GAP)
    assert 0 <= g["gap"] <= 24, g  # right beside the label, not across the card
    assert g["dy"] <= 4, g  # on the same line
    assert g["eyeRight"] > 60, g  # not pushed to the card's far edge
    assert page.evaluate("document.scrollingElement.scrollWidth <= innerWidth")
    assert page.problems == []


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_auto_sync_offers_ryt_bank_and_pairs_own_transfers(app, account, viewport):
    c = account["client"]
    c.post(
        "/api/items/fincfg", json={"base_currency": "MYR", "own_names": ["Lee Jennsen"]}
    ).raise_for_status()
    ryt = c.post(
        "/api/items/account", json={"name": "Ryt", "type": "bank", "inst": "ryt", "opening": 100}
    ).json()
    tng = c.post(
        "/api/items/account", json={"name": "TNG", "type": "ewallet", "inst": "tng", "opening": 10}
    ).json()
    c.post("/api/capture/link", json={}).raise_for_status()
    sent = c.post(
        "/api/capture/paste",
        json={
            "text": "Transfer settled! You've sent RM5.00 to LEE JENNSEN using your Main Account.",
            "account": ryt["id"],
        },
    ).json()
    assert sent["added"] and sent["type"] == "transfer"
    got = c.post(
        "/api/capture/paste",
        json={
            "text": "You've received money! LEE JENNSEN has transferred RM 5.00 to you.",
            "account": tng["id"],
        },
    ).json()
    assert got["paired"] == sent["id"]
    tx = [x for x in c.get("/api/items/expense").json() if x.get("captured")]
    assert [(x["type"], x["account"], x["to_account"]) for x in tx] == [("transfer", ryt["id"], tng["id"])]

    page = app(viewport, hash="#/finance/sync")
    page.wait_for_selector("select.sync-map")
    options = page.evaluate(
        "[...document.querySelector('select.sync-map').options].map((o) => o.textContent)"
    )
    assert "Ryt Bank" in options
    assert page.locator(".sync-own-names input").input_value() == "Lee Jennsen"
    page.get_by_text("Own transfer paired").first.wait_for()
    # neither wallet of the transfer says "Not synced yet"
    walls = dict(
        page.evaluate(
            "[...document.querySelectorAll('.sync-wallet-h')].map((w) => [w.querySelector('b').textContent, w.querySelector('small').textContent])"
        )
    )
    assert "Not synced yet" not in walls["Ryt"] and "Not synced yet" not in walls["TNG"], walls
    assert page.evaluate("document.scrollingElement.scrollWidth <= innerWidth")
    assert page.problems == []


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_newer_apk_release_shows_the_update_banner(app, viewport):
    page = app(viewport, hash="#/today")
    page.wait_for_selector(
        "[data-apk-slot]", state="attached"
    )  # Today has drawn (the check runs after start-up)
    assert page.locator(".apk-banner").count() == 0
    # what the Android app's update check hands over when the server's newest tag is newer
    page.evaluate(
        """async () => (await import('/static/js/app/apkupdate.js')).onNewApk(
             { installed: '1.25.1', version: '1.25.2', url: 'https://meowfee.com/download/meowfee.apk' })"""
    )
    banner = page.locator(".apk-banner")
    banner.wait_for()
    assert "New Meowfee APK Update Available" in banner.inner_text()
    assert "v1.25.2" in banner.inner_text()
    assert banner.get_by_role("button", name="Download & Install").is_visible()
    assert page.evaluate("document.scrollingElement.scrollWidth <= innerWidth")
    # dismissed: gone, and stays gone for that version
    banner.get_by_role("button", name="Dismiss").click()
    assert page.locator(".apk-banner").count() == 0
    go(page, "#/finance/overview")
    go(page, "#/today")
    page.wait_for_selector("[data-apk-slot]", state="attached")
    assert page.locator(".apk-banner").count() == 0
    # an installed app that's already current shows nothing
    page.evaluate(
        """async () => (await import('/static/js/app/apkupdate.js')).onNewApk({ installed: '1.25.2', version: '1.25.2', url: '' })"""
    )
    assert page.locator(".apk-banner").count() == 0
    assert page.problems == []
