import itertools
import os

import pytest
from fastapi.testclient import TestClient

from meowfee.app import create_app
from meowfee.config import Settings


@pytest.fixture(scope="session")
def client(tmp_path_factory):
    """One client (one event loop) for the whole run, like one real server."""
    tmp = tmp_path_factory.mktemp("meowfee")
    settings = Settings(
        env="test",
        # Set MEOWFEE_TEST_DATABASE_URL to run the suite against PostgreSQL.
        database_url=os.environ.get("MEOWFEE_TEST_DATABASE_URL", f"sqlite+aiosqlite:///{tmp}/test.db"),
        media_dir=tmp / "media",
        log_level="WARNING",
        fx_url=None,  # no network in tests
        market_url=None,
        rules_feed_url=None,
        signups_per_hour=100_000,
        joins_per_hour=100_000,
        logins_per_10min=100_000,
        api_per_minute=1_000_000,
        uploads_per_10min=100_000,
        fetches_per_minute=100_000,  # the suite signs up hundreds of people from one address
    )
    with TestClient(create_app(settings)) as c:  # runs startup: migrations, hub, storage
        yield c


class UserClient:
    """A signed-in person. Shares the app's client but keeps its own session cookie."""

    def __init__(self, shared: TestClient) -> None:
        self._c = shared
        self.token: str | None = None

    def _headers(self, headers: dict | None) -> dict:
        h = dict(headers or {})
        if self.token:
            h["cookie"] = f"meowfee_session={self.token}"
        return h

    def request(self, method: str, url: str, headers: dict | None = None, **kw):
        self._c.cookies.clear()
        r = self._c.request(method, url, headers=self._headers(headers), **kw)
        if "meowfee_session" in r.cookies:
            self.token = r.cookies["meowfee_session"]
        self._c.cookies.clear()
        return r

    def get(self, url, **kw):
        return self.request("GET", url, **kw)

    def post(self, url, **kw):
        return self.request("POST", url, **kw)

    def patch(self, url, **kw):
        return self.request("PATCH", url, **kw)

    def delete(self, url, **kw):
        return self.request("DELETE", url, **kw)

    def websocket_connect(self, url):
        self._c.cookies.clear()
        return self._c.websocket_connect(url, headers=self._headers(None))


@pytest.fixture
def new_client(client):
    return lambda: UserClient(client)


# ── people ─────────────────────────────────────────────────────────────────
H = {"x-meowfee": "1"}
_seq = itertools.count()


NEW = None


@pytest.fixture(autouse=True)
def _bind(new_client):
    global NEW
    NEW = new_client


def user(name):
    name = f"{name}{next(_seq)}"
    c = NEW()
    r = c.post(
        "/api/register",
        json={
            "username": name,
            "password": "tulip-garden-42",
            "display_name": name.title(),
            "accept_terms": True,
        },
        headers=H,
    )
    assert r.status_code == 200, r.text
    return c


@pytest.fixture
def pair(request):
    a, b = user("alice"), user("bob")
    code = a.post("/api/couple", headers=H).json()["couple"]["invite_code"]
    assert b.post("/api/couple/join", json={"code": code}, headers=H).status_code == 200
    return a, b
