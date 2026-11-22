"""The schema.

Identity and relationships are real tables with foreign keys. The trackers
(calendar, budget, food, …) share one `items` table with a JSON document per
row: each kind is validated by its own schema in `meowfee.schemas.items`, and new
kinds need no migration.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    false,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column

from meowfee.core.time import utcnow

from .base import Base, BigId, JSONType

TS = DateTime(timezone=True)


class Couple(Base):
    __tablename__ = "couples"

    id: Mapped[int] = mapped_column(primary_key=True)
    invite_code: Mapped[str | None] = mapped_column(String(12), unique=True)
    name: Mapped[str] = mapped_column(String(60), default="")
    anniversary: Mapped[date | None] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    # Shared chat settings: disappearing timer, wallpaper.
    settings: Mapped[dict[str, Any]] = mapped_column(default=dict)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(32), unique=True)  # stored lower-case
    email: Mapped[str | None] = mapped_column(
        String(254), unique=True, index=True
    )  # lower-case; sign in with it
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    role: Mapped[str] = mapped_column(String(10), default="user", server_default="user")  # user | admin
    disabled: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=false()
    )  # suspended by an admin
    display_name: Mapped[str] = mapped_column(String(40))
    password_hash: Mapped[str] = mapped_column(String(255))
    couple_id: Mapped[int | None] = mapped_column(ForeignKey("couples.id", ondelete="SET NULL"), index=True)
    profile: Mapped[dict[str, Any]] = mapped_column(default=dict)
    sharing: Mapped[dict[str, Any]] = mapped_column(default=dict)
    # When they confirmed they're 18+ and agreed to the Terms of use and Privacy
    # policy, and which version (accounts.TERMS_VERSION). None: not yet.
    terms_accepted_at: Mapped[datetime | None] = mapped_column(TS)
    terms_version: Mapped[str | None] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class Identity(Base):
    """A linked sign-in from another app (Google, Microsoft)."""

    __tablename__ = "identities"
    __table_args__ = (UniqueConstraint("provider", "subject"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(String(20))
    subject: Mapped[str] = mapped_column(String(255))
    email: Mapped[str | None] = mapped_column(String(254))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class AuthCode(Base):
    """One-time codes: email verification (6 digits) and password-reset links."""

    __tablename__ = "auth_codes"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )  # none: sign-up
    purpose: Mapped[str] = mapped_column(String(16))  # signup | verify | reset
    code_hash: Mapped[str] = mapped_column(String(64), index=True)
    target: Mapped[str | None] = mapped_column(String(254))  # the email it was sent to
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[datetime] = mapped_column(TS)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class Session(Base):
    __tablename__ = "sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(TS, index=True)
    last_used_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    user_agent: Mapped[str | None] = mapped_column(String(200))
    ip: Mapped[str | None] = mapped_column(String(64))


class LiveState(Base):
    """Latest device state per user: battery, activity, last location, current place."""

    __tablename__ = "live_state"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    data: Mapped[dict[str, Any]] = mapped_column(default=dict)
    last_seen: Mapped[datetime | None] = mapped_column(TS)


class LocationPoint(Base):
    __tablename__ = "location_points"
    __table_args__ = (Index("ix_location_points_user_time", "user_id", "recorded_at"),)

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    lat: Mapped[float] = mapped_column(Float)
    lng: Mapped[float] = mapped_column(Float)
    accuracy: Mapped[float | None] = mapped_column(Float)
    recorded_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class LocationShare(Base):
    """Your location shared with friends for a while: a pin sent once ("once": the point is
    kept here) or live ("live": viewers see where you are now, from your live state).
    `viewer_id` None means all your friends."""

    __tablename__ = "location_shares"

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    viewer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    mode: Mapped[str] = mapped_column(String(4))  # once | live
    lat: Mapped[float | None] = mapped_column(Float)
    lng: Mapped[float | None] = mapped_column(Float)
    acc: Mapped[float | None] = mapped_column(Float)
    until: Mapped[datetime] = mapped_column(TS)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class Item(Base):
    __tablename__ = "items"
    __table_args__ = (
        Index("ix_items_couple_kind_updated", "couple_id", "kind", "updated_at"),
        Index("ix_items_couple_user_day", "couple_id", "user_id", "day"),
    )

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    couple_id: Mapped[int] = mapped_column(ForeignKey("couples.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    data: Mapped[dict[str, Any]] = mapped_column(default=dict)
    private: Mapped[bool] = mapped_column(Boolean, default=False)
    # The day (YYYY-MM-DD) a daily check-in is about (mood, water, sleep, notes…), for the
    # Daily Log; None for kinds that aren't about one day (services/daylog.py).
    day: Mapped[str | None] = mapped_column(String(10), nullable=True, default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (
        Index("ix_messages_couple_id_id", "couple_id", "id"),
        # An offline retry sends the same client id again; it must not create a second message.
        UniqueConstraint("user_id", "client_id", name="uq_messages_user_id_client_id"),
    )

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    couple_id: Mapped[int] = mapped_column(ForeignKey("couples.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(12), default="text")
    body: Mapped[str] = mapped_column(Text, default="")
    meta: Mapped[dict[str, Any]] = mapped_column(default=dict)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    delivered_at: Mapped[datetime | None] = mapped_column(TS)
    read_at: Mapped[datetime | None] = mapped_column(TS)
    expires_at: Mapped[datetime | None] = mapped_column(TS, index=True)  # disappearing messages
    client_id: Mapped[str | None] = mapped_column(String(40))
    # Lower case, no accents or formatting marks, plus list items, file names,
    # poll options… and a digits-only copy, so search finds everything.
    search_text: Mapped[str | None] = mapped_column(Text)


class Media(Base):
    """An uploaded file. `id` is also its file name in the media store."""

    __tablename__ = "media"

    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    couple_id: Mapped[int] = mapped_column(ForeignKey("couples.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    content_type: Mapped[str] = mapped_column(String(40))
    size: Mapped[int] = mapped_column(Integer)
    private: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    once: Mapped[bool] = mapped_column(Boolean, default=False)  # view once
    opened_at: Mapped[datetime | None] = mapped_column(TS)
    name: Mapped[str | None] = mapped_column(String(160))  # original file name, for documents
    # A file on someone in a family tree: then only the tree's members may open it.
    tree_id: Mapped[int | None] = mapped_column(Integer, index=True)


class ScheduledMessage(Base):
    """A message waiting to be sent at `send_at`."""

    __tablename__ = "scheduled_messages"

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    couple_id: Mapped[int] = mapped_column(ForeignKey("couples.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(12), default="text")
    body: Mapped[str] = mapped_column(Text, default="")
    meta: Mapped[dict[str, Any]] = mapped_column(default=dict)
    send_at: Mapped[datetime] = mapped_column(TS, index=True)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class PushSubscription(Base):
    """A browser that wants notifications while the app is closed (Web Push)."""

    __tablename__ = "push_subscriptions"

    endpoint: Mapped[str] = mapped_column(String(600), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class CaptureLink(Base):
    """Someone's private link (and email address) for adding transactions automatically:
    bank and e-wallet alerts from their phone, forwarded emails, Apple Pay via Shortcuts.
    The token only lets alerts in; it can't read anything."""

    __tablename__ = "capture_links"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    token: Mapped[str] = mapped_column(String(40), unique=True)
    account_id: Mapped[int | None] = mapped_column(Integer)  # the account to use when an alert doesn't say
    count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    last_used_at: Mapped[datetime | None] = mapped_column(TS)
    recent: Mapped[dict[str, Any]] = mapped_column(
        default=dict
    )  # {"events": [...]} the last few alerts and what happened
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class WatchRoom(Base):
    """A Watch Together room: friends watch and listen in sync, chat and share a screen.
    public: your friends see it and can walk in; private: friends see it but need the code;
    invisible: only people with the code can find it."""

    __tablename__ = "watch_rooms"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(8), unique=True)
    name: Mapped[str] = mapped_column(String(60))
    emoji: Mapped[str] = mapped_column(String(8), default="📺")
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    visibility: Mapped[str] = mapped_column(String(10), default="public")  # public | private | invisible
    state: Mapped[dict[str, Any]] = mapped_column(default=dict)  # what's playing, the chat, who's sharing
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    active_at: Mapped[datetime] = mapped_column(TS, default=utcnow, index=True)


class WatchRoomMember(Base):
    __tablename__ = "watch_room_members"

    room_id: Mapped[int] = mapped_column(ForeignKey("watch_rooms.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    joined_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    seen_at: Mapped[datetime | None] = mapped_column(TS)  # last heartbeat while in the room


class GameMatch(Base):
    """A live game between two friends. The server passes its moves only between these two,
    and only while they are still friends with no block between them."""

    __tablename__ = "game_matches"

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    game: Mapped[str] = mapped_column(String(16))
    a_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)  # inviter
    b_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow, index=True)


class ActivityDay(Base):
    """Someone used Meowfee on this day (for the admin dashboard: active users, retention).
    One row per person per day; no content, no times beyond the day."""

    __tablename__ = "activity_days"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[str] = mapped_column(String(10), primary_key=True, index=True)  # YYYY-MM-DD (UTC)
    platform: Mapped[str] = mapped_column(
        String(16), default="web"
    )  # android | ios | windows | mac | linux | web


class AuthEvent(Base):
    """A sign-up or sign-in, and how (for the dashboard)."""

    __tablename__ = "auth_events"

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10))  # signup | signin
    method: Mapped[str] = mapped_column(String(16), default="password")
    at: Mapped[datetime] = mapped_column(TS, default=utcnow, index=True)


class UsageDay(Base):
    """How often someone opened each part of the app on a day (e.g. "chat", "life/budget")."""

    __tablename__ = "usage_days"

    day: Mapped[str] = mapped_column(String(10), primary_key=True)
    area: Mapped[str] = mapped_column(String(40), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, default=0)


class Announcement(Base):
    """News from the team: new features, updates, fixes and plans (Updates page)."""

    __tablename__ = "announcements"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(Text, default="")
    kind: Mapped[str] = mapped_column(String(12), default="feature")  # feature | update | fix | plan | notice
    pinned: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class Pet(Base):
    """Each person's pet: its needs, bond, coins, what it owns and its room.

    Looks (animal, coat, accessory, outfit, name) stay on the profile, where the
    partner already reads them. Coins and what's owned only change on the server.
    """

    __tablename__ = "pets"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    coins: Mapped[int] = mapped_column(Integer, default=0)
    xp: Mapped[int] = mapped_column(Integer, default=0)
    # needs (0-100) as they were at `needs_at`; they drift slowly from there
    needs: Mapped[dict[str, Any]] = mapped_column(default=dict)
    needs_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    asleep_at: Mapped[datetime | None] = mapped_column(TS)
    inventory: Mapped[dict[str, Any]] = mapped_column(default=dict)  # item key -> count
    room: Mapped[dict[str, Any]] = mapped_column(default=dict)  # wall, floor, placed items
    data: Mapped[dict[str, Any]] = mapped_column(default=dict)  # daily rewards, log, visits, settings
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class Feedback(Base):
    """A feedback ticket: a bug, an idea or anything else. Only admins see everyone's."""

    __tablename__ = "feedback"
    __table_args__ = (Index("ix_feedback_status_created", "status", "created_at"),)

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    category: Mapped[str] = mapped_column(String(12))  # bug, idea, question, other
    subject: Mapped[str] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(12), default="open")  # open, in_progress, done, closed
    reply: Mapped[str | None] = mapped_column(Text)  # the admin's answer, shown to the sender
    context: Mapped[dict[str, Any]] = mapped_column(default=dict)  # screen, app version, device
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


# ── community ───────────────────────────────────────────────────────────────
# A space of its own, separate from the couple: nothing in the couple's items,
# messages or media is ever reachable from here, and these rows never mention a
# couple. Joining is opt-in (a SocialProfile); leaving deletes all of it.


class SocialProfile(Base):
    """You in the community: shown to other members. Settings for who can find and reach you."""

    __tablename__ = "social_profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    bio: Mapped[str] = mapped_column(String(300), default="")
    avatar: Mapped[str | None] = mapped_column(String(48))  # a SocialMedia id
    private: Mapped[bool] = mapped_column(Boolean, default=False)  # followers need your approval
    searchable: Mapped[bool] = mapped_column(Boolean, default=True)  # found by name in search
    dm: Mapped[str] = mapped_column(
        String(10), default="friends"
    )  # who can message you directly: everyone | friends
    # Joined the community (agreed to its rules). False: only uses friends and friend chats.
    community: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialFriend(Base):
    """A friendship (a_id < b_id): pending until the other accepts."""

    __tablename__ = "social_friends"

    a_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    b_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    status: Mapped[str] = mapped_column(String(10), default="pending")  # pending | accepted
    requested_by: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialFollow(Base):
    __tablename__ = "social_follows"

    follower_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    followee_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    status: Mapped[str] = mapped_column(
        String(10), default="accepted"
    )  # accepted | pending (private accounts)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialBlock(Base):
    __tablename__ = "social_blocks"

    blocker_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    blocked_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialMedia(Base):
    """A file in the community (avatar, post, story, chat), with what it belongs to for access checks."""

    __tablename__ = "social_media"

    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    content_type: Mapped[str] = mapped_column(String(80))
    size: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(10))  # avatar | post | story | chat
    ref_id: Mapped[int | None] = mapped_column(BigId)  # the post / chat it belongs to, once attached
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialPost(Base):
    """A post, or a story (kind "story", gone after 24 h)."""

    __tablename__ = "social_posts"
    __table_args__ = (
        Index("ix_social_posts_user_id_id", "user_id", "id"),
        Index("ix_social_posts_flair_id", "flair", "id"),
    )

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(8), default="post")  # post | story
    text: Mapped[str] = mapped_column(Text, default="")
    media: Mapped[dict[str, Any]] = mapped_column(default=dict)  # {"files": [{"id", "type"}]}
    visibility: Mapped[str] = mapped_column(String(10), default="public")  # public | followers | friends
    flair: Mapped[str | None] = mapped_column(String(20))  # a topic flair: daily_life, finance, …
    reactions: Mapped[dict[str, Any]] = mapped_column(default=dict)  # {"❤️": 3, "🔥": 1}
    poll: Mapped[dict[str, Any] | None] = mapped_column()  # {"options": [{"t": "Yes", "n": 2}], "votes": 2}
    repost_of: Mapped[int | None] = mapped_column(BigId, index=True)
    like_count: Mapped[int] = mapped_column(Integer, default=0)
    comment_count: Mapped[int] = mapped_column(Integer, default=0)
    repost_count: Mapped[int] = mapped_column(Integer, default=0)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())  # only you see it
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow, index=True)
    edited_at: Mapped[datetime | None] = mapped_column(TS)
    expires_at: Mapped[datetime | None] = mapped_column(TS)


class SocialComment(Base):
    __tablename__ = "social_comments"
    __table_args__ = (Index("ix_social_comments_post_id_id", "post_id", "id"),)

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    post_id: Mapped[int] = mapped_column(ForeignKey("social_posts.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    parent_id: Mapped[int | None] = mapped_column(BigId)  # a reply to this comment
    text: Mapped[str] = mapped_column(Text)
    like_count: Mapped[int] = mapped_column(Integer, default=0)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialLike(Base):
    """A like on a comment, or a reaction (one emoji) on a post."""

    __tablename__ = "social_likes"

    target: Mapped[str] = mapped_column(String(8), primary_key=True)  # post | comment
    target_id: Mapped[int] = mapped_column(BigId, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    emoji: Mapped[str] = mapped_column(String(8), default="❤️", server_default="❤️")
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialSave(Base):
    """A post you saved (bookmarked)."""

    __tablename__ = "social_saves"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    post_id: Mapped[int] = mapped_column(
        ForeignKey("social_posts.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialPollVote(Base):
    """Your answer to a post's poll (one per person; you can change it)."""

    __tablename__ = "social_poll_votes"

    post_id: Mapped[int] = mapped_column(ForeignKey("social_posts.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    option: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialHighlight(Base):
    """A story highlight on a profile: stories kept after their 24 hours, under a title."""

    __tablename__ = "social_highlights"

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(30))
    stories: Mapped[list[int]] = mapped_column(JSONType, default=list)  # story post ids, in order
    cover: Mapped[int | None] = mapped_column(BigId)  # the story whose picture is the cover
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialStoryView(Base):
    __tablename__ = "social_story_views"

    story_id: Mapped[int] = mapped_column(ForeignKey("social_posts.id", ondelete="CASCADE"), primary_key=True)
    viewer_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialChat(Base):
    """A conversation: one-to-one ("dm") or a group."""

    __tablename__ = "social_chats"

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    kind: Mapped[str] = mapped_column(String(6), default="dm")  # dm | group
    title: Mapped[str] = mapped_column(String(60), default="")
    photo: Mapped[str | None] = mapped_column(String(48))
    created_by: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    last_at: Mapped[datetime] = mapped_column(TS, default=utcnow, index=True)


class SocialChatMember(Base):
    __tablename__ = "social_chat_members"

    chat_id: Mapped[int] = mapped_column(ForeignKey("social_chats.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[str] = mapped_column(String(8), default="member")  # admin | member
    state: Mapped[str] = mapped_column(
        String(8), default="active"
    )  # active | request (from a stranger) | left
    last_read: Mapped[int] = mapped_column(BigId, default=0)
    muted: Mapped[bool] = mapped_column(Boolean, default=False)
    joined_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialMessage(Base):
    __tablename__ = "social_messages"
    __table_args__ = (Index("ix_social_messages_chat_id_id", "chat_id", "id"),)

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    chat_id: Mapped[int] = mapped_column(ForeignKey("social_chats.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(
        String(8), default="text"
    )  # text | photo | video | voice | post | system
    body: Mapped[str] = mapped_column(Text, default="")
    meta: Mapped[dict[str, Any]] = mapped_column(default=dict)  # file, reply_to, duration, peaks, post id…
    reactions: Mapped[dict[str, Any]] = mapped_column(default=dict)  # emoji -> [user ids]
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)  # unsent
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    edited_at: Mapped[datetime | None] = mapped_column(TS)


class SocialNotification(Base):
    __tablename__ = "social_notifications"
    __table_args__ = (Index("ix_social_notifications_user_id_id", "user_id", "id"),)

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(
        String(16)
    )  # friend_request, friend_accept, follow, follow_request, like, comment, reply, mention, repost
    target: Mapped[str] = mapped_column(String(8), default="")  # post | comment | user
    target_id: Mapped[int | None] = mapped_column(BigId)
    read: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class SocialReport(Base):
    """Someone reported a person, post, comment or message; admins review it."""

    __tablename__ = "social_reports"
    __table_args__ = (Index("ix_social_reports_status_created", "status", "created_at"),)

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    reporter_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    target: Mapped[str] = mapped_column(String(8))  # user | post | comment | message
    target_id: Mapped[int] = mapped_column(BigId)
    target_user_id: Mapped[int | None] = mapped_column(Integer)  # whose it is
    reason: Mapped[str] = mapped_column(String(20))  # spam, harassment, hate, nudity, violence, scam, other
    note: Mapped[str] = mapped_column(String(500), default="")
    snapshot: Mapped[dict[str, Any]] = mapped_column(default=dict)  # what was reported, as it was
    status: Mapped[str] = mapped_column(String(10), default="open")  # open | removed | dismissed
    handled_by: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class FamilyTree(Base):
    """A family tree. Its owner and members (with roles) see it; so does the owner's partner
    (as an editor) while `couple_id` is set."""

    __tablename__ = "family_trees"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    couple_id: Mapped[int | None] = mapped_column(
        ForeignKey("couples.id", ondelete="SET NULL"), index=True
    )  # shared with this couple (both can edit)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class FamilyMember(Base):
    """Someone a tree is shared with: admin (manages members), edit, or view."""

    __tablename__ = "family_members"

    tree_id: Mapped[int] = mapped_column(ForeignKey("family_trees.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[str] = mapped_column(String(5))  # admin | edit | view
    added_by: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class FamilyPerson(Base):
    """Someone in a family tree (a `Relative` document). Removing someone puts them in the
    trash (`deleted_at`); only an admin emptying the trash deletes them for good."""

    __tablename__ = "family_people"

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    tree_id: Mapped[int] = mapped_column(ForeignKey("family_trees.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int | None] = mapped_column(Integer)  # who added them
    data: Mapped[dict[str, Any]] = mapped_column(default=dict)
    legacy_item_id: Mapped[int | None] = mapped_column(BigId, index=True)  # the "relative" item it came from
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(TS)
    deleted_by: Mapped[int | None] = mapped_column(Integer)


class FamilyChange(Base):
    """The history of a tree: who changed what, with the person as they were before."""

    __tablename__ = "family_changes"
    __table_args__ = (Index("ix_family_changes_tree_id_id", "tree_id", "id"),)

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    tree_id: Mapped[int] = mapped_column(ForeignKey("family_trees.id", ondelete="CASCADE"))
    user_id: Mapped[int | None] = mapped_column(Integer)
    person_id: Mapped[int | None] = mapped_column(BigId)
    action: Mapped[str] = mapped_column(String(12))
    summary: Mapped[str] = mapped_column(String(200), default="")
    before: Mapped[dict[str, Any] | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
