"""Real-browser end-to-end tests (Playwright + Chromium) against a real `meowfee serve`.

Opt-in: they start a server and a browser, so a plain `pytest` skips them. Run them with

    uv run pytest tests/e2e --e2e            (or MEOWFEE_E2E=1 uv run pytest tests/e2e)

Chromium comes from `uv run playwright install chromium` (once). Each test gets a fresh
browser context, signed in as a freshly made account with a little data (three wallets,
a bill due tomorrow, a habit, a few transactions).
"""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
import uuid
from datetime import date, timedelta
from pathlib import Path

import httpx
import pytest

MOBILE = {
    "viewport": {"width": 390, "height": 844},
    "is_mobile": True,
    "has_touch": True,
    "device_scale_factor": 2,
}
DESKTOP = {"viewport": {"width": 1440, "height": 900}}
VIEWPORTS = {"mobile": MOBILE, "desktop": DESKTOP}


def pytest_addoption(parser):
    parser.addoption(
        "--e2e", action="store_true", default=False, help="run the real-browser tests in tests/e2e"
    )


def pytest_collection_modifyitems(config, items):
    if config.getoption("--e2e") or os.environ.get("MEOWFEE_E2E") == "1":
        return
    skip = pytest.mark.skip(reason="real-browser tests: run with --e2e (or MEOWFEE_E2E=1)")
    for item in items:
        if "e2e" in item.keywords:
            item.add_marker(skip)


def pytest_configure(config):
    config.addinivalue_line("markers", "e2e: real-browser end-to-end test (opt-in with --e2e)")


@pytest.fixture(scope="session")
def browser_type_launch_args(browser_type_launch_args):
    """WebGL in headless Chromium (software): the 3D pets are drawn as on a phone."""
    args = [
        *browser_type_launch_args.get("args", []),
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
    ]
    return {**browser_type_launch_args, "args": args}


@pytest.fixture(autouse=True)
def _bind():
    """The unit suite's autouse fixture (an in-process app per session) isn't needed here."""
    yield


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="session")
def server(tmp_path_factory):
    """A real server on a free port, with its own SQLite database, for the whole run."""
    tmp: Path = tmp_path_factory.mktemp("e2e")
    port = _free_port()
    env = {
        **os.environ,
        "MEOWFEE_ENV": "dev",
        "MEOWFEE_DATABASE_URL": f"sqlite+aiosqlite:///{tmp}/e2e.db",
        "MEOWFEE_MEDIA_DIR": str(tmp / "media"),
        "MEOWFEE_REGISTRATION": "open",
        "MEOWFEE_FX_URL": "",
        "MEOWFEE_MARKET_URL": "",
        "MEOWFEE_LOG_LEVEL": "WARNING",
        "MEOWFEE_SIGNUPS_PER_HOUR": "100000",
        "MEOWFEE_LOGINS_PER_10MIN": "100000",
        "MEOWFEE_JOINS_PER_HOUR": "100000",
        "MEOWFEE_API_PER_MINUTE": "1000000",
        "MEOWFEE_COMMUNITY": "true",
    }
    log = open(tmp / "server.log", "w")  # noqa: SIM115 (open for the server's whole life, closed below)
    proc = subprocess.Popen(
        [sys.executable, "-m", "meowfee", "serve", "--host", "127.0.0.1", "--port", str(port)],
        env=env, stdout=log, stderr=subprocess.STDOUT,
    )  # fmt: skip
    base = f"http://127.0.0.1:{port}"
    deadline = time.time() + 60
    while time.time() < deadline:
        try:
            if httpx.get(base + "/", timeout=1).status_code == 200:
                break
        except httpx.HTTPError:
            pass
        if proc.poll() is not None:
            raise RuntimeError(f"server exited: {(tmp / 'server.log').read_text()[-2000:]}")
        time.sleep(0.3)
    else:
        proc.kill()
        raise RuntimeError("server didn't start")
    yield base
    proc.terminate()
    try:
        proc.wait(10)
    except subprocess.TimeoutExpired:
        proc.kill()
    log.close()


H = {"x-meowfee": "1"}


@pytest.fixture
def account(server):
    """A new person with a space, three wallets, a bill due tomorrow, a habit and some spending."""
    c = httpx.Client(base_url=server, headers=H, timeout=10)
    name = "e2e" + uuid.uuid4().hex[:10]
    r = c.post(
        "/api/register",
        json={"username": name, "password": "tulip-garden-42", "display_name": "Sam", "accept_terms": True},
    )
    assert r.status_code == 200, r.text
    assert c.post("/api/couple").status_code == 200
    mk = lambda kind, data: c.post(f"/api/items/{kind}", json=data).raise_for_status().json()  # noqa: E731
    cash = mk("account", {"name": "Cash", "type": "cash"})
    bank = mk("account", {"name": "Maybank", "type": "bank"})
    tng = mk("account", {"name": "TNG eWallet", "type": "ewallet"})
    today = date.today()
    mk("recurring", {"type": "expense", "title": "Electricity", "amount": 120, "cat": "Bills", "every": "monthly",
                     "next": (today + timedelta(days=1)).isoformat(), "active": True, "account": bank["id"]})  # fmt: skip
    for amount, title, cat, acc in [
        (12.5, "Kopi", "Food", cash),
        (45, "Groceries", "Groceries", bank),
        (8, "Grab", "Transport", tng),
    ]:
        mk("expense", {"type": "expense", "amount": amount, "title": title, "cat": cat, "account": acc["id"],
                       "date": today.isoformat(), "split": "mine"})  # fmt: skip
    mk("habit", {"name": "Drink water", "emoji": "💧"})
    cookies = [
        {
            "name": k,
            "value": v,
            "domain": "127.0.0.1",
            "path": "/",
            "httpOnly": True,
            "secure": False,
            "sameSite": "Lax",
        }
        for k, v in c.cookies.items()
    ]
    yield {"name": name, "client": c, "cookies": cookies, "wallets": {"cash": cash, "bank": bank, "tng": tng}}
    c.close()


@pytest.fixture
def app(browser, server, account, request):
    """open(viewport="mobile"|"desktop", mode="light"|"dark"|"holiday", hash="#/today") → a page
    showing the app, signed in, with every console error and failed request collected in
    page.problems (each test asserts it stays empty)."""
    contexts = []

    def open_(viewport="mobile", mode="light", hash="#/today"):
        ctx = browser.new_context(
            **VIEWPORTS[viewport], reduced_motion="reduce", bypass_csp=True
        )  # (waits evaluate JS)
        contexts.append(ctx)
        ctx.add_cookies(account["cookies"])
        # Hermetic: nothing leaves this machine (web fonts, map tiles…); the app falls back.
        ctx.route(
            "**/*", lambda route: route.continue_() if route.request.url.startswith(server) else route.abort()
        )
        page = ctx.new_page()
        page.set_default_timeout(8000)
        page.problems = []
        page.on("pageerror", lambda e: page.problems.append(f"pageerror: {e}"))
        page.on(
            "console",
            lambda m: (
                m.type == "error"
                and "net::ERR_FAILED" not in m.text
                and page.problems.append(f"console: {m.text}")
            ),
        )
        page.on(
            "response",
            lambda r: (
                r.status >= 400
                and r.url.startswith(server)
                and page.problems.append(f"http {r.status} {r.url}")
            ),
        )
        page.goto(server + "/" + hash, wait_until="domcontentloaded")
        page.wait_for_selector(".appbar .title")
        if mode != "light":
            page.evaluate(
                """async (m) => { const t = await import('/static/js/app/theme.js');
                     t.themeSet({ ...t.themeGet(), mode: m === 'dark' ? 'dark' : 'light', season: m === 'holiday' ? 'christmas' : 'off' });
                     if (m === 'holiday') (await import('/static/js/app/seasons.js')).applySeason({ greet: false }); }""",
                mode,
            )
        page.wait_for_timeout(400)
        return page

    yield open_
    for ctx in contexts:
        ctx.close()


def go(page, hash_):
    """Navigate inside the app (as a link would) and wait for the page to settle."""
    page.evaluate("(h) => { location.hash = h; }", hash_)
    page.wait_for_timeout(700)
    # a page still being swapped in (its data on the way) waits hidden in #view.view-pending
    page.wait_for_function("() => !document.querySelector('#view.view-pending')", timeout=8000)
    page.wait_for_timeout(150)
