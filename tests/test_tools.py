"""Devices (remote shutter: consent each time) and My apps (links, safe icon fetching)."""

import pytest

from meowfee.services import apps, devices, preview

from .conftest import H, user


@pytest.fixture(autouse=True)
def fresh():
    devices._reset()
    apps._cache.clear()


def test_remote_shutter_needs_consent_each_time(pair):
    a, b = pair
    ida = a.get("/api/me").json()["user"]["id"]
    idb = b.get("/api/me").json()["user"]["id"]
    # no consent: refused
    assert b.post("/api/devices/shutter/fire", json={"owner": ida}, headers=H).status_code == 403
    # nothing asked: nothing to allow
    assert (
        a.post("/api/devices/shutter/consent", json={"controller": idb, "allow": True}, headers=H).status_code
        == 400
    )
    assert b.post("/api/devices/shutter/ask", json={"owner": ida}, headers=H).json() == {"asked": True}
    assert a.post("/api/devices/shutter/consent", json={"controller": idb, "allow": True}, headers=H).json()[
        "armed"
    ]
    assert b.post("/api/devices/shutter/fire", json={"owner": ida}, headers=H).json() == {"fired": True}
    # used up: the next photo needs a new yes
    assert b.post("/api/devices/shutter/fire", json={"owner": ida}, headers=H).status_code == 403
    # declined: still no
    devices._asks.clear()
    b.post("/api/devices/shutter/ask", json={"owner": ida}, headers=H)
    assert (
        a.post("/api/devices/shutter/consent", json={"controller": idb, "allow": False}, headers=H).json()[
            "armed"
        ]
        is False
    )
    assert b.post("/api/devices/shutter/fire", json={"owner": ida}, headers=H).status_code == 403


def test_remote_video_needs_consent_and_allows_start_and_stop(pair):
    a, b = pair
    ida = a.get("/api/me").json()["user"]["id"]
    idb = b.get("/api/me").json()["user"]["id"]
    assert (
        b.post("/api/devices/shutter/ask", json={"owner": ida, "mode": "movie"}, headers=H).status_code == 422
    )
    assert b.post("/api/devices/shutter/ask", json={"owner": ida, "mode": "video"}, headers=H).json() == {
        "asked": True
    }
    a.post("/api/devices/shutter/consent", json={"controller": idb, "allow": True}, headers=H)
    fire = lambda: b.post("/api/devices/shutter/fire", json={"owner": ida}, headers=H)  # noqa: E731
    assert fire().json() == {"fired": True, "more": 1}  # start
    assert fire().json() == {"fired": True, "more": 0}  # stop
    assert fire().status_code == 403  # used up: ask again


def test_photos_keep_videos_too(pair):
    a, _ = pair
    mp4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 300
    r = a.post("/api/photos?album=Camera&private=1", content=mp4, headers={**H, "content-type": "video/mp4"})
    assert r.status_code == 200, r.text
    assert r.json()["video"] is True and r.json()["file"].endswith(".mp4")
    fake = a.post(
        "/api/photos", content=b"not a video at all" * 20, headers={**H, "content-type": "video/mp4"}
    )
    assert fake.status_code == 415


def test_strangers_cant_ask(pair):
    a, _ = pair
    ida = a.get("/api/me").json()["user"]["id"]
    stranger = user("shutterx")
    assert stranger.post("/api/devices/shutter/ask", json={"owner": ida}, headers=H).status_code == 403


@pytest.mark.parametrize(
    "url",
    [
        "http://example.com",
        "javascript:alert(1)",
        "data:text/html,x",
        "https://example.com:8443/",
        "file:///etc/passwd",
    ],
)
def test_icon_only_for_https_sites(url):
    c = user("icons")
    assert c.get("/api/apps/icon", params={"url": url}).status_code == 400


def test_icon_refuses_private_addresses():
    for host in ("127.0.0.1", "10.0.0.1", "169.254.169.254", "[::1]"):
        with pytest.raises(preview.PreviewError):
            preview.safe_get(f"https://{host}/favicon.ico", accept="image/*")
    assert apps._find("https://127.0.0.1") is None  # every candidate refused, no error


def test_icon_found_from_page(monkeypatch):
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 20
    seen = []

    def fake(url, **kw):
        seen.append(url)
        if url.endswith("/"):
            return (
                url,
                "text/html",
                b'<link rel="icon" href="/i.svg"><link rel="apple-touch-icon" href="/t.png">',
            )
        if url.endswith("/t.png"):
            return url, "image/png", png
        raise preview.PreviewError("nope")

    monkeypatch.setattr(preview, "safe_get", fake)
    icon = apps._find("https://bank.example")
    assert icon.startswith("data:image/png;base64,") and "https://bank.example/t.png" in seen
    assert not any(u.endswith(".svg") for u in seen)
    # a page claiming PNG but sending HTML isn't an icon
    monkeypatch.setattr(preview, "safe_get", lambda url, **kw: (url, "image/png", b"<html>"))
    assert apps._find("https://x.example") is None


def test_app_links_validated(pair):
    c, _ = pair
    ok = {"name": "WhatsApp", "url": "whatsapp://send?text=hi"}
    assert c.post("/api/items/applink", json=ok, headers=H).status_code == 200
    for url in (
        "javascript:alert(1)",
        "JavaScript:alert(1)",
        "data:text/html,hi",
        "http://bank.example",
        "not a link",
    ):
        r = c.post("/api/items/applink", json={"name": "x", "url": url}, headers=H)
        assert r.status_code in (400, 422), url
    for url in (
        "https://www.maybank2u.com.my",
        "tel:+60123456789",
        "mailto:a@b.co",
        "intent://scan#Intent;scheme=zxing;end",
    ):
        assert c.post("/api/items/applink", json={"name": "x", "url": url}, headers=H).status_code == 200, url
    assert c.post(
        "/api/items/applink",
        json={"name": "x", "url": "https://a.b", "icon": "data:image/svg+xml;base64,AA"},
        headers=H,
    ).status_code in (400, 422)
    assert (
        c.post(
            "/api/items/appsection", json={"name": "Banking", "color": "#112233", "emoji": "🏦"}, headers=H
        ).status_code
        == 200
    )
