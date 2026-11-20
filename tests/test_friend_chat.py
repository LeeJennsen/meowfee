"""Friend chats do what the partner chat does: stickers and GIFs, view once, video notes,
places, polls, events, checklists and effects. Only the chat's members can see or answer
any of it."""

from .conftest import H, user
from .test_server import PNG

IMG = {**H, "content-type": "image/png"}


def person(name):
    c = user(name)
    return c, c.get("/api/social/me").json()["me"]["id"]


def friends_chat():
    """Two friends with a chat, and a stranger: ((client, id) x 3, chat id)."""
    a, b, s = person("fcA"), person("fcB"), person("fcS")
    assert a[0].post(f"/api/social/friends/{b[1]}/request", headers=H).json()["friend"] == "sent"
    assert b[0].post(f"/api/social/friends/{a[1]}/accept", headers=H).json()["friend"] == "friends"
    cid = a[0].post(f"/api/social/chats/dm/{b[1]}", headers=H).json()["id"]
    return a, b, s, cid


def send(c, cid, **body):
    return c.post(f"/api/social/chats/{cid}/messages", json=body, headers=H)


def upload(c):
    r = c.post("/api/social/upload?kind=chat", content=PNG, headers=IMG)
    assert r.status_code == 200, r.text
    return r.json()["id"]


def test_rich_kinds_and_answers(client):
    (a, _), (b, bid), (s, _), cid = friends_chat()
    poll = send(a, cid, kind="poll", body="Pizza or sushi?", meta={"options": ["Pizza", "Sushi"]})
    assert poll.status_code == 200, poll.text
    pid = poll.json()["id"]
    assert poll.json()["meta"]["votes"] == {}
    assert send(a, cid, kind="poll", body="Only one?", meta={"options": ["x"]}).status_code == 400

    r = b.post(f"/api/social/messages/{pid}/act", json={"vote": [1]}, headers=H)
    assert r.status_code == 200 and r.json()["meta"]["votes"] == {str(bid): [1]}
    assert b.post(f"/api/social/messages/{pid}/act", json={"vote": [0, 1]}, headers=H).status_code == 400
    # someone outside the chat can't see or answer it
    assert s.post(f"/api/social/messages/{pid}/act", json={"vote": [0]}, headers=H).status_code == 404
    assert s.get(f"/api/social/chats/{cid}").status_code == 404

    ev = send(a, cid, kind="event", body="Dinner", meta={"at": 2_000_000_000, "place": "Penang"}).json()
    assert ev["meta"]["place"] == "Penang"
    r = b.post(f"/api/social/messages/{ev['id']}/act", json={"rsvp": "yes"}, headers=H).json()
    assert r["meta"]["rsvp"] == {str(bid): "yes"}
    assert b.post(f"/api/social/messages/{ev['id']}/act", json={"rsvp": "nah"}, headers=H).status_code == 422
    assert b.post(f"/api/social/messages/{ev['id']}/act", json={"vote": [0]}, headers=H).status_code == 400

    cl = send(a, cid, kind="checklist", body="Packing", meta={"items": ["Tent", "Torch"]}).json()
    r = b.post(f"/api/social/messages/{cl['id']}/act", json={"check": 1}, headers=H).json()
    assert r["meta"]["items"][1]["done"] == bid
    r = a.post(f"/api/social/messages/{cl['id']}/act", json={"add_item": "Snacks"}, headers=H).json()
    assert [i["t"] for i in r["meta"]["items"]] == ["Tent", "Torch", "Snacks"]
    assert b.post(f"/api/social/messages/{cl['id']}/act", json={"check": 9}, headers=H).status_code == 400
    # stored in the 8-character kind column as "list", always shown as "checklist"
    assert cl["kind"] == "checklist"
    re = send(b, cid, body="on it", reply_to=cl["id"]).json()
    assert re["meta"]["reply_to"]["kind"] == "checklist"
    assert [m["kind"] for m in a.get(f"/api/social/chats/{cid}").json()["messages"]].count("checklist") == 1

    loc = send(a, cid, kind="location", body="Here", meta={"lat": 3.1, "lng": 101.6}).json()
    assert loc["meta"]["lat"] == 3.1
    assert send(a, cid, kind="location", meta={"lat": 300, "lng": 0}).status_code == 400

    st = send(a, cid, kind="sticker", meta={"pack": "cats", "id": "wave", "effect": "confetti"}).json()
    assert st["meta"] == {"pack": "cats", "id": "wave", "effect": "confetti"}
    assert send(a, cid, kind="sticker", meta={"pack": "../x", "id": "1"}).status_code == 400
    assert send(a, cid, kind="sticker", meta={"text": "Hi!", "style": "bubble"}).json()["body"] == "Hi!"
    fx = send(a, cid, body="happy birthday", meta={"effect": "hearts"}).json()
    assert fx["meta"]["effect"] == "hearts"
    assert "effect" not in send(a, cid, body="x", meta={"effect": "<script>"}).json()["meta"]
    # the stranger can't post into the chat
    assert send(s, cid, body="hi").status_code == 404


def test_view_once_opens_once_for_each_member(client):
    (a, _), (b, _), (s, _), cid = friends_chat()
    f = upload(a)
    m = send(a, cid, kind="photo", file={"id": f}, meta={"once": True, "w": 4, "h": 3}).json()
    assert m["meta"]["once"] is True and m["meta"]["w"] == 4
    url = m["meta"]["url"]
    assert s.get(url).status_code == 404  # not in the chat
    assert a.get(url).status_code == 410  # the sender can't open it either
    r = b.get(url)
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    assert b.get(url).status_code == 410  # opened: gone
    got = b.get(f"/api/social/chats/{cid}").json()["messages"]
    assert next(x for x in got if x["id"] == m["id"])["meta"]["opened_by"]

    # a round video note keeps its shape and length
    v = send(a, cid, kind="video", file={"id": upload(a)}, meta={"round": True, "duration": 4.2})
    assert v.status_code == 400  # a picture isn't a video


def test_saved_gifs_are_copied_into_the_chat(client):
    (a, _), (b, _), (s, _), cid = friends_chat()
    a.post("/api/couple", headers=H)  # a space of your own, where your saved files live
    s.post("/api/couple", headers=H)
    up = a.post("/api/chat/files", content=PNG, headers={**IMG, "x-file-name": "cat.png"})
    assert up.status_code == 200, up.text
    lib = up.json()["file"]
    r = send(a, cid, kind="gif", lib=lib, meta={"w": 10, "h": 10, "title": "Cat"})
    assert r.status_code == 200, r.text
    url = r.json()["meta"]["url"]
    assert r.json()["meta"]["file"] != lib  # a copy: your couple's file stays private
    assert b.get(url).status_code == 200
    assert s.get(url).status_code == 404
    # someone else's file can't be sent
    other = s.post("/api/chat/files", content=PNG, headers={**IMG, "x-file-name": "x.png"}).json()["file"]
    assert send(a, cid, kind="gif", lib=other).status_code == 400
    assert send(a, cid, kind="gif").status_code == 400


def test_search_is_for_members_only(client):
    (a, _), (b, _), (s, _), cid = friends_chat()
    send(a, cid, body="Meet at the 50% sale")
    send(b, cid, body="ok see you https://example.com")
    send(a, cid, kind="checklist", body="Groceries", meta={"items": ["Milk"]})
    hits = b.get(f"/api/social/chats/{cid}/search", params={"q": "50%"}).json()
    assert [m["body"] for m in hits] == ["Meet at the 50% sale"]
    assert len(a.get(f"/api/social/chats/{cid}/search", params={"kind": "link"}).json()) == 1
    assert [
        m["kind"] for m in a.get(f"/api/social/chats/{cid}/search", params={"kind": "checklist"}).json()
    ] == ["checklist"]
    assert len(a.get(f"/api/social/chats/{cid}/search", params={"sender": "them"}).json()) == 1
    assert a.get(f"/api/social/chats/{cid}/search").json() == []
    assert s.get(f"/api/social/chats/{cid}/search", params={"q": "sale"}).status_code == 404
