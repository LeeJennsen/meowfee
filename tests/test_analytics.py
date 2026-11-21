"""The admin dashboard and the Updates page."""

from meowfee.services import admin, analytics
from meowfee.services.context import Ctx

from .conftest import H, user


def make_admin(client, c, monkeypatch):
    name = c.get("/api/me").json()["user"]["username"]
    monkeypatch.setattr(client.app.state.settings, "admins", name)
    st = client.app.state

    async def go():
        async with st.db.session() as s:
            ctx = Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter)
            await admin.apply_admins(ctx)

    client.portal.call(go)


def test_dashboard_counts_and_is_admin_only(client, monkeypatch):
    analytics._seen.clear()
    a, b = user("anA"), user("anB")
    assert a.get("/api/admin/analytics").status_code == 403
    make_admin(client, a, monkeypatch)
    b.get("/api/me")  # an active day for b
    assert b.post(
        "/api/usage", json={"areas": {"chat": 3, "life/budget": 2, "BAD AREA!": 4, "x": 9999}}, headers=H
    ).json() == {"recorded": 2}
    b.post("/api/usage", json={"areas": {"chat": 1}}, headers=H)
    d = a.get("/api/admin/analytics").json()
    t = d["totals"]
    assert t["users"] >= 2 and t["dau"] >= 2 and t["mau"] >= 2 and t["new_7d"] >= 2
    chat = next(x for x in d["areas"] if x["area"] == "chat")
    assert chat["opens"] == 4 and chat["people"] == 1
    assert d["signups_by"].get("password", 0) >= 2
    assert len(d["series"]) == 60 and d["series"][-1]["active"] >= 2
    assert {"d1", "d7", "d30"} <= set(d["retention"]) and len(d["cohorts"]) == 8


def test_announcements(client, monkeypatch):
    a, b = user("upA"), user("upB")
    make_admin(client, a, monkeypatch)
    assert b.get("/api/announcements").json()["items"]  # the seeded news
    assert b.post("/api/announcements", json={"title": "Hi"}, headers=H).status_code == 403
    r = a.post(
        "/api/announcements",
        json={"title": "New: rooms", "body": "Watch together", "kind": "feature"},
        headers=H,
    )
    assert r.status_code == 200, r.text
    aid = r.json()["id"]
    items = b.get("/api/announcements").json()["items"]
    assert any(x["title"] == "New: rooms" for x in items)  # the list shows the newest 30
    assert a.patch(f"/api/announcements/{aid}", json={"pinned": True}, headers=H).json()["pinned"] is True
    assert b.get("/api/announcements").json()["items"][0]["id"] == aid  # pinned first
    assert a.post("/api/announcements", json={"title": "x", "kind": "spam"}, headers=H).status_code == 422
    assert a.delete(f"/api/announcements/{aid}", headers=H).status_code == 200
    assert not any(x["id"] == aid for x in b.get("/api/announcements").json()["items"])
