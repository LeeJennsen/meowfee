"""Locations on the map beyond your partner: friends who let their friends see them, and
locations shared for a while: a pin sent once, or live for 15 minutes to 8 hours, with all
your friends or chosen ones. Everything is opt-in, pausable, and ends by itself."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import delete, or_, select

from meowfee.core.errors import BadRequest, NotFound
from meowfee.core.time import epoch, utcnow
from meowfee.db import LiveState, LocationShare, SocialBlock, SocialFriend, SocialProfile, User

from .context import Ctx
from .people import partner_of
from .sharing import is_paused, sharing_of

LIVE_MINUTES = (0, 15, 60, 480)  # 0: always, until you stop
ALWAYS = timedelta(days=36500)
ONCE_MINUTES = 60  # a pin sent once stays on their map for an hour


async def friend_ids(ctx: Ctx, uid: int) -> set[int]:
    """Accepted friends with no block either way."""
    rows = await ctx.db.execute(
        select(SocialFriend.a_id, SocialFriend.b_id).where(
            SocialFriend.status == "accepted", or_(SocialFriend.a_id == uid, SocialFriend.b_id == uid)
        )
    )
    ids = {b if a == uid else a for a, b in rows.all()}
    blocked = await ctx.db.execute(
        select(SocialBlock.blocker_id, SocialBlock.blocked_id).where(
            or_(SocialBlock.blocker_id == uid, SocialBlock.blocked_id == uid)
        )
    )
    return ids - {b if a == uid else a for a, b in blocked.all()}


async def _people_ids(ctx: Ctx, user: User) -> set[int]:
    """Who you can share with: your partner and your friends."""
    ids = await friend_ids(ctx, user.id)
    p = await partner_of(ctx, user)
    return ids | ({p.id} if p else set())


async def live_share_active(ctx: Ctx, uid: int) -> bool:
    """Are you sharing your live location with anyone right now (beyond the partner switch)?"""
    return (
        await ctx.db.scalar(
            select(LocationShare.id)
            .where(LocationShare.user_id == uid, LocationShare.mode == "live", LocationShare.until > utcnow())
            .limit(1)
        )
    ) is not None


def _coords(body: dict[str, Any]) -> tuple[float, float, float]:
    try:
        lat, lng = float(body["lat"]), float(body["lng"])
        acc = float(body.get("acc") or 0)
    except (KeyError, TypeError, ValueError) as e:
        raise BadRequest("Your location is missing") from e
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise BadRequest("That isn't a place on Earth")
    return round(lat, 6), round(lng, 6), round(min(max(acc, 0), 10_000), 1)


async def share(ctx: Ctx, user: User, body: dict[str, Any]) -> dict[str, Any]:
    """Share your location: `mode` once (send `lat`/`lng`) or live (for `minutes`), with
    `to` = "friends" (all of them) or a list of your partner's/friends' ids."""
    mode = body.get("mode")
    if mode not in ("once", "live"):
        raise BadRequest("Once or live")
    now = utcnow()
    allowed = await _people_ids(ctx, user)
    to = body.get("to")
    if to == "friends":
        viewers: list[int | None] = [None]
    else:
        ids = {int(i) for i in (to or [])}
        if not ids:
            raise BadRequest("Pick who to share with")
        if not ids <= allowed:
            raise BadRequest("You can share only with your partner and friends")
        viewers = sorted(ids)
    if mode == "live":
        minutes = int(body.get("minutes") if body.get("minutes") is not None else 60)
        if minutes not in LIVE_MINUTES:
            raise BadRequest("Always, 15 minutes, 1 hour or 8 hours")
        lat = lng = acc = None
        if minutes == 0 and viewers == [None]:
            # always, with all your friends: that's the "Friends can see me on the map" switch
            user.sharing = {**sharing_of(user), "friends_location": True}
            await ctx.db.commit()
            await ctx.hub.send(
                sorted(await friend_ids(ctx, user.id)),
                {"t": "mapshare", "from": user.id, "name": user.display_name, "mode": "live", "until": None},
            )
            return {"shares": [], "always": True}
    else:
        minutes = ONCE_MINUTES
        lat, lng, acc = _coords(body)
    until = now + (ALWAYS if minutes == 0 else timedelta(minutes=minutes))
    rows = [
        LocationShare(user_id=user.id, viewer_id=v, mode=mode, lat=lat, lng=lng, acc=acc, until=until)
        for v in viewers
    ]
    ctx.db.add_all(rows)
    await ctx.db.commit()
    # "all friends" means your friends; your partner sees you through their own switch
    targets = await friend_ids(ctx, user.id) if viewers == [None] else set(viewers)
    await ctx.hub.send(
        sorted(targets),
        {
            "t": "mapshare",
            "from": user.id,
            "name": user.display_name,
            "mode": mode,
            "until": until.timestamp(),
        },
    )
    return {"shares": [_share_out(r) for r in rows]}


def _share_out(r: LocationShare) -> dict[str, Any]:
    always = r.until - r.created_at > timedelta(days=3650) if r.created_at else False
    return {
        "id": r.id, "mode": r.mode, "viewer": r.viewer_id, "until": None if always else epoch(r.until), "always": always,
        **({"lat": r.lat, "lng": r.lng} if r.mode == "once" else {}),
    }  # fmt: skip


async def mine(ctx: Ctx, user: User) -> list[dict[str, Any]]:
    now = utcnow()
    await ctx.db.execute(delete(LocationShare).where(LocationShare.until < now - timedelta(days=1)))
    rows = await ctx.db.scalars(
        select(LocationShare)
        .where(LocationShare.user_id == user.id, LocationShare.until > now)
        .order_by(LocationShare.id.desc())
    )
    out = [_share_out(r) for r in rows]
    if sharing_of(user).get("friends_location"):  # the always-on switch, shown like a share
        out.insert(0, {"id": 0, "mode": "live", "viewer": None, "until": None, "always": True})
    await ctx.db.commit()
    return out


async def stop(ctx: Ctx, user: User, share_id: int | None = None) -> dict[str, Any]:
    """Stop one share, or all of yours (share_id None; that also turns off showing friends
    where you are all the time). Share 0 is that always-on switch."""
    if share_id is None or share_id == 0:
        user.sharing = {**sharing_of(user), "friends_location": False}
        if share_id == 0:
            await ctx.db.commit()
            await push(ctx, user)
            return {"stopped": True}
    q = delete(LocationShare).where(LocationShare.user_id == user.id)
    if share_id is not None:
        row = await ctx.db.get(LocationShare, share_id)
        if row is None or row.user_id != user.id:
            raise NotFound("No such share")
        q = q.where(LocationShare.id == share_id)
    await ctx.db.execute(q)
    await ctx.db.commit()
    await push(ctx, user)
    return {"stopped": True}


async def _viewers(ctx: Ctx, user: User) -> set[int]:
    """Who may see `user` on their map right now (besides the partner, handled by live)."""
    s = sharing_of(user)
    if is_paused(s):
        return set()
    friends = await friend_ids(ctx, user.id)
    out = set(friends) if s.get("friends_location") else set()
    rows = await ctx.db.execute(
        select(LocationShare.viewer_id).where(
            LocationShare.user_id == user.id, LocationShare.until > utcnow()
        )
    )
    for (v,) in rows.all():
        out |= friends if v is None else {v}
    return out


async def push(ctx: Ctx, user: User) -> None:
    """Tell the people who can see you that you moved (their map asks for the new places)."""
    viewers = await _viewers(ctx, user)
    if viewers:
        await ctx.hub.send(sorted(viewers), {"t": "maploc", "from": user.id})


async def people(ctx: Ctx, user: User) -> list[dict[str, Any]]:
    """Everyone you can see on the map now (your partner is drawn separately): friends who
    share with friends, live shares to you, and pins sent to you."""
    now = utcnow()
    friends = await friend_ids(ctx, user.id)
    partner = await partner_of(ctx, user)
    shares = list(
        await ctx.db.scalars(
            select(LocationShare).where(
                LocationShare.until > now,
                LocationShare.user_id != user.id,
                # only from people you're still connected to
                LocationShare.user_id.in_((friends | ({partner.id} if partner else set())) or {-1}),
                or_(LocationShare.viewer_id == user.id, LocationShare.viewer_id.is_(None)),
            )
        )
    )
    ids = set(friends) | {s.user_id for s in shares}
    users = {
        u.id: u
        for u in await ctx.db.scalars(select(User).where(User.id.in_(ids or {-1}), User.disabled.is_(False)))
    }
    states = {
        s.user_id: s
        for s in await ctx.db.scalars(select(LiveState).where(LiveState.user_id.in_(ids or {-1})))
    }
    avatars = dict(
        (
            await ctx.db.execute(
                select(SocialProfile.user_id, SocialProfile.avatar).where(
                    SocialProfile.user_id.in_(ids or {-1})
                )
            )
        ).all()
    )
    from .social import media_url  # avoid an import cycle

    out: dict[int, dict[str, Any]] = {}

    def status_of(u: User) -> dict[str, str] | None:
        """The status they set themselves (emoji + a few words), shown on their pin."""
        st = states.get(u.id)
        raw = (st.data or {}).get("status") if st else None
        if not isinstance(raw, dict) or not (raw.get("text") or raw.get("emoji")):
            return None
        return {"emoji": str(raw.get("emoji") or "")[:8], "text": str(raw.get("text") or "")[:60]}

    def person(u: User) -> dict[str, Any]:
        return {
            "id": u.id,
            "name": u.display_name,
            "avatar": media_url(avatars.get(u.id)),
            "partner": bool(partner and partner.id == u.id),
            "status": status_of(u),
        }

    def live_loc(u: User) -> dict[str, Any] | None:
        st = states.get(u.id)
        loc = (st.data or {}).get("location") if st else None
        return loc if loc and not is_paused(sharing_of(u)) else None

    for uid in friends:
        u = users.get(uid)
        if u is None or not sharing_of(u).get("friends_location"):
            continue
        if loc := live_loc(u):
            out[uid] = {**person(u), "location": loc, "live": True, "until": None}
    for s in sorted(shares, key=lambda x: x.mode == "live"):  # live wins over a pin
        u = users.get(s.user_id)
        if u is None:
            continue
        if s.mode == "live":
            if loc := live_loc(u):
                prev = out.get(u.id)
                until = epoch(s.until)
                out[u.id] = {
                    **person(u),
                    "location": loc,
                    "live": True,
                    "until": max(until, (prev or {}).get("until") or 0),
                }
        elif u.id not in out or not out[u.id]["live"]:
            out[u.id] = {
                **person(u), "live": False, "until": epoch(s.until),
                "location": {"lat": s.lat, "lng": s.lng, "acc": s.acc, "at": epoch(s.created_at)},
            }  # fmt: skip
    return sorted(out.values(), key=lambda p: p["name"].lower())
