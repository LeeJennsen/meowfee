"""What each person shares. Everything is opt-in and can be paused."""

from __future__ import annotations

from typing import Any

from meowfee.core.time import utcnow
from meowfee.db import User

DEFAULT_SHARING: dict[str, Any] = {
    "location": False,  # off until the person turns it on
    "friends_location": False,  # your friends see you on their map (off until you turn it on)
    "battery": True,
    "activity": True,
    "last_seen": True,
    "paused_until": 0,  # "pause everything" until this epoch time
    "history_days": 7,  # how long location history is kept
}
SWITCHES = ("location", "battery", "activity", "last_seen")


def sharing_of(user: User) -> dict[str, Any]:
    return {**DEFAULT_SHARING, **(user.sharing or {})}


def is_paused(sharing: dict[str, Any]) -> bool:
    return float(sharing.get("paused_until") or 0) > utcnow().timestamp()
