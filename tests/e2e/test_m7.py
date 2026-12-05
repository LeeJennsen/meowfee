"""Milestone 7 in a real browser: the 3D pet never drops to its 2D drawing (room actions,
leaving Talk), Style previews every outfit and accessory on your pet, Visit lists and opens
friends' pets as well as your partner's, the Finance overview stays tight, and the chat
composer sits right on the tab bar."""

import uuid

import httpx
import pytest

from .conftest import H, go

pytestmark = pytest.mark.e2e

# Watches every frame: is a pet's 2D drawing ever visible while 3D (WebGL) is on?
WATCH_2D = """() => { window.__flash2d = []; const seen = window.__flash2d;
  const vis = (e) => { if (!e || !e.isConnected) return false; const r = e.getBoundingClientRect(); if (!r.width) return false;
    for (let n = e; n && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n); if (s.visibility === 'hidden' || s.opacity === '0' || s.display === 'none') return false; }
    return true; };
  const sel = '.rpet > svg, .pet-sprite > svg, .pet-preview > svg, .tc-wrap .tc-svg';
  const tick = () => { for (const e of document.querySelectorAll(sel)) if (vis(e)) seen.push(e.parentElement.className); requestAnimationFrame(tick); };
  requestAnimationFrame(tick); }"""


def _person(server, name):
    c = httpx.Client(base_url=server, headers=H, timeout=10)
    u = name + uuid.uuid4().hex[:8]
    r = c.post(
        "/api/register",
        json={
            "username": u,
            "password": "tulip-garden-42",
            "display_name": name.title(),
            "accept_terms": True,
        },
    )
    assert r.status_code == 200, r.text
    c.post("/api/couple")
    return c


def _befriend(a, b):
    ida, idb = a.get("/api/me").json()["user"]["id"], b.get("/api/me").json()["user"]["id"]
    a.get("/api/social/me"), b.get("/api/social/me")
    a.post(f"/api/social/friends/{idb}/request")
    assert b.post(f"/api/social/friends/{ida}/accept").json().get("friend") == "friends"
    return idb


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_room_actions_and_leaving_talk_never_flash_the_2d_pet(app, viewport):
    page = app(viewport, hash="#/pet")
    page.wait_for_function(
        "document.querySelector('.rpet[data-has3d]') && document.querySelector('.pet-head .pet-sprite[data-has3d]')",
        timeout=10000,
    )
    head = page.evaluate_handle("document.querySelector('.pet-head .pet-sprite canvas.pet3d')")
    page.evaluate(WATCH_2D)
    for label in ["Cuddle", "Sleep", "Wake up"]:
        page.locator(".pet-actions .pet-act", has_text=label).first.click()
        page.wait_for_timeout(900)
    # the header pet kept its canvas through every refresh (moved, not rebuilt)
    assert page.evaluate("(c) => c.isConnected", head)
    go(page, "#/pet/talk")
    page.wait_for_function("document.querySelector('.tc-3d[data-has3d]')", timeout=10000)
    go(page, "#/pet")
    page.wait_for_function("document.querySelector('.rpet[data-has3d]')", timeout=10000)
    assert page.evaluate("window.__flash2d") == []
    assert page.problems == []


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_style_previews_outfits_accessories_and_sets(app, viewport):
    page = app(viewport, hash="#/pet/style")
    page.wait_for_selector(".style-tabs")
    page.wait_for_selector(".set-grid .set-card .art svg")
    for tab in ["🎀 Accessories", "👕 Outfits"]:
        page.get_by_role("tab", name=tab).click()
        page.wait_for_selector(".look-grid .look-card .art svg")
        n = page.evaluate(
            "[...document.querySelectorAll('.look-grid .look-card')].filter((c) => c.querySelector('.art svg')).length"
        )
        assert n >= 3
        page.locator(".look-card:not(.on)").first.click()
        page.wait_for_selector(".look-card.on")
    page.wait_for_function("document.querySelector('.pet-preview[data-has3d]')", timeout=10000)
    assert page.evaluate("document.scrollingElement.scrollWidth <= innerWidth")
    assert page.problems == []


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_visit_lists_and_opens_friends_pets(app, account, server, viewport):
    me = account["client"]
    friend = _person(server, "fern")
    friend.post("/api/pet/looks", json={"name": "Biscuit"})
    friend.get("/api/pet")
    _befriend(me, friend)
    page = app(viewport, hash="#/pet/visit")
    page.wait_for_selector(".pet-visit-card")
    card = page.locator(".pet-visit-card", has_text="Fern")
    assert card.count() == 1
    card.click()
    page.wait_for_selector(".pet-visit-info h3:has-text('Fern')")
    page.wait_for_selector(".room-wrap .rpet")
    page.locator(".pet-act", has_text="Say hi").click()
    page.wait_for_timeout(500)
    assert page.locator(".pet-act", has_text="over").count() == 0  # sending yours to stay is for partners
    assert page.evaluate("document.scrollingElement.scrollWidth <= innerWidth")
    assert page.problems == []
    friend.close()


def test_chat_composer_sits_on_the_tab_bar(app):
    page = app("mobile", hash="#/chat")
    page.get_by_text("Notes").first.click()
    page.wait_for_selector(".composer")
    gap = page.evaluate(
        "document.querySelector('.tabbar').getBoundingClientRect().top - document.querySelector('.composer').getBoundingClientRect().bottom"
    )
    assert 0 <= gap <= 12, gap
    assert page.problems == []


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_finance_overview_rows_are_tight(app, viewport):
    page = app(viewport, hash="#/finance")
    page.wait_for_selector(".cmd-bva-row")
    rows = page.evaluate(
        "[...document.querySelectorAll('.cmd-bva-row')].map((r) => r.getBoundingClientRect().height)"
    )
    assert rows and max(rows) <= 72, rows
    assert page.evaluate("document.scrollingElement.scrollWidth <= innerWidth")
    assert page.problems == []
