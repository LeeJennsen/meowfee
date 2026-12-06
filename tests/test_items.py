"""Money is owned: a partner sees the other's non-private accounts and transactions
but can't change, delete or move money through them. Joint ones are both partners'."""

from .conftest import H


def _acc(c, name, **kw):
    r = c.post(
        "/api/items/account",
        json={"name": name, "type": "bank", "opening": 100, "private": False, **kw},
        headers=H,
    )
    r.raise_for_status()
    return r.json()["id"]


def test_partner_money_is_view_only(pair):
    a, b = pair
    jen = _acc(a, "Jen Maybank")
    secret = _acc(a, "Jen Secret", private=True)
    tx = a.post("/api/items/expense", json={"amount": 12, "title": "Lunch", "account": jen}, headers=H).json()
    goal = a.post("/api/items/goal", json={"title": "Trip", "target": 1000}, headers=H).json()
    bill = a.post("/api/items/recurring", json={"title": "Phone", "amount": 50, "account": jen, "next": "2030-01-01"},
                  headers=H).json()  # fmt: skip
    budget = a.post("/api/items/budget", json={"cat": "Food", "amount": 500}, headers=H).json()

    # Lee can see the visible ones, never the private one
    assert {x["name"] for x in b.get("/api/items/account").json()} == {"Jen Maybank"}
    assert [x["id"] for x in b.get("/api/items/expense").json()] == [tx["id"]]

    # … but can't change or delete any of Jen's money
    for kind, item in (
        ("account", {"id": jen}),
        ("expense", tx),
        ("goal", goal),
        ("recurring", bill),
        ("budget", budget),
    ):
        assert (
            b.patch(
                f"/api/items/{kind}/{item['id']}", json={"title": "x", "name": "x"}, headers=H
            ).status_code
            == 403
        )
        assert b.delete(f"/api/items/{kind}/{item['id']}", headers=H).status_code == 403
    assert b.patch(f"/api/items/account/{secret}", json={"name": "x"}, headers=H).status_code == 404

    # … nor spend from, pay into or transfer through Jen's account
    lee = _acc(b, "Lee DBS")
    assert b.post("/api/items/expense", json={"amount": 5, "account": jen}, headers=H).status_code == 403
    assert (
        b.post(
            "/api/items/expense", json={"amount": 5, "type": "income", "account": jen}, headers=H
        ).status_code
        == 403
    )
    assert b.post("/api/items/expense", json={"amount": 5, "type": "transfer", "account": lee, "to_account": jen},
                  headers=H).status_code == 403  # fmt: skip
    assert b.post("/api/items/expense", json={"amount": 5, "type": "transfer", "account": jen, "to_account": lee},
                  headers=H).status_code == 403  # fmt: skip
    assert b.post("/api/items/recurring", json={"title": "x", "amount": 5, "account": jen, "next": "2030-01-01"},
                  headers=H).status_code == 403  # fmt: skip
    own = b.post("/api/items/expense", json={"amount": 5, "account": lee}, headers=H).json()
    assert b.patch(f"/api/items/expense/{own['id']}", json={"account": jen}, headers=H).status_code == 403

    # Jen's things are untouched
    assert next(x for x in a.get("/api/items/account").json() if x["id"] == jen)["name"] == "Jen Maybank"
    assert a.patch(f"/api/items/expense/{tx['id']}", json={"title": "Lunch!"}, headers=H).status_code == 200


def test_joint_accounts_are_both_partners(pair):
    a, b = pair
    joint = _acc(a, "Household", joint=True)
    lee = _acc(b, "Lee DBS")
    assert b.post("/api/items/expense", json={"amount": 5, "account": joint}, headers=H).status_code == 200
    assert b.post("/api/items/expense", json={"amount": 5, "type": "transfer", "account": lee, "to_account": joint},
                  headers=H).status_code == 200  # fmt: skip
    r = b.patch(f"/api/items/account/{joint}", json={"name": "Home", "joint": False}, headers=H)
    assert (
        r.status_code == 200 and r.json()["name"] == "Home" and r.json()["joint"] is True
    )  # only Jen un-shares it
    assert b.delete(f"/api/items/account/{joint}", headers=H).status_code == 403  # only its owner deletes it
