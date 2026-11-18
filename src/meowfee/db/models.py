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
)
from sqlalchemy.orm import Mapped, mapped_column

from meowfee.core.time import utcnow

from .base import Base, BigId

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


class Item(Base):
    __tablename__ = "items"
    __table_args__ = (Index("ix_items_couple_kind_updated", "couple_id", "kind", "updated_at"),)

    id: Mapped[int] = mapped_column(BigId, primary_key=True)
    couple_id: Mapped[int] = mapped_column(ForeignKey("couples.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    data: Mapped[dict[str, Any]] = mapped_column(default=dict)
    private: Mapped[bool] = mapped_column(Boolean, default=False)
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
