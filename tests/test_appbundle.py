"""The Android app: over-the-air web bundles, cross-origin calls from its WebView, its cookie."""

import hashlib
import io
import json
import zipfile

import pytest
from starlette.websockets import WebSocketDisconnect

from meowfee import appbundle
from meowfee.config import Settings

from .conftest import H, _seq

APP = "https://localhost"  # the Capacitor WebView's origin


def test_bundle_info_and_zip(client):
    info = client.get("/api/app-bundle").json()
    assert info["version"] == appbundle.static_hash()
    assert info["bundle_url"].endswith(f"/api/app-bundle/download.zip?v={info['version']}")
    assert info["min_native_version"] == "0"
    assert info["download_url"].startswith("https://")

    r = client.get(f"/api/app-bundle/download.zip?v={info['version']}")
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/zip"
    assert "immutable" in r.headers["cache-control"]
    assert hashlib.sha256(r.content).hexdigest() == info["checksum"]  # what the updater verifies
    z = zipfile.ZipFile(io.BytesIO(r.content))
    names = z.namelist()
    assert "index.html" in names and "js/app.js" in names and "sw.js" in names  # static/ at the root
    assert json.loads(z.read("bundle-version.json")) == {"version": info["version"]}
    assert not any(n.startswith(".") or "__pycache__" in n for n in names)
    # an unversioned or old address is not cached for good
    assert "immutable" not in client.get("/api/app-bundle/download.zip").headers["cache-control"]


def test_bundle_is_deterministic(tmp_path):
    (tmp_path / "js").mkdir()
    (tmp_path / "index.html").write_text("<p>hi</p>")
    (tmp_path / "js" / "a.js").write_text("export const a = 1;")
    (tmp_path / ".hidden").write_text("x")
    v1, z1 = appbundle.static_hash(tmp_path), appbundle.build_zip(tmp_path)
    (tmp_path / appbundle.VERSION_FILE).write_text('{"version": "old"}')  # generated: never counted
    assert appbundle.static_hash(tmp_path) == v1 and appbundle.build_zip(tmp_path) == z1
    (tmp_path / "js" / "a.js").write_text("export const a = 2;")
    assert appbundle.static_hash(tmp_path) != v1


def test_native_version_settings_from_env(monkeypatch):
    monkeypatch.setenv("MIN_NATIVE_VERSION", "1.20")
    monkeypatch.setenv("MEOWFEE_NATIVE_DOWNLOAD_URL", "https://example.com/app")
    s = Settings(_env_file=None)
    assert s.min_native_version == "1.20" and s.native_download_url == "https://example.com/app"


def test_cors_only_for_the_app(client):
    pre = {
        "origin": APP,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type,x-meowfee",
    }
    r = client.options("/api/login", headers=pre)
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == APP
    assert r.headers["access-control-allow-credentials"] == "true"
    r = client.get("/api/signup", headers={"origin": APP})
    assert r.headers["access-control-allow-origin"] == APP
    # any other site: no CORS headers, so its pages can't read meowfee's answers
    r = client.options("/api/login", headers={**pre, "origin": "https://evil.example"})
    assert "access-control-allow-origin" not in r.headers
    assert (
        "access-control-allow-origin"
        not in client.get("/api/signup", headers={"origin": "https://evil.example"}).headers
    )


def _register(client, origin=None):
    name = f"native{next(_seq)}"
    client.cookies.clear()
    body = {"username": name, "password": "tulip-garden-42", "display_name": "N", "accept_terms": True}
    r = client.post("/api/register", json=body, headers={**H, **({"origin": origin} if origin else {})})
    client.cookies.clear()
    assert r.status_code == 200, r.text
    return r


def test_app_gets_a_cross_site_cookie_web_keeps_lax(client):
    web = _register(client).headers["set-cookie"].lower()
    assert "samesite=lax" in web and "samesite=none" not in web
    r = _register(client, APP)
    app = r.headers["set-cookie"].lower()
    assert "samesite=none" in app and "; secure" in app and "httponly" in app
    # signing out from the app clears that same cross-site cookie
    token = r.cookies["meowfee_session"]
    r = client.post("/api/logout", headers={**H, "origin": APP, "cookie": f"meowfee_session={token}"})
    client.cookies.clear()
    assert r.status_code == 200, r.text
    gone = r.headers["set-cookie"].lower()
    assert "meowfee_session=" in gone and "samesite=none" in gone and "max-age=0" in gone


def test_socket_accepts_the_app_origin_only(client):
    r = _register(client, APP)
    token = r.cookies["meowfee_session"]
    hdr = {"cookie": f"meowfee_session={token}"}
    with client.websocket_connect("/ws", headers={**hdr, "origin": APP}) as ws:
        ws.send_json({"t": "ping"})
        assert ws.receive_json()["t"] == "pong"
    with (
        pytest.raises(WebSocketDisconnect) as e,
        client.websocket_connect("/ws", headers={**hdr, "origin": "https://evil.example"}) as ws,
    ):
        ws.receive_json()
    assert e.value.code == 4403


def test_app_and_web_agree_on_the_server():
    """The app's file proxy (capacitor.config.json) and the web code (core/native.js) use one backend."""
    import re
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    cfg = json.loads((root / "capacitor.config.json").read_text())
    js = (root / "src/meowfee/static/js/core/native.js").read_text()
    assert cfg["appId"] == "com.meowfee.app" and cfg["webDir"] == "src/meowfee/static"
    assert re.search(r'backend: "([^"]+)"', js)[1] == cfg["plugins"]["Meowfee"]["backend"]


def test_bundle_info_names_the_newest_android_release(client, tmp_path, monkeypatch):
    from meowfee.api.routes import appbundle as route

    latest = tmp_path / "latest.json"
    latest.write_text(
        json.dumps({"version": "1.25.2", "url": "/download/meowfee.apk", "published": "2026-12-06"})
    )
    monkeypatch.setattr(client.app.state.settings, "native_latest_file", str(latest))
    monkeypatch.setattr(route, "_latest", (0.0, "", None))
    info = client.get("/api/app-bundle").json()
    assert info["latest_native"] == {
        "version": "1.25.2",
        "tag": "v1.25.2",
        "url": "https://meowfee.com/download/meowfee.apk",
        "published": "2026-12-06",
    }
    # no release file: nothing to offer
    assert route.latest_native(str(tmp_path / "missing.json"), "https://x") is None
