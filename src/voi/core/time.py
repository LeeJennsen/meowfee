"""Time helpers. The database stores UTC datetimes; the API speaks epoch seconds."""

from __future__ import annotations

from datetime import UTC, datetime


def utcnow() -> datetime:
    return datetime.now(UTC)


def epoch(dt: datetime | None) -> float | None:
    if dt is None:
        return None
    if dt.tzinfo is None:  # SQLite drops the zone; values are always written as UTC
        dt = dt.replace(tzinfo=UTC)
    return dt.timestamp()


def from_epoch(ts: float) -> datetime:
    return datetime.fromtimestamp(ts, UTC)


def aware(dt: datetime) -> datetime:
    """The same moment with its UTC zone (SQLite hands datetimes back without one)."""
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)
