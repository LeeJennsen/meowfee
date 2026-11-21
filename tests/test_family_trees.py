"""Family trees of their own: roles, sharing with friends, keeping a copy, the trash and
history, exports, and moving the old "relative" items into trees. Every name is made up."""

import importlib.util
from pathlib import Path

from .conftest import H, user
from .test_family import WEBM, add, new_tree, up


def uid(c):
    return c.get("/api/me").json()["user"]["id"]


def befriend(a, b):
    for c in (a, b):  # a social profile is made on first use
        assert c.get("/api/social/friends").status_code == 200
    a.post(f"/api/social/friends/{uid(b)}/request", headers=H)
    assert b.post(f"/api/social/friends/{uid(a)}/accept", headers=H).json()["friend"] == "friends"


def share(a, t, b, role):
    return a.post(f"{t}/members", json={"user_id": uid(b), "role": role}, headers=H)


def test_roles_are_enforced():
    owner, viewer, editor, stranger = user("ftO"), user("ftV"), user("ftE"), user("ftS")
    t = new_tree(owner, "Tan family")
    mum = add(owner, t, name="Mum")
    for c in (viewer, editor):
        befriend(owner, c)
    assert share(owner, t, viewer, "view").status_code == 200
    assert share(owner, t, editor, "edit").status_code == 200
    # members see it in their switcher, with their role
    trees = {x["name"]: x for x in viewer.get("/api/family/trees").json()["trees"]}
    assert trees["Tan family"]["role"] == "view"
    # view: read only
    assert [p["name"] for p in viewer.get(t).json()["people"]] == ["Mum"]
    assert viewer.post(f"{t}/people", json={"name": "X"}, headers=H).status_code == 403
    assert viewer.patch(f"{t}/people/{mum['id']}", json={"note": "x"}, headers=H).status_code == 403
    assert viewer.delete(f"{t}/people/{mum['id']}", headers=H).status_code == 403
    assert viewer.get(f"{t}/trash").status_code == 403
    assert viewer.get(f"{t}/history").status_code == 200
    # edit: people, but not members, names or the trash
    assert editor.post(f"{t}/people", json={"name": "Dad"}, headers=H).status_code == 200
    assert editor.patch(f"{t}/people/{mum['id']}", json={"note": "kind"}, headers=H).status_code == 200
    assert share(editor, t, viewer, "admin").status_code == 403
    assert editor.patch(f"{t}/members/{uid(viewer)}", json={"role": "edit"}, headers=H).status_code == 403
    assert editor.delete(f"{t}/members/{uid(viewer)}", headers=H).status_code == 403
    assert editor.patch(t, json={"name": "Mine"}, headers=H).status_code == 403
    assert editor.delete(t, headers=H).status_code == 403
    assert editor.delete(f"{t}/trash", headers=H).status_code == 403
    # non-members: as if it weren't there
    for path in ("", "/members", "/history", "/trash", "/export.ged", "/export.json", "/friends"):
        assert stranger.get(f"{t}{path}").status_code == 404, path
    assert stranger.post(f"{t}/people", json={"name": "X"}, headers=H).status_code == 404
    assert stranger.post(f"{t}/fork", json={}, headers=H).status_code == 404
    assert "Tan family" not in {x["name"] for x in stranger.get("/api/family/trees").json()["trees"]}
    # the admin changes roles and removes people; the owner stays an admin
    assert owner.patch(f"{t}/members/{uid(viewer)}", json={"role": "edit"}, headers=H).status_code == 200
    assert viewer.patch(f"{t}/people/{mum['id']}", json={"note": "now I can"}, headers=H).status_code == 200
    r = owner.patch(f"{t}/members/{uid(owner)}", json={"role": "view"}, headers=H)
    assert r.status_code == 400
    members = owner.delete(f"{t}/members/{uid(viewer)}", headers=H).json()["members"]
    assert uid(viewer) not in {m["id"] for m in members}
    assert viewer.get(t).status_code == 404
    # a member may leave by themselves
    assert editor.delete(f"{t}/members/{uid(editor)}", headers=H).status_code == 200
    assert editor.get(t).status_code == 404


def test_only_friends_can_be_invited():
    a, b, c = user("ftA"), user("ftB"), user("ftC")
    for x in (a, b, c):
        assert x.get("/api/social/friends").status_code == 200
    t = new_tree(a)
    assert share(a, t, b, "view").status_code == 400  # not friends
    a.post(f"/api/social/friends/{uid(b)}/request", headers=H)
    assert share(a, t, b, "view").status_code == 400  # only asked
    b.post(f"/api/social/friends/{uid(a)}/accept", headers=H)
    assert share(a, t, b, "boss").status_code == 400  # no such role
    assert share(a, t, b, "view").status_code == 200
    # blocked: no
    befriend(a, c)
    c.post(f"/api/social/block/{uid(a)}", headers=H)
    assert share(a, t, c, "view").status_code == 400


def test_media_of_a_shared_tree_is_for_its_members():
    a, b, c = user("ftMa"), user("ftMb"), user("ftMc")
    for x in (a, b, c):
        x.post("/api/couple", headers=H)
    t = new_tree(a)
    voice = up(a, WEBM, "audio/webm", "v.weba")
    p = add(a, t, name="Gran", media=[{"file": voice, "kind": "voice"}])
    befriend(a, b)
    share(a, t, b, "view")
    assert b.get(f"/media/{voice}").status_code == 200
    assert c.get(f"/media/{voice}").status_code == 404
    a.delete(f"{t}/members/{uid(b)}", headers=H)
    assert b.get(f"/media/{voice}").status_code == 404
    assert p["media"][0]["file"] == voice


def test_fork_is_independent():
    a, b = user("ftFa"), user("ftFb")
    for x in (a, b):
        x.post("/api/couple", headers=H)
    t = new_tree(a, "Lim family")
    voice = up(a, WEBM, "audio/webm", "v.weba")
    dad = add(a, t, name="Dad", gender="m", media=[{"file": voice, "kind": "voice"}])
    kid = add(a, t, name="Kid", parents=[dad["id"]], phone="+60 12 345 6789")
    befriend(a, b)
    share(a, t, b, "view")
    r = b.post(f"{t}/fork", json={}, headers=H)  # even a viewer may keep a copy
    assert r.status_code == 200, r.text
    mine = f"/api/family/trees/{r.json()['id']}"
    assert r.json()["role"] == "admin" and r.json()["name"] == "Copy of Lim family"
    copy = {p["name"]: p for p in b.get(mine).json()["people"]}
    assert set(copy) == {"Dad", "Kid"} and copy["Kid"]["phone"] == "+60 12 345 6789"
    assert copy["Kid"]["parents"] == [copy["Dad"]["id"]] and copy["Dad"]["id"] != dad["id"]
    new_voice = copy["Dad"]["media"][0]["file"]
    assert new_voice != voice and b.get(f"/media/{new_voice}").status_code == 200
    assert a.get(mine).status_code == 404  # the copy is b's
    # deleting in the original (even for good) leaves the copy alone
    a.delete(f"{t}/people/{dad['id']}", headers=H)
    a.delete(f"{t}/people/{kid['id']}", headers=H)
    assert a.delete(f"{t}/trash", headers=H).json()["deleted"] == 2
    assert a.get(f"/media/{voice}").status_code == 404
    assert b.get(f"/media/{new_voice}").status_code == 200
    assert len(b.get(mine).json()["people"]) == 2
    # and deleting the original tree too
    assert a.delete(t, headers=H).status_code == 200
    assert b.get(t).status_code == 404 and len(b.get(mine).json()["people"]) == 2


def test_trash_restore_and_history(pair):
    a, b = pair
    t = new_tree(a)
    mum = add(a, t, name="Mum")
    kid = add(a, t, name="Kid", parents=[mum["id"]])
    # the partner (an editor) removes someone: it goes to the trash, links kept
    assert b.delete(f"{t}/people/{mum['id']}", headers=H).status_code == 200
    assert {p["name"] for p in a.get(t).json()["people"]} == {"Kid"}
    trash = a.get(f"{t}/trash").json()["people"]
    assert [p["name"] for p in trash] == ["Mum"] and trash[0]["deleted_by"] == uid(b)
    assert a.patch(f"{t}/people/{mum['id']}", json={"note": "x"}, headers=H).status_code == 404
    assert a.post(f"{t}/people/{mum['id']}/restore", headers=H).status_code == 200
    people = {p["name"]: p for p in a.get(t).json()["people"]}
    assert people["Kid"]["parents"] == [mum["id"]]
    # an edit can be undone from the history
    b.patch(f"{t}/people/{kid['id']}", json={"name": "Vandal"}, headers=H)
    changes = a.get(f"{t}/history").json()["changes"]
    edit = next(c for c in changes if c["action"] == "edit")
    assert edit["by"]["id"] == uid(b) and edit["undo"]
    assert {c["action"] for c in changes} >= {"add", "remove", "restore", "edit"}
    r = a.post(f"{t}/history/{edit['id']}/revert", headers=H)
    assert r.status_code == 200 and r.json()["name"] == "Kid"


def test_exports_and_json_import():
    a = user("ftX")
    a.post("/api/couple", headers=H)
    t = new_tree(a, "Wong family")
    dad = add(a, t, name="Wong Ah Kow", gender="m", born="1930", born_approx="~", died="1999-04-21")
    mum = add(a, t, name="Lee Mei", gender="f", partners=[dad["id"]], note="line one\nline two")
    a.patch(f"{t}/people/{dad['id']}", json={"partners": [mum["id"]]}, headers=H)
    add(a, t, name="Wong Jr", parents=[dad["id"], mum["id"]], place="Ipoh", phone="+60 5 123 4567")
    r = a.get(f"{t}/export.ged")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    lines = r.text.split("\r\n")
    assert lines[0] == "0 HEAD" and "2 VERS 5.5.1" in lines and "1 CHAR UTF-8" in lines
    assert lines[-2] == "0 TRLR"
    assert sum(1 for x in lines if x.endswith(" INDI")) == 3
    assert sum(1 for x in lines if x.endswith(" FAM")) == 1  # one couple with their child
    assert "2 DATE ABT 1930" in lines and "2 DATE 21 APR 1999" in lines
    assert "1 NAME Wong Ah Kow" in lines and "1 SEX M" in lines and "2 PLAC Ipoh" in lines
    assert "1 NOTE line one" in lines and "2 CONT line two" in lines
    fam = lines.index(next(x for x in lines if x.endswith(" FAM")))
    assert {x.split()[1] for x in lines[fam + 1 : fam + 4]} == {"HUSB", "WIFE", "CHIL"}
    assert all(len(x) <= 255 for x in lines)
    # JSON: a full backup that imports back as a new tree
    doc = a.get(f"{t}/export.json").json()
    assert doc["format"] == "meowfee-family-tree" and len(doc["people"]) == 3
    jr = next(p for p in doc["people"] if p["name"] == "Wong Jr")
    assert jr["phone"] == "+60 5 123 4567" and len(jr["parents"]) == 2
    r = a.post("/api/family/trees/import", json=doc, headers=H)
    assert r.status_code == 200, r.text
    back = {p["name"]: p for p in a.get(f"/api/family/trees/{r.json()['id']}").json()["people"]}
    assert set(back) == {"Wong Ah Kow", "Lee Mei", "Wong Jr"}
    assert sorted(back["Wong Jr"]["parents"]) == sorted([back["Wong Ah Kow"]["id"], back["Lee Mei"]["id"]])
    assert a.post("/api/family/trees/import", json={"people": []}, headers=H).status_code == 400
    bad = {**doc, "people": [{"id": [1], "name": "X"}]}
    assert a.post("/api/family/trees/import", json=bad, headers=H).status_code == 400


def _migration():
    root = Path(__file__).resolve().parents[1] / "src/meowfee/migrations/versions"
    path = next(root.glob("*_family_trees.py"))
    spec = importlib.util.spec_from_file_location("family_trees_migration", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_old_relative_items_move_into_a_tree(client, pair):
    from meowfee.core.time import utcnow
    from meowfee.db import Item, User

    a, b = pair
    voice = up(a, WEBM, "audio/webm", "old.weba")
    aid, bid = uid(a), uid(b)
    st = client.app.state
    mod = _migration()

    async def seed():
        async with st.db.session() as s:
            cid = (await s.get(User, aid)).couple_id
            now = utcnow()

            def mk(who, data, private=False):
                return Item(
                    couple_id=cid,
                    user_id=who,
                    kind="relative",
                    data=data,
                    private=private,
                    created_at=now,
                    updated_at=now,
                )

            gran = mk(aid, {"name": "Old Gran", "media": [{"file": voice, "kind": "voice"}]})
            s.add(gran)
            await s.flush()
            me = mk(aid, {"name": "Old Me", "me": True, "parents": [gran.id], "phone": "+60 1 234 5678"})
            mate = mk(bid, {"name": "Old Mate"})
            secret = mk(bid, {"name": "Old Secret"}, private=True)
            s.add_all([me, mate, secret])
            await s.commit()
            return [gran.id, me.id, mate.id, secret.id]

    async def run():
        async with st.db.engine.begin() as conn:
            return await conn.run_sync(mod.migrate_relatives)

    ids = client.portal.call(seed)
    assert client.portal.call(run) == 4
    assert client.portal.call(run) == 0  # running again copies nothing twice
    trees = {x["name"]: x for x in a.get("/api/family/trees").json()["trees"]}
    fam = trees["My family"]
    assert fam["role"] == "admin" and fam["owner"]["id"] == aid  # a added most of them
    t = f"/api/family/trees/{fam['id']}"
    people = {p["name"]: p for p in a.get(t).json()["people"]}
    assert set(people) == {"Old Gran", "Old Me", "Old Mate"}
    assert people["Old Me"]["parents"] == [people["Old Gran"]["id"]] and people["Old Me"]["me"] is True
    assert people["Old Me"]["phone"] == "+60 1 234 5678"
    # the partner keeps editing it and hearing the recordings
    tb = {x["name"]: x for x in b.get("/api/family/trees").json()["trees"]}
    assert tb["My family"]["role"] == "edit"
    assert not any(p["me"] for p in b.get(t).json()["people"])
    assert b.get(f"/media/{voice}").status_code == 200
    # a private relative went to its author's own tree, which the partner can't see
    assert "My family (private)" in tb and "My family (private)" not in trees
    # nothing was deleted: the old items are still there, read-only
    old = {i["id"] for i in b.get("/api/items/relative").json()}
    assert set(ids[:3]) <= old


def test_a_viewer_sees_everything_but_changes_nothing():
    a, v = user("ftRa"), user("ftRv")
    for x in (a, v):
        x.post("/api/couple", headers=H)
    t = new_tree(a)
    voice = up(a, WEBM, "audio/webm", "v.weba")
    mum = add(
        a,
        t,
        name="Mum",
        phone="+60 12-345 6789",
        about="Loves gardening",
        born="1960-02-03",
        media=[{"file": voice, "kind": "voice"}],
    )
    kid = add(a, t, name="Kid", parents=[mum["id"]])
    befriend(a, v)
    share(a, t, v, "view")
    # every detail of every person, their recordings, the history and the linked friends
    people = {p["name"]: p for p in v.get(t).json()["people"]}
    assert people["Mum"]["phone"] == "+60 12-345 6789"
    assert people["Mum"]["about"] == "Loves gardening"
    assert people["Mum"]["born"] == "1960-02-03"
    assert people["Mum"]["media"][0]["file"] == voice
    assert people["Kid"]["parents"] == [mum["id"]]
    assert v.get(f"/media/{voice}").status_code == 200
    for path in ("/history", "/friends", "/members", "/export.json"):
        assert v.get(f"{t}{path}").status_code == 200, path
    # but no changes
    assert v.patch(f"{t}/people/{mum['id']}", json={"about": "x"}, headers=H).status_code == 403
    assert v.patch(f"{t}/people/{mum['id']}", json={"me": True, "name": "x"}, headers=H).status_code == 403
    assert v.post(f"{t}/people", json={"name": "New"}, headers=H).status_code == 403
    assert v.delete(f"{t}/people/{kid['id']}", headers=H).status_code == 403
    assert v.get(t).json()["people"][0]["about"] == "Loves gardening"
    # saying which one is you is allowed: it's how they see who's related to them how
    r = v.patch(f"{t}/people/{kid['id']}", json={"me": True}, headers=H)
    assert r.status_code == 200 and r.json()["me"] is True
    assert r.json()["name"] == "Kid"
