"""Fixed-window rate limiting: in memory for one process, Redis when shared."""

from __future__ import annotations

import time
from collections import defaultdict
from typing import Protocol


class RateLimiter(Protocol):
    async def hit(self, key: str, limit: int, window_s: int) -> bool:
        """Record one attempt; False when the limit for this window is used up."""

    async def used(self, key: str, window_s: int) -> int:
        """How many attempts are recorded in this window (nothing is recorded)."""


class MemoryRateLimiter:
    def __init__(self) -> None:
        self._counts: dict[str, tuple[int, int]] = defaultdict(lambda: (0, 0))

    async def hit(self, key: str, limit: int, window_s: int) -> bool:
        window = int(time.time() // window_s)
        w, n = self._counts[key]
        n = n + 1 if w == window else 1
        self._counts[key] = (window, n)
        if len(self._counts) > 50_000:  # crude bound on memory
            self._counts.clear()
        return n <= limit

    async def used(self, key: str, window_s: int) -> int:
        w, n = self._counts.get(key, (0, 0))
        return n if w == int(time.time() // window_s) else 0


class RedisRateLimiter:
    def __init__(self, redis) -> None:
        self._r = redis

    async def hit(self, key: str, limit: int, window_s: int) -> bool:
        k = f"meowfee:rl:{key}:{int(time.time() // window_s)}"
        async with self._r.pipeline(transaction=True) as p:
            n, _ = await p.incr(k).expire(k, window_s).execute()
        return int(n) <= limit

    async def used(self, key: str, window_s: int) -> int:
        n = await self._r.get(f"meowfee:rl:{key}:{int(time.time() // window_s)}")
        return int(n or 0)
