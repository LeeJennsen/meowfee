"""Today, Together, Life and Play in a real browser: the briefing's one-tap actions, writing in
chat, ticking a habit, caring for the pet."""

import pytest

from .conftest import go

pytestmark = pytest.mark.e2e


def test_today_briefing_ticks_a_habit_and_marks_a_bill_paid_inline(app):
    page = app("mobile", hash="#/today")
    brief = page.locator(".briefing")
    brief.wait_for()
    assert "0 of 1 habits done" in brief.inner_text()
    tick = brief.locator(".brief-tick").first
    tick.click()
    page.wait_for_function(
        "document.querySelector('.briefing').innerText.includes(\"All of today's habits done\")"
    )
    assert brief.locator(".brief-tick").first.get_attribute("aria-pressed") == "true"
    # the row label still opens the item
    assert brief.locator(".brief-link:has-text('Electricity')").get_attribute("href") == "#/finance/bills"
    brief.locator(".brief-act:has-text('Paid')").click()
    page.locator("#toasts .toast:has-text('Electricity')").wait_for()
    page.wait_for_function("!document.querySelector('.briefing').innerText.includes('Electricity')")
    page.locator("#toasts button:has-text('Undo')").click()
    page.wait_for_function(
        "document.querySelector('.briefing').innerText.includes('Electricity')", timeout=6000
    )
    assert page.problems == []


def test_together_switches_pages_from_one_bar_and_writes_a_note(app):
    page = app("mobile", hash="#/together")
    bar = page.locator("#view .subnav")
    assert [t.strip() for t in bar.locator(".subnav-pill").all_inner_texts()][:4] == [
        "Chats",
        "Rooms",
        "My places",
        "Friends",
    ]
    for key in ["rooms", "map", "friends"]:
        bar = page.locator("#view .subnav")
        bar.locator(f"a[data-k={key}]").click()
        page.wait_for_timeout(800)
        assert page.evaluate("location.hash") == f"#/{key}"
        assert page.locator("#view .subnav a[aria-current=page]").get_attribute("data-k") == key
    go(page, "#/chat/notes")
    box = page.locator("textarea:visible").first
    box.fill("e2e note: milk")
    page.locator("button[aria-label*='Send' i]:visible").first.click()  # (Enter is a new line on a phone)
    page.wait_for_function("document.body.innerText.includes('e2e note: milk')")
    assert page.problems == []


def test_life_habit_toggle(app):
    page = app("mobile", hash="#/life/habits")
    page.locator("#view .k-act:has-text('Mark done')").first.click()
    page.wait_for_function("document.querySelector('#view').innerText.includes('Done')")
    assert page.problems == []


def test_life_sections_bar_jumps_to_a_part(app):
    page = app("mobile", hash="#/life")
    page.locator("#view .subnav .subnav-pill:has-text('Plans')").click()
    page.wait_for_timeout(900)
    top = page.evaluate("document.getElementById('hub-plans').getBoundingClientRect().top")
    assert 0 < top < 260, top
    assert (
        page.locator("#view .subnav .subnav-pill:has-text('Plans')").get_attribute("aria-pressed") == "true"
    )


def test_play_pet_action(app):
    page = app("mobile", hash="#/pet")
    page.locator("#view .pet-act:has-text('Cuddle')").click()
    page.wait_for_timeout(800)
    assert page.problems == []
    go(page, "#/play")
    assert [t.strip() for t in page.locator("#view .subnav .subnav-pill").all_inner_texts()] == [
        "Pet",
        "Discover",
        "Games",
    ]


def test_daily_log_offers_period_chips_only_after_consent(app, account):
    """Regression: the daily log showed Period flow chips before cycle tracking was turned on and
    agreed to, and every tap was refused by the server (403 "Turn on cycle tracking first")."""
    page = app("mobile", hash="#/today")
    page.locator("#view button:visible:has-text('Dizziness')").first.click()
    page.wait_for_timeout(800)
    assert page.locator("#view .chip:visible", has_text="Spotting").count() == 0
    # consent is recorded by the server, the way the Period tool turns tracking on
    account["client"].post("/api/cycle/tracking", json={"on": True}).raise_for_status()
    page.reload()
    page.locator("#view .chip:visible", has_text="Light").first.click()
    page.locator("#view .chip.on:visible", has_text="Light").first.wait_for()
    assert page.problems == []
