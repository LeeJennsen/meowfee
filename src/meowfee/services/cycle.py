"""Period tracker maths (the app has the same in life/period.js) and reminders.

Periods are runs of logged flow days (light/medium/heavy; a one-day gap is
allowed). Cycle length = days between period starts; predictions use the average
of the last six cycles (or the person's typical length until there's history).
Ovulation is estimated `luteal` days before the next period; the fertile window
is the five days before ovulation, ovulation day and the day after.

Who sees what: cycle logs are only ever their author's to change. Tracking needs explicit
consent (recorded on the profile, `cycle_consent`). One switch, "share with my partner"
(`cycle_share`), gives the partner a read-only view of everything: phase, predictions,
fertile window and ovulation, and every period, cycle length and day log (flow, symptoms,
moods, discharge, temperature, tests, the pill, notes), so they can check on irregularities.
The partner gets it worked out here (`partner_view`), never the raw items, which stay
private (`cycle` is always-private: a partner can't read, change or delete them).
Intimacy is never shared. The old per-field switches (`cycle_share_fertile`, `_mood`,
`_symptoms`, `_logs`) are ignored: anyone who was sharing now shares everything.
"""

from __future__ import annotations

from datetime import date, timedelta
from itertools import pairwise
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from meowfee.db import User

    from .context import Ctx

FLOW = {"light", "medium", "heavy"}
KINDS = ("cycle", "cycle_share")
# What a partner sees of each day log: everything but intimacy (`sex`).
LOG_FIELDS = ("flow", "symptoms", "moods", "discharge", "temp", "test", "pill", "notes", "ended")
LOG_DAYS = 3 * 366  # the calendar reaches back three years
SHARED_CYCLES = 40
IRREGULAR_SPREAD = 7  # days between the shortest and longest recent cycle
# Profile keys about someone's cycle: never sent to their partner, wiped by "delete all".
_OWN_KEYS = ("period_len", "luteal_len")


def is_cycle_key(k: str) -> bool:
    return k.startswith("cycle_") or k in _OWN_KEYS


def tracking(profile: dict[str, Any]) -> bool:
    """Tracking is on, and the person agreed to it."""
    return profile.get("cycle_track") is True and bool(profile.get("cycle_consent"))


def sharing(profile: dict[str, Any]) -> bool:
    return tracking(profile) and profile.get("cycle_share") is True


def partner_profile(profile: dict[str, Any]) -> dict[str, Any]:
    """A profile as a partner gets it: no cycle settings at all (goal, lengths,
    reminders, consent…), only whether a cycle summary is shared."""
    # your body-plan routine (work hours, sleep, food preferences) is yours alone
    out = {k: v for k, v in profile.items() if not is_cycle_key(k) and k != "plan"}
    if sharing(profile):
        out["cycle_shared"] = True
    return out


def periods(days: list[dict[str, Any]]) -> list[tuple[date, date]]:
    flow = sorted({date.fromisoformat(d["day"]) for d in days if d.get("flow") in FLOW})
    out: list[list[date]] = []
    for d in flow:
        if out and (d - out[-1][1]).days <= 2:
            out[-1][1] = d
        else:
            out.append([d, d])
    return [(a, b) for a, b in out]


def stats(days: list[dict[str, Any]], profile: dict[str, Any]) -> dict[str, Any]:
    ps = periods(days)
    starts = [a for a, _ in ps]
    cycles = [(b - a).days for a, b in pairwise(starts) if 15 <= (b - a).days <= 60]
    lens = [(b - a).days + 1 for a, b in ps if (b - a).days < 15]
    cycle = round(sum(cycles[-6:]) / len(cycles[-6:])) if cycles else int(profile.get("cycle_len") or 28)
    period = round(sum(lens[-6:]) / len(lens[-6:])) if lens else int(profile.get("period_len") or 5)
    luteal = int(profile.get("luteal_len") or 14)
    return {
        "periods": ps,
        "starts": starts,
        "cycles": cycles,
        "cycle": cycle,
        "period": period,
        "luteal": luteal,
    }


def predict(days: list[dict[str, Any]], profile: dict[str, Any], today: date) -> dict[str, Any] | None:
    st = stats(days, profile)
    if not st["starts"]:
        return None
    last = st["starts"][-1]
    nxt = last + timedelta(days=st["cycle"])
    late = max(0, (today - nxt).days) if today > nxt and not any(a > last for a in st["starts"]) else 0
    ovulation = nxt - timedelta(days=st["luteal"])
    return {**st, "last": last, "next": nxt, "late": late, "ovulation": ovulation,
            "fertile_from": ovulation - timedelta(days=5), "fertile_to": ovulation + timedelta(days=1)}  # fmt: skip


def phase(days: list[dict[str, Any]], pred: dict[str, Any], today: date) -> str:
    """Where today falls (same rules as the app)."""
    last, nxt = pred["last"], pred["next"]
    if today > nxt:
        return "late"
    in_logged = any(a <= today <= b for a, b in pred["periods"])
    ended = any(d.get("ended") and last.isoformat() <= str(d.get("day")) <= today.isoformat() for d in days)
    cycle_day = (today - last).days + 1
    if in_logged or (not ended and 1 <= cycle_day <= pred["period"]):
        return "period"
    if today == pred["ovulation"]:
        return "ovulation"
    if pred["fertile_from"] <= today <= pred["fertile_to"]:
        return "fertile"
    return "follicular" if today < pred["fertile_from"] else "luteal"


def shared_summary(days: list[dict[str, Any]], profile: dict[str, Any], today: date) -> dict[str, Any] | None:
    """What a partner sees once the tracker shares: everything, read-only (see the module note)."""
    if not sharing(profile):
        return None
    pred = predict(days, profile, today)
    if not pred:
        return None
    # once this cycle's fertile days are over, the next cycle's
    shift = timedelta(days=pred["cycle"] if today > pred["fertile_to"] else 0)
    log = next((d for d in days if d.get("day") == today.isoformat()), {})
    return {
        "phase": phase(days, pred, today),
        "cycle_day": (today - pred["last"]).days + 1,
        "cycle_len": pred["cycle"],
        "period_len": pred["period"],
        "luteal": pred["luteal"],
        "next_period": pred["next"].isoformat(),
        "days_until": (pred["next"] - today).days,
        "late": pred["late"],
        "ovulation": (pred["ovulation"] + shift).isoformat(),
        "fertile_from": (pred["fertile_from"] + shift).isoformat(),
        "fertile_to": (pred["fertile_to"] + shift).isoformat(),
        "moods": [str(m) for m in (log.get("moods") or [])][:12],
        "symptoms": [str(m) for m in (log.get("symptoms") or [])][:30],
        "today": today.isoformat(),
        "history": history(days, pred, today),
    }


def history(
    days: list[dict[str, Any]], pred: dict[str, Any], today: date, profile: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Every period, cycle length and day log (everything but intimacy), for a partner the
    tracker shares with, so they can follow irregularities. `profile` is no longer used:
    there are no per-field switches any more."""
    cycles = pred["cycles"][-SHARED_CYCLES:]
    since = (today - timedelta(days=LOG_DAYS)).isoformat()
    logs = []
    for d in sorted(days, key=lambda x: str(x.get("day"))):
        if not since <= str(d.get("day")) <= today.isoformat():
            continue
        row = {k: d[k] for k in LOG_FIELDS if d.get(k) not in (None, "", [])}
        if row:
            logs.append({"day": d["day"], **row})
    recent = cycles[-6:]
    return {
        "periods": [{"start": a.isoformat(), "end": b.isoformat(), "days": (b - a).days + 1} for a, b in pred["periods"][-SHARED_CYCLES:]],
        "cycles": cycles,
        "avg_cycle": round(sum(cycles) / len(cycles)) if cycles else None,
        "irregular": len(recent) >= 3 and max(recent) - min(recent) > IRREGULAR_SPREAD,
        "logs": logs,
    }  # fmt: skip


def local_today(ctx: Ctx) -> date:
    from meowfee.core.time import utcnow

    return (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).date()


async def _days(ctx: Ctx, user_id: int) -> list[dict[str, Any]]:
    from sqlalchemy import select

    from meowfee.db import Item

    rows = await ctx.db.scalars(select(Item).where(Item.user_id == user_id, Item.kind == "cycle"))
    return [r.data or {} for r in rows]


async def partner_view(ctx: Ctx, user: User, day: date | None = None) -> dict[str, Any] | None:
    """Your partner's shared summary, worked out from their logs on the server, or None."""
    from .people import partner_of

    partner = await partner_of(ctx, user)
    if partner is None or not sharing(partner.profile or {}):
        return None
    today = local_today(ctx)
    if day and abs((day - today).days) <= 1:  # the viewer's own date (time zones), never history
        today = day
    out = shared_summary(await _days(ctx, partner.id), partner.profile or {}, today)
    return {**out, "user_id": partner.id, "name": partner.display_name} if out else None


async def set_tracking(ctx: Ctx, user: User, on: bool) -> None:
    """Turn tracking on (records consent, with the server's time) or off (which
    also stops sharing). Logs are kept until deleted."""
    from meowfee.core.time import utcnow

    from .people import notify_partner

    prof = dict(user.profile or {})
    if on:
        prof["cycle_track"] = True
        prof["cycle_consent"] = utcnow().replace(microsecond=0).isoformat()
    else:
        prof["cycle_track"] = False
        prof["cycle_share"] = False
    user.profile = prof
    await _drop_legacy_shares(ctx, user)
    await ctx.db.commit()
    await notify_partner(ctx, user, {"t": "profile"})


async def _drop_legacy_shares(ctx: Ctx, user: User) -> None:
    """Older versions stored a copy of the summary as a `cycle_share` item."""
    from sqlalchemy import delete

    from meowfee.db import Item

    await ctx.db.execute(delete(Item).where(Item.user_id == user.id, Item.kind == "cycle_share"))


async def delete_all(ctx: Ctx, user: User) -> int:
    """Delete every cycle log and cycle setting of this person (consent included)."""
    from sqlalchemy import delete

    from meowfee.db import Item

    from .people import notify_partner

    res = await ctx.db.execute(delete(Item).where(Item.user_id == user.id, Item.kind.in_(KINDS)))
    prof = {k: v for k, v in (user.profile or {}).items() if not is_cycle_key(k)}
    prof["cycle_track"] = False
    user.profile = prof
    await ctx.db.commit()
    await ctx.hub.send([user.id], {"t": "items", "kind": "cycle", "action": "reload"})
    await notify_partner(ctx, user, {"t": "profile"})
    return res.rowcount or 0
