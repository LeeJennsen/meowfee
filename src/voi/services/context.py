"""Everything a service call needs, bundled so signatures stay short."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from voi.config import Settings
from voi.core.ratelimit import RateLimiter
from voi.realtime.hub import Hub
from voi.storage import MediaStorage


@dataclass(slots=True)
class Ctx:
    db: AsyncSession
    hub: Hub
    settings: Settings
    storage: MediaStorage
    limiter: RateLimiter
