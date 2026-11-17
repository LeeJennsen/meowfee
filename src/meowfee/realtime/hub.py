"""Realtime delivery and presence.

Every app instance keeps its own WebSocket connections. Events are published
to a broker; each instance delivers them to the sockets it holds. With one
instance the broker is in-memory; with several, Redis pub/sub fans events out
and a Redis sorted set tracks who is online across all of them.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from collections import defaultdict
from collections.abc import Awaitable, Callable, Iterable
from typing import Any, Protocol

from starlette.websockets import WebSocket

log = logging.getLogger(__name__)

Deliver = Callable[[list[int], dict[str, Any]], Awaitable[None]]
CHANNEL = "meowfee:events"
PRESENCE_TTL = 90  # seconds; clients ping every 25 s


class Broker(Protocol):
    async def start(self, deliver: Deliver) -> None: ...
    async def publish(self, user_ids: list[int], payload: dict[str, Any]) -> None: ...
    async def stop(self) -> None: ...


class Presence(Protocol):
    async def add(self, user_id: int, conn_id: str) -> None: ...
    async def touch(self, user_id: int, conn_id: str) -> None: ...
    async def remove(self, user_id: int, conn_id: str) -> None: ...
    async def is_online(self, user_id: int) -> bool: ...


# ── single instance ───────────────────────────────────────────────────────────


class MemoryBroker:
    def __init__(self) -> None:
        self._deliver: Deliver | None = None

    async def start(self, deliver: Deliver) -> None:
        self._deliver = deliver

    async def publish(self, user_ids: list[int], payload: dict[str, Any]) -> None:
        if self._deliver:
            await self._deliver(user_ids, payload)

    async def stop(self) -> None:
        self._deliver = None


class MemoryPresence:
    def __init__(self) -> None:
        self._conns: dict[int, set[str]] = defaultdict(set)

    async def add(self, user_id: int, conn_id: str) -> None:
        self._conns[user_id].add(conn_id)

    async def touch(self, user_id: int, conn_id: str) -> None:
        self._conns[user_id].add(conn_id)

    async def remove(self, user_id: int, conn_id: str) -> None:
        self._conns[user_id].discard(conn_id)

    async def is_online(self, user_id: int) -> bool:
        return bool(self._conns.get(user_id))


# ── many instances (Redis) ────────────────────────────────────────────────────


class RedisBroker:
    def __init__(self, redis) -> None:
        self._r = redis
        self._task: asyncio.Task | None = None

    async def start(self, deliver: Deliver) -> None:
        pubsub = self._r.pubsub()
        await pubsub.subscribe(CHANNEL)

        async def listen() -> None:
            while True:
                try:
                    msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
                    if msg and msg.get("type") == "message":
                        event = json.loads(msg["data"])
                        await deliver(event["to"], event["payload"])
                except asyncio.CancelledError:
                    await pubsub.aclose()
                    raise
                except Exception:  # keep listening through bad messages and blips
                    log.exception("realtime listener error")
                    await asyncio.sleep(1)

        self._task = asyncio.create_task(listen(), name="meowfee-redis-listener")

    async def publish(self, user_ids: list[int], payload: dict[str, Any]) -> None:
        await self._r.publish(CHANNEL, json.dumps({"to": user_ids, "payload": payload}))

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)


class RedisPresence:
    """One sorted set per user: member = connection, score = when it expires."""

    def __init__(self, redis) -> None:
        self._r = redis

    def _key(self, user_id: int) -> str:
        return f"meowfee:online:{user_id}"

    async def add(self, user_id: int, conn_id: str) -> None:
        await self.touch(user_id, conn_id)

    async def touch(self, user_id: int, conn_id: str) -> None:
        key = self._key(user_id)
        async with self._r.pipeline(transaction=True) as p:
            await p.zadd(key, {conn_id: time.time() + PRESENCE_TTL}).expire(key, PRESENCE_TTL * 2).execute()

    async def remove(self, user_id: int, conn_id: str) -> None:
        await self._r.zrem(self._key(user_id), conn_id)

    async def is_online(self, user_id: int) -> bool:
        return await self._r.zcount(self._key(user_id), time.time(), "+inf") > 0


# ── the hub ───────────────────────────────────────────────────────────────────


class Hub:
    def __init__(self, broker: Broker, presence: Presence) -> None:
        self.broker = broker
        self.presence = presence
        self._local: dict[int, dict[str, WebSocket]] = defaultdict(dict)

    async def start(self) -> None:
        await self.broker.start(self._deliver_local)

    async def stop(self) -> None:
        await self.broker.stop()

    async def connect(self, user_id: int, ws: WebSocket) -> str:
        conn_id = uuid.uuid4().hex
        self._local[user_id][conn_id] = ws
        await self.presence.add(user_id, conn_id)
        return conn_id

    async def disconnect(self, user_id: int, conn_id: str) -> None:
        self._local[user_id].pop(conn_id, None)
        if not self._local[user_id]:
            self._local.pop(user_id, None)
        await self.presence.remove(user_id, conn_id)

    async def touch(self, user_id: int, conn_id: str) -> None:
        await self.presence.touch(user_id, conn_id)

    async def is_online(self, user_id: int) -> bool:
        return await self.presence.is_online(user_id)

    async def send(self, user_ids: Iterable[int], payload: dict[str, Any]) -> None:
        ids = sorted({u for u in user_ids if u})
        if ids:
            await self.broker.publish(ids, payload)

    async def _deliver_local(self, user_ids: list[int], payload: dict[str, Any]) -> None:
        for uid in user_ids:
            for conn_id, ws in list(self._local.get(uid, {}).items()):
                try:
                    await ws.send_json(payload)
                except Exception:
                    # A dead socket: forget it; its own handler cleans up presence.
                    self._local.get(uid, {}).pop(conn_id, None)


def build_hub(redis=None) -> Hub:
    if redis is None:
        return Hub(MemoryBroker(), MemoryPresence())
    return Hub(RedisBroker(redis), RedisPresence(redis))
