"""Calls that ring while the other phone has kopimew closed."""

import asyncio
from types import SimpleNamespace

from kopimew.api.routes import ws
from kopimew.services import push

from .conftest import H


def test_offer_waits_and_rings_then_clears(monkeypatch):
    rung, ended = [], []

    async def ring(ctx, caller, callee, video):
        rung.append((caller.id, callee.id, video))

    async def end(ctx, caller, callee):
        ended.append(callee.id)

    monkeypatch.setattr(push, "notify_call", ring)
    monkeypatch.setattr(push, "notify_call_ended", end)
    ws.PENDING_CALLS.clear()
    a, b = SimpleNamespace(id=1, display_name="A"), SimpleNamespace(id=2, display_name="B")
    run = lambda m: asyncio.run(ws.track_call(None, a, b, m))  # noqa: E731

    run({"t": "rtc", "type": "offer", "video": True})
    run({"t": "rtc", "type": "ice", "candidate": {}})
    assert rung == [(1, 2, True)]
    assert [m["type"] for m in ws.PENDING_CALLS[2]["msgs"]] == ["offer", "ice"]
    run({"t": "rtc", "type": "hangup"})
    assert 2 not in ws.PENDING_CALLS and ended == [2]  # missed-call notification


def test_answer_clears_without_missed_call(monkeypatch):
    async def noop(*a, **k):
        return None

    monkeypatch.setattr(push, "notify_call", noop)
    ended = []
    monkeypatch.setattr(push, "notify_call_ended", lambda *a: ended.append(1) or noop())
    ws.PENDING_CALLS.clear()
    a, b = SimpleNamespace(id=1, display_name="A"), SimpleNamespace(id=2, display_name="B")
    asyncio.run(ws.track_call(None, a, b, {"t": "rtc", "type": "offer"}))
    asyncio.run(ws.track_call(None, b, a, {"t": "rtc", "type": "answer"}))
    assert ws.PENDING_CALLS == {} and ended == []


def test_decline_from_notification(pair):
    a, _b = pair
    me = a.get("/api/me").json()["user"]["id"]
    ws.PENDING_CALLS[me] = {"at": 0, "msgs": []}
    assert a.post("/api/calls/decline", headers=H).json() == {"ok": True}
    assert me not in ws.PENDING_CALLS
