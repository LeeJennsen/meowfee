"""Unit tests for the pieces that don't need HTTP."""

import asyncio

import fakeredis
import pytest

from meowfee.core import security
from meowfee.core.ratelimit import MemoryRateLimiter, RedisRateLimiter
from meowfee.realtime.hub import build_hub
from meowfee.schemas.items import ItemValidationError, validate_item
from meowfee.services.live import distance_m


def test_password_hash_roundtrip():
    async def go():
        h = await security.hash_password("correct horse")
        assert h.startswith("scrypt$") and "correct" not in h
        assert await security.verify_password("correct horse", h)
        assert not await security.verify_password("wrong", h)
        assert not await security.verify_password("x", "garbage")

    asyncio.run(go())


def test_tokens_are_stored_hashed():
    token, digest = security.new_session_token()
    assert digest == security.hash_token(token) and token not in digest
    assert len(security.invite_code()) == 6


@pytest.mark.parametrize(
    "kind, data, ok",
    [
        ("expense", {"amount": 12.5, "split": "shared"}, True),
        ("expense", {"amount": "lots"}, False),
        ("expense", {"amount": 5, "split": "half"}, False),
        ("place", {"name": "Home", "lat": 3.1, "lng": 101.6}, True),
        ("place", {"name": "Moon", "lat": 300, "lng": 0}, False),
        ("wish", {"title": "Book", "link": "javascript:alert(1)"}, False),
        ("sleep", {"day": "2026-11-11", "hours": 30}, False),
        ("memo", {"text": "hi", "anything_else": [1, 2]}, True),  # extra fields allowed
    ],
)
def test_item_validation(kind, data, ok):
    if ok:
        assert validate_item(kind, data)
    else:
        with pytest.raises(ItemValidationError):
            validate_item(kind, data)


def test_reserved_fields_are_stripped():
    assert "user_id" not in validate_item("memo", {"text": "x", "user_id": 999, "id": 1})


def test_distance():
    assert distance_m(0, 0, 0, 0) == 0
    assert 110_000 < distance_m(0, 0, 1, 0) < 112_000


def test_rate_limiters(monkeypatch):
    # a fixed clock: five hits never straddle two windows (that made this test flaky)
    import meowfee.core.ratelimit as rl

    monkeypatch.setattr(rl.time, "time", lambda: 1_800_000_030.0)

    async def go(limiter):
        results = [await limiter.hit("k", 3, 60) for _ in range(5)]
        assert results == [True, True, True, False, False]

    asyncio.run(go(MemoryRateLimiter()))
    asyncio.run(go(RedisRateLimiter(fakeredis.FakeAsyncRedis())))


class _FakeWS:
    def __init__(self):
        self.got = []

    async def send_json(self, m):
        self.got.append(m)


@pytest.mark.parametrize("use_redis", [False, True])
def test_hub_delivers_across_instances_and_tracks_presence(use_redis):
    async def go():
        server = fakeredis.FakeServer()
        r1 = fakeredis.FakeAsyncRedis(server=server, decode_responses=True) if use_redis else None
        r2 = fakeredis.FakeAsyncRedis(server=server, decode_responses=True) if use_redis else None
        a, b = build_hub(r1), build_hub(r2)
        await a.start()
        await b.start()
        ws = _FakeWS()
        conn = await b.connect(7, ws)  # user 7 is connected to instance B
        await a.send([7], {"t": "hello"})  # event raised on instance A
        for _ in range(50):
            if ws.got:
                break
            await asyncio.sleep(0.05)
        if use_redis:
            assert ws.got == [{"t": "hello"}]
            assert await a.is_online(7)  # presence is shared
        else:
            assert await b.is_online(7)
        await b.disconnect(7, conn)
        assert not await b.is_online(7)
        await a.stop()
        await b.stop()

    asyncio.run(go())
