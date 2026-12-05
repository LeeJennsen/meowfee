"""Live state: presence, battery, activity, location, and saved-place alerts."""

from __future__ import annotations

import math
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, select

from meowfee.core.time import epoch, from_epoch, utcnow
from meowfee.db import Item, LiveState, LocationPoint, User

from . import messages
from .context import Ctx
from .people import partner_of
from .sharing import SWITCHES, is_paused, sharing_of

MIN_MOVE_M = 25  # store a history point only after moving this far…
MIN_GAP_S = 600  # …or after this long


def distance_m(a_lat: float, a_lng: float, b_lat: float, b_lng: float) -> float:
    r = 6_371_000
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp, dl = p2 - p1, math.radians(b_lng - a_lng)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


async def _state(ctx: Ctx, user_id: int) -> LiveState:
    st = await ctx.db.get(LiveState, user_id)
    if st is None:
        st = LiveState(user_id=user_id, data={})
        ctx.db.add(st)
    return st


async def visible(ctx: Ctx, user: User) -> dict[str, Any]:
    """What `user`'s partner is allowed to see of them right now."""
    s = sharing_of(user)
    st = await ctx.db.get(LiveState, user.id)
    data = (st.data if st else None) or {}
    out: dict[str, Any] = {"user_id": user.id, "sharing": {k: s[k] for k in SWITCHES}}
    if is_paused(s):
        out["paused_until"] = s["paused_until"]
        return out
    if s["last_seen"]:
        out["online"] = await ctx.hub.is_online(user.id)
        out["last_seen"] = epoch(st.last_seen) if st else None
    if s["battery"] and "battery" in data:
        out["battery"] = data["battery"]
    if s["activity"]:
        out |= {k: data[k] for k in ("activity", "status", "app_state", "screen", "display") if k in data}
    if s["location"] and "location" in data:
        out["location"] = data["location"]
        out["place"] = data.get("place")
    return out


async def snapshot(ctx: Ctx, user: User) -> dict[str, Any]:
    st = await ctx.db.get(LiveState, user.id)
    p = await partner_of(ctx, user)
    return {
        "me": {**((st.data if st else None) or {}), "last_seen": epoch(st.last_seen) if st else None},
        "partner": await visible(ctx, p) if p else None,
    }


async def push_to_partner(ctx: Ctx, user: User) -> None:
    p = await partner_of(ctx, user)
    if p:
        await ctx.hub.send([p.id], {"t": "live", "live": await visible(ctx, user)})


async def touch(ctx: Ctx, user: User) -> None:
    st = await _state(ctx, user.id)
    st.last_seen = utcnow()
    await ctx.db.commit()


async def forget_location(ctx: Ctx, user_id: int) -> None:
    st = await ctx.db.get(LiveState, user_id)
    if st and "location" in (st.data or {}):
        st.data = {k: v for k, v in st.data.items() if k not in ("location", "place")}
    await ctx.db.execute(delete(LocationPoint).where(LocationPoint.user_id == user_id))


async def history(ctx: Ctx, user: User, who: str, hours: float) -> list[dict[str, Any]]:
    target = await partner_of(ctx, user) if who == "partner" else user
    if not target:
        return []
    s = sharing_of(target)
    if target.id != user.id and (not s["location"] or is_paused(s)):
        return []
    since = utcnow() - timedelta(hours=max(1.0, min(hours, 24 * 90)))
    rows = await ctx.db.scalars(
        select(LocationPoint)
        .where(LocationPoint.user_id == target.id, LocationPoint.recorded_at >= since)
        .order_by(LocationPoint.recorded_at)
    )
    return [{"lat": p.lat, "lng": p.lng, "acc": p.accuracy, "at": epoch(p.recorded_at)} for p in rows]


def _coords(loc: Any) -> tuple[float, float, float] | None:
    if not isinstance(loc, dict):
        return None
    try:
        lat, lng, acc = float(loc["lat"]), float(loc["lng"]), float(loc.get("acc") or 0)
    except (KeyError, TypeError, ValueError):
        return None
    if not (-90 <= lat <= 90 and -180 <= lng <= 180) or math.isnan(lat) or math.isnan(lng):
        return None
    return lat, lng, acc


def _txt(v: Any, n: int) -> str:
    return v[:n] if isinstance(v, str) else ""


def _clean_state(k: str, v: Any) -> Any:
    """Only the expected shapes, plain text and numbers, ever reach the partner."""
    if v is None:
        return None
    if k == "battery":
        if not isinstance(v, dict):
            return None
        try:
            level = max(0, min(100, int(float(v.get("level", 0)))))
        except (TypeError, ValueError):
            level = 0
        return {"level": level, "charging": bool(v.get("charging"))}
    if k in ("status", "activity"):
        if not isinstance(v, dict):
            return None
        out = {"emoji": _txt(v.get("emoji"), 8), "text": _txt(v.get("text"), 80)}
        for num in ("until", "since", "at"):
            if isinstance(v.get(num), (int, float)):
                out[num] = float(v[num])
        if isinstance(v.get("kind"), str):
            out["kind"] = v["kind"][:20]
        return out
    if k == "app_state":
        return v if v in ("active", "background", "hidden") else None
    return None


async def update(ctx: Ctx, user: User, patch: dict[str, Any]) -> None:
    """Merge a state update from one of `user`'s devices.

    Location is only stored when the person shares it. Crossing a saved place's
    radius posts an "arrived at / left" note to the couple's chat.
    """
    s = sharing_of(user)
    st = await _state(ctx, user.id)
    data = dict(st.data or {})
    for k in ("battery", "activity", "status", "app_state"):
        if k in patch:
            data[k] = _clean_state(k, patch[k])
    if isinstance(patch.get("screen"), str):  # the part of Meowfee last used (e.g. "Chat")
        data["screen"] = patch["screen"].strip()[:40]
    if isinstance(
        patch.get("display"), dict
    ):  # the phone's screen: {"on": bool, "at": epoch} (Android service)
        d = patch["display"]
        data["display"] = {
            "on": bool(d.get("on")),
            "at": float(d["at"]) if isinstance(d.get("at"), (int, float)) else utcnow().timestamp(),
        }
    note: str | None = None
    # Location is kept only while someone may see it: your partner (their switch), your
    # friends (the friends switch), or people you're sharing your live location with.
    from . import mapshare  # avoid an import cycle

    keep = s["location"] or s.get("friends_location") or await mapshare.live_share_active(ctx, user.id)
    coords = _coords(patch.get("location")) if keep else None
    if coords:
        lat, lng, acc = coords
        now = utcnow()
        data["location"] = {"lat": lat, "lng": lng, "acc": acc, "at": now.timestamp()}
        speed = (patch.get("location") or {}).get("speed")
        if isinstance(speed, (int, float)) and 0 <= speed < 120:  # m/s, from the phone's GPS
            data["location"]["speed"] = round(float(speed), 1)
        last = await ctx.db.scalar(
            select(LocationPoint)
            .where(LocationPoint.user_id == user.id)
            .order_by(LocationPoint.recorded_at.desc())
            .limit(1)
        )
        if (
            not last
            or distance_m(last.lat, last.lng, lat, lng) > MIN_MOVE_M
            or now.timestamp() - (epoch(last.recorded_at) or 0) > MIN_GAP_S
        ):
            ctx.db.add(LocationPoint(user_id=user.id, lat=lat, lng=lng, accuracy=acc, recorded_at=now))
        await ctx.db.execute(
            delete(LocationPoint)
            .where(
                LocationPoint.user_id == user.id,
                LocationPoint.recorded_at < now - timedelta(days=int(s["history_days"])),
            )
            # no in-session matching: SQLite gives back naive times, which can't be compared to now
            .execution_options(synchronize_session=False)
        )
        place = await _place_at(ctx, user, lat, lng)
        prev = data.get("place")
        if place != prev:
            note = f"{user.display_name} arrived at {place}" if place else f"{user.display_name} left {prev}"
        data["place"] = place
    st.data = data
    st.last_seen = utcnow()
    await ctx.db.commit()
    if note and user.couple_id:
        await messages.post(ctx, user, "system", note, {})
    await push_to_partner(ctx, user)
    if coords:
        await mapshare.push(ctx, user)


async def _place_at(ctx: Ctx, user: User, lat: float, lng: float) -> str | None:
    if not user.couple_id:
        return None
    # only shared places: "arrived at …" is told to your partner, so a private place
    # (yours or theirs) must never be named
    places = await ctx.db.scalars(
        select(Item).where(Item.couple_id == user.couple_id, Item.kind == "place", Item.private.is_(False))
    )
    for p in places:
        d = p.data or {}
        try:
            if distance_m(lat, lng, float(d["lat"]), float(d["lng"])) <= float(d.get("radius") or 150):
                return d.get("name")
        except (KeyError, TypeError, ValueError):
            continue
    return None


__all__ = [
    "distance_m",
    "forget_location",
    "from_epoch",
    "history",
    "push_to_partner",
    "snapshot",
    "touch",
    "update",
    "visible",
]
