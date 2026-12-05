"""Notifications in the Android app: FCM tokens, sending over FCM HTTP v1, and the native wiring
(local alarms / medicines, MeowfeeFirebaseService, the build only using Firebase when configured)."""

import base64
import json
import re
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from meowfee.db import PushSubscription
from meowfee.services import push

from .conftest import H

ROOT = Path(__file__).resolve().parents[1]
TOKEN = "dQw4w9WgXcQ:APA91b" + "x" * 140  # the shape of an FCM registration token


def rows(client, user_like: str = "fcm:"):
    st = client.app.state

    async def go():
        async with st.db.session() as s:
            q = select(PushSubscription).where(PushSubscription.endpoint.like(user_like + "%"))
            return [(r.endpoint, r.p256dh, r.user_id) for r in await s.scalars(q)]

    return client.portal.call(go)


# ── the route ───────────────────────────────────────────────────────────────
def test_register_and_remove_fcm_token(client, pair):
    a, _ = pair
    r = a.post("/api/push/fcm", json={"token": TOKEN}, headers=H)
    assert r.status_code == 200
    assert r.json() == {"ok": True, "sending": False}  # no Firebase key on this server: stored, not sent
    assert [x[:2] for x in rows(client, "fcm:" + TOKEN)] == [("fcm:" + TOKEN, "fcm")]
    # again: still one row
    assert a.post("/api/push/fcm", json={"token": TOKEN}, headers=H).status_code == 200
    assert len(rows(client, "fcm:" + TOKEN)) == 1
    assert a.post("/api/push/fcm/remove", json={"token": TOKEN}, headers=H).status_code == 200
    assert rows(client, "fcm:" + TOKEN) == []


def test_fcm_token_validation_and_auth(client, pair, new_client):
    a, _ = pair
    for bad in ("short", "x" * 30 + " spaces here", "<script>" + "x" * 30):
        assert a.post("/api/push/fcm", json={"token": bad}, headers=H).status_code == 422
    assert new_client().post("/api/push/fcm", json={"token": TOKEN}, headers=H).status_code == 401


def test_web_push_unchanged(pair):
    a, _ = pair
    sub = {"endpoint": "https://push.example.com/native-test", "keys": {"p256dh": "x" * 20, "auth": "y" * 10}}
    assert a.post("/api/chat/push/subscribe", json=sub, headers=H).status_code == 200
    # an FCM-style endpoint can't sneak in through the Web Push route
    assert (
        a.post("/api/chat/push/subscribe", json={**sub, "endpoint": "fcm:" + TOKEN}, headers=H).status_code
        == 422
    )


# ── delivery ────────────────────────────────────────────────────────────────
def test_deliver_splits_web_and_app_and_drops_gone_tokens(client, pair, monkeypatch):
    a, _ = pair
    gone_token = "gone" + TOKEN
    for t in (TOKEN, gone_token):
        assert a.post("/api/push/fcm", json={"token": t}, headers=H).status_code == 200
    sent = {}

    def fake_fcm(ctx, tokens, payload, urgency, ttl):
        sent["fcm"] = (tokens, payload, urgency, ttl)
        return [gone_token]

    async def fake_web(ctx, targets, payload, urgency, ttl):
        sent["web"] = targets
        return []

    monkeypatch.setattr(push, "send_fcm", fake_fcm)
    monkeypatch.setattr(push, "_deliver_web", fake_web)
    targets = [
        ("fcm:" + TOKEN, "fcm", ""),
        ("fcm:" + gone_token, "fcm", ""),
        ("https://push.example/1", "k", "a"),
    ]
    payload = {"title": "📞 Bob is calling", "call": True, "tag": "call"}
    client.portal.call(push._deliver, None, targets, payload, "high", 45)
    assert sent["fcm"] == ([TOKEN, gone_token], payload, "high", 45)
    assert sent["web"] == [("https://push.example/1", "k", "a")]
    left = [e for e, *_ in rows(client, "fcm:")]
    assert "fcm:" + TOKEN in left and "fcm:" + gone_token not in left


def test_send_fcm_is_a_noop_without_credentials(monkeypatch):
    monkeypatch.setattr(push, "_fcm_creds", None)
    monkeypatch.setattr(push, "_http", lambda *a, **k: pytest.fail("no network without credentials"))
    ctx = SimpleNamespace(settings=SimpleNamespace(fcm_credentials=None))
    assert push.send_fcm(ctx, [TOKEN], {"title": "x"}, "high", 60) == []


def test_fcm_message_is_data_only_with_string_values():
    m = push.fcm_message(TOKEN, {"title": "Hi", "call": True, "medicine": 12, "x": None}, "high", 45)[
        "message"
    ]
    assert m["token"] == TOKEN
    assert "notification" not in m  # data-only: the app's service draws every notification
    assert m["data"] == {"title": "Hi", "call": "true", "medicine": "12"}
    assert m["android"] == {"priority": "HIGH", "ttl": "45s"}
    assert push.fcm_message(TOKEN, {}, "normal", 60)["message"]["android"]["priority"] == "NORMAL"


def _service_account(tmp_path):
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    ).decode()
    creds = {
        "type": "service_account",
        "project_id": "meowfee-test",
        "private_key_id": "kid1",
        "private_key": pem,
        "client_email": "push@meowfee-test.iam.gserviceaccount.com",
        "token_uri": "https://oauth2.googleapis.com/token",
    }
    path = tmp_path / "firebase.json"
    path.write_text(json.dumps(creds))
    return path, key.public_key()


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def test_send_fcm_signs_in_and_sends_http_v1(tmp_path, monkeypatch):
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding

    path, public = _service_account(tmp_path)
    monkeypatch.setattr(push, "_fcm_creds", None)
    monkeypatch.setattr(push, "_fcm_token", ("", 0.0))
    calls = []

    def fake_http(url, data, headers):
        calls.append((url, data, headers))
        if url.endswith("/token"):
            return 200, {"access_token": "ya29.test", "expires_in": 3600}
        token = json.loads(data)["message"]["token"]
        if token == "dead" + TOKEN:
            return 404, {"error": {"status": "NOT_FOUND", "details": [{"errorCode": "UNREGISTERED"}]}}
        if token == "bad" + TOKEN:
            return 500, {"error": {"message": "backend error"}}
        return 200, {"name": "projects/meowfee-test/messages/1"}

    monkeypatch.setattr(push, "_http", fake_http)
    ctx = SimpleNamespace(settings=SimpleNamespace(fcm_credentials=path))
    payload = {"title": "Alice", "body": "hi", "tag": "chat-1", "url": "/#/chat/partner", "id": 7}
    gone = push.send_fcm(ctx, [TOKEN, "dead" + TOKEN, "bad" + TOKEN], payload, "high", 86400)
    assert gone == ["dead" + TOKEN]  # only a token FCM says is gone is dropped

    # 1. signed in with a JWT that the service account's key signed
    url, form, _ = calls[0]
    assert url == "https://oauth2.googleapis.com/token"
    fields = dict(x.split("=", 1) for x in form.decode().split("&"))
    assert fields["grant_type"] == "urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer"
    head, claims, sig = fields["assertion"].split(".")
    public.verify(_unb64(sig), f"{head}.{claims}".encode(), padding.PKCS1v15(), hashes.SHA256())
    c = json.loads(_unb64(claims))
    assert json.loads(_unb64(head))["alg"] == "RS256"
    assert c["iss"] == "push@meowfee-test.iam.gserviceaccount.com"
    assert c["scope"] == push.FCM_SCOPE
    assert c["exp"] - c["iat"] == 3600

    # 2. one HTTP v1 send per token, with the access token
    sends = calls[1:]
    assert len(sends) == 3
    for url, data, headers in sends:
        assert url == "https://fcm.googleapis.com/v1/projects/meowfee-test/messages:send"
        assert headers["Authorization"] == "Bearer ya29.test"
        assert json.loads(data)["message"]["data"]["id"] == "7"

    # 3. the access token is reused until it expires
    calls.clear()
    push.send_fcm(ctx, [TOKEN], payload, "normal", 60)
    assert [u for u, *_ in calls] == ["https://fcm.googleapis.com/v1/projects/meowfee-test/messages:send"]


def test_bad_credentials_file_is_ignored(tmp_path, monkeypatch):
    monkeypatch.setattr(push, "_fcm_creds", None)
    p = tmp_path / "nope.json"
    p.write_text('{"type": "authorized_user"}')
    assert push.fcm_credentials(SimpleNamespace(settings=SimpleNamespace(fcm_credentials=p))) is None
    missing = tmp_path / "missing.json"
    assert push.fcm_credentials(SimpleNamespace(settings=SimpleNamespace(fcm_credentials=missing))) is None


def test_http_refuses_non_https():
    with pytest.raises(ValueError):
        push._http("file:///etc/passwd", b"", {})


def test_call_payload_names_the_caller():
    src = (ROOT / "src/meowfee/services/push.py").read_text()
    assert '"caller": caller.display_name' in src  # MeowfeeFirebaseService shows it in CallStyle


# ── the Android project and the web code ────────────────────────────────────
def test_capacitor_plugins_and_permissions():
    deps = json.loads((ROOT / "package.json").read_text())["dependencies"]
    assert re.fullmatch(r"\d+\.\d+\.\d+", deps["@capacitor/local-notifications"])
    assert re.fullmatch(r"\d+\.\d+\.\d+", deps["@capacitor/push-notifications"])
    manifest = (ROOT / "android/app/src/main/AndroidManifest.xml").read_text()
    for perm in ("POST_NOTIFICATIONS", "SCHEDULE_EXACT_ALARM", "WAKE_LOCK", "USE_FULL_SCREEN_INTENT"):
        assert f'android:name="android.permission.{perm}"' in manifest
    assert 'android:name=".MeowfeeFirebaseService"' in manifest
    assert "com.google.firebase.MESSAGING_EVENT" in manifest
    # the plugin's own service is replaced, so only one service gets each message
    assert re.search(r'pushnotifications\.MessagingService"\s+tools:node="remove"', manifest)
    assert 'android:name=".MeowfeeFirebaseService$Decline"' in manifest
    assert (ROOT / "android/app/src/main/res/drawable/ic_stat_meowfee.xml").exists()


def test_firebase_only_when_configured():
    gradle = (ROOT / "android/app/build.gradle").read_text()
    assert re.search(
        r"if \(file\('google-services\.json'\)\.exists\(\)\) \{\s*apply plugin: 'com\.google\.gms\.google-services'",
        gradle,
    )
    assert "com.google.gms:google-services:" in (ROOT / "android/build.gradle").read_text()
    assert "google-services.json" in (ROOT / "android/.gitignore").read_text().splitlines()
    wf = (ROOT / ".github/workflows/android.yml").read_text()
    assert "secrets.GOOGLE_SERVICES_JSON" in wf
    assert "android/app/google-services.json" in wf
    assert "base64 -d" in wf


def test_firebase_service_posts_lockscreen_and_full_screen_calls():
    java = (ROOT / "android/app/src/main/java/com/meowfee/app/MeowfeeFirebaseService.java").read_text()
    assert "extends FirebaseMessagingService" in java
    assert "IMPORTANCE_HIGH" in java
    assert "VISIBILITY_PUBLIC" in java
    assert "CATEGORY_CALL" in java and "setFullScreenIntent(" in java
    assert "PushNotificationsPlugin.onNewToken" in java  # the web code still hears about tokens
    assert "/api/calls/decline" in java
    main = (ROOT / "android/app/src/main/java/com/meowfee/app/MainActivity.java").read_text()
    assert "setShowWhenLocked(call)" in main


def test_local_notification_ids_match_between_js_and_java():
    js = (ROOT / "src/meowfee/static/js/domain/life/notifyIds.js").read_text()
    java = (ROOT / "android/app/src/main/java/com/meowfee/app/MeowfeeFirebaseService.java").read_text()

    def nums(src, *names):
        out = {}
        for n in names:
            m = re.search(rf"{n}\s*=\s*([\d_]+)", src)
            assert m, n
            out[n] = int(m.group(1).replace("_", ""))
        return out

    names = ("ALARM_BASE", "ALARM_SPAN", "MED_BASE", "MED_SPAN")
    assert nums(js, *names) == nums(java, *names)


def test_web_code_wiring():
    js = ROOT / "src/meowfee/static/js"
    pushjs = (js / "adapters/native/push.js").read_text()  # screens use it as services.device.push
    assert '"/api/push/fcm"' in pushjs
    assert "pushManager.subscribe(" in pushjs  # browsers keep Web Push
    assert re.search(r"if \(isNative\) return enableNative\(\);", pushjs)
    assert "services.device.push.resumeNative()" in (js / "app/native.js").read_text()
    assert "resumeNative: resumeNativePush" in pushjs
    for f in ("life/alarms.js", "life/health.js"):
        src = (js / f).read_text()
        # the screens schedule through the NotificationPort (adapters/native/localnotify.js)
        assert "services.device.notifications.syncLocal(" in src
        assert 'from "../application/life/model.js"' in src  # the shared notification ids
        assert "isNative" in src
    ln = (js / "adapters/native/localnotify.js").read_text()
    assert 'plugin("LocalNotifications")' in ln and "allowWhileIdle: true" in ln
    notif = (js / "adapters/native/notifications.js").read_text()
    assert "syncLocal" in notif and "onAction" in notif
    cfg = json.loads((ROOT / "capacitor.config.json").read_text())
    assert cfg["plugins"]["LocalNotifications"]["smallIcon"] == "ic_stat_meowfee"
