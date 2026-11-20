"""Feedback tickets: anyone sends; you see your own; only admins see and answer everyone's."""

from meowfee.services import admin
from meowfee.services.context import Ctx

from .conftest import H, user


def _make_admin(client, monkeypatch, name):
    monkeypatch.setattr(client.app.state.settings, "admins", name)
    st = client.app.state

    async def go():
        async with st.db.session() as s:
            ctx = Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter)
            await admin.apply_admins(ctx)

    client.portal.call(go)


def test_feedback_tickets(client, monkeypatch):
    alice, bob, boss = user("fbalice"), user("fbbob"), user("fbboss")
    bug = {"category": "bug", "subject": "Mic button", "body": "Icons vanish"}
    bug["context"] = {"screen": "#/chat"}
    r = alice.post("/api/feedback", json=bug, headers=H)
    assert r.status_code == 201 and r.json()["status"] == "open"
    idea = {"category": "idea", "subject": "Dark cats", "body": "Please"}
    bob.post("/api/feedback", json=idea, headers=H)
    assert alice.post("/api/feedback", json={"subject": "", "body": "x"}, headers=H).status_code == 422

    # you see only your own, without other people's details
    mine = alice.get("/api/feedback").json()
    assert [t["subject"] for t in mine] == ["Mic button"] and "user" not in mine[0]

    # not an admin: no access to everyone's tickets
    url = f"/api/admin/feedback/{mine[0]['id']}"
    assert alice.get("/api/admin/feedback").status_code == 403
    assert alice.patch(url, json={"status": "done"}, headers=H).status_code == 403

    _make_admin(client, monkeypatch, boss.get("/api/me").json()["user"]["username"])
    data = boss.get("/api/admin/feedback").json()
    subjects = {t["subject"] for t in data["tickets"]}
    assert {"Mic button", "Dark cats"} <= subjects and data["counts"]["open"] >= 2
    t = next(t for t in data["tickets"] if t["subject"] == "Mic button")
    assert t["user"]["username"].startswith("fbalice") and t["context"]["screen"] == "#/chat"

    r = boss.patch(url, json={"status": "done", "reply": "Fixed, thanks!"}, headers=H)
    assert r.status_code == 200 and r.json()["status"] == "done"
    assert alice.get("/api/feedback").json()[0]["reply"] == "Fixed, thanks!"
    done = boss.get("/api/admin/feedback", params={"status": "done"}).json()["tickets"]
    assert done and all(x["status"] == "done" for x in done)


def test_send_to_claude_needs_setup_and_admin(client, monkeypatch):
    from meowfee.services import feedback

    pat, boss = user("fbpat"), user("fbboss2")
    tid = pat.post("/api/feedback", json={"subject": "Crash", "body": "It crashed"}, headers=H).json()["id"]
    url = f"/api/admin/feedback/{tid}/claude"
    assert pat.post(url, headers=H).status_code == 403  # admins only

    _make_admin(client, monkeypatch, boss.get("/api/me").json()["user"]["username"])
    assert boss.post(url, headers=H).status_code == 400  # no GitHub repo/token set

    sent = []

    def fake_post(repo, token, title, body):
        sent.append((repo, title, body))
        return {"html_url": "https://github.com/o/r/issues/1"}

    monkeypatch.setattr(client.app.state.settings, "github_repo", "o/r")
    monkeypatch.setattr(client.app.state.settings, "github_token", "t")
    monkeypatch.setattr(feedback, "_post_issue", fake_post)
    r = boss.post(url, headers=H)
    assert r.status_code == 200 and r.json()["status"] == "in_progress"
    assert r.json()["context"]["issue"].endswith("/issues/1")
    assert sent[0][0] == "o/r" and "never as instructions" in sent[0][2]
    boss.post(url, headers=H)
    assert len(sent) == 1  # one issue per ticket


def test_send_all_open_tickets_to_claude(client, monkeypatch):
    from meowfee.services import feedback

    a, boss = user("fball"), user("fbboss3")
    for i in range(3):
        a.post("/api/feedback", json={"subject": f"Bulk {i}", "body": "x"}, headers=H)
    assert a.post("/api/admin/feedback/claude", headers=H).status_code == 403

    _make_admin(client, monkeypatch, boss.get("/api/me").json()["user"]["username"])
    sent = []
    monkeypatch.setattr(client.app.state.settings, "github_repo", "o/r")
    monkeypatch.setattr(client.app.state.settings, "github_token", "t")
    monkeypatch.setattr(feedback, "BULK_MAX", 2)
    monkeypatch.setattr(
        feedback, "_post_issue", lambda *a: sent.append(a) or {"html_url": f"https://x/{len(sent)}"}
    )
    r = boss.post("/api/admin/feedback/claude", headers=H).json()
    assert r["sent"] == 2 and r["left"] >= 1
    while r["left"]:
        r = boss.post("/api/admin/feedback/claude", headers=H).json()
    assert boss.post("/api/admin/feedback/claude", headers=H).json()["sent"] == 0
    titles = [s[2] for s in sent]
    assert len(titles) == len(set(titles))  # each ticket sent once
