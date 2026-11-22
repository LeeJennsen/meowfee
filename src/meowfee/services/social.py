"""The community: profiles, friends, follows, blocks, posts, stories, comments,
likes, chats (one-to-one and groups), notifications and reports.

It is a space of its own. Nothing here reads or writes the couple's items,
messages or media, and nothing from the couple space is shown to anyone here.
Joining is opt-in (a SocialProfile) and leaving deletes everything you made.

Who may see what is decided in one place (`Viewer` and `can_see`):
  * a block (either way) hides two people from each other everywhere;
  * a post is seen by friends ("friends"), followers and friends ("followers"),
    or every member ("public"), except that a private account's posts are only
    ever seen by its approved followers and friends;
  * a story is the same, for 24 hours;
  * a chat is seen by its members only; a stranger's first message to you waits
    as a message request unless you let everyone message you.
Suspended accounts disappear from the community until restored.
"""

from __future__ import annotations

import contextlib
import re
import uuid
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

from sqlalchemy import String, and_, cast, delete, false, func, or_, select, update

from meowfee.core import uploads
from meowfee.core.errors import BadRequest, Forbidden, Gone, NotFound, TooMany, Unsupported
from meowfee.core.time import epoch, utcnow
from meowfee.db import (
    LiveState,
    Media,
    SocialBlock,
    SocialChat,
    SocialChatMember,
    SocialComment,
    SocialFollow,
    SocialFriend,
    SocialHighlight,
    SocialLike,
    SocialMedia,
    SocialMessage,
    SocialNotification,
    SocialPollVote,
    SocialPost,
    SocialProfile,
    SocialReport,
    SocialSave,
    SocialStoryView,
    User,
)

from . import media as mediamod
from .context import Ctx
from .messages import (
    ALBUM_ID,
    EFFECTS,
    STICKER_ID,
    TEXT_STICKER_STYLES,
    _checklist,
    _event,
    _in_library,
    _poll,
)
from .people import partner_of

VISIBILITY = ("public", "followers", "friends")
AUDIENCE = ("public", "followers")  # who a new post is for: everyone, or only your followers
MAX_HIGHLIGHTS = 50
REASONS = ("spam", "harassment", "hate", "nudity", "violence", "scam", "self_harm", "other")
STORY_HOURS = 24
EDIT_MINUTES = 15
MAX_GROUP = 50
MAX_FILES = 10
PAGE = 20
FEED_KINDS = ("post", "reel")  # a reel: one short vertical video, also in the feed
TOPIC = re.compile(r"(?<![\w#])#([a-z0-9_]{2,30})", re.I)
MAX_TOPICS = 5
MENTION = re.compile(r"(?<![\w@])@([a-z0-9_.]{3,32})", re.I)
VIDEO = ("video/mp4", "video/webm", "video/quicktime")
# The community's topic flairs (one per post) and the reactions you can leave on a post.
FLAIRS = {
    "daily_life": "Daily Life", "finance": "Finance", "wellbeing": "Wellbeing",
    "food": "Food", "pets": "Pets", "ask": "Ask Community",
}  # fmt: skip
REACTIONS = ("❤️", "👏", "😂", "🔥", "🫂")
URL_RE = re.compile(r"https?://[^\s<>\"'()]{4,300}", re.I)
TRENDING_DAYS = 14
MAX_COMMENT_DEPTH = 4  # replies nest this deep; deeper replies join the thread above
AUDIO = ("audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/aac", "audio/wav")
# Documents (PDF, Office, ZIP, text...) sent as "file" attachments in a chat.
DOCS = tuple(t for t in mediamod.CHAT_TYPES if not t.startswith(("image/", "video/", "audio/")))
ONCE_KINDS = ("photo", "video", "voice")
# The kind column holds 8 characters: a checklist is stored as "list" and shown as "checklist".
STORED_KIND = {"checklist": "list"}
SHOWN_KIND = {v: k for k, v in STORED_KIND.items()}
EFFECT_KINDS = ("text", "sticker", "gif", "photo")
ALLOWED = {
    "avatar": tuple(mediamod.TYPES),
    "post": (*mediamod.TYPES, *VIDEO),
    "story": (*mediamod.TYPES, *VIDEO),
    "chat": (*mediamod.TYPES, *VIDEO, *AUDIO, *DOCS),
}


def media_url(mid: str | None) -> str | None:
    return f"/social/media/{mid}" if mid else None


# ── who you are to whom ─────────────────────────────────────────────────────
@dataclass
class Viewer:
    """Everything a request needs to decide what someone may see, loaded once."""

    user: User
    friends: set[int] = field(default_factory=set)
    following: set[int] = field(default_factory=set)  # accepted follows
    blocked: set[int] = field(default_factory=set)  # blocked by you, or blocking you
    admin: bool = False

    @property
    def id(self) -> int:
        return self.user.id


async def profile_of(ctx: Ctx, user_id: int) -> SocialProfile | None:
    return await ctx.db.get(SocialProfile, user_id)


async def ensure_profile(ctx: Ctx, user: User) -> SocialProfile:
    """A profile for friends and friend chats, made the first time you use them. It isn't
    joining the community: nobody can find you by name, only by your exact username.
    It starts with your profile picture."""
    p = await profile_of(ctx, user.id)
    if p is not None:
        bio = str((user.profile or {}).get("bio") or "").strip()[:300]
        if not p.community and p.bio != bio:  # made before bios were shared with friends
            p.bio = bio
            await ctx.db.commit()
        return p
    p = SocialProfile(user_id=user.id, searchable=False, community=False, dm="friends")
    ctx.db.add(p)
    await ctx.db.commit()
    await sync_avatar(ctx, user)
    return p


async def sync_avatar(ctx: Ctx, user: User, *, picture: bool = True) -> None:
    """Friends-only profiles follow your main profile: your "About me" and your picture
    (a copy: the original belongs to your couple space)."""
    p = await profile_of(ctx, user.id)
    if p is None or p.community:
        return
    p.bio = str((user.profile or {}).get("bio") or "").strip()[:300]
    if not picture:
        await ctx.db.commit()
        return
    src = str((user.profile or {}).get("avatar") or "")
    old, p.avatar = p.avatar, None
    if src.startswith("/media/"):
        with contextlib.suppress(Exception):
            path = ctx.storage.path(src.rsplit("/", 1)[-1])
            ext = src.rsplit(".", 1)[-1].lower()
            ct = {
                "jpg": "image/jpeg",
                "jpeg": "image/jpeg",
                "png": "image/png",
                "webp": "image/webp",
                "gif": "image/gif",
            }.get(ext)
            if path is not None and ct and path.exists() and path.stat().st_size < 10 * 1024 * 1024:
                body = path.read_bytes()
                name = f"s{uuid.uuid4().hex}.{ext}"
                await ctx.storage.save(name, body)
                ctx.db.add(
                    SocialMedia(id=name, user_id=user.id, content_type=ct, size=len(body), kind="avatar")
                )
                p.avatar = name
    await ctx.db.commit()
    if old and old != p.avatar:
        m = await ctx.db.get(SocialMedia, old)
        if m is not None and m.user_id == user.id:
            await ctx.db.delete(m)
            await ctx.db.commit()
            with contextlib.suppress(Exception):
                await ctx.storage.delete(old)


def require_community(ctx: Ctx) -> None:
    if not ctx.settings.community:
        raise NotFound("The community is switched off")


async def viewer(ctx: Ctx, user: User) -> Viewer:
    """You, as friends (and the community) see you. Friends need no joining: a quiet
    profile is made the first time."""
    await ensure_profile(ctx, user)
    v = Viewer(user=user, admin=(user.role or "user") == "admin")
    rows = await ctx.db.execute(
        select(SocialFriend.a_id, SocialFriend.b_id).where(
            SocialFriend.status == "accepted", or_(SocialFriend.a_id == user.id, SocialFriend.b_id == user.id)
        )
    )
    v.friends = {b if a == user.id else a for a, b in rows.all()}
    v.following = set(
        await ctx.db.scalars(
            select(SocialFollow.followee_id).where(
                SocialFollow.follower_id == user.id, SocialFollow.status == "accepted"
            )
        )
    )
    rows = await ctx.db.execute(
        select(SocialBlock.blocker_id, SocialBlock.blocked_id).where(
            or_(SocialBlock.blocker_id == user.id, SocialBlock.blocked_id == user.id)
        )
    )
    v.blocked = {b if a == user.id else a for a, b in rows.all()}
    return v


async def _members(ctx: Ctx, ids: set[int] | list[int]) -> dict[int, tuple[User, SocialProfile]]:
    """Community members among these ids (suspended accounts and non-members left out)."""
    ids = {int(i) for i in ids if i}
    if not ids:
        return {}
    rows = await ctx.db.execute(
        select(User, SocialProfile)
        .join(SocialProfile, SocialProfile.user_id == User.id)
        .where(User.id.in_(ids), User.disabled.is_(False))
    )
    return {u.id: (u, p) for u, p in rows.all()}


def person_out(u: User, p: SocialProfile) -> dict[str, Any]:
    return {
        "id": u.id,
        "username": u.username,
        "name": u.display_name,
        "avatar": media_url(p.avatar),
        "bio": p.bio,
        "private": p.private,
    }


async def _member(ctx: Ctx, v: Viewer, user_id: int) -> tuple[User, SocialProfile]:
    """Someone you may see: a member, not suspended, no block between you."""
    m = (await _members(ctx, {user_id})).get(int(user_id))
    if m is None or (user_id in v.blocked and not v.admin):
        raise NotFound("No such person")
    return m


def _pair(a: int, b: int) -> tuple[int, int]:
    return (a, b) if a < b else (b, a)


async def _friendship(ctx: Ctx, a: int, b: int) -> SocialFriend | None:
    x, y = _pair(a, b)
    return await ctx.db.get(SocialFriend, (x, y))


async def relation(ctx: Ctx, v: Viewer, other: int) -> dict[str, Any]:
    """How you and someone are connected, for their profile page."""
    f = await _friendship(ctx, v.id, other)
    mine = await ctx.db.get(SocialFollow, (v.id, other))
    theirs = await ctx.db.get(SocialFollow, (other, v.id))
    i_block = await ctx.db.get(SocialBlock, (v.id, other))
    friend = "none"
    if f is not None:
        friend = "friends" if f.status == "accepted" else ("sent" if f.requested_by == v.id else "received")
    return {
        "friend": friend,
        "following": mine.status if mine else "none",  # accepted | pending | none
        "follows_you": theirs.status if theirs else "none",
        "blocked": i_block is not None,
    }


async def _can_dm(ctx: Ctx, v: Viewer, other: int, prof: SocialProfile) -> bool:
    """Straight into their chats (True), or as a message request (False)."""
    return other in v.friends or prof.dm == "everyone"


def can_see(v: Viewer, post: SocialPost, author_prof: SocialProfile | None) -> bool:
    if author_prof is None:  # the author left or was suspended
        return v.admin
    if post.deleted:
        return False
    if post.user_id == v.id:
        return True
    if post.user_id in v.blocked or post.archived:
        return False
    if (
        post.kind == "story"
        and post.expires_at is not None
        and _aware(post.expires_at) <= utcnow()
        and not (post.media or {}).get("hl")  # kept in a highlight
    ):
        return False
    close = post.user_id in v.friends
    follows = close or post.user_id in v.following
    if post.visibility == "friends":
        return close
    if post.visibility == "followers" or author_prof.private:
        return follows
    return True


def _aware(dt):
    from datetime import UTC

    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


async def _limit(ctx: Ctx, key: str, n: int, window: int, what: str) -> None:
    if not await ctx.limiter.hit(f"social:{key}", limit=n, window_s=window):
        raise TooMany(f"Too many {what} for now. Try again a little later.")


# ── your profile ────────────────────────────────────────────────────────────
async def me(ctx: Ctx, user: User) -> dict[str, Any]:
    on = bool(ctx.settings.community)
    p = await ensure_profile(ctx, user)
    v = await viewer(ctx, user)
    return {
        "joined": p.community,
        "community": on,
        "me": {**person_out(user, p), "searchable": p.searchable, "dm": p.dm},
        "counts": await _counts(ctx, user.id),
        "friends": len(v.friends),
        "admin": v.admin,
        **await summary(ctx, user),
    }


async def _counts(ctx: Ctx, uid: int) -> dict[str, int]:
    async def n(q) -> int:
        return int(await ctx.db.scalar(q) or 0)

    return {
        "posts": await n(
            select(func.count())
            .select_from(SocialPost)
            .where(SocialPost.user_id == uid, SocialPost.kind.in_(FEED_KINDS), SocialPost.deleted.is_(False))
        ),
        "followers": await n(
            select(func.count())
            .select_from(SocialFollow)
            .where(SocialFollow.followee_id == uid, SocialFollow.status == "accepted")
        ),
        "following": await n(
            select(func.count())
            .select_from(SocialFollow)
            .where(SocialFollow.follower_id == uid, SocialFollow.status == "accepted")
        ),
        "friends": await n(
            select(func.count())
            .select_from(SocialFriend)
            .where(SocialFriend.status == "accepted", or_(SocialFriend.a_id == uid, SocialFriend.b_id == uid))
        ),
    }


async def join(ctx: Ctx, user: User, *, bio: str = "", accept: bool = False) -> dict[str, Any]:
    if not accept:
        raise BadRequest("Agree to the community rules to join")
    require_community(ctx)
    p = await profile_of(ctx, user.id)
    if p is None:
        ctx.db.add(SocialProfile(user_id=user.id, bio=bio.strip()[:300]))
    elif not p.community:  # used friends before: now joins, found by name like everyone
        p.community, p.searchable = True, True
        p.bio = bio.strip()[:300] or p.bio
    await ctx.db.commit()
    return await me(ctx, user)


async def update_me(ctx: Ctx, user: User, patch: dict[str, Any]) -> dict[str, Any]:
    p = await ensure_profile(ctx, user)
    if "bio" in patch:
        p.bio = str(patch["bio"] or "").strip()[:300]
    if "private" in patch:
        was = p.private
        p.private = bool(patch["private"])
        if was and not p.private:  # going public: waiting follow requests are accepted
            await ctx.db.execute(
                update(SocialFollow)
                .where(SocialFollow.followee_id == user.id, SocialFollow.status == "pending")
                .values(status="accepted")
            )
    if "searchable" in patch:
        p.searchable = bool(patch["searchable"])
    if "dm" in patch:
        if patch["dm"] not in ("everyone", "friends"):
            raise BadRequest("Choose everyone or friends")
        p.dm = patch["dm"]
    if "avatar" in patch:
        mid = patch["avatar"]
        if mid:
            m = await ctx.db.get(SocialMedia, str(mid))
            if m is None or m.user_id != user.id or not m.content_type.startswith("image/"):
                raise BadRequest("Upload the photo first")
            m.kind, m.ref_id = "avatar", None
        p.avatar = mid or None
    await ctx.db.commit()
    return await me(ctx, user)


async def leave(ctx: Ctx, user: User) -> dict[str, Any]:
    """Leave the community: your profile, posts, stories, comments, likes, follows,
    friendships, messages and files are deleted. Your couple space isn't touched."""
    uid = user.id
    files = list(await ctx.db.scalars(select(SocialMedia.id).where(SocialMedia.user_id == uid)))
    post_ids = list(await ctx.db.scalars(select(SocialPost.id).where(SocialPost.user_id == uid)))
    # Counters on other people's posts stay right.
    liked = await ctx.db.execute(
        select(SocialLike.target, SocialLike.target_id, SocialLike.emoji).where(SocialLike.user_id == uid)
    )
    for target, tid, emoji in liked.all():
        model = SocialPost if target == "post" else SocialComment
        await ctx.db.execute(
            update(model).where(model.id == tid, model.like_count > 0).values(like_count=model.like_count - 1)
        )
        if target == "post":
            p = await ctx.db.get(SocialPost, tid)
            if p is not None:
                p.reactions = _bump(p.reactions, emoji, -1)
    voted = await ctx.db.execute(
        select(SocialPollVote.post_id, SocialPollVote.option).where(SocialPollVote.user_id == uid)
    )
    for pid, opt in voted.all():
        p = await ctx.db.get(SocialPost, pid)
        if p is not None and p.poll:
            p.poll = _poll_count(p.poll, opt, -1)
    commented = await ctx.db.execute(
        select(SocialComment.post_id, func.count())
        .where(SocialComment.user_id == uid, SocialComment.deleted.is_(False))
        .group_by(SocialComment.post_id)
    )
    for pid, n in commented.all():
        post = await ctx.db.get(SocialPost, pid)
        if post is not None:
            post.comment_count = max(0, (post.comment_count or 0) - n)
    for stmt in (
        delete(SocialLike).where(SocialLike.user_id == uid),
        delete(SocialSave).where(SocialSave.user_id == uid),
        delete(SocialHighlight).where(SocialHighlight.user_id == uid),
        delete(SocialPollVote).where(SocialPollVote.user_id == uid),
        delete(SocialLike).where(SocialLike.target == "post", SocialLike.target_id.in_(post_ids or [-1])),
        delete(SocialComment).where(SocialComment.user_id == uid),
        delete(SocialComment).where(SocialComment.post_id.in_(post_ids or [-1])),
        delete(SocialStoryView).where(
            or_(SocialStoryView.viewer_id == uid, SocialStoryView.story_id.in_(post_ids or [-1]))
        ),
        update(SocialPost).where(SocialPost.repost_of.in_(post_ids or [-1])).values(repost_of=None),
        delete(SocialPost).where(SocialPost.user_id == uid),
        delete(SocialFollow).where(or_(SocialFollow.follower_id == uid, SocialFollow.followee_id == uid)),
        delete(SocialFriend).where(or_(SocialFriend.a_id == uid, SocialFriend.b_id == uid)),
        delete(SocialBlock).where(or_(SocialBlock.blocker_id == uid, SocialBlock.blocked_id == uid)),
        delete(SocialNotification).where(
            or_(SocialNotification.user_id == uid, SocialNotification.actor_id == uid)
        ),
        delete(SocialMessage).where(SocialMessage.user_id == uid),
        delete(SocialChatMember).where(SocialChatMember.user_id == uid),
        delete(SocialMedia).where(SocialMedia.user_id == uid),
        delete(SocialProfile).where(SocialProfile.user_id == uid),
    ):
        await ctx.db.execute(stmt)
    # Chats nobody is left in go too.
    empty = select(SocialChat.id).where(
        ~select(SocialChatMember.chat_id).where(SocialChatMember.chat_id == SocialChat.id).exists()
    )
    await ctx.db.execute(delete(SocialChat).where(SocialChat.id.in_(empty)))
    await ctx.db.commit()
    for name in files:
        with contextlib.suppress(Exception):  # already gone
            await ctx.storage.delete(name)
    return {"joined": False}


# ── finding people ──────────────────────────────────────────────────────────
async def search_people(ctx: Ctx, user: User, q: str) -> list[dict[str, Any]]:
    v = await viewer(ctx, user)
    await _limit(ctx, f"search:{user.id}", 60, 60, "searches")
    q = " ".join((q or "").split())[:40].lower().lstrip("@")
    if len(q) < 2:
        return []
    like = "%" + q.replace("\\", "").replace("%", "\\%").replace("_", "\\_") + "%"
    # Everyone can be added by their exact username, even before they've used friends.
    exact = await ctx.db.scalar(select(User).where(User.username == q, User.disabled.is_(False)))
    if exact is not None and exact.id != user.id:
        await ensure_profile(ctx, exact)
    rows = await ctx.db.execute(
        select(User, SocialProfile)
        .join(SocialProfile, SocialProfile.user_id == User.id)
        .where(
            User.disabled.is_(False),
            User.id != user.id,
            # Exact usernames always; names only for people who let search find them, and
            # only while the community is on.
            or_(
                User.username == q,
                and_(
                    SocialProfile.searchable.is_(True) if ctx.settings.community else false(),
                    or_(
                        func.lower(User.username).like(like, escape="\\"),
                        func.lower(User.display_name).like(like, escape="\\"),
                    ),
                ),
            ),
        )
        .limit(40)
    )
    out = []
    for u, p in rows.all():
        if u.id in v.blocked:
            continue
        out.append({**person_out(u, p), "friend": u.id in v.friends, "following": u.id in v.following})
    out.sort(key=lambda x: (x["username"] != q, not x["friend"], not x["following"], x["name"].lower()))
    return out[:30]


async def suggestions(ctx: Ctx, user: User) -> list[dict[str, Any]]:
    """Friends of your friends you're not connected to yet, most mutual first."""
    v = await viewer(ctx, user)
    if not v.friends:
        return []
    rows = await ctx.db.execute(
        select(SocialFriend.a_id, SocialFriend.b_id).where(
            SocialFriend.status == "accepted",
            or_(SocialFriend.a_id.in_(v.friends), SocialFriend.b_id.in_(v.friends)),
        )
    )
    mutual: dict[int, int] = {}
    for a, b in rows.all():
        for x, y in ((a, b), (b, a)):
            if x in v.friends and y != v.id and y not in v.friends and y not in v.blocked:
                mutual[y] = mutual.get(y, 0) + 1
    pending = {
        x
        for a, b in (
            await ctx.db.execute(
                select(SocialFriend.a_id, SocialFriend.b_id).where(
                    or_(SocialFriend.a_id == v.id, SocialFriend.b_id == v.id)
                )
            )
        ).all()
        for x in (a, b)
    }
    people = await _members(ctx, [k for k in mutual if k not in pending])
    out = [{**person_out(u, p), "mutual": mutual[u.id]} for u, p in people.values() if p.searchable]
    return sorted(out, key=lambda x: -x["mutual"])[:15]


async def profile(ctx: Ctx, user: User, username: str) -> dict[str, Any]:
    v = await viewer(ctx, user)
    target = await ctx.db.scalar(select(User).where(User.username == (username or "").lower().lstrip("@")))
    if target is None:
        raise NotFound("No such person")
    u, p = await _member(ctx, v, target.id)
    rel = await relation(ctx, v, u.id) if u.id != v.id else None
    open_ = u.id == v.id or not p.private or u.id in v.friends or u.id in v.following
    return {
        "person": person_out(u, p),
        "me": u.id == v.id,
        "relation": rel,
        "counts": await _counts(ctx, u.id),
        "can_see_posts": open_,
        "can_message": u.id != v.id,
        "message_is_request": u.id != v.id and not await _can_dm(ctx, v, u.id, p),
    }


# ── friends, follows, blocks ────────────────────────────────────────────────
async def friend_action(ctx: Ctx, user: User, other: int, action: str) -> dict[str, Any]:
    v = await viewer(ctx, user)
    if other == v.id:
        raise BadRequest("That's you")
    await _member(ctx, v, other)
    f = await _friendship(ctx, v.id, other)
    a, b = _pair(v.id, other)
    if action == "request":
        await _limit(ctx, f"friendreq:{v.id}", 60, 86400, "friend requests")
        if f is None:
            ctx.db.add(SocialFriend(a_id=a, b_id=b, status="pending", requested_by=v.id))
            await ctx.db.commit()
            await notify(ctx, other, v.id, "friend_request", "user", v.id)
        elif f.status == "pending" and f.requested_by != v.id:  # they asked you already: that's a yes
            return await friend_action(ctx, user, other, "accept")
    elif action == "accept":
        if f is None or f.status != "pending" or f.requested_by == v.id:
            raise BadRequest("No friend request from them")
        f.status = "accepted"
        await ctx.db.commit()
        await notify(ctx, other, v.id, "friend_accept", "user", v.id)
    elif action in ("decline", "cancel", "remove"):
        if f is not None:
            await ctx.db.delete(f)
            await ctx.db.commit()
            await _drop_notifs(ctx, kind="friend_request", users=(v.id, other))
    else:
        raise BadRequest("Unknown action")
    await ctx.hub.send([v.id, other], {"t": "social", "what": "graph"})
    return await relation(ctx, await viewer(ctx, user), other)


async def presence(ctx: Ctx, v: Viewer, ids: set[int] | list[int]) -> dict[int, dict[str, Any]]:
    """Online / last seen of your friends, for those who share it (their "Online & last seen"
    switch, not paused). Others are left out."""
    from .sharing import is_paused, sharing_of

    want = {int(i) for i in ids} & set(v.friends)
    want -= v.blocked
    if not want:
        return {}
    users = {u.id: u for u in await ctx.db.scalars(select(User).where(User.id.in_(want)))}
    seen = dict(
        (
            await ctx.db.execute(
                select(LiveState.user_id, LiveState.last_seen).where(LiveState.user_id.in_(want))
            )
        ).all()
    )
    out: dict[int, dict[str, Any]] = {}
    for uid, u in users.items():
        s = sharing_of(u)
        if not s["last_seen"] or is_paused(s):
            continue
        out[uid] = {"online": await ctx.hub.is_online(uid), "last_seen": epoch(seen.get(uid))}
    return out


async def presence_of(ctx: Ctx, user: User, ids: list[int]) -> dict[str, Any]:
    v = await viewer(ctx, user)
    return {str(k): val for k, val in (await presence(ctx, v, ids[:200])).items()}


async def friends(ctx: Ctx, user: User, *, of: int | None = None) -> dict[str, Any]:
    """Your friends and friend requests; or someone else's friends (if you may see them)."""
    v = await viewer(ctx, user)
    who = of or v.id
    if who != v.id:
        _, p = await _member(ctx, v, who)
        if p.private and who not in v.friends and who not in v.following:
            raise Forbidden("This account is private")
    rows = (
        (
            await ctx.db.execute(
                select(SocialFriend).where(or_(SocialFriend.a_id == who, SocialFriend.b_id == who))
            )
        )
        .scalars()
        .all()
    )
    other = {(f.b_id if f.a_id == who else f.a_id): f for f in rows}
    people = await _members(ctx, other)
    out: dict[str, list[dict[str, Any]]] = {"friends": [], "incoming": [], "outgoing": []}
    for oid, f in other.items():
        if oid not in people or oid in v.blocked:
            continue
        item = person_out(*people[oid])
        if f.status == "accepted":
            out["friends"].append(item)
        elif who == v.id:
            out["incoming" if f.requested_by != v.id else "outgoing"].append(item)
    if who == v.id:  # your own friends: who's online, when they were last seen
        pres = await presence(ctx, v, [x["id"] for x in out["friends"]])
        for x in out["friends"]:
            if x["id"] in pres:
                x["presence"] = pres[x["id"]]
    for k in out:
        out[k].sort(key=lambda x: x["name"].lower())
    return out


async def follow_action(ctx: Ctx, user: User, other: int, action: str) -> dict[str, Any]:
    v = await viewer(ctx, user)
    if other == v.id:
        raise BadRequest("That's you")
    _, p = await _member(ctx, v, other)
    if action == "follow":
        await _limit(ctx, f"follow:{v.id}", 300, 86400, "follows")
        f = await ctx.db.get(SocialFollow, (v.id, other))
        if f is None:
            status = "pending" if p.private and other not in v.friends else "accepted"
            ctx.db.add(SocialFollow(follower_id=v.id, followee_id=other, status=status))
            await ctx.db.commit()
            await notify(
                ctx, other, v.id, "follow_request" if status == "pending" else "follow", "user", v.id
            )
    elif action == "unfollow":
        await ctx.db.execute(
            delete(SocialFollow).where(SocialFollow.follower_id == v.id, SocialFollow.followee_id == other)
        )
        await ctx.db.commit()
        await _drop_notifs(ctx, kind="follow_request", users=(v.id, other))
    elif action in ("approve", "deny", "remove_follower"):  # their follow of you
        f = await ctx.db.get(SocialFollow, (other, v.id))
        if f is None:
            raise BadRequest("They don't follow you")
        if action == "approve":
            f.status = "accepted"
            await ctx.db.commit()
            await notify(ctx, other, v.id, "follow_accept", "user", v.id)
        else:
            await ctx.db.delete(f)
            await ctx.db.commit()
        await _drop_notifs(ctx, kind="follow_request", users=(other, v.id))
    else:
        raise BadRequest("Unknown action")
    await ctx.hub.send([v.id, other], {"t": "social", "what": "graph"})
    return await relation(ctx, await viewer(ctx, user), other)


async def follows(ctx: Ctx, user: User, who: int, which: str) -> list[dict[str, Any]]:
    """Someone's followers or who they follow; "requests" for your waiting followers."""
    v = await viewer(ctx, user)
    if who != v.id:
        _, p = await _member(ctx, v, who)
        if p.private and who not in v.friends and who not in v.following:
            raise Forbidden("This account is private")
    if which == "requests":
        if who != v.id:
            raise Forbidden("Only your own")
        q = select(SocialFollow.follower_id).where(
            SocialFollow.followee_id == who, SocialFollow.status == "pending"
        )
    elif which == "followers":
        q = select(SocialFollow.follower_id).where(
            SocialFollow.followee_id == who, SocialFollow.status == "accepted"
        )
    elif which == "following":
        q = select(SocialFollow.followee_id).where(
            SocialFollow.follower_id == who, SocialFollow.status == "accepted"
        )
    else:
        raise BadRequest("followers, following or requests")
    ids = set(await ctx.db.scalars(q.limit(1000)))
    people = await _members(ctx, ids - v.blocked)
    return sorted((person_out(u, p) for u, p in people.values()), key=lambda x: x["name"].lower())


async def block(ctx: Ctx, user: User, other: int, on: bool) -> dict[str, Any]:
    v = await viewer(ctx, user)
    if other == v.id:
        raise BadRequest("That's you")
    if on:
        if await ctx.db.get(User, other) is None:
            raise NotFound("No such person")
        if await ctx.db.get(SocialBlock, (v.id, other)) is None:
            ctx.db.add(SocialBlock(blocker_id=v.id, blocked_id=other))
        # A block ends every connection between you.
        a, b = _pair(v.id, other)
        await ctx.db.execute(delete(SocialFriend).where(SocialFriend.a_id == a, SocialFriend.b_id == b))
        await ctx.db.execute(
            delete(SocialFollow).where(
                or_(
                    and_(SocialFollow.follower_id == v.id, SocialFollow.followee_id == other),
                    and_(SocialFollow.follower_id == other, SocialFollow.followee_id == v.id),
                )
            )
        )
        await ctx.db.execute(
            delete(SocialNotification).where(
                SocialNotification.user_id == v.id, SocialNotification.actor_id == other
            )
        )
    else:
        await ctx.db.execute(
            delete(SocialBlock).where(SocialBlock.blocker_id == v.id, SocialBlock.blocked_id == other)
        )
    await ctx.db.commit()
    await ctx.hub.send([v.id, other], {"t": "social", "what": "graph"})
    return {"blocked": on}


async def blocked_list(ctx: Ctx, user: User) -> list[dict[str, Any]]:
    ids = set(await ctx.db.scalars(select(SocialBlock.blocked_id).where(SocialBlock.blocker_id == user.id)))
    rows = await ctx.db.execute(select(User).where(User.id.in_(ids or {-1})))
    return [{"id": u.id, "username": u.username, "name": u.display_name} for u in rows.scalars()]


# ── notifications ───────────────────────────────────────────────────────────
PUSH_TEXT = {
    "friend_request": "sent you a friend request",
    "friend_accept": "accepted your friend request",
    "follow": "started following you",
    "follow_request": "asked to follow you",
    "follow_accept": "accepted your follow request",
    "comment": "commented on your post",
    "reply": "replied to your comment",
    "mention": "mentioned you",
    "repost": "reposted your post",
}


async def notify(
    ctx: Ctx, to: int, actor: int, kind: str, target: str = "", target_id: int | None = None
) -> None:
    """Tell someone what happened (in the app, live, and as a push for the important ones)."""
    if to == actor:
        return
    if await ctx.db.get(SocialBlock, (to, actor)) or await ctx.db.get(SocialBlock, (actor, to)):
        return
    # A like or follow again shouldn't pile up: one unread notice per thing.
    dup = await ctx.db.scalar(
        select(SocialNotification.id).where(
            SocialNotification.user_id == to,
            SocialNotification.actor_id == actor,
            SocialNotification.kind == kind,
            SocialNotification.target == target,
            SocialNotification.target_id == target_id,
            SocialNotification.read.is_(False),
        )
    )
    if dup is None:
        ctx.db.add(
            SocialNotification(user_id=to, actor_id=actor, kind=kind, target=target, target_id=target_id)
        )
        await ctx.db.commit()
    await ctx.hub.send([to], {"t": "social", "what": "notif"})
    if kind in PUSH_TEXT:
        from . import push

        who, rcpt = await ctx.db.get(User, actor), await ctx.db.get(User, to)
        if who and rcpt:
            await push.notify_self(
                ctx,
                rcpt,
                "Meowfee",
                f"{who.display_name} {PUSH_TEXT[kind]}",
                url="/#/friends/requests"
                if kind.startswith("friend") or not ctx.settings.community
                else "/#/community/alerts",
                tag=f"social-{kind}",
            )


async def _drop_notifs(ctx: Ctx, *, kind: str, users: tuple[int, int]) -> None:
    actor, to = users
    await ctx.db.execute(
        delete(SocialNotification).where(
            SocialNotification.kind == kind,
            or_(
                and_(SocialNotification.actor_id == actor, SocialNotification.user_id == to),
                and_(SocialNotification.actor_id == to, SocialNotification.user_id == actor),
            ),
        )
    )
    await ctx.db.commit()


async def notifications(ctx: Ctx, user: User) -> list[dict[str, Any]]:
    v = await viewer(ctx, user)
    rows = list(
        await ctx.db.scalars(
            select(SocialNotification)
            .where(SocialNotification.user_id == v.id)
            .order_by(SocialNotification.id.desc())
            .limit(100)
        )
    )
    people = await _members(ctx, {n.actor_id for n in rows})
    posts = {
        p.id: p
        for p in await ctx.db.scalars(
            select(SocialPost).where(
                SocialPost.id.in_({n.target_id for n in rows if n.target == "post"} or {-1})
            )
        )
    }
    out = []
    for n in rows:
        if n.actor_id not in people or n.actor_id in v.blocked:
            continue
        item = {"id": n.id, "kind": n.kind, "read": n.read, "at": epoch(n.created_at), "actor": person_out(*people[n.actor_id]),
                "target": n.target, "target_id": n.target_id}  # fmt: skip
        if n.target == "post":
            p = posts.get(n.target_id)
            if p is None or p.deleted:
                continue
            item["post"] = {"id": p.id, "text": p.text[:80], "thumb": _thumb(p)}
        out.append(item)
    return out


async def read_notifications(ctx: Ctx, user: User) -> dict[str, Any]:
    await ctx.db.execute(
        update(SocialNotification)
        .where(SocialNotification.user_id == user.id, SocialNotification.read.is_(False))
        .values(read=True)
    )
    await ctx.db.commit()
    return await summary(ctx, user)


async def summary(ctx: Ctx, user: User) -> dict[str, Any]:
    """Unread counts for the badges: notifications, chats with new messages, message requests,
    and friend requests waiting for you."""
    notes = int(
        await ctx.db.scalar(
            select(func.count())
            .select_from(SocialNotification)
            .where(SocialNotification.user_id == user.id, SocialNotification.read.is_(False))
        )
        or 0
    )
    unread_chats = requests = 0
    mems = (
        (
            await ctx.db.execute(
                select(SocialChatMember).where(
                    SocialChatMember.user_id == user.id, SocialChatMember.state.in_(("active", "request"))
                )
            )
        )
        .scalars()
        .all()
    )
    for m in mems:
        newer = await ctx.db.scalar(
            select(SocialMessage.id)
            .where(
                SocialMessage.chat_id == m.chat_id,
                SocialMessage.id > m.last_read,
                SocialMessage.user_id != user.id,
                SocialMessage.deleted.is_(False),
            )
            .limit(1)
        )
        if newer:
            if m.state == "request":
                requests += 1
            elif not m.muted:
                unread_chats += 1
    friend_requests = int(
        await ctx.db.scalar(
            select(func.count())
            .select_from(SocialFriend)
            .where(
                or_(SocialFriend.a_id == user.id, SocialFriend.b_id == user.id),
                SocialFriend.status == "pending",
                SocialFriend.requested_by != user.id,
            )
        )
        or 0
    )
    return {
        "unread": {
            "notifications": notes,
            "chats": unread_chats,
            "requests": requests,
            "friends": friend_requests,
        }
    }


def _thumb(p: SocialPost) -> str | None:
    files = (p.media or {}).get("files") or []
    first = next((f for f in files if str(f.get("type", "")).startswith("image/")), None)
    return media_url(first["id"]) if first else None


# ── media ───────────────────────────────────────────────────────────────────
async def upload(
    ctx: Ctx, user: User, kind: str, content_type: str, body: bytes, filename: str = ""
) -> dict[str, Any]:
    """Store a photo, video or voice note for a post, story, chat or your profile picture.
    It's only reachable by others once it's attached to something they may see."""
    await viewer(ctx, user)
    if kind not in ALLOWED or (kind in ("post", "story") and not ctx.settings.community):
        raise BadRequest("Unknown kind of file")
    await _limit(ctx, f"upload:{user.id}", 120, 3600, "uploads")
    ct = (content_type or "").split(";")[0].strip().lower()
    ct = mediamod.TYPE_ALIASES.get(ct, ct)
    if ct in mediamod.UNKNOWN_TYPES and kind == "chat":  # e.g. Office files on some browsers
        ct = mediamod._sniff(body[:1024], filename or "") or ct
    if ct not in ALLOWED[kind]:
        raise Unsupported(
            "Photos"
            + (", videos" if kind != "avatar" else "")
            + (", voice notes and documents" if kind == "chat" else "")
            + " only"
        )
    uploads.check_size(
        len(body), uploads.limit_mb(ctx.settings, ct, "file" if kind == "chat" else "photo"), ct
    )
    if not body or not mediamod._matches(ct, body[:1024]):
        raise Unsupported("That file isn't what it says it is")
    ext = mediamod.CHAT_TYPES[ct][0]
    name = f"s{uuid.uuid4().hex}.{ext}"
    await ctx.storage.save(name, body)
    ctx.db.add(SocialMedia(id=name, user_id=user.id, content_type=ct, size=len(body), kind=kind))
    await ctx.db.commit()
    return {"id": name, "type": ct, "url": media_url(name)}


async def media_file(ctx: Ctx, user: User | None, name: str) -> tuple[Any, str, bool]:
    """The file, its type, and whether it's a view-once file (never cached), if this
    person may see it."""
    m = await ctx.db.get(SocialMedia, name)
    if m is None or user is None or await profile_of(ctx, user.id) is None:
        raise NotFound("Not found")
    v = await viewer(ctx, user)
    if m.kind == "once":
        return await _open_once(ctx, v, m), m.content_type, True
    ok = m.user_id == v.id or v.admin
    if not ok and m.user_id not in v.blocked:
        if m.kind == "avatar":
            ok = (await profile_of(ctx, m.user_id)) is not None
        elif m.kind in ("post", "story") and m.ref_id:
            post = await ctx.db.get(SocialPost, m.ref_id)
            ok = post is not None and can_see(v, post, await profile_of(ctx, post.user_id))
        elif m.kind == "chat" and m.ref_id:
            mem = await ctx.db.get(SocialChatMember, (m.ref_id, v.id))
            ok = mem is not None and mem.state != "left"
        elif m.kind == "group" and m.ref_id:
            mem = await ctx.db.get(SocialChatMember, (m.ref_id, v.id))
            ok = mem is not None
    if not ok:
        raise NotFound("Not found")
    path = ctx.storage.path(name)
    if path is None or not path.exists():
        raise NotFound("Not found")
    return path, m.content_type, False


async def _open_once(ctx: Ctx, v: Viewer, m: SocialMedia) -> Any:
    """A view-once photo, video or voice note in a chat: each member of the chat (not the
    sender) may open it one time; after that it's gone for them."""
    mem = await ctx.db.get(SocialChatMember, (m.ref_id, v.id)) if m.ref_id else None
    if mem is None or mem.state == "left" or m.user_id in v.blocked:
        raise NotFound("Not found")
    if m.user_id == v.id:
        raise Gone("This was a view-once message")
    rows = await ctx.db.scalars(
        select(SocialMessage)
        .where(
            SocialMessage.chat_id == m.ref_id,
            SocialMessage.user_id == m.user_id,
            SocialMessage.kind.in_(ONCE_KINDS),
            SocialMessage.deleted.is_(False),
        )
        .order_by(SocialMessage.id.desc())
        .limit(500)
    )
    msg = next((x for x in rows if (x.meta or {}).get("file") == m.id), None)
    if msg is None:
        raise NotFound("Not found")
    opened = [int(u) for u in (msg.meta or {}).get("opened_by") or []]
    if v.id in opened:
        raise Gone("This was a view-once message and has been opened")
    path = ctx.storage.path(m.id)
    if path is None or not path.exists():
        raise NotFound("Not found")
    msg.meta = {**(msg.meta or {}), "opened_by": [*opened, v.id]}
    await ctx.db.commit()
    await _broadcast(ctx, msg.chat_id, {"what": "update", "message": _msg_out(msg)})
    return path


async def _attach(ctx: Ctx, user: User, files: list[Any], kind: str, ref_id: int) -> list[dict[str, str]]:
    """Your uploaded files, claimed for a post / story / chat message."""
    out = []
    for f in (files or [])[:MAX_FILES]:
        mid = str(f.get("id") if isinstance(f, dict) else f)
        m = await ctx.db.get(SocialMedia, mid)
        if m is None or m.user_id != user.id or (m.ref_id and m.ref_id != ref_id):
            raise BadRequest("Upload the file first")
        if m.content_type not in ALLOWED[kind]:
            raise BadRequest("That kind of file can't go here")
        m.kind, m.ref_id = kind, ref_id
        out.append({"id": m.id, "type": m.content_type})
    return out


# ── posts ───────────────────────────────────────────────────────────────────
async def _authors(ctx: Ctx, posts: list[SocialPost]) -> dict[int, tuple[User, SocialProfile]]:
    return await _members(ctx, {p.user_id for p in posts})


async def _posts_out(ctx: Ctx, v: Viewer, posts: list[SocialPost]) -> list[dict[str, Any]]:
    """Posts you may see, ready to show (with the original of a repost, and whether you liked)."""
    originals_ids = {p.repost_of for p in posts if p.repost_of}
    originals = {
        o.id: o
        for o in await ctx.db.scalars(select(SocialPost).where(SocialPost.id.in_(originals_ids or {-1})))
    }
    authors = await _authors(ctx, [*posts, *originals.values()])
    ids = [p.id for p in posts] + list(originals)
    mine_r = dict(
        (
            await ctx.db.execute(
                select(SocialLike.target_id, SocialLike.emoji).where(
                    SocialLike.target == "post",
                    SocialLike.user_id == v.id,
                    SocialLike.target_id.in_(ids or [-1]),
                )
            )
        ).all()
    )
    saved = set(
        await ctx.db.scalars(
            select(SocialSave.post_id).where(SocialSave.user_id == v.id, SocialSave.post_id.in_(ids or [-1]))
        )
    )
    voted = dict(
        (
            await ctx.db.execute(
                select(SocialPollVote.post_id, SocialPollVote.option).where(
                    SocialPollVote.user_id == v.id, SocialPollVote.post_id.in_(ids or [-1])
                )
            )
        ).all()
    )
    reposted = set(
        await ctx.db.scalars(
            select(SocialPost.repost_of).where(
                SocialPost.user_id == v.id,
                SocialPost.deleted.is_(False),
                SocialPost.repost_of.in_(ids or [-1]),
            )
        )
    )

    def one(p: SocialPost) -> dict[str, Any] | None:
        a = authors.get(p.user_id)
        if a is None or not can_see(v, p, a[1]):
            return None
        return {
            "id": p.id, "kind": p.kind, "text": p.text, "visibility": p.visibility, "author": person_out(*a),
            "topics": [t[1:] for t in (p.media or {}).get("topics", [])],
            "files": [{**f, "url": media_url(f["id"])} for f in (p.media or {}).get("files", [])],
            "likes": p.like_count, "comments": p.comment_count, "reposts": p.repost_count,
            "reactions": {e: n for e, n in (p.reactions or {}).items() if n > 0}, "reaction": mine_r.get(p.id),
            "liked": p.id in mine_r, "saved": p.id in saved, "reposted": p.id in reposted, "mine": p.user_id == v.id,
            "flair": p.flair, "link": (p.media or {}).get("link"), "archived": bool(p.archived),
            "poll": {**p.poll, "mine": voted.get(p.id)} if p.poll else None,
            "at": epoch(p.created_at), "edited": epoch(p.edited_at), "expires": epoch(p.expires_at),
        }  # fmt: skip

    out = []
    for p in posts:
        item = one(p)
        if item is None:
            continue
        if p.repost_of:
            o = originals.get(p.repost_of)
            item["original"] = one(o) if o is not None else None  # gone or hidden: "not available"
        out.append(item)
    return out


def clean_topic(t: Any) -> str | None:
    t = str(t or "").strip().lstrip("#").lower()
    return t if re.fullmatch(r"[a-z0-9_]{2,30}", t) else None


def clean_topics(given: Any, text: str = "") -> list[str]:
    """Up to 5 topics ("#tag"): the ones picked, then #hashtags in the text. Bad ones are refused."""
    out: list[str] = []
    for t in list(given or [])[:MAX_TOPICS]:
        c = clean_topic(t)
        if c is None:
            raise BadRequest("Topics are 2-30 letters, numbers or _")
        if f"#{c}" not in out:
            out.append(f"#{c}")
    for m in TOPIC.finditer(text or ""):
        c = f"#{m.group(1).lower()}"
        if c not in out and len(out) < MAX_TOPICS:
            out.append(c)
    return out


def _new_poll(given: Any) -> dict[str, Any] | None:
    """A poll from 2-4 answers, or None."""
    if not given:
        return None
    opts = [" ".join(str(o or "").split())[:80] for o in (given.get("options") or [])]
    opts = [o for o in opts if o]
    if not 2 <= len(opts) <= 4 or len({o.lower() for o in opts}) != len(opts):
        raise BadRequest("A poll needs 2 to 4 different answers")
    return {"options": [{"t": o, "n": 0} for o in opts], "votes": 0}


def _poll_count(poll: dict[str, Any], option: int, by: int) -> dict[str, Any]:
    opts = [dict(o) for o in poll.get("options", [])]
    if 0 <= option < len(opts):
        opts[option]["n"] = max(0, int(opts[option].get("n", 0)) + by)
    return {**poll, "options": opts, "votes": sum(int(o.get("n", 0)) for o in opts)}


def _bump(counts: dict[str, Any] | None, emoji: str, by: int) -> dict[str, int]:
    out = {k: int(n) for k, n in (counts or {}).items()}
    out[emoji] = max(0, out.get(emoji, 0) + by)
    return {k: n for k, n in out.items() if n > 0}


def _link(text: str) -> dict[str, str] | None:
    """The first web address in a post, shown as a card (its address only: nothing is fetched)."""
    from urllib.parse import urlsplit

    m = URL_RE.search(text or "")
    if not m:
        return None
    url = m.group(0).rstrip(".,!?;:")
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return None
    host = parts.hostname.removeprefix("www.")
    path = (parts.path or "").rstrip("/")
    return {"url": url, "host": host, "path": path[:80]}


async def create_post(ctx: Ctx, user: User, body: dict[str, Any]) -> dict[str, Any]:
    v = await viewer(ctx, user)
    kind = body.get("kind") or "post"
    if kind not in ("post", "story", "reel"):
        raise BadRequest("post, story or reel")
    await _limit(ctx, f"{kind}:{v.id}", 60 if kind == "post" else 40, 3600, f"{kind}s")
    text = str(body.get("text") or "").strip()[: 3000 if kind == "post" else 300]
    files = body.get("files") or []
    vis = body.get("visibility") or "public"
    if vis not in VISIBILITY:
        raise BadRequest("Choose who can see it")
    if vis == "friends":  # friends live in Together now: "friends" means your followers
        vis = "followers"
    flair = body.get("flair") or None
    if flair is not None and flair not in FLAIRS:
        raise BadRequest("Pick one of the topics")
    poll = _new_poll(body.get("poll")) if kind == "post" else None
    repost_of = body.get("repost_of")
    original = None
    if repost_of:
        if kind != "post":
            raise BadRequest("Stories can't be reposts")
        original = await ctx.db.get(SocialPost, int(repost_of))
        if (
            original is None
            or original.kind != "post"
            or not can_see(v, original, await profile_of(ctx, original.user_id))
        ):
            raise NotFound("That post isn't available")
        if original.repost_of:  # a repost of a repost points at the original
            original = await ctx.db.get(SocialPost, original.repost_of) or original
        if original.visibility != "public" or (await profile_of(ctx, original.user_id)).private:
            raise Forbidden("Only public posts can be reposted")
        if files:
            raise BadRequest("A repost can't add photos")
    if kind == "story" and len(files) != 1:
        raise BadRequest("A story is one photo or video")
    if kind == "reel" and len(files) != 1:
        raise BadRequest("A reel is one video")
    topics = clean_topics(body.get("topics"), text) if kind != "story" else []
    if not text and not files and not original and not poll:
        raise BadRequest("Write something or add a photo")
    if poll and not text:
        raise BadRequest("Ask your question in the post")
    post = SocialPost(
        user_id=v.id,
        kind=kind,
        text=text,
        visibility=vis,
        repost_of=original.id if original else None,
        flair=flair if kind != "story" else None,
        poll=poll,
        reactions={},
    )
    if kind == "story":
        post.expires_at = utcnow() + timedelta(hours=STORY_HOURS)
    ctx.db.add(post)
    await ctx.db.flush()
    attached = await _attach(ctx, user, files, "post" if kind == "reel" else kind, post.id)
    if kind == "reel" and attached[0]["type"] not in VIDEO:
        raise BadRequest("A reel is one video (MP4, WebM or MOV)")
    link = _link(text) if kind != "story" else None
    post.media = {
        "files": attached,
        **({"topics": topics} if topics else {}),
        **({"link": link} if link else {}),
    }
    if original:
        original.repost_count = (original.repost_count or 0) + 1
    await ctx.db.commit()
    if original:
        await notify(ctx, original.user_id, v.id, "repost", "post", original.id)
    await _mentions(ctx, v, post, text)
    return (await _posts_out(ctx, v, [post]))[0]


async def _mentions(ctx: Ctx, v: Viewer, post: SocialPost, text: str, comment: bool = False) -> None:
    names = {m.lower() for m in MENTION.findall(text or "")}
    if not names:
        return
    users = list(await ctx.db.scalars(select(User).where(User.username.in_(list(names)[:10]))))
    for u in users:
        if u.id == v.id:
            continue
        mv = await viewer(ctx, u) if await profile_of(ctx, u.id) else None
        if mv and can_see(mv, post, await profile_of(ctx, post.user_id)):
            await notify(ctx, u.id, v.id, "mention", "post", post.id)


async def edit_post(ctx: Ctx, user: User, post_id: int, body: dict[str, Any]) -> dict[str, Any]:
    v = await viewer(ctx, user)
    p = await ctx.db.get(SocialPost, post_id)
    if p is None or p.deleted or p.user_id != v.id:
        raise NotFound("No such post")
    if "text" in body:
        p.text = str(body["text"] or "").strip()[:3000]
        if not p.text and not (p.media or {}).get("files") and not p.repost_of:
            raise BadRequest("A post can't be empty")
        p.edited_at = utcnow()
    if "visibility" in body:
        if body["visibility"] not in AUDIENCE:
            raise BadRequest("Choose who can see it")
        p.visibility = body["visibility"]
    if "archived" in body and p.kind != "story":
        p.archived = bool(body["archived"])
    if "flair" in body and p.kind != "story":
        if body["flair"] and body["flair"] not in FLAIRS:
            raise BadRequest("Pick one of the topics")
        p.flair = body["flair"] or None
    await ctx.db.commit()
    return (await _posts_out(ctx, v, [p]))[0]


async def delete_post(ctx: Ctx, user: User, post_id: int, *, by_admin: bool = False) -> dict[str, Any]:
    v = await viewer(ctx, user)
    p = await ctx.db.get(SocialPost, post_id)
    if p is None or p.deleted or (p.user_id != v.id and not (by_admin and v.admin)):
        raise NotFound("No such post")
    p.deleted = True
    p.text, p.media = "", {"files": []}
    if p.repost_of:
        o = await ctx.db.get(SocialPost, p.repost_of)
        if o is not None and o.repost_count:
            o.repost_count -= 1
    files = list(
        await ctx.db.scalars(
            select(SocialMedia.id).where(SocialMedia.ref_id == p.id, SocialMedia.kind.in_(("post", "story")))
        )
    )
    await ctx.db.execute(delete(SocialMedia).where(SocialMedia.id.in_(files or ["-"])))
    await ctx.db.execute(
        delete(SocialNotification).where(
            SocialNotification.target == "post", SocialNotification.target_id == p.id
        )
    )
    await ctx.db.commit()
    for name in files:
        with contextlib.suppress(Exception):  # already gone
            await ctx.storage.delete(name)
    return {"deleted": True}


async def _page(ctx: Ctx, v: Viewer, q, before: int | None, n: int = PAGE) -> dict[str, Any]:
    """Keep reading until a page of posts you may see is full (or there are no more)."""
    out: list[dict[str, Any]] = []
    cursor = before
    for _ in range(5):
        stmt = q.order_by(SocialPost.id.desc()).limit(n * 2)
        if cursor:
            stmt = stmt.where(SocialPost.id < cursor)
        rows = list(await ctx.db.scalars(stmt))
        if not rows:
            return {"posts": out, "next": None}
        out += await _posts_out(ctx, v, rows)
        cursor = rows[-1].id
        if len(out) >= n:
            break
        if len(rows) < n * 2:
            return {"posts": out, "next": None}
    return {"posts": out[:n], "next": out[n - 1]["id"] if len(out) >= n else cursor}


async def feed(ctx: Ctx, user: User, before: int | None = None) -> dict[str, Any]:
    """Posts from you, your friends and who you follow, newest first."""
    v = await viewer(ctx, user)
    who = {v.id, *v.friends, *v.following} - v.blocked
    q = select(SocialPost).where(
        SocialPost.kind.in_(FEED_KINDS), SocialPost.deleted.is_(False), SocialPost.user_id.in_(who)
    )
    return await _page(ctx, v, q, before)


async def explore(
    ctx: Ctx,
    user: User,
    before: int | None = None,
    q: str = "",
    sort: str = "new",
    topic: str = "",
    kind: str = "",
) -> dict[str, Any]:
    """Public posts from public accounts; a search for words or #hashtags; or what's popular this week."""
    v = await viewer(ctx, user)
    stmt = (
        select(SocialPost)
        .join(SocialProfile, SocialProfile.user_id == SocialPost.user_id)
        .join(User, User.id == SocialPost.user_id)
        .where(
            SocialPost.kind.in_(FEED_KINDS),
            SocialPost.deleted.is_(False),
            SocialPost.visibility == "public",
            SocialProfile.private.is_(False),
            User.disabled.is_(False),
            SocialPost.user_id.not_in(v.blocked or {-1}),
        )
    )
    if kind in FEED_KINDS:
        stmt = stmt.where(SocialPost.kind == kind)
    if topic:
        t = clean_topic(topic)
        if t is None:
            raise BadRequest("Unknown topic")
        stmt = stmt.where(
            or_(
                func.lower(SocialPost.text).contains(f"#{t}"),
                cast(SocialPost.media, String).contains(f'"#{t}"'),
            )
        )
    words = " ".join((q or "").split())[:60]
    if words:
        await _limit(ctx, f"search:{user.id}", 60, 60, "searches")
        stmt = stmt.where(func.lower(SocialPost.text).contains(words.lower()))
    if sort == "top" and not before:
        week = utcnow() - timedelta(days=7)
        rows = list(
            await ctx.db.scalars(
                stmt.where(SocialPost.created_at >= week)
                .order_by(
                    (
                        SocialPost.like_count + SocialPost.comment_count * 2 + SocialPost.repost_count * 3
                    ).desc(),
                    SocialPost.id.desc(),
                )
                .limit(PAGE)
            )
        )
        return {"posts": await _posts_out(ctx, v, rows), "next": None}
    return await _page(ctx, v, stmt, before)


def _public_posts(v: Viewer):
    """Every public post in the community you may see (one engine for posts, photos, videos and polls)."""
    return (
        select(SocialPost)
        .join(SocialProfile, SocialProfile.user_id == SocialPost.user_id)
        .join(User, User.id == SocialPost.user_id)
        .where(
            SocialPost.kind.in_(FEED_KINDS),
            SocialPost.deleted.is_(False),
            SocialPost.archived.is_(False),
            or_(
                and_(SocialPost.visibility == "public", SocialProfile.private.is_(False)),
                SocialPost.user_id.in_({v.id, *v.following, *v.friends}),
            ),
            User.disabled.is_(False),
            SocialPost.user_id.not_in(v.blocked or {-1}),
        )
    )


def _search(stmt, q: str):
    """Words in the text, a #hashtag, @someone, or a topic flair's name."""
    q = " ".join((q or "").split())[:60].lower()
    if not q:
        return stmt
    if q.startswith("#") and (t := clean_topic(q)):
        return stmt.where(
            or_(
                func.lower(SocialPost.text).contains(f"#{t}"),
                cast(SocialPost.media, String).contains(f'"#{t}"'),
            )
        )
    if q.startswith("@"):
        return stmt.where(func.lower(User.username).contains(q[1:]))
    flairs = [k for k, label in FLAIRS.items() if q in label.lower() or q == k]
    return stmt.where(
        or_(
            func.lower(SocialPost.text).contains(q),
            func.lower(User.username).contains(q),
            func.lower(User.display_name).contains(q),
            cast(SocialPost.media, String).contains(f'"#{q.replace(" ", "_")}"'),
            SocialPost.flair.in_(flairs or ["-"]),
        )
    )


def _score(p: SocialPost) -> float:
    """Trending: reactions, comments, reposts and votes, cooling over a day or two."""
    hours = max(0.0, (utcnow() - _aware(p.created_at)).total_seconds() / 3600)
    heat = (p.like_count or 0) + 2 * (p.comment_count or 0) + 3 * (p.repost_count or 0)
    heat += int((p.poll or {}).get("votes", 0)) // 2
    return (heat + 1) / (hours + 2) ** 1.4


async def community(
    ctx: Ctx, user: User, tab: str = "trending", flair: str = "", q: str = "", cursor: int | None = None
) -> dict[str, Any]:
    """The community feed: Trending, Latest or your Saved posts, by topic flair or a search.
    `next` is the cursor for the next page (None at the end)."""
    v = await viewer(ctx, user)
    if flair and flair not in FLAIRS:
        raise BadRequest("Unknown topic")
    if q.strip():
        await _limit(ctx, f"search:{user.id}", 120, 60, "searches")
    if tab == "saved":
        stmt = (
            select(SocialPost)
            .join(SocialSave, and_(SocialSave.post_id == SocialPost.id, SocialSave.user_id == v.id))
            .join(User, User.id == SocialPost.user_id)
            .where(SocialPost.deleted.is_(False))
        )
    else:
        stmt = _public_posts(v)
    if flair:
        stmt = stmt.where(SocialPost.flair == flair)
    stmt = _search(stmt, q)
    if tab != "trending":
        return await _page(ctx, v, stmt, cursor)
    # Trending: score the last two weeks, page through them by position.
    since = utcnow() - timedelta(days=TRENDING_DAYS)
    rows = list(
        await ctx.db.scalars(
            stmt.where(SocialPost.created_at >= since).order_by(SocialPost.id.desc()).limit(400)
        )
    )
    if len(rows) < PAGE:  # a quiet fortnight: fill up with older posts
        older = await ctx.db.scalars(
            stmt.where(SocialPost.created_at < since).order_by(SocialPost.id.desc()).limit(PAGE * 3)
        )
        rows += list(older)
    rows.sort(key=_score, reverse=True)
    start = max(0, cursor or 0)
    chunk = rows[start : start + PAGE]
    out = await _posts_out(ctx, v, chunk)
    nxt = start + PAGE if start + PAGE < len(rows) else None
    return {"posts": out, "next": nxt}


async def trending_tags(ctx: Ctx, user: User) -> list[dict[str, Any]]:
    """The most used #hashtags in public posts this week."""
    return (await topics(ctx, user, days=7))[:12]


def flairs() -> list[dict[str, str]]:
    return [{"key": k, "label": label} for k, label in FLAIRS.items()]


async def reels(ctx: Ctx, user: User, before: int | None = None) -> dict[str, Any]:
    """Short videos: from friends and who you follow, and public ones, newest first."""
    v = await viewer(ctx, user)
    who = {v.id, *v.friends, *v.following} - v.blocked
    q = select(SocialPost).where(
        SocialPost.kind == "reel",
        SocialPost.deleted.is_(False),
        SocialPost.user_id.not_in(v.blocked or {-1}),
        or_(SocialPost.user_id.in_(who), SocialPost.visibility == "public"),
    )
    return await _page(ctx, v, q, before, n=10)


async def topics(ctx: Ctx, user: User, days: int = 30) -> list[dict[str, Any]]:
    """Popular topics in public posts of the last 30 days (for the topic picker and Explore)."""
    await viewer(ctx, user)
    since = utcnow() - timedelta(days=days)
    rows = await ctx.db.execute(
        select(SocialPost.text, SocialPost.media)
        .where(
            SocialPost.kind.in_(FEED_KINDS),
            SocialPost.deleted.is_(False),
            SocialPost.visibility == "public",
            SocialPost.created_at >= since,
        )
        .order_by(SocialPost.id.desc())
        .limit(500)
    )
    counts: dict[str, int] = {}
    for text, media in rows:
        for t in clean_topics((media or {}).get("topics"), text or ""):
            counts[t[1:]] = counts.get(t[1:], 0) + 1
    top = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[:24]
    return [{"topic": t, "count": n} for t, n in top]


async def user_posts(
    ctx: Ctx, user: User, other: int, before: int | None = None, archived: bool = False
) -> dict[str, Any]:
    """Someone's posts, or (yours only) the posts you archived."""
    v = await viewer(ctx, user)
    _, p = await _member(ctx, v, other)
    if archived and other != v.id:
        raise Forbidden("Only you can see your archive")
    if other != v.id and p.private and other not in v.friends and other not in v.following:
        return {"posts": [], "next": None, "private": True}
    q = select(SocialPost).where(
        SocialPost.kind.in_(FEED_KINDS),
        SocialPost.deleted.is_(False),
        SocialPost.user_id == other,
        SocialPost.archived.is_(archived),
    )
    return await _page(ctx, v, q, before)


async def get_post(ctx: Ctx, user: User, post_id: int) -> dict[str, Any]:
    v = await viewer(ctx, user)
    p = await ctx.db.get(SocialPost, post_id)
    out = await _posts_out(ctx, v, [p]) if p is not None else []
    if not out:
        raise NotFound("This post isn't available")
    return {"post": out[0], "comments": await _comments(ctx, v, p)}


async def _visible_post(ctx: Ctx, v: Viewer, post_id: int) -> SocialPost:
    p = await ctx.db.get(SocialPost, post_id)
    if p is None or not can_see(v, p, await profile_of(ctx, p.user_id)):
        raise NotFound("This post isn't available")
    return p


async def react_post(ctx: Ctx, user: User, post_id: int, emoji: str | None) -> dict[str, Any]:
    """Leave one reaction on a post (picking another swaps it), or take yours back (None)."""
    v = await viewer(ctx, user)
    await _limit(ctx, f"like:{v.id}", 600, 3600, "reactions")
    if emoji is not None and emoji not in REACTIONS:
        raise BadRequest("Pick one of the reactions")
    p = await _visible_post(ctx, v, post_id)
    have = await ctx.db.get(SocialLike, ("post", p.id, v.id))
    counts = dict(p.reactions or {})
    if have is not None:
        counts = _bump(counts, have.emoji or "❤️", -1)
    if emoji is None:
        if have is not None:
            await ctx.db.delete(have)
            p.like_count = max(0, (p.like_count or 0) - 1)
    elif have is None:
        ctx.db.add(SocialLike(target="post", target_id=p.id, user_id=v.id, emoji=emoji))
        p.like_count = (p.like_count or 0) + 1
    else:
        have.emoji = emoji
    if emoji is not None:
        counts = _bump(counts, emoji, 1)
    p.reactions = counts
    await ctx.db.commit()
    if emoji is not None and have is None:
        await notify(ctx, p.user_id, v.id, "like", "post", p.id)
    return {"reaction": emoji, "reactions": counts, "likes": p.like_count}


async def save(ctx: Ctx, user: User, post_id: int, on: bool) -> dict[str, Any]:
    v = await viewer(ctx, user)
    p = await _visible_post(ctx, v, post_id)
    have = await ctx.db.get(SocialSave, (v.id, p.id))
    if on and have is None:
        ctx.db.add(SocialSave(user_id=v.id, post_id=p.id))
    elif not on and have is not None:
        await ctx.db.delete(have)
    await ctx.db.commit()
    return {"saved": on}


async def vote(ctx: Ctx, user: User, post_id: int, option: int | None) -> dict[str, Any]:
    """Answer a post's poll (again to change your answer; None takes it back)."""
    v = await viewer(ctx, user)
    await _limit(ctx, f"vote:{v.id}", 300, 3600, "votes")
    p = await _visible_post(ctx, v, post_id)
    if not p.poll:
        raise BadRequest("This post has no poll")
    if option is not None and not 0 <= option < len(p.poll.get("options", [])):
        raise BadRequest("Pick one of the answers")
    have = await ctx.db.get(SocialPollVote, (p.id, v.id))
    poll = dict(p.poll)
    if have is not None:
        poll = _poll_count(poll, have.option, -1)
        if option is None:
            await ctx.db.delete(have)
        else:
            have.option = option
    elif option is not None:
        ctx.db.add(SocialPollVote(post_id=p.id, user_id=v.id, option=option))
    if option is not None:
        poll = _poll_count(poll, option, 1)
    p.poll = poll
    await ctx.db.commit()
    return {"poll": {**poll, "mine": option}}


async def like(ctx: Ctx, user: User, target: str, target_id: int, on: bool) -> dict[str, Any]:
    if target == "post":  # an old client's like is a ❤️
        r = await react_post(ctx, user, target_id, "❤️" if on else None)
        return {"liked": on, "likes": r["likes"]}
    v = await viewer(ctx, user)
    await _limit(ctx, f"like:{v.id}", 600, 3600, "likes")
    if target == "post":
        obj = await _visible_post(ctx, v, target_id)
        owner, post_id = obj.user_id, obj.id
    elif target == "comment":
        obj = await ctx.db.get(SocialComment, target_id)
        if obj is None or obj.deleted:
            raise NotFound("No such comment")
        await _visible_post(ctx, v, obj.post_id)
        owner, post_id = obj.user_id, obj.post_id
    else:
        raise BadRequest("post or comment")
    have = await ctx.db.get(SocialLike, (target, target_id, v.id))
    if on and have is None:
        ctx.db.add(SocialLike(target=target, target_id=target_id, user_id=v.id))
        obj.like_count = (obj.like_count or 0) + 1
        await ctx.db.commit()
        await notify(ctx, owner, v.id, "like" if target == "post" else "like_comment", "post", post_id)
    elif not on and have is not None:
        await ctx.db.delete(have)
        obj.like_count = max(0, (obj.like_count or 0) - 1)
        await ctx.db.commit()
    return {"liked": on, "likes": obj.like_count}


async def likers(ctx: Ctx, user: User, post_id: int) -> list[dict[str, Any]]:
    v = await viewer(ctx, user)
    await _visible_post(ctx, v, post_id)
    rows = (
        await ctx.db.execute(
            select(SocialLike.user_id, SocialLike.emoji)
            .where(SocialLike.target == "post", SocialLike.target_id == post_id)
            .order_by(SocialLike.created_at.desc())
            .limit(500)
        )
    ).all()
    emoji = dict(rows)
    people = await _members(ctx, set(emoji) - v.blocked)
    # newest first, each with the reaction they left
    return [{**person_out(*people[uid]), "emoji": emoji[uid] or "❤️"} for uid, _ in rows if uid in people]


# ── comments ────────────────────────────────────────────────────────────────
async def _comments(ctx: Ctx, v: Viewer, post: SocialPost) -> list[dict[str, Any]]:
    rows = list(
        await ctx.db.scalars(
            select(SocialComment)
            .where(SocialComment.post_id == post.id)
            .order_by(SocialComment.id)
            .limit(500)
        )
    )
    people = await _members(ctx, {c.user_id for c in rows})
    liked = set(
        await ctx.db.scalars(
            select(SocialLike.target_id).where(
                SocialLike.target == "comment",
                SocialLike.user_id == v.id,
                SocialLike.target_id.in_([c.id for c in rows] or [-1]),
            )
        )
    )
    out = []
    for c in rows:
        if c.user_id in v.blocked or c.user_id not in people:
            continue
        out.append({
            "id": c.id, "parent": c.parent_id, "author": person_out(*people[c.user_id]), "at": epoch(c.created_at),
            "text": "" if c.deleted else c.text, "deleted": c.deleted, "likes": c.like_count, "liked": c.id in liked,
            "mine": c.user_id == v.id, "can_delete": c.user_id == v.id or post.user_id == v.id,
        })  # fmt: skip
    return out


async def add_comment(
    ctx: Ctx, user: User, post_id: int, text: str, parent: int | None = None
) -> dict[str, Any]:
    v = await viewer(ctx, user)
    post = await _visible_post(ctx, v, post_id)
    if post.kind not in FEED_KINDS:
        raise BadRequest("Reply to a story in a message instead")
    await _limit(ctx, f"comment:{v.id}", 120, 3600, "comments")
    text = (text or "").strip()[:1000]
    if not text:
        raise BadRequest("Write a comment")
    parent_c = None
    if parent:
        parent_c = await ctx.db.get(SocialComment, int(parent))
        if parent_c is None or parent_c.post_id != post.id:
            raise BadRequest("No such comment")
        # Threads nest a few levels; a reply deeper than that joins the level above.
        chain = [parent_c]
        while chain[-1].parent_id and len(chain) <= MAX_COMMENT_DEPTH:
            up = await ctx.db.get(SocialComment, chain[-1].parent_id)
            if up is None:
                break
            chain.append(up)
        if len(chain) >= MAX_COMMENT_DEPTH:
            parent_c = chain[len(chain) - MAX_COMMENT_DEPTH + 1]
    c = SocialComment(post_id=post.id, user_id=v.id, text=text, parent_id=parent_c.id if parent_c else None)
    ctx.db.add(c)
    post.comment_count = (post.comment_count or 0) + 1
    await ctx.db.commit()
    await notify(ctx, post.user_id, v.id, "comment", "post", post.id)
    if parent_c and parent_c.user_id != post.user_id:
        await notify(ctx, parent_c.user_id, v.id, "reply", "post", post.id)
    await _mentions(ctx, v, post, text)
    await ctx.hub.send([post.user_id], {"t": "social", "what": "comment", "post": post.id})
    return {"comments": await _comments(ctx, v, post), "count": post.comment_count}


async def delete_comment(ctx: Ctx, user: User, comment_id: int, *, by_admin: bool = False) -> dict[str, Any]:
    v = await viewer(ctx, user)
    c = await ctx.db.get(SocialComment, comment_id)
    if c is None or c.deleted:
        raise NotFound("No such comment")
    post = await ctx.db.get(SocialPost, c.post_id)
    if c.user_id != v.id and (post is None or post.user_id != v.id) and not (by_admin and v.admin):
        raise Forbidden("Only the writer or the post's owner can delete it")
    c.deleted, c.text = True, ""
    if post is not None and post.comment_count:
        post.comment_count -= 1
    await ctx.db.commit()
    return {"deleted": True}


# ── stories ─────────────────────────────────────────────────────────────────
async def stories(ctx: Ctx, user: User) -> list[dict[str, Any]]:
    """Today's stories from you, your friends and who you follow: one ring per person,
    yours first, then people with stories you haven't seen."""
    v = await viewer(ctx, user)
    who = {v.id, *v.friends, *v.following} - v.blocked
    rows = list(
        await ctx.db.scalars(
            select(SocialPost)
            .where(
                SocialPost.kind == "story",
                SocialPost.deleted.is_(False),
                SocialPost.user_id.in_(who),
                SocialPost.expires_at > utcnow(),
            )
            .order_by(SocialPost.id)
        )
    )
    posts = await _posts_out(ctx, v, rows)
    seen = set(
        await ctx.db.scalars(
            select(SocialStoryView.story_id).where(
                SocialStoryView.viewer_id == v.id,
                SocialStoryView.story_id.in_([p["id"] for p in posts] or [-1]),
            )
        )
    )
    groups: dict[int, dict[str, Any]] = {}
    for p in posts:
        g = groups.setdefault(
            p["author"]["id"], {"person": p["author"], "stories": [], "unseen": 0, "mine": p["mine"]}
        )
        p["seen"] = p["id"] in seen or p["mine"]
        g["unseen"] += 0 if p["seen"] else 1
        g["stories"].append(p)
    return sorted(groups.values(), key=lambda g: (not g["mine"], g["unseen"] == 0, -g["stories"][-1]["at"]))


async def story_archive(ctx: Ctx, user: User) -> list[dict[str, Any]]:
    """All your stories, old ones too (only you see this): pick from them for highlights."""
    v = await viewer(ctx, user)
    rows = list(
        await ctx.db.scalars(
            select(SocialPost)
            .where(SocialPost.kind == "story", SocialPost.deleted.is_(False), SocialPost.user_id == v.id)
            .order_by(SocialPost.id.desc())
            .limit(300)
        )
    )
    return await _posts_out(ctx, v, rows)


async def _mark_highlighted(ctx: Ctx, uid: int, ids: set[int]) -> None:
    """Stories in any of your highlights stay visible after 24 hours; others don't."""
    keep: set[int] = set()
    for hl in await ctx.db.scalars(select(SocialHighlight).where(SocialHighlight.user_id == uid)):
        keep |= {int(i) for i in hl.stories or []}
    for st in await ctx.db.scalars(
        select(SocialPost).where(SocialPost.id.in_(ids or {-1}), SocialPost.user_id == uid)
    ):
        on = st.id in keep
        if bool((st.media or {}).get("hl")) != on:
            media = {k: val for k, val in (st.media or {}).items() if k != "hl"}
            st.media = {**media, "hl": True} if on else media


async def _highlight_out(ctx: Ctx, v: Viewer, hl: SocialHighlight) -> dict[str, Any] | None:
    rows = {
        p.id: p for p in await ctx.db.scalars(select(SocialPost).where(SocialPost.id.in_(hl.stories or [-1])))
    }
    ordered = [rows[i] for i in hl.stories or [] if i in rows and not rows[i].deleted]
    stories = await _posts_out(ctx, v, ordered)
    if not stories:
        return None if hl.user_id != v.id else {"id": hl.id, "title": hl.title, "cover": None, "stories": []}
    cover = next((s for s in stories if s["id"] == hl.cover), stories[0])
    f = (cover.get("files") or [{}])[0]
    for st in stories:
        st["seen"] = True
    return {
        "id": hl.id,
        "title": hl.title,
        "cover": f.get("url"),
        "cover_type": f.get("type"),
        "stories": stories,
    }


async def highlights(ctx: Ctx, user: User, other: int) -> list[dict[str, Any]]:
    v = await viewer(ctx, user)
    _, prof = await _member(ctx, v, other)
    if other != v.id and prof.private and other not in v.friends and other not in v.following:
        return []
    rows = await ctx.db.scalars(
        select(SocialHighlight)
        .where(SocialHighlight.user_id == other)
        .order_by(SocialHighlight.position, SocialHighlight.id)
    )
    out = [await _highlight_out(ctx, v, hl) for hl in rows]
    return [x for x in out if x is not None]


async def _own_stories(ctx: Ctx, v: Viewer, ids: list[Any]) -> list[int]:
    clean = list(dict.fromkeys(int(i) for i in ids or []))[:100]
    if not clean:
        raise BadRequest("Pick at least one story")
    mine = set(
        await ctx.db.scalars(
            select(SocialPost.id).where(
                SocialPost.id.in_(clean),
                SocialPost.user_id == v.id,
                SocialPost.kind == "story",
                SocialPost.deleted.is_(False),
            )
        )
    )
    if len(mine) != len(clean):
        raise BadRequest("Only your own stories can go in your highlights")
    return clean


async def save_highlight(
    ctx: Ctx, user: User, body: dict[str, Any], highlight_id: int | None = None
) -> dict[str, Any]:
    """Make a highlight, or change its title, stories or cover."""
    v = await viewer(ctx, user)
    if highlight_id is None:
        count = await ctx.db.scalar(select(func.count()).where(SocialHighlight.user_id == v.id))
        if (count or 0) >= MAX_HIGHLIGHTS:
            raise BadRequest(f"Up to {MAX_HIGHLIGHTS} highlights")
        hl = SocialHighlight(user_id=v.id, title="", stories=[], position=count or 0)
        ctx.db.add(hl)
    else:
        hl = await ctx.db.get(SocialHighlight, highlight_id)
        if hl is None or hl.user_id != v.id:
            raise NotFound("No such highlight")
    before = {int(i) for i in hl.stories or []}
    if "title" in body or highlight_id is None:
        title = " ".join(str(body.get("title") or "").split())[:30]
        if not title:
            raise BadRequest("Give the highlight a name")
        hl.title = title
    if "stories" in body or highlight_id is None:
        hl.stories = await _own_stories(ctx, v, body.get("stories"))
    if body.get("cover") is not None:
        if int(body["cover"]) not in (hl.stories or []):
            raise BadRequest("The cover must be one of the highlight's stories")
        hl.cover = int(body["cover"])
    elif hl.cover not in (hl.stories or []):
        hl.cover = None
    await ctx.db.flush()
    await _mark_highlighted(ctx, v.id, before | set(hl.stories or []))
    await ctx.db.commit()
    return await _highlight_out(ctx, v, hl) or {}


async def delete_highlight(ctx: Ctx, user: User, highlight_id: int) -> dict[str, Any]:
    v = await viewer(ctx, user)
    hl = await ctx.db.get(SocialHighlight, highlight_id)
    if hl is None or hl.user_id != v.id:
        raise NotFound("No such highlight")
    ids = {int(i) for i in hl.stories or []}
    await ctx.db.delete(hl)
    await ctx.db.flush()
    await _mark_highlighted(ctx, v.id, ids)
    await ctx.db.commit()
    return {"deleted": True}


async def view_story(ctx: Ctx, user: User, story_id: int) -> dict[str, Any]:
    v = await viewer(ctx, user)
    p = await _visible_post(ctx, v, story_id)
    if p.kind != "story":
        raise NotFound("No such story")
    if p.user_id != v.id and await ctx.db.get(SocialStoryView, (p.id, v.id)) is None:
        ctx.db.add(SocialStoryView(story_id=p.id, viewer_id=v.id))
        await ctx.db.commit()
    return {"ok": True}


async def story_viewers(ctx: Ctx, user: User, story_id: int) -> list[dict[str, Any]]:
    v = await viewer(ctx, user)
    p = await ctx.db.get(SocialPost, story_id)
    if p is None or p.user_id != v.id or p.kind != "story":
        raise NotFound("No such story")
    rows = (
        await ctx.db.execute(
            select(SocialStoryView.viewer_id, SocialStoryView.created_at)
            .where(SocialStoryView.story_id == p.id)
            .order_by(SocialStoryView.created_at.desc())
        )
    ).all()
    people = await _members(ctx, {r[0] for r in rows})
    return [
        {**person_out(*people[uid]), "at": epoch(at)}
        for uid, at in rows
        if uid in people and uid not in v.blocked
    ]


# ── chats ───────────────────────────────────────────────────────────────────
async def _membership(
    ctx: Ctx, v: Viewer, chat_id: int, *, active: bool = False
) -> tuple[SocialChat, SocialChatMember]:
    chat = await ctx.db.get(SocialChat, chat_id)
    mem = await ctx.db.get(SocialChatMember, (chat_id, v.id)) if chat else None
    if chat is None or mem is None or (mem.state == "left" and chat.kind == "group"):
        raise NotFound("No such chat")
    if active and mem.state == "request":
        raise Forbidden("Accept the message request first")
    return chat, mem


async def _chat_members(ctx: Ctx, chat_id: int) -> list[SocialChatMember]:
    return list(await ctx.db.scalars(select(SocialChatMember).where(SocialChatMember.chat_id == chat_id)))


def _msg_out(m: SocialMessage) -> dict[str, Any]:
    meta = dict(m.meta or {})
    if meta.get("file"):
        meta["url"] = media_url(meta["file"])
    return {
        "id": m.id, "chat": m.chat_id, "user": m.user_id, "kind": SHOWN_KIND.get(m.kind, m.kind), "at": epoch(m.created_at),
        "body": "" if m.deleted else m.body, "meta": {} if m.deleted else meta, "deleted": m.deleted,
        "edited": epoch(m.edited_at), "reactions": m.reactions or {},
    }  # fmt: skip


async def _chat_out(ctx: Ctx, v: Viewer, chat: SocialChat, me_m: SocialChatMember) -> dict[str, Any] | None:
    mems = [m for m in await _chat_members(ctx, chat.id) if m.state != "left" or m.user_id == v.id]
    people = await _members(ctx, {m.user_id for m in mems})
    others = [m for m in mems if m.user_id != v.id]
    if chat.kind == "dm":
        other = others[0] if others else None
        if other is None or other.user_id not in people:
            return None  # the other person left the community or was suspended
        title, avatar = people[other.user_id][0].display_name, media_url(people[other.user_id][1].avatar)
    else:
        title, avatar = chat.title or "Group", media_url(chat.photo)
    last = await ctx.db.scalar(
        select(SocialMessage)
        .where(SocialMessage.chat_id == chat.id)
        .order_by(SocialMessage.id.desc())
        .limit(1)
    )
    unread = int(
        await ctx.db.scalar(
            select(func.count())
            .select_from(SocialMessage)
            .where(
                SocialMessage.chat_id == chat.id,
                SocialMessage.id > me_m.last_read,
                SocialMessage.user_id != v.id,
                SocialMessage.deleted.is_(False),
            )
        )
        or 0
    )
    blocked = chat.kind == "dm" and others and others[0].user_id in v.blocked
    friend = chat.kind == "dm" and others and others[0].user_id in v.friends
    pres = (await presence(ctx, v, [others[0].user_id])).get(others[0].user_id) if friend else None
    return {
        "id": chat.id, "kind": chat.kind, "title": title, "avatar": avatar, "state": me_m.state, "role": me_m.role,
        "muted": me_m.muted, "unread": unread, "at": epoch(chat.last_at), "blocked": bool(blocked),
        "friend": bool(friend), "last": _msg_out(last) if last else None, "presence": pres,
        "members": [{**person_out(*people[m.user_id]), "role": m.role, "state": m.state, "last_read": m.last_read}
                    for m in mems if m.user_id in people],
    }  # fmt: skip


async def chats(ctx: Ctx, user: User) -> dict[str, Any]:
    v = await viewer(ctx, user)
    rows = (
        await ctx.db.execute(
            select(SocialChat, SocialChatMember)
            .join(SocialChatMember, SocialChatMember.chat_id == SocialChat.id)
            .where(SocialChatMember.user_id == v.id, SocialChatMember.state.in_(("active", "request")))
            .order_by(SocialChat.last_at.desc())
            .limit(200)
        )
    ).all()
    out: dict[str, list[dict[str, Any]]] = {"chats": [], "requests": []}
    partner = await partner_of(ctx, user)
    seen_pairs: set[int] = set()  # one 1-on-1 chat per person
    for chat, mem in rows:
        item = await _chat_out(ctx, v, chat, mem)
        if item is None or (item["blocked"] and mem.state == "request"):
            continue
        if chat.kind == "dm":
            other = next((m["id"] for m in item.get("members", []) if m.get("id") != v.id), None)
            if other is not None and partner is not None and other == partner.id:
                continue  # your partner's chat is the partner chat, pinned at the top
            if other is not None:
                if other in seen_pairs:
                    continue
                seen_pairs.add(other)
        if mem.state == "request" and item["last"] is None:
            continue  # a request with nothing in it yet
        out["requests" if mem.state == "request" else "chats"].append(item)
    return out


async def open_dm(ctx: Ctx, user: User, other: int) -> dict[str, Any]:
    """The one-to-one chat with someone (made if it's new). For a stranger who only takes
    messages from friends, your messages arrive as a request they can accept or delete."""
    v = await viewer(ctx, user)
    if other == v.id:
        raise BadRequest("That's you")
    # Your partner is also a friend: one chat with them, the partner chat (never a second one).
    partner = await partner_of(ctx, user)
    if partner is not None and partner.id == other:
        return {"partner": True, "id": None, "href": "#/chat/partner"}
    _, p = await _member(ctx, v, other)
    if other in v.blocked:
        raise Forbidden("You can't message this person")
    mine = select(SocialChatMember.chat_id).where(SocialChatMember.user_id == v.id)
    theirs = select(SocialChatMember.chat_id).where(SocialChatMember.user_id == other)
    chat = await ctx.db.scalar(  # the oldest, if two were ever made
        select(SocialChat)
        .where(SocialChat.kind == "dm", SocialChat.id.in_(mine), SocialChat.id.in_(theirs))
        .order_by(SocialChat.id)
        .limit(1)
    )
    if chat is None:
        await _limit(ctx, f"newchat:{v.id}", 60, 86400, "new chats")
        chat = SocialChat(kind="dm", created_by=v.id)
        ctx.db.add(chat)
        await ctx.db.flush()
        ctx.db.add(SocialChatMember(chat_id=chat.id, user_id=v.id))
        ctx.db.add(
            SocialChatMember(
                chat_id=chat.id,
                user_id=other,
                state="active" if await _can_dm(ctx, v, other, p) else "request",
            )
        )
        await ctx.db.commit()
    mem = await ctx.db.get(SocialChatMember, (chat.id, v.id))
    if mem.state == "left":
        mem.state = "active"
        await ctx.db.commit()
    return await _chat_out(ctx, v, chat, mem)


async def create_group(ctx: Ctx, user: User, title: str, member_ids: list[int]) -> dict[str, Any]:
    v = await viewer(ctx, user)
    title = " ".join((title or "").split())[:60]
    if not title:
        raise BadRequest("Name the group")
    ids = {int(i) for i in member_ids if int(i) != v.id}
    if not ids:
        raise BadRequest("Add at least one friend")
    if len(ids) + 1 > MAX_GROUP:
        raise BadRequest(f"A group can have up to {MAX_GROUP} people")
    if not ids <= v.friends:
        raise Forbidden("You can add friends only")
    await _limit(ctx, f"newchat:{v.id}", 60, 86400, "new chats")
    chat = SocialChat(kind="group", title=title, created_by=v.id)
    ctx.db.add(chat)
    await ctx.db.flush()
    ctx.db.add(SocialChatMember(chat_id=chat.id, user_id=v.id, role="admin"))
    for i in ids:
        ctx.db.add(SocialChatMember(chat_id=chat.id, user_id=i))
    await ctx.db.commit()
    await _system(ctx, chat, v.id, f"{v.user.display_name} made the group “{title}”")
    return await _chat_out(ctx, v, chat, await ctx.db.get(SocialChatMember, (chat.id, v.id)))


async def _system(ctx: Ctx, chat: SocialChat, uid: int, text: str) -> None:
    m = SocialMessage(chat_id=chat.id, user_id=uid, kind="system", body=text[:300])
    ctx.db.add(m)
    chat.last_at = utcnow()
    await ctx.db.commit()
    await _broadcast(ctx, chat.id, {"what": "message", "message": _msg_out(m)})


async def call_line(ctx: Ctx, caller: int, callee: int, text: str, meta: dict[str, Any]) -> None:
    """A line about a call (how long, missed, declined) in the two friends' chat. Only the
    server writes these, from the call signalling, so nobody can fake one."""
    mine = select(SocialChatMember.chat_id).where(SocialChatMember.user_id == caller)
    theirs = select(SocialChatMember.chat_id).where(SocialChatMember.user_id == callee)
    chat = await ctx.db.scalar(
        select(SocialChat).where(SocialChat.kind == "dm", SocialChat.id.in_(mine), SocialChat.id.in_(theirs))
    )
    if chat is None:
        return
    m = SocialMessage(chat_id=chat.id, user_id=caller, kind="call", body=text[:120], meta=meta)
    ctx.db.add(m)
    chat.last_at = utcnow()
    await ctx.db.commit()
    await _broadcast(ctx, chat.id, {"what": "message", "message": _msg_out(m)})


async def _broadcast(ctx: Ctx, chat_id: int, payload: dict[str, Any], *, skip: int | None = None) -> None:
    ids = [m.user_id for m in await _chat_members(ctx, chat_id) if m.state != "left" and m.user_id != skip]
    await ctx.hub.send(ids, {"t": "social", "chat": chat_id, **payload})


async def messages(ctx: Ctx, user: User, chat_id: int, before: int | None = None) -> dict[str, Any]:
    v = await viewer(ctx, user)
    chat, mem = await _membership(ctx, v, chat_id)
    q = select(SocialMessage).where(SocialMessage.chat_id == chat.id)
    if before:
        q = q.where(SocialMessage.id < before)
    rows = list(await ctx.db.scalars(q.order_by(SocialMessage.id.desc()).limit(50)))
    rows.reverse()
    hidden = v.blocked if chat.kind == "group" else set()  # in groups, a blocked person's messages are hidden
    return {
        "chat": await _chat_out(ctx, v, chat, mem),
        "messages": [_msg_out(m) for m in rows if m.user_id not in hidden],
        "more": len(rows) == 50,
    }


SEARCH_KINDS = {
    "media": ("photo", "video", "gif"),
    "file": ("file",),
    "event": ("event",),
    "checklist": ("list",),
    "link": ("text",),
}


async def search_messages(
    ctx: Ctx, user: User, chat_id: int, q: str = "", kind: str = "", sender: str = ""
) -> list[dict[str, Any]]:
    """Search one chat you're in (its members only): words, and/or a kind of message,
    and/or who sent it. Oldest first, up to 200."""
    v = await viewer(ctx, user)
    chat, _ = await _membership(ctx, v, chat_id)
    query = select(SocialMessage).where(
        SocialMessage.chat_id == chat.id, SocialMessage.deleted.is_(False), SocialMessage.kind != "system"
    )
    words = (q or "").strip()[:100]
    if words:
        query = query.where(func.lower(SocialMessage.body).contains(words.lower(), autoescape=True))
    if kind in SEARCH_KINDS:
        query = query.where(SocialMessage.kind.in_(SEARCH_KINDS[kind]))
        if kind == "link":
            query = query.where(SocialMessage.body.contains("http"))
    if sender == "me":
        query = query.where(SocialMessage.user_id == v.id)
    elif sender == "them":
        query = query.where(SocialMessage.user_id != v.id)
    if not (words or kind in SEARCH_KINDS or sender in ("me", "them")):
        return []
    rows = list(await ctx.db.scalars(query.order_by(SocialMessage.id.desc()).limit(200)))
    hidden = v.blocked if chat.kind == "group" else set()
    return [_msg_out(m) for m in reversed(rows) if m.user_id not in hidden]


async def send(ctx: Ctx, user: User, chat_id: int, body: dict[str, Any]) -> dict[str, Any]:
    v = await viewer(ctx, user)
    chat, mem = await _membership(ctx, v, chat_id, active=True)
    await _limit(ctx, f"msg:{v.id}", 90, 60, "messages")
    mems = await _chat_members(ctx, chat.id)
    others = [m for m in mems if m.user_id != v.id]
    if chat.kind == "dm":
        if not others or others[0].user_id in v.blocked:
            raise Forbidden("You can't message this person")
        if (await _members(ctx, {others[0].user_id})) == {}:
            raise Forbidden("They're no longer in the community")
    elif mem.state != "active":
        raise Forbidden("You're not in this group")
    kind = body.get("kind") or "text"
    text = str(body.get("body") or "").strip()[:4000]
    meta: dict[str, Any] = {}
    extra = body.get("meta") if isinstance(body.get("meta"), dict) else {}
    if kind == "text":
        if not text:
            raise BadRequest("Write a message")
    elif kind in ("photo", "video", "voice"):
        files = await _attach(ctx, user, [body.get("file")], "chat", chat.id)
        want = {"photo": "image/", "video": "video/", "voice": "audio/"}[kind]
        if not files or not files[0]["type"].startswith(want):
            raise BadRequest("That file doesn't match")
        meta["file"] = files[0]["id"]
        meta["type"] = files[0]["type"]
        if kind == "voice":
            meta["duration"] = float(body.get("duration") or 0)
            meta["peaks"] = [int(x) for x in (body.get("peaks") or [])][:64]
        meta.update(_media_extras(kind, extra))
        if extra.get("once"):
            meta["once"] = True
            sm = await ctx.db.get(SocialMedia, meta["file"])
            sm.kind = "once"  # served one time to each member, see media_file
    elif kind in ("gif", "sticker"):
        text, more = await _picture(ctx, v, chat, kind, text, body, extra)
        meta.update(more)
    elif kind == "location":
        try:
            lat, lng = float(extra["lat"]), float(extra["lng"])
        except (KeyError, TypeError, ValueError):
            raise BadRequest("Missing location") from None
        if not (-90 <= lat <= 90 and -180 <= lng <= 180):
            raise BadRequest("Missing location")
        meta.update(lat=lat, lng=lng)
        text = text[:200] or "📍 Location"
    elif kind == "poll":
        if not text:
            raise BadRequest("Ask a question")
        meta.update(_poll(extra))
    elif kind == "event":
        meta.update(_event(text, extra))
    elif kind == "checklist":
        meta.update(_checklist(text, extra))
    elif kind == "file":
        files = await _attach(ctx, user, [body.get("file")], "chat", chat.id)
        if not files:
            raise BadRequest("Upload the file first")
        meta["file"] = files[0]["id"]
        meta["type"] = files[0]["type"]
        meta["name"] = mediamod.SAFE_NAME.sub("", str(body.get("name") or "")).strip()[:150] or "file"
        meta["size"] = max(0, min(int(body.get("size") or 0), 1 << 32))
    elif kind == "post":
        post = await _visible_post(ctx, v, int(body.get("post") or 0))
        meta["post"] = post.id
    else:
        raise BadRequest("Unknown kind of message")
    if extra.get("effect") in EFFECTS and kind in EFFECT_KINDS:
        meta["effect"] = extra["effect"]
    reply_to = body.get("reply_to")
    if reply_to:
        r = await ctx.db.get(SocialMessage, int(reply_to))
        if r is None or r.chat_id != chat.id:
            raise BadRequest("No such message")
        meta["reply_to"] = {
            "id": r.id,
            "user": r.user_id,
            "kind": SHOWN_KIND.get(r.kind, r.kind),
            "body": "" if r.deleted else r.body[:120],
        }
    m = SocialMessage(chat_id=chat.id, user_id=v.id, kind=STORED_KIND.get(kind, kind), body=text, meta=meta)
    ctx.db.add(m)
    chat.last_at = utcnow()
    await ctx.db.flush()
    mem.last_read = m.id
    for o in others:  # a one-to-one chat the other person had deleted comes back for them
        if chat.kind == "dm" and o.state == "left":
            o.state = (
                "active"
                if await _can_dm(
                    ctx, Viewer(user=v.user, friends=v.friends), o.user_id, await profile_of(ctx, o.user_id)
                )
                else "request"
            )
    await ctx.db.commit()
    out = _msg_out(m)
    await _broadcast(ctx, chat.id, {"what": "message", "message": out})
    await _push_message(ctx, v, chat, others, m)
    return out


def _media_extras(kind: str, extra: dict[str, Any]) -> dict[str, Any]:
    """The safe extras of a photo, video or voice note: its size, an album it's part of,
    HD, a doodle, a round video note and its length."""
    out: dict[str, Any] = {}
    w, h = extra.get("w"), extra.get("h")
    if kind in ("photo", "video") and isinstance(w, int) and isinstance(h, int):
        out["w"], out["h"] = max(1, min(w, 10_000)), max(1, min(h, 10_000))
    if kind in ("photo", "video") and isinstance(extra.get("album"), str) and ALBUM_ID.match(extra["album"]):
        out["album"] = extra["album"]
    if kind == "photo":
        for k in ("hd", "doodle"):
            if extra.get(k):
                out[k] = True
    if kind == "video":
        if extra.get("round"):
            out["round"] = True
        if isinstance(extra.get("duration"), int | float):
            out["duration"] = max(0.0, min(float(extra["duration"]), 6 * 3600))
    return out


async def _picture(
    ctx: Ctx, v: Viewer, chat: SocialChat, kind: str, text: str, body: dict[str, Any], extra: dict[str, Any]
) -> tuple[str, dict[str, Any]]:
    """A GIF or a sticker: a built-in or text sticker (no file), your own upload, or one of
    your saved stickers/GIFs (copied into the chat, so your couple's files stay private)."""
    if kind == "sticker":
        if isinstance(extra.get("pack"), str) and isinstance(extra.get("id"), str):
            if not (STICKER_ID.match(extra["pack"]) and STICKER_ID.match(extra["id"])):
                raise BadRequest("Unknown sticker")
            return text[:60], {"pack": extra["pack"], "id": extra["id"]}
        if isinstance(extra.get("text"), str):
            words = extra["text"].strip()[:40]
            style = extra.get("style") if isinstance(extra.get("style"), str) else "bubble"
            if not words or not TEXT_STICKER_STYLES.match(style):
                raise BadRequest("Write something for the text sticker")
            return words, {"text": words, "style": style}
    if body.get("file"):
        files = await _attach(ctx, v.user, [body["file"]], "chat", chat.id)
    elif body.get("lib"):
        files = [await _from_library(ctx, v.user, str(body["lib"]), chat.id)]
    else:
        raise BadRequest("Pick a sticker" if kind == "sticker" else "Pick a GIF")
    if not files[0]["type"].startswith("image/"):
        raise BadRequest("That file doesn't match")
    meta: dict[str, Any] = {"file": files[0]["id"], "type": files[0]["type"]}
    w, h = extra.get("w"), extra.get("h")
    if isinstance(w, int) and isinstance(h, int):
        meta["w"], meta["h"] = max(1, min(w, 10_000)), max(1, min(h, 10_000))
    if kind == "gif" and isinstance(extra.get("title"), str):
        meta["title"] = extra["title"].strip()[:100]
    return text[:60], meta


async def _from_library(ctx: Ctx, user: User, name: str, chat_id: int) -> dict[str, str]:
    """A copy of one of your own (or your couple's saved) pictures for a friend chat."""
    m = await ctx.db.get(Media, name[:48])
    ok = (
        m is not None
        and user.couple_id is not None
        and m.couple_id == user.couple_id
        and not m.once
        and m.content_type in mediamod.TYPES
        and (m.user_id == user.id or (not m.private and await _in_library(ctx, m.couple_id, m.id)))
    )
    path = ctx.storage.path(m.id) if ok else None
    if path is None or not path.exists():
        raise BadRequest("Upload the file first")
    data = path.read_bytes()
    new = f"s{uuid.uuid4().hex}.{mediamod.TYPES[m.content_type]}"
    await ctx.storage.save(new, data)
    ctx.db.add(
        SocialMedia(
            id=new, user_id=user.id, content_type=m.content_type, size=len(data), kind="chat", ref_id=chat_id
        )
    )
    await ctx.db.flush()
    return {"id": new, "type": m.content_type}


async def act(ctx: Ctx, user: User, msg_id: int, body: dict[str, Any]) -> dict[str, Any]:
    """Answer a poll, an event invitation or tick a shared checklist in a friend chat."""
    v = await viewer(ctx, user)
    m = await ctx.db.get(SocialMessage, msg_id)
    if m is None or m.deleted:
        raise NotFound("No such message")
    await _membership(ctx, v, m.chat_id, active=True)
    meta = dict(m.meta or {})
    key = str(v.id)
    if body.get("vote") is not None:
        if m.kind != "poll":
            raise BadRequest("Not a poll")
        n = len(meta.get("options") or [])
        picks = sorted({int(i) for i in body["vote"] if isinstance(i, int) and 0 <= i < n})
        if not meta.get("multi") and len(picks) > 1:
            raise BadRequest("Pick one option")
        votes = {k: x for k, x in (meta.get("votes") or {}).items() if k != key}
        meta["votes"] = {**votes, key: picks} if picks else votes
    elif body.get("rsvp") is not None:
        if m.kind != "event":
            raise BadRequest("Not an event")
        if body["rsvp"] not in ("", "yes", "no", "maybe"):
            raise BadRequest("Answer yes, no or maybe")
        rsvp = {k: x for k, x in (meta.get("rsvp") or {}).items() if k != key}
        meta["rsvp"] = {**rsvp, key: body["rsvp"]} if body["rsvp"] else rsvp
    elif body.get("check") is not None or body.get("add_item") is not None:
        if m.kind != STORED_KIND["checklist"]:
            raise BadRequest("Not a checklist")
        items = [dict(i) for i in meta.get("items") or []]
        if body.get("check") is not None:
            i = body["check"]
            if not isinstance(i, int) or not 0 <= i < len(items):
                raise BadRequest("No such item")
            items[i]["done"] = None if items[i].get("done") else v.id
        else:
            t = str(body["add_item"]).strip()[:120]
            if not t:
                raise BadRequest("Write the item")
            if len(items) >= 50:
                raise BadRequest("A list can have up to 50 items")
            items.append({"t": t, "done": None})
        meta["items"] = items
    else:
        raise BadRequest("Nothing to do")
    m.meta = meta
    await ctx.db.commit()
    out = _msg_out(m)
    await _broadcast(ctx, m.chat_id, {"what": "update", "message": out})
    return out


async def _push_message(
    ctx: Ctx, v: Viewer, chat: SocialChat, others: list[SocialChatMember], m: SocialMessage
) -> None:
    from . import push

    preview = {
        "photo": "📷 Photo",
        "video": "🎬 Video",
        "voice": "🎤 Voice message",
        "file": "📎 " + str((m.meta or {}).get("name") or "File"),
        "post": "Shared a post",
        "gif": "GIF",
        "sticker": "Sticker",
        "location": "📍 Location",
        "poll": "📊 Poll: " + m.body[:100],
        "event": "📅 Event: " + m.body[:100],
        "list": "📝 List: " + m.body[:100],
    }.get(m.kind, m.body[:120])
    for o in others:
        if o.muted or o.state == "left" or await ctx.hub.is_online(o.user_id):
            continue
        rcpt = await ctx.db.get(User, o.user_id)
        if rcpt is None:
            continue
        title = v.user.display_name if chat.kind == "dm" else f"{v.user.display_name} · {chat.title}"
        body = "Message request" if o.state == "request" else preview
        await push.notify_self(
            ctx, rcpt, title, body, url=f"/#/chat/f/{chat.id}", tag=f"social-chat-{chat.id}"
        )


async def edit_message(ctx: Ctx, user: User, msg_id: int, text: str) -> dict[str, Any]:
    v = await viewer(ctx, user)
    m = await ctx.db.get(SocialMessage, msg_id)
    if m is None or m.user_id != v.id or m.deleted or m.kind != "text":
        raise NotFound("No such message")
    if utcnow() - _aware(m.created_at) > timedelta(minutes=EDIT_MINUTES):
        raise BadRequest(f"Messages can be edited for {EDIT_MINUTES} minutes")
    text = (text or "").strip()[:4000]
    if not text:
        raise BadRequest("Write a message")
    m.body, m.edited_at = text, utcnow()
    await ctx.db.commit()
    out = _msg_out(m)
    await _broadcast(ctx, m.chat_id, {"what": "update", "message": out})
    return out


async def unsend(ctx: Ctx, user: User, msg_id: int, *, by_admin: bool = False) -> dict[str, Any]:
    v = await viewer(ctx, user)
    m = await ctx.db.get(SocialMessage, msg_id)
    if m is None or (m.user_id != v.id and not (by_admin and v.admin)) or m.kind == "system":
        raise NotFound("No such message")
    file = (m.meta or {}).get("file")
    m.deleted, m.body, m.meta, m.reactions = True, "", {}, {}
    if file:
        await ctx.db.execute(delete(SocialMedia).where(SocialMedia.id == file))
    await ctx.db.commit()
    if file:
        with contextlib.suppress(Exception):  # already gone
            await ctx.storage.delete(file)
    out = _msg_out(m)
    await _broadcast(ctx, m.chat_id, {"what": "update", "message": out})
    return out


async def react(ctx: Ctx, user: User, msg_id: int, emoji: str) -> dict[str, Any]:
    """One reaction per person per message; the same one again takes it off."""
    v = await viewer(ctx, user)
    m = await ctx.db.get(SocialMessage, msg_id)
    if m is None or m.deleted:
        raise NotFound("No such message")
    await _membership(ctx, v, m.chat_id, active=True)
    emoji = (emoji or "").strip()[:8]
    r = {k: [u for u in us if u != v.id] for k, us in (m.reactions or {}).items()}
    if emoji and v.id not in (m.reactions or {}).get(emoji, []):
        r.setdefault(emoji, []).append(v.id)
    m.reactions = {k: us for k, us in r.items() if us}
    await ctx.db.commit()
    out = _msg_out(m)
    await _broadcast(ctx, m.chat_id, {"what": "update", "message": out})
    return out


async def mark_read(ctx: Ctx, user: User, chat_id: int, last: int) -> dict[str, Any]:
    v = await viewer(ctx, user)
    chat, mem = await _membership(ctx, v, chat_id)
    newest = (
        await ctx.db.scalar(select(func.max(SocialMessage.id)).where(SocialMessage.chat_id == chat.id)) or 0
    )
    last = min(int(last or 0), newest)
    if last > mem.last_read:
        mem.last_read = last
        await ctx.db.commit()
        if mem.state == "active":  # read receipts; a request you haven't accepted doesn't say you saw it
            await _broadcast(ctx, chat.id, {"what": "read", "user": v.id, "last_read": last}, skip=v.id)
    return await summary(ctx, user)


async def typing(ctx: Ctx, user: User, chat_id: int) -> None:
    v = await viewer(ctx, user)
    chat, _ = await _membership(ctx, v, chat_id, active=True)
    if await ctx.limiter.hit(f"social:typing:{v.id}:{chat.id}", limit=1, window_s=2):
        await _broadcast(
            ctx, chat.id, {"what": "typing", "user": v.id, "name": v.user.display_name}, skip=v.id
        )


async def chat_action(ctx: Ctx, user: User, chat_id: int, body: dict[str, Any]) -> dict[str, Any] | None:
    """accept / delete (a request or a chat) / mute / rename / photo / add / remove / leave / admin."""
    v = await viewer(ctx, user)
    chat, mem = await _membership(ctx, v, chat_id)
    action = body.get("action")
    if action == "accept":
        mem.state = "active"
        await ctx.db.commit()
    elif action == "delete":  # hide it for you (a one-to-one chat comes back with the next message)
        if chat.kind == "group":
            return await chat_action(ctx, user, chat_id, {"action": "leave"})
        mem.state, mem.last_read = (
            "left",
            (
                await ctx.db.scalar(
                    select(func.max(SocialMessage.id)).where(SocialMessage.chat_id == chat.id)
                )
                or 0
            ),
        )
        await ctx.db.commit()
        return None
    elif action == "mute":
        mem.muted = bool(body.get("on", True))
        await ctx.db.commit()
    elif action in ("rename", "photo", "add", "remove", "admin"):
        if chat.kind != "group":
            raise BadRequest("Only groups")
        if mem.role != "admin":
            raise Forbidden("Only group admins can do that")
        if action == "rename":
            t = " ".join(str(body.get("title") or "").split())[:60]
            if not t:
                raise BadRequest("Name the group")
            chat.title = t
            await ctx.db.commit()
            await _system(ctx, chat, v.id, f"{v.user.display_name} renamed the group “{t}”")
        elif action == "photo":
            mid = body.get("photo")
            if mid:
                m = await ctx.db.get(SocialMedia, str(mid))
                if m is None or m.user_id != v.id or not m.content_type.startswith("image/"):
                    raise BadRequest("Upload the photo first")
                m.kind, m.ref_id = "group", chat.id
            chat.photo = mid or None
            await ctx.db.commit()
        elif action == "add":
            ids = {int(i) for i in body.get("users") or []}
            if not ids <= v.friends:
                raise Forbidden("You can add friends only")
            mems = {m.user_id: m for m in await _chat_members(ctx, chat.id)}
            if len([m for m in mems.values() if m.state == "active"]) + len(ids) > MAX_GROUP:
                raise BadRequest(f"A group can have up to {MAX_GROUP} people")
            names = []
            for i in ids:
                if i in mems:
                    mems[i].state, mems[i].role = "active", "member"
                else:
                    ctx.db.add(SocialChatMember(chat_id=chat.id, user_id=i))
                u = await ctx.db.get(User, i)
                names.append(u.display_name if u else "someone")
            await ctx.db.commit()
            if names:
                await _system(ctx, chat, v.id, f"{v.user.display_name} added {', '.join(names)}")
        elif action == "remove":
            uid = int(body.get("user") or 0)
            target = await ctx.db.get(SocialChatMember, (chat.id, uid))
            if target is None or uid == v.id or target.state == "left":
                raise BadRequest("Not in the group")
            target.state = "left"
            await ctx.db.commit()
            u = await ctx.db.get(User, uid)
            await _system(
                ctx, chat, v.id, f"{v.user.display_name} removed {u.display_name if u else 'someone'}"
            )
            await ctx.hub.send([uid], {"t": "social", "chat": chat.id, "what": "removed"})
        elif action == "admin":
            uid = int(body.get("user") or 0)
            target = await ctx.db.get(SocialChatMember, (chat.id, uid))
            if target is None or target.state != "active":
                raise BadRequest("Not in the group")
            target.role = "admin" if body.get("on", True) else "member"
            await ctx.db.commit()
    elif action == "leave":
        if chat.kind != "group":
            raise BadRequest("Delete the chat instead")
        mem.state, was_admin = "left", mem.role == "admin"
        mem.role = "member"
        await ctx.db.commit()
        rest = [m for m in await _chat_members(ctx, chat.id) if m.state == "active"]
        if was_admin and rest and not any(m.role == "admin" for m in rest):  # someone has to look after it
            min(rest, key=lambda m: _aware(m.joined_at)).role = "admin"
            await ctx.db.commit()
        await _system(ctx, chat, v.id, f"{v.user.display_name} left")
        return None
    else:
        raise BadRequest("Unknown action")
    await _broadcast(ctx, chat.id, {"what": "chat"})
    return await _chat_out(ctx, v, chat, mem)


# ── reports and moderation ──────────────────────────────────────────────────
async def report(
    ctx: Ctx, user: User, target: str, target_id: int, reason: str, note: str = ""
) -> dict[str, Any]:
    v = await viewer(ctx, user)
    if reason not in REASONS:
        raise BadRequest("Pick a reason")
    await _limit(ctx, f"report:{v.id}", 30, 86400, "reports")
    owner, snap = None, {}
    if target == "user":
        u, p = await _member(ctx, v, target_id)
        owner, snap = u.id, {"username": u.username, "name": u.display_name, "bio": p.bio}
    elif target == "post":
        p = await _visible_post(ctx, v, target_id)
        owner, snap = p.user_id, {"text": p.text, "files": (p.media or {}).get("files", []), "kind": p.kind}
    elif target == "comment":
        c = await ctx.db.get(SocialComment, target_id)
        if c is None or c.deleted:
            raise NotFound("No such comment")
        await _visible_post(ctx, v, c.post_id)
        owner, snap = c.user_id, {"text": c.text, "post": c.post_id}
    elif target == "message":
        m = await ctx.db.get(SocialMessage, target_id)
        if m is None or m.deleted:
            raise NotFound("No such message")
        await _membership(ctx, v, m.chat_id)
        owner, snap = m.user_id, {"body": m.body, "kind": m.kind, "file": (m.meta or {}).get("file")}
    else:
        raise BadRequest("Unknown target")
    if owner == v.id:
        raise BadRequest("That's yours")
    ctx.db.add(SocialReport(reporter_id=v.id, target=target, target_id=target_id, target_user_id=owner, reason=reason,
                            note=(note or "").strip()[:500], snapshot=snap))  # fmt: skip
    await ctx.db.commit()
    return {"reported": True}


async def reports(ctx: Ctx, user: User, status: str = "open") -> list[dict[str, Any]]:
    from .admin import require_admin

    require_admin(user)
    rows = list(
        await ctx.db.scalars(
            select(SocialReport)
            .where(SocialReport.status == status)
            .order_by(SocialReport.id.desc())
            .limit(200)
        )
    )
    users = {
        u.id: u
        for u in await ctx.db.scalars(
            select(User).where(
                User.id.in_(
                    {r.reporter_id for r in rows} | {r.target_user_id for r in rows if r.target_user_id}
                    or {-1}
                )
            )
        )
    }
    counts = dict(
        (
            await ctx.db.execute(
                select(SocialReport.target_user_id, func.count())
                .where(SocialReport.target_user_id.in_({r.target_user_id for r in rows} or {-1}))
                .group_by(SocialReport.target_user_id)
            )
        ).all()
    )

    def who(uid):
        u = users.get(uid)
        return (
            {"id": uid, "username": u.username, "name": u.display_name, "suspended": u.disabled}
            if u
            else None
        )

    return [{
        "id": r.id, "target": r.target, "target_id": r.target_id, "reason": r.reason, "note": r.note, "status": r.status,
        "snapshot": {**r.snapshot, **({"urls": [media_url(f["id"]) for f in r.snapshot.get("files", [])]} if r.snapshot.get("files") else {}),
                     **({"url": media_url(r.snapshot["file"])} if r.snapshot.get("file") else {})},
        "reporter": who(r.reporter_id), "owner": who(r.target_user_id), "owner_reports": counts.get(r.target_user_id, 0),
        "at": epoch(r.created_at),
    } for r in rows]  # fmt: skip


async def handle_report(ctx: Ctx, user: User, report_id: int, action: str) -> dict[str, Any]:
    """dismiss / remove (take the content down) / suspend (take it down and suspend the owner)."""
    from .admin import require_admin, set_suspended

    require_admin(user)
    r = await ctx.db.get(SocialReport, report_id)
    if r is None:
        raise NotFound("No such report")
    if action not in ("dismiss", "remove", "suspend"):
        raise BadRequest("dismiss, remove or suspend")
    if action in ("remove", "suspend"):
        if (
            await profile_of(ctx, user.id) is None
        ):  # admins act through the same rules; a profile makes that possible
            ctx.db.add(SocialProfile(user_id=user.id, searchable=False))
            await ctx.db.commit()
        try:
            if r.target == "post":
                await delete_post(ctx, user, r.target_id, by_admin=True)
            elif r.target == "comment":
                await delete_comment(ctx, user, r.target_id, by_admin=True)
            elif r.target == "message":
                await unsend(ctx, user, r.target_id, by_admin=True)
        except NotFound:
            pass  # already gone
        if action == "suspend" and r.target_user_id:
            await set_suspended(ctx, user, r.target_user_id, True, f"community report {r.id}: {r.reason}")
    # Every open report about the same thing is settled together.
    same = select(SocialReport).where(
        SocialReport.target == r.target, SocialReport.target_id == r.target_id, SocialReport.status == "open"
    )
    for x in await ctx.db.scalars(same):
        x.status, x.handled_by = ("dismissed" if action == "dismiss" else "removed"), user.id
    await ctx.db.commit()
    return {"ok": True}
