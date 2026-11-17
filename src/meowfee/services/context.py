"""Everything a service call needs, bundled so signatures stay short."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from meowfee.config import Settings
from meowfee.core.ratelimit import RateLimiter
from meowfee.realtime.hub import Hub
from meowfee.storage import MediaStorage


@dataclass(slots=True)
class Ctx:
    db: AsyncSession
    hub: Hub
    settings: Settings
    storage: MediaStorage
    limiter: RateLimiter
