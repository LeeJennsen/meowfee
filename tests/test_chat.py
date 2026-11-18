"""Chat: receipts, edits, pins, stars, polls, attachments, view once, disappearing, scheduling."""

from datetime import timedelta

import pytest
from sqlalchemy import update

from meowfee.core.time import utcnow
from meowfee.db import Message, ScheduledMessage
from meowfee.services import messages as svc

from .conftest import H

WEBM = b"\x1aE\xdf\xa3" + b"\x00" * 200
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000100e221bc330000000049454e44ae426082"
)


def send(c, **body):
    r = c.post("/api/messages", json=body, headers=H)
    assert r.status_code == 200, r.text
    return r.json()


def run(client, fn):
    """Run a service function with a real session (for jobs and time travel)."""
    st = client.app.state

    async def go():
        from meowfee.services.context import Ctx

        async with st.db.session() as s:
            return await fn(
                Ctx(db=s, hub=st.hub, settings=st.settings, storage=st.storage, limiter=st.limiter), s
            )

    return client.portal.call(go)


def test_retry_with_client_id_is_not_duplicated(pair):
    a, b = pair
    one = send(a, body="hello", client_id="abcd1234efgh")
    two = send(a, body="hello", client_id="abcd1234efgh")
    assert one["id"] == two["id"]
    assert len([m for m in b.get("/api/messages").json() if m["body"] == "hello"]) == 1


def test_edit_window_and_unsend_rules(pair, monkeypatch):
    a, b = pair
    m = send(a, body="typo")
    assert a.patch(f"/api/messages/{m['id']}", json={"body": "fixed"}, headers=H).json()["meta"]["edited"]
    assert b.patch(f"/api/messages/{m['id']}", json={"body": "nope"}, headers=H).status_code == 403
    monkeypatch.setattr(svc, "EDIT_WINDOW", timedelta(0))
    assert a.patch(f"/api/messages/{m['id']}", json={"body": "late"}, headers=H).status_code == 403
    monkeypatch.setattr(svc, "UNSEND_WINDOW", timedelta(0))
    assert a.patch(f"/api/messages/{m['id']}", json={"unsend": True}, headers=H).status_code == 403


def test_star_and_delete_for_me_are_private(pair):
    a, b = pair
    m = send(a, body="remember this")
    a.patch(f"/api/messages/{m['id']}", json={"star": True}, headers=H)
    assert [x["id"] for x in a.get("/api/messages", params={"starred": True}).json()] == [m["id"]]
    assert b.get("/api/messages", params={"starred": True}).json() == []
    b.patch(f"/api/messages/{m['id']}", json={"hide": True}, headers=H)
    assert m["id"] not in [x["id"] for x in b.get("/api/messages").json()]
    assert m["id"] in [x["id"] for x in a.get("/api/messages").json()]


def test_pin_and_reactions(pair):
    a, b = pair
    m = send(a, body="wifi password is mochi123")
    r = b.patch(f"/api/messages/{m['id']}", json={"pin": "7d"}, headers=H).json()
    assert r["meta"]["pin"]["by"]
    assert [x["id"] for x in a.get("/api/messages", params={"kind": "pinned"}).json()] == [m["id"]]
    assert b.patch(f"/api/messages/{m['id']}", json={"pin": "1y"}, headers=H).status_code == 422
    r = b.patch(f"/api/messages/{m['id']}", json={"react": "🫶🏻"}, headers=H).json()
    assert list(r["meta"]["reactions"].values()) == ["🫶🏻"]


def test_polls(pair):
    a, b = pair
    p = send(a, kind="poll", body="Dinner?", meta={"options": ["Sushi", "Nasi lemak", "Pizza"]})
    assert (
        b.patch(f"/api/messages/{p['id']}", json={"vote": [0, 1]}, headers=H).status_code == 400
    )  # single choice
    r = b.patch(f"/api/messages/{p['id']}", json={"vote": [1]}, headers=H).json()
    assert list(r["meta"]["votes"].values()) == [[1]]
    assert (
        a.post(
            "/api/messages", json={"kind": "poll", "body": "x", "meta": {"options": ["a"]}}, headers=H
        ).status_code
        == 400
    )


def test_delivered_read_and_receipts_privacy(pair):
    a, b = pair
    m = send(a, body="seen?")
    b.post("/api/messages/delivered", json={"upto": m["id"]}, headers=H)
    got = next(x for x in a.get("/api/messages").json() if x["id"] == m["id"])
    assert got["delivered_at"] and not got["read_at"]
    b.post("/api/messages/read", json={"upto": m["id"]}, headers=H)
    assert next(x for x in a.get("/api/messages").json() if x["id"] == m["id"])["read_at"]
    b.patch("/api/me", json={"profile": {"read_receipts": False}}, headers=H)
    assert next(x for x in a.get("/api/messages").json() if x["id"] == m["id"])["read_at"] is None
    info = a.get(f"/api/messages/{m['id']}/info").json()
    assert info["delivered"] and info["read"] is None and info["receipts_hidden"]
    assert a.get("/api/chat/unread").json()["unread"] == 0


def upload(c, data, ctype, name="x"):
    return c.post("/api/chat/files", content=data, headers={**H, "content-type": ctype, "x-file-name": name})


def test_attachments_are_checked(pair):
    a, b = pair
    f = upload(a, WEBM, "audio/webm", "voice.webm").json()
    v = send(a, kind="voice", meta={"file": f["file"], "duration": 3.2, "peaks": [10, 80, 200]})
    assert v["meta"]["peaks"] == [10, 80, 100] and v["meta"]["duration"] == 3.2
    assert upload(a, b"not audio", "audio/webm").status_code == 415  # contents don't match
    assert upload(a, b"MZ\x90\x00", "application/x-msdownload").status_code == 415
    assert (
        b.post("/api/messages", json={"kind": "voice", "meta": {"file": f["file"]}}, headers=H).status_code
        == 400
    )  # not hers
    assert (
        a.post("/api/messages", json={"kind": "video", "meta": {"file": f["file"]}}, headers=H).status_code
        == 400
    )  # wrong kind
    pdf = upload(a, b"%PDF-1.7 hello", "application/pdf", "Lease agreement.pdf").json()
    send(a, kind="file", meta={"file": pdf["file"]})
    r = b.get(f"/media/{pdf['file']}")
    assert r.status_code == 200 and "Lease%20agreement.pdf" in r.headers["content-disposition"]
    assert [m["kind"] for m in b.get("/api/messages", params={"kind": "file"}).json()] == ["file"]


def test_view_once_opens_once_for_the_recipient(pair):
    a, b = pair
    f = upload(a, PNG, "image/png").json()
    m = send(a, kind="photo", meta={"file": f["file"], "once": True})
    assert m["meta"]["once"]
    assert a.get(f"/media/{f['file']}").status_code == 410  # sender can't reopen
    first = b.get(f"/media/{f['file']}")
    assert first.status_code == 200 and first.headers["cache-control"] == "no-store"
    assert b.get(f"/media/{f['file']}").status_code == 410
    assert next(x for x in b.get("/api/messages").json() if x["id"] == m["id"])["meta"]["opened"]


def test_disappearing_messages_and_keep(client, pair):
    a, b = pair
    assert a.patch("/api/chat/settings", json={"disappear": 3600}, headers=H).status_code == 400
    a.patch("/api/chat/settings", json={"disappear": 86400}, headers=H)
    m = send(a, body="this will vanish")
    kept = send(a, body="keep me")
    assert m["expires_at"] and m["expires_at"] - m["created_at"] == pytest.approx(86400, abs=5)
    b.patch(f"/api/messages/{kept['id']}", json={"keep": True}, headers=H)

    async def expire(ctx, s):
        await s.execute(
            update(Message).where(Message.id == m["id"]).values(expires_at=utcnow() - timedelta(seconds=1))
        )
        await s.commit()
        return await svc.purge_expired(ctx)

    assert run(client, expire) >= 1
    ids = [x["id"] for x in b.get("/api/messages").json()]
    assert m["id"] not in ids and kept["id"] in ids
    assert any(x["kind"] == "system" and "24 hours" in x["body"] for x in b.get("/api/messages").json())
    a.patch("/api/chat/settings", json={"disappear": 0}, headers=H)


def test_scheduled_messages(client, pair):
    a, b = pair
    import time

    assert (
        a.post(
            "/api/chat/scheduled", json={"body": "too soon", "send_at": time.time()}, headers=H
        ).status_code
        == 400
    )
    s = a.post(
        "/api/chat/scheduled", json={"body": "Happy birthday!", "send_at": time.time() + 3600}, headers=H
    ).json()
    assert [x["id"] for x in a.get("/api/chat/scheduled").json()] == [s["id"]]
    assert b.get("/api/chat/scheduled").json() == []

    async def due(ctx, sess):
        await sess.execute(
            update(ScheduledMessage)
            .where(ScheduledMessage.id == s["id"])
            .values(send_at=utcnow() - timedelta(seconds=1))
        )
        await sess.commit()
        return await svc.send_due(ctx)

    assert run(client, due) == 1
    assert any(
        x["body"] == "Happy birthday!" and x["meta"].get("scheduled") for x in b.get("/api/messages").json()
    )
    assert a.get("/api/chat/scheduled").json() == []


def test_export_and_link_preview_guard(pair):
    a, _ = pair
    send(a, body="exported line")
    r = a.get("/api/chat/export")
    assert "exported line" in r.text and "attachment" in r.headers["content-disposition"]
    from meowfee.services import preview

    for bad in ("localhost", "127.0.0.1", "10.0.0.5", "169.254.169.254"):
        with pytest.raises(preview.PreviewError):
            preview._public_ip(bad, 80)
    assert a.get("/api/chat/preview", params={"url": "http://127.0.0.1:8000/"}).json() == {"preview": None}
    # A forged preview for a link that isn't in the message is dropped.
    m = send(a, body="look https://example.com", meta={"preview": {"url": "https://evil.test", "title": "x"}})
    assert "preview" not in m["meta"]


def test_push_subscription(pair):
    a, _ = pair
    key = a.get("/api/chat/push/key").json()["key"]
    assert len(key) > 80
    sub = {"endpoint": "https://push.example.com/abc123", "keys": {"p256dh": "x" * 20, "auth": "y" * 10}}
    assert a.post("/api/chat/push/subscribe", json=sub, headers=H).status_code == 200
    assert (
        a.post("/api/chat/push/subscribe", json={**sub, "endpoint": "http://insecure"}, headers=H).status_code
        == 422
    )


def test_search_finds_words_case_insensitively(pair):
    a, b = pair
    send(a, body="Coffee at 3? 50% off_today")
    send(b, body="something else")
    for q in ("coffee", "COFFEE", "50%", "off_t"):
        hits = b.get("/api/messages", params={"q": q}).json()
        assert [m["body"] for m in hits] == ["Coffee at 3? 50% off_today"], q
    assert b.get("/api/messages", params={"q": "nothing"}).json() == []


GIF = b"GIF89a" + b"\x01\x00\x01\x00\x00\x00\x00;"


def test_stickers_gifs_and_effects(pair):
    a, b = pair
    pack = send(a, kind="sticker", body="Love you", meta={"pack": "mochi", "id": "love", "effect": "hearts"})
    assert pack["meta"] == {"pack": "mochi", "id": "love", "effect": "hearts"}
    txt = send(a, kind="sticker", meta={"text": "  Miss you!  ", "style": "neon"})
    assert txt["body"] == "Miss you!" and txt["meta"]["style"] == "neon"
    assert (
        a.post(
            "/api/messages", json={"kind": "sticker", "meta": {"pack": "../x", "id": "y"}}, headers=H
        ).status_code
        == 400
    )
    assert send(a, body="hey", meta={"effect": "nope"})["meta"] == {}
    g = upload(a, GIF, "image/gif", "funny.gif").json()
    gif = send(a, kind="gif", meta={"file": g["file"], "w": 200, "h": 150, "title": "lol"})
    assert gif["meta"]["mime"] == "image/gif" and gif["meta"]["w"] == 200
    # The partner can't send a GIF file that isn't in the shared library ...
    assert (
        b.post("/api/messages", json={"kind": "gif", "meta": {"file": g["file"]}}, headers=H).status_code
        == 400
    )
    # ... until it's saved; the library keeps its own copy.
    lib = b.post("/api/chat/library", json={"file": g["file"], "kind": "gif"}, headers=H).json()
    copy = lib[0]["file"]
    assert copy != g["file"] and lib[0]["w"] == 200
    assert a.get("/api/chat/library").json()[0]["file"] == copy
    send(b, kind="gif", meta={"file": copy})
    a.patch(f"/api/messages/{gif['id']}", json={"unsend": True}, headers=H)
    assert a.get(f"/media/{copy}").status_code == 200  # the library copy survives
    assert a.delete(f"/api/chat/library/{copy}", headers=H).json() == []
    assert a.get(f"/media/{copy}").status_code == 200  # still shown in a message
    assert b.get("/api/messages", params={"kind": "gif"}).json()[-1]["meta"]["file"] == copy


def test_events_and_checklists(pair):
    a, b = pair
    ev = send(
        a, kind="event", body="Dinner date", meta={"at": 1_900_000_000, "place": "Bangsar", "note": "8pm"}
    )
    assert ev["meta"]["rsvp"] == {} and ev["meta"]["place"] == "Bangsar"
    assert (
        a.post("/api/messages", json={"kind": "event", "body": "x", "meta": {}}, headers=H).status_code == 400
    )
    r = b.patch(f"/api/messages/{ev['id']}", json={"rsvp": "yes"}, headers=H).json()
    assert list(r["meta"]["rsvp"].values()) == ["yes"]
    cl = send(a, kind="checklist", body="Groceries", meta={"items": ["milk", " ", "eggs"]})
    assert [i["t"] for i in cl["meta"]["items"]] == ["milk", "eggs"]
    r = b.patch(f"/api/messages/{cl['id']}", json={"check": 1}, headers=H).json()
    assert r["meta"]["items"][1]["done"] and not r["meta"]["items"][0]["done"]
    r = a.patch(f"/api/messages/{cl['id']}", json={"add_item": "bread"}, headers=H).json()
    assert r["meta"]["items"][2] == {"t": "bread", "done": None}
    assert a.patch(f"/api/messages/{cl['id']}", json={"check": 9}, headers=H).status_code == 400
    assert a.patch(f"/api/messages/{ev['id']}", json={"check": 0}, headers=H).status_code == 400
    assert b.get("/api/messages", params={"q": "grocer"}).json()[0]["id"] == cl["id"]


def test_at_most_three_pins(pair):
    a, b = pair
    ids = [send(a, body=f"pin {i}")["id"] for i in range(4)]
    for i in ids:
        a.patch(f"/api/messages/{i}", json={"pin": "7d"}, headers=H)
    pinned = [m["id"] for m in b.get("/api/messages").json() if m["meta"].get("pin")]
    assert pinned == ids[1:]


def test_chat_theme_and_photo_wallpaper(pair):
    a, b = pair
    assert (
        a.patch("/api/chat/settings", json={"theme": "ocean", "dim": 30}, headers=H).json()["theme"]
        == "ocean"
    )
    assert a.patch("/api/chat/settings", json={"theme": "bogus"}, headers=H).status_code == 400
    assert (
        a.patch("/api/chat/settings", json={"wallpaper": "img:" + "0" * 32 + ".jpg"}, headers=H).status_code
        == 400
    )
    f = upload(a, PNG, "image/png").json()["file"]
    s = b.patch("/api/chat/settings", json={"wallpaper": f"img:{f}"}, headers=H).json()
    assert s == {"disappear": 0, "wallpaper": f"img:{f}", "theme": "ocean", "dim": 30}


def test_search_by_sender_and_jump_to_date(pair):
    a, b = pair
    send(a, body="hello from a")
    m = send(b, body="hello from b")
    assert [x["body"] for x in a.get("/api/messages", params={"q": "hello", "sender": "them"}).json()] == [
        "hello from b"
    ]
    assert [x["body"] for x in a.get("/api/messages", params={"q": "hello", "sender": "me"}).json()] == [
        "hello from a"
    ]
    first = a.get("/api/messages/date", params={"ts": 0}).json()["id"]
    assert first < m["id"]
    assert a.get("/api/messages/date", params={"ts": m["created_at"] + 3600}).json()["id"] == m["id"]


def test_reminders_notify_only_me(client, pair):
    a, b = pair
    m = send(b, body="call the bank")
    assert a.post("/api/chat/reminders", json={"message_id": m["id"], "at": 1}, headers=H).status_code == 400
    import time

    r = a.post("/api/chat/reminders", json={"message_id": m["id"], "at": time.time() + 120}, headers=H).json()
    assert r["kind"] == "reminder" and r["message_id"] == m["id"]
    assert b.get("/api/chat/scheduled").json() == []

    async def due(ctx, sess):
        await sess.execute(update(ScheduledMessage).values(send_at=utcnow() - timedelta(seconds=1)))
        await sess.commit()
        return await svc.send_due(ctx)

    assert run(client, due) == 1
    assert len(b.get("/api/messages").json()) == 1  # no chat message was posted


def test_insights_and_zip_export(pair):
    import io
    import zipfile

    a, b = pair
    send(a, body="good morning ❤️❤️ 😂")
    send(b, body="morning! ❤️")
    f = upload(a, PNG, "image/png", "us.png").json()
    send(a, kind="photo", body="", meta={"file": f["file"]})
    st = a.get("/api/chat/stats", params={"tz": 480}).json()
    assert st["total"] == 3 and st["streak"] == 1 and st["active_days"] == 1
    assert dict((e, n) for e, n in st["top_emoji"])["❤"] == 3
    mine = next(p for p in st["people"] if p["messages"] == 2)
    assert mine["kinds"] == {"text": 1, "photo": 1} and mine["words"] == 4
    r = a.get("/api/chat/export.zip")
    z = zipfile.ZipFile(io.BytesIO(r.content))
    names = z.namelist()
    assert "chat.txt" in names and any(n.startswith("media/") and n.endswith("us.png") for n in names)
    assert "good morning" in z.read("chat.txt").decode()


def test_gif_search_is_off_without_a_key(pair):
    a, _ = pair
    assert a.get("/api/chat/gifs", params={"q": "cat"}).json() == {"enabled": False, "items": []}


def test_safe_get_refuses_other_hosts_and_private_ips():
    from meowfee.services.preview import PreviewError, safe_get

    with pytest.raises(PreviewError):
        safe_get("https://example.com/x.gif", allow_host=lambda h: h.endswith("klipy.com"))
    with pytest.raises(PreviewError):
        safe_get("http://127.0.0.1/x")
    with pytest.raises(PreviewError):
        safe_get("https://localhost:8443/x")


def test_search_looks_inside_lists_events_and_file_names(pair):
    a, b = pair
    cl = send(a, kind="checklist", body="Groceries", meta={"items": ["Milk", "eggs"]})
    ev = send(a, kind="event", body="Dinner", meta={"at": 1_900_000_000, "place": "Bangsar Village"})
    assert [m["id"] for m in b.get("/api/messages", params={"q": "milk"}).json()] == [cl["id"]]
    assert [m["id"] for m in b.get("/api/messages", params={"q": "bangsar", "kind": "event"}).json()] == [
        ev["id"]
    ]


def test_search_is_forgiving(pair):
    a, b = pair
    m1 = send(a, body="Dinner at *Café Crème* tonight?")
    m2 = send(a, body="Call me at 012-345 6789")
    m3 = send(a, body="Room 4B on level 12")
    poll = send(a, kind="poll", body="Weekend?", meta={"options": ["Langkawi", "Penang"]})
    f = upload(a, PNG, "image/png", "Passport scan.png").json()
    doc = send(a, kind="photo", body="", meta={"file": f["file"]})

    def ids(q):
        return [m["id"] for m in b.get("/api/messages", params={"q": q}).json()]

    assert ids("cafe creme") == [m1["id"]]  # accents and formatting don't matter
    assert ids("tonight dinner") == [m1["id"]]  # any word order
    assert ids("fé cr") == [m1["id"]]  # fragments inside words
    assert ids("0123456789") == [m2["id"]]  # a number however it was written
    assert ids("012 345") == [m2["id"]]
    assert ids("4") == [m2["id"], m3["id"]]  # one character works
    assert ids("level 12") == [m3["id"]]
    assert ids("penang") == [poll["id"]]  # poll options
    assert ids("passport") == [doc["id"]]  # file names
    assert ids("nothing here") == []
    # Edits are searchable too.
    a.patch(f"/api/messages/{m3['id']}", json={"body": "Room 7C"}, headers=H)
    assert ids("level") == []
    assert ids("7c") == [m3["id"]]


def test_audio_uploads_accept_other_type_names_and_untyped_files(pair):
    """Phones label MP3s as audio/mp3 or send no type; the contents decide (your own music)."""
    a, _ = pair
    mp3 = b"ID3\x04\x00\x00\x00\x00\x01\x05" + b"\x00" * 64
    for ctype in ("audio/mp3", "audio/x-mpeg", "application/octet-stream", ""):
        r = upload(a, mp3, ctype, "song.mp3")
        assert r.status_code == 200, (ctype, r.text)
        f = r.json()["file"]
        assert f.endswith(".mp3")
        assert a.get(f"/media/{f}").headers["content-type"].startswith("audio/mpeg")
    wav = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 32
    assert upload(a, wav, "audio/x-wav", "a.wav").json()["file"].endswith(".wav")
    assert (
        upload(a, b"\x00\x00\x00\x18ftypM4A " + b"\x00" * 32, "audio/x-m4a", "a.m4a")
        .json()["file"]
        .endswith(".m4a")
    )
    # still checked: a renamed program is refused whatever it claims to be
    assert upload(a, b"MZ\x90\x00" + b"\x00" * 32, "application/octet-stream", "song.mp3").status_code == 415
    assert upload(a, b"MZ\x90\x00" + b"\x00" * 32, "audio/mp3", "song.mp3").status_code == 415
