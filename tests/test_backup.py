"""Restoring from "Download my data": dry run first, nothing newer overwritten, safe twice."""

from tests.conftest import H, user


def solo(name):
    c = user(name)
    c.post("/api/couple", headers=H)  # a space of your own
    return c


def _export(c):
    r = c.get("/api/export")
    assert r.status_code == 200
    return r.json()


def test_import_is_a_dry_run_by_default_and_restores_deleted_items():
    a = solo("ana")
    e = a.post("/api/items/expense", json={"amount": 12.5, "cat": "Food", "note": "kopi"}, headers=H).json()
    a.post("/api/items/water", json={"glasses": 3, "day": "2026-12-01"}, headers=H)
    data = _export(a)
    assert a.delete(f"/api/items/expense/{e['id']}", headers=H).status_code == 200

    dry = a.post("/api/import", json=data, headers=H).json()
    assert dry["dry_run"] is True
    assert dry["kinds"]["expense"] == {"created": 1}
    assert dry["kinds"]["water"] == {"unchanged": 1}
    assert a.get("/api/items/expense").json() == []  # nothing written yet

    done = a.post("/api/import?dry_run=false", json=data, headers=H).json()
    assert done["kinds"]["expense"] == {"created": 1}
    back = a.get("/api/items/expense").json()
    assert len(back) == 1 and back[0]["amount"] == 12.5 and back[0]["note"] == "kopi"

    # the same file again: nothing new
    again = a.post("/api/import?dry_run=false", json=data, headers=H).json()
    assert again["total"] == {"unchanged": 2}
    assert len(a.get("/api/items/expense").json()) == 1


def test_import_never_overwrites_a_newer_edit():
    a = solo("ben")
    e = a.post("/api/items/expense", json={"amount": 10, "cat": "Food"}, headers=H).json()
    data = _export(a)
    a.patch(f"/api/items/expense/{e['id']}", json={"amount": 99}, headers=H)
    r = a.post("/api/import?dry_run=false", json=data, headers=H).json()
    assert r["kinds"]["expense"] == {"kept_newer": 1}
    assert a.get("/api/items/expense").json()[0]["amount"] == 99


def test_import_rejects_bad_files_and_reports_invalid_items():
    a = solo("cai")
    assert a.post("/api/import", json={"hello": 1}, headers=H).status_code == 400
    r = a.post(
        "/api/import",
        json={
            "items": [
                {"kind": "expense", "id": 1, "amount": -5},
                {"kind": "nope"},
                {"kind": "photo", "file": "x"},
            ]
        },
        headers=H,
    ).json()
    assert r["kinds"]["expense"] == {"invalid": 1}
    assert r["total"]["skipped"] == 2
    assert r["problems"]


def test_import_only_touches_your_own_items(pair):
    a, b = pair
    e = b.post("/api/items/expense", json={"amount": 7, "cat": "Food"}, headers=H).json()
    data = {"items": [{**e, "amount": 1, "updated_at": e["updated_at"] + 1000}]}
    r = a.post("/api/import?dry_run=false", json=data, headers=H).json()
    assert r["kinds"]["expense"] == {"created": 1}  # a copy for Alice, Bob's stays as it was
    amounts = sorted(x["amount"] for x in b.get("/api/items/expense").json())
    assert 7 in amounts


def test_create_with_the_same_client_ref_is_one_item():
    """The offline queue retries a save; the server must not make a second copy."""
    a = solo("dee")
    body = {"amount": 4.2, "cat": "Food", "client_ref": "abc123def456"}
    one = a.post("/api/items/expense", json=body, headers=H).json()
    two = a.post("/api/items/expense", json=body, headers=H).json()
    assert one["id"] == two["id"]
    assert len(a.get("/api/items/expense").json()) == 1
    assert a.post("/api/items/expense", json={**body, "client_ref": "x"}, headers=H).status_code == 400
