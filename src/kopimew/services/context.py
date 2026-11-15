"""Everything a service call needs, bundled so signatures stay short."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from kopimew.config import Settings
from kopimew.core.ratelimit import RateLimiter
from kopimew.realtime.hub import Hub
from kopimew.storage import MediaStorage


@dataclass(slots=True)
class Ctx:
    db: AsyncSession
    hub: Hub
    settings: Settings
    storage: MediaStorage
    limiter: RateLimiter
