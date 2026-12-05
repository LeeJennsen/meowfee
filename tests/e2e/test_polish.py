"""Milestone 6 in a real browser: no sideways overflow anywhere in Finance, one clean SVG back
control per page, the Auto-Sync setup that fits a phone and proves itself, the chat search
pill, community photos and videos, map pins with photo and status, the 3D pet on Today, the
screen and the room, the Sets tab, and the holiday theme across the bars and pages."""

import httpx
import pytest

from .conftest import H, go

pytestmark = pytest.mark.e2e

FINANCE = ["overview", "tx", "plan", "wealth", "sync", "bills", "pay", "envelopes", "goals", "debts", "flow",
           "accounts", "invest", "insights", "reports", "fees", "live", "calc", "coach", "garden"]  # fmt: skip

# Anything wider than the window that isn't inside its own horizontal scroller is cut off.
CLIPPED = """() => { const W = innerWidth, out = [];
  for (const e of document.querySelectorAll('#view *, .sheet *')) {
    const r = e.getBoundingClientRect();
    if (!r.width || r.right <= W + 1 || getComputedStyle(e).position === 'fixed') continue;
    let p = e.parentElement, scroller = false;
    while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') { scroller = true; break; } p = p.parentElement; }
    if (!scroller) out.push(e.tagName + '.' + [...e.classList].join('.') + ' ' + Math.round(r.right));
  }
  return { scroll: document.scrollingElement.scrollWidth, W, clipped: out.slice(0, 5) }; }"""
BACKS = """() => ({ backs: [...document.querySelectorAll('.back-btn, .k-crumb, .chat-back')].filter((e) => e.checkVisibility()).length,
  typed: [...document.querySelectorAll('button, a')].filter((e) => e.checkVisibility() && /^\\s*[‹<←]\\s*$/.test(e.textContent)).length,
  svg: [...document.querySelectorAll('.back-btn')].filter((e) => e.checkVisibility()).every((e) => e.querySelector('svg')),
  small: [...document.querySelectorAll('.back-btn')].filter((e) => e.checkVisibility()).filter((e) => { const r = e.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).length })"""


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_finance_never_runs_past_the_edge(app, viewport):
    page = app(viewport, hash="#/finance/overview")
    for k in FINANCE:
        go(page, f"#/finance/{k}")
        r = page.evaluate(CLIPPED)
        assert r["scroll"] <= r["W"] and r["clipped"] == [], (k, r)
    assert page.problems == []


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_one_clean_svg_back_control(app, viewport):
    page = app(viewport, hash="#/today")
    for h in [
        "#/finance/bills",
        "#/finance/accounts",
        "#/life/health",
        "#/life/calendar",
        "#/settings",
        "#/pet/style",
        "#/pet/talk",
        "#/chat",
    ]:
        go(page, h)
        r = page.evaluate(BACKS)
        assert r["backs"] <= 1 and r["typed"] == 0 and r["svg"] and r["small"] == 0, (h, r)
    assert page.problems == []


def test_auto_sync_fits_a_phone_and_verifies_the_link(app, account):
    c = account["client"]
    assert c.post("/api/capture/link", json={}, headers=H).json()["on"]
    page = app("mobile", hash="#/finance/sync")
    page.wait_for_selector(".sync-notify")
    r = page.evaluate(CLIPPED)
    assert r["scroll"] <= r["W"] and r["clipped"] == [], r
    # a browser can't read notifications, but it can check the link reaches the server
    page.get_by_role("button", name="Check the server link").click()
    page.wait_for_function(
        "document.querySelector('.sync-test-note')?.textContent.includes('received')", timeout=8000
    )
    st = c.get("/api/capture").json()
    assert st["tested_from"] == "web" and st["events"][0]["result"] == "test"
    # the full setup sheet fits too (long links and codes wrap)
    page.locator(".sync").get_by_role("button", name="All capture options (iPhone, Tasker…)").click()
    page.wait_for_selector(".sheet-bg.open .autoadd .auto-on")
    r = page.evaluate(CLIPPED)
    assert r["clipped"] == [], r
    assert page.problems == []


def test_chat_search_is_one_rounded_pill(app):
    page = app("mobile", hash="#/chat")
    page.wait_for_selector(".inbox-search input")
    s = page.evaluate("""() => { const i = document.querySelector('.inbox-search input'), p = i.parentElement; i.focus();
      const ci = getComputedStyle(i), cp = getComputedStyle(p);
      return { inBorder: ci.borderTopWidth, inBg: ci.backgroundColor, inRadius: ci.borderTopLeftRadius, pillRadius: parseFloat(cp.borderTopLeftRadius), pillBorder: cp.borderTopWidth }; }""")
    assert s["inBorder"] == "0px" and s["inBg"] == "rgba(0, 0, 0, 0)" and s["inRadius"] == "0px", s
    assert s["pillRadius"] > 20 and s["pillBorder"] != "0px", s
    assert page.problems == []


def test_community_photos_and_videos_render(app, account, server):
    c = account["client"]
    from tests.test_server import PNG

    c.post("/api/social/join", json={"accept": True}, headers=H)
    photo = c.post(
        "/api/social/upload?kind=post", content=PNG, headers={**H, "content-type": "image/png"}
    ).json()
    video = c.post(
        "/api/social/upload?kind=post",
        content=b"\x1aE\xdf\xa3" + b"\x00" * 300,
        headers={**H, "content-type": "video/webm"},
    ).json()
    r = c.post(
        "/api/social/posts",
        json={"text": "media check", "files": [{"id": photo["id"]}, {"id": video["id"]}]},
        headers=H,
    )
    if (
        r.status_code == 403
    ):  # the community is off on this server: the media path is covered by the API tests
        pytest.skip("community is switched off")
    page = app("mobile", hash="#/community")
    page.wait_for_selector(".c-slide img", timeout=8000)
    page.wait_for_function(
        "[...document.querySelectorAll('.c-slide img')].some((i) => i.complete && i.naturalWidth > 0)",
        timeout=8000,
    )
    v = page.evaluate(
        "(() => { const v = document.querySelector('.c-slide video'); return v && { src: v.getAttribute('src'), inline: v.playsInline, preload: v.preload }; })()"
    )
    assert v and v["src"].startswith("/social/media/") and v["inline"] and v["preload"] == "metadata", v
    rng = httpx.get(server + v["src"], cookies=c.cookies, headers={"range": "bytes=0-9"})
    assert rng.status_code == 206


def test_map_pins_show_photo_frame_and_status(app):
    page = app("mobile", hash="#/today")
    assert (
        page.evaluate("""async () => typeof (await import('/static/js/map.js')).mapRoutes.map.render""")
        == "function"
    )
    # the pin markup itself: a frame with the photo (or initial) and the status bubble
    pin = (
        '<div class="leaflet-container"><div class="leaflet-marker-pane"><div class="map-mark has-status">'
        '<div class="map-status"><span class="map-status-e">☕</span><span class="map-status-t">Coffee</span></div>'
        '<div class="map-pin t-friend"><img class="av-img" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div>'
        '<div class="map-label"><span>Ana</span></div></div></div></div>'
    )
    page.evaluate(
        "(html) => { const d = document.createElement('div'); d.id = 'pin-test'; d.innerHTML = html; document.body.append(d); }",
        pin,
    )
    s = page.evaluate(
        """() => { const img = document.querySelector('#pin-test img'), pin = img.parentElement;
        const st = document.querySelector('#pin-test .map-status').getBoundingClientRect();
        const cs = getComputedStyle(pin);
            return { iw: img.getBoundingClientRect().width, pw: pin.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), round: getComputedStyle(pin).borderTopLeftRadius,
                 status: st.bottom <= pin.getBoundingClientRect().top + 6 }; }"""
    )
    assert abs(s["iw"] - s["pw"]) < 1.5 and s["round"] == "50%" and s["status"], s


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_pet_is_3d_on_today_room_and_screen_and_sets_tab_works(app, viewport):
    page = app(viewport, hash="#/today")
    page.wait_for_function("document.querySelector('.pet-home [data-has3d]')", timeout=10000)
    go(page, "#/pet")
    page.wait_for_function(
        "document.querySelector('.room-wrap [data-has3d], .rpet[data-has3d]')", timeout=10000
    )
    if page.evaluate("!!document.querySelector('.cat')"):
        page.wait_for_function(
            "[...document.querySelectorAll('.cat')].every((c) => c.dataset.has3d)", timeout=10000
        )
    go(page, "#/pet/style")
    page.wait_for_selector(".style-tabs")
    page.get_by_role("tab", name="✨ Sets").click()
    page.wait_for_selector(".set-grid .set-card")
    page.locator(".set-card").first.click()
    page.wait_for_selector(".set-card.on")
    page.get_by_role("tab", name="🎀 Accessories").click()
    page.wait_for_selector(".look-grid .look-card.on .art svg")
    assert page.evaluate(CLIPPED)["clipped"] == []
    assert page.problems == []


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_holiday_theme_reaches_the_bars_and_every_page(app, viewport):
    page = app(viewport, mode="holiday", hash="#/today")
    bar = ".tabbar" if viewport == "mobile" else ".rail"
    plain = page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas').trim()")
    for h in ["#/today", "#/finance/plan", "#/life", "#/pet"]:
        go(page, h)
        s = page.evaluate(f"""() => ({{ season: document.documentElement.dataset.season,
          motif: getComputedStyle(document.querySelector('.appbar'), '::after').maskImage || getComputedStyle(document.querySelector('.appbar'), '::after').webkitMaskImage,
          ribbon: getComputedStyle(document.querySelector('{bar}'), '::before').backgroundImage,
          bar: getComputedStyle(document.querySelector('{bar}')).backgroundColor, body: getComputedStyle(document.body).backgroundColor }})""")
        assert s["season"] == "christmas" and "svg" in s["motif"] and "gradient" in s["ribbon"], (h, s)
        assert s["bar"] != s["body"] or s["bar"] != plain, (h, s)
    assert page.problems == []
