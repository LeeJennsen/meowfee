"""Sign-up modes (open / code / closed) and the Android asset-links file."""

H = {"x-meowfee": "1"}


def _register(client, username, **extra):
    client.cookies.clear()
    r = client.post(
        "/api/register",
        json={"username": username, "password": "tulip-garden-42", "accept_terms": True, **extra},
        headers=H,
    )
    client.cookies.clear()
    return r


def test_signup_is_open_by_default(client):
    assert client.get("/api/signup").json()["mode"] == "open"
    assert _register(client, "openuser1").status_code == 200


def test_signup_closed(client, monkeypatch):
    monkeypatch.setattr(client.app.state.settings, "registration", "closed")
    assert client.get("/api/signup").json()["mode"] == "closed"
    assert _register(client, "closeduser1").status_code == 403


def test_signup_with_invite_code(client, monkeypatch):
    s = client.app.state.settings
    monkeypatch.setattr(s, "registration", "code")
    monkeypatch.setattr(s, "registration_code", "let-us-in")
    assert client.get("/api/signup").json()["mode"] == "code"
    assert _register(client, "codeuser1").status_code == 403
    assert _register(client, "codeuser2", invite_code="wrong").status_code == 403
    assert _register(client, "codeuser3", invite_code="let-us-in").status_code == 200


def test_code_mode_without_a_code_is_closed(client, monkeypatch):
    s = client.app.state.settings
    monkeypatch.setattr(s, "registration", "code")
    monkeypatch.setattr(s, "registration_code", None)
    assert client.get("/api/signup").json()["mode"] == "closed"
    assert _register(client, "codeuser4", invite_code="").status_code == 403


def test_assetlinks(client, monkeypatch):
    s = client.app.state.settings
    [link] = client.get("/.well-known/assetlinks.json").json()  # the Android app, by default
    assert link["target"]["package_name"] == "com.meowfee.app"
    monkeypatch.setattr(s, "android_package", None)
    assert client.get("/.well-known/assetlinks.json").json() == []
    monkeypatch.setattr(s, "android_package", "com.example.meowfee")
    monkeypatch.setattr(s, "android_cert_sha256", "aa:bb , cc:dd")
    [link] = client.get("/.well-known/assetlinks.json").json()
    assert link["target"]["package_name"] == "com.example.meowfee"
    assert link["target"]["sha256_cert_fingerprints"] == ["AA:BB", "CC:DD"]
    assert link["relation"] == ["delegate_permission/common.handle_all_urls"]
