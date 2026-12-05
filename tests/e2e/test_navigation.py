"""The shell in a real browser: the five tabs, the avatar menu, Back, deep links, and every
main screen in light, dark and holiday themes on a phone and a desktop."""

import pytest

from .conftest import VIEWPORTS, go

pytestmark = pytest.mark.e2e

TABS = ["today", "together", "finance", "life", "play"]


def tab_state(page):
    return page.evaluate(
        """() => ({ hash: location.hash, title: document.querySelector('.appbar .title')?.textContent.trim(),
                    lit: [...document.querySelectorAll('[aria-current=page]')].filter((e) => e.closest('.tabbar, .rail')).map((e) => e.dataset.k),
                    fabs: [...document.querySelectorAll('#fab-layer .fab')].filter((f) => !f.hidden && f.getBoundingClientRect().width > 0).length })"""
    )


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
def test_tabs_light_up_title_and_no_leftover_buttons(app, viewport):
    page = app(viewport)
    bar = ".tabbar" if viewport == "mobile" else ".rail"
    for k in TABS:
        page.locator(f"{bar} a[data-k={k}]").click()
        page.wait_for_timeout(600)
        if k == "finance":  # its + arrives with the page, which can take a moment on a cold start
            page.wait_for_selector("#fab-layer .fab:not([hidden])", timeout=5000)
        s = tab_state(page)
        assert s["hash"] == f"#/{k}"
        assert s["lit"] and set(s["lit"]) == {k}, s
        assert s["title"].lower() == k, s
        # Only Finance has a + of its own among the tabs: none may leak onto another tab.
        assert s["fabs"] == (1 if k == "finance" else 0), (k, s)
    assert page.problems == []


def test_retapping_the_tab_scrolls_to_the_top(app):
    page = app("mobile", hash="#/life")
    page.mouse.wheel(0, 1600)
    page.wait_for_timeout(400)
    assert page.evaluate("scrollY") > 200
    page.locator(".tabbar a[data-k=life]").click()
    page.wait_for_function("scrollY === 0", timeout=3000)
    assert page.evaluate("location.hash") == "#/life"


def test_avatar_menu_back_closes_only_it_and_menu_pages_light_no_tab(app):
    page = app("mobile", hash="#/finance")
    page.locator(".appbar .me-btn").click()
    page.wait_for_selector(".sheet-bg.open .profile-menu")
    page.go_back()
    page.wait_for_selector(".sheet-bg", state="detached")
    assert page.evaluate("location.hash") == "#/finance"
    # Settings, Tools, Updates… come from the menu: no tab claims them.
    page.locator(".appbar .me-btn").click()
    page.locator(".profile-menu a[href='#/settings']").first.click()
    page.wait_for_timeout(700)
    s = tab_state(page)
    assert s["hash"] == "#/settings" and s["lit"] == [], s
    assert page.problems == []


def test_back_closes_the_top_sheet_and_keeps_the_scroll(app):
    page = app("mobile", hash="#/finance")
    page.mouse.wheel(0, 300)
    page.wait_for_timeout(300)
    y = page.evaluate("scrollY")
    page.locator("#fab-layer .fab").click()
    page.wait_for_selector(".sheet-bg.open .tx-sheet")
    page.go_back()
    page.wait_for_selector(".sheet-bg", state="detached")
    assert page.evaluate("location.hash") == "#/finance"
    assert abs(page.evaluate("scrollY") - y) < 4


@pytest.mark.parametrize(
    "old, new",
    [
        ("#/home", "#/today"),
        ("#/wellbeing/water", "#/life/water"),
        ("#/plans/calendar", "#/life/calendar"),
        ("#/plans/calendar/alarms", "#/life/calendar/alarms"),
        ("#/life/budget", "#/finance"),
        ("#/life/diary", "#/life/notes/diary"),
        ("#/today/alarms", "#/life/calendar/alarms"),
        ("#/life/weather", "#/today/weather"),
        ("#/chat/partner", "#/chat/partner"),
        ("#/pet", "#/pet"),
    ],
)
def test_old_links_widgets_and_notifications_land_on_their_page(app, old, new):
    page = app("mobile", hash=old)
    page.wait_for_timeout(500)
    assert page.evaluate("location.hash") == new
    assert page.evaluate("history.length") <= 2  # a redirect replaces, it doesn't stack


SCREENS = [
    "#/today",
    "#/together",
    "#/finance",
    "#/life",
    "#/play",
    "#/settings",
    "#/pet",
    "#/finance/insights",
    "#/finance/plan",
    "#/finance/wealth",
    "#/finance/sync",
]


@pytest.mark.parametrize("viewport", ["mobile", "desktop"])
@pytest.mark.parametrize("mode", ["light", "dark", "holiday"])
def test_every_main_screen_fits_and_layers_stay_apart(app, viewport, mode):
    page = app(viewport, mode)
    for h in SCREENS:
        go(page, h)
        r = page.evaluate(
            """() => {
              const vis = (e) => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
              const hit = (a, b) => { const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(); return x.left < y.right && x.right > y.left && x.top < y.bottom && x.bottom > y.top; };
              const fab = [...document.querySelectorAll('#fab-layer .fab')].find(vis);
              const nav = document.querySelector('.tabbar');
              const z = (sel) => { const e = document.querySelector(sel); return e ? Number(getComputedStyle(e).zIndex) : null; };
              // the holiday / ambient layers never take a tap
              const blocking = [...document.querySelectorAll('.fx-canvas, .fx-overlay, .ambient, [class*=season]')]
                .filter((e) => vis(e) && getComputedStyle(e).position === 'fixed' && getComputedStyle(e).pointerEvents !== 'none').length;
              return { overflow: document.scrollingElement.scrollWidth - innerWidth, title: document.querySelector('.appbar .title')?.textContent,
                       fabOnNav: !!(fab && nav && vis(nav) && hit(fab, nav)), blocking, mode: document.documentElement.dataset.mode,
                       season: document.documentElement.dataset.season || '', zNav: z('.tabbar'), zFab: z('#fab-layer .fab') };
            }"""
        )
        assert r["overflow"] <= 0, (h, r)
        assert r["title"], (h, r)
        assert not r["fabOnNav"], (h, r)
        assert r["blocking"] == 0, (h, r)
        assert r["mode"] == ("dark" if mode == "dark" else "light")
        if mode == "holiday":
            assert r["season"] == "christmas"
        if r["zFab"] is not None and r["zNav"] is not None:
            assert r["zFab"] > r["zNav"]
    assert page.problems == []


def test_today_fits_a_phone_with_five_tabs_and_a_small_docked_pet(browser, server, account):
    """390 × 844 with motion on (the fixture reduces motion, which keeps pets off): nothing wider
    than the screen, Search and the avatar inside it, all five tabs shown, the pet ≤ 64px and
    clear of the tab bar and every button."""
    ctx = browser.new_context(**VIEWPORTS["mobile"])
    ctx.add_cookies(account["cookies"])
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(server) else r.abort())
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(server + "/#/today")
    page.wait_for_selector(".appbar .title")
    page.wait_for_selector(".cat", state="attached", timeout=8000)
    page.wait_for_timeout(2500)  # let the 3D pet load and the cat settle
    r = page.evaluate(
        """() => {
          const box = (e) => e.getBoundingClientRect();
          const hit = (x, y) => x.left < y.right && x.right > y.left && x.top < y.bottom && x.bottom > y.top;
          const cat = document.querySelector('.cat'), cb = box(cat);
          const buttons = [...document.querySelectorAll('.tabbar a, .appbar button, #fab-layer .fab')].filter((e) => box(e).width > 0);
          return { sw: document.documentElement.scrollWidth, iw: innerWidth,
                   right: [...document.querySelectorAll('.appbar .search-btn, .appbar .me-btn')].map((e) => box(e).right),
                   tabs: [...document.querySelectorAll('.tabbar .tab')].map((t) => { const b = box(t);
                     return [t.querySelector('.l').textContent, b.left >= 0 && b.right <= innerWidth && b.width >= 44 && b.height >= 44]; }),
                   cat: { h: cb.height, w: cb.width, pe: getComputedStyle(cat).pointerEvents }, catOnButton: buttons.filter((b) => hit(cb, box(b))).map((b) => b.className),
                   petCanvas: [...document.querySelectorAll('canvas.pet3d')].map((c) => box(c).width) };
        }"""
    )
    assert r["sw"] == r["iw"] == 390, r
    assert r["right"] and all(x <= r["iw"] for x in r["right"]), r
    assert [t for t, _ in r["tabs"]] == ["Today", "Together", "Finance", "Life", "Play"] and all(
        ok for _, ok in r["tabs"]
    ), r
    assert r["cat"]["h"] <= 64 and r["cat"]["w"] <= 64 and r["cat"]["pe"] == "none", r
    assert r["catOnButton"] == [], r
    assert all(w <= 120 for w in r["petCanvas"]), r
    # the Today pet card's quick toggle hides it
    page.locator(".screen-pet-toggle").click()
    page.wait_for_timeout(300)
    assert page.locator(".cat").count() == 0 and "Off" in page.locator(".screen-pet-toggle").inner_text()
    assert errors == []
    ctx.close()
