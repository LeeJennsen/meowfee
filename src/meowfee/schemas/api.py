"""Request bodies for the JSON API."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Username = Annotated[str, Field(min_length=3, max_length=32, pattern=r"^[A-Za-z0-9_.]+$")]
Password = Annotated[str, Field(min_length=8, max_length=256)]


class _In(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)


class RegisterIn(_In):
    """Sign up with a username and an email (verified with a code sent to it)."""

    username: Username | Literal[""] = ""
    email: Annotated[str, Field(max_length=254)] = ""
    email_code: Annotated[str, Field(max_length=12)] = ""
    password: Password
    display_name: Annotated[str, Field(max_length=40)] = ""
    invite_code: Annotated[str, Field(max_length=128)] = ""
    # "I'm 18 or older and I agree to the Terms of use and Privacy policy"
    accept_terms: bool = False


class LoginIn(_In):
    username: Annotated[str, Field(max_length=254)]  # username or email
    password: Annotated[str, Field(max_length=256)]


class SharingIn(_In):
    location: bool | None = None
    friends_location: bool | None = None
    battery: bool | None = None
    activity: bool | None = None
    last_seen: bool | None = None
    paused_until: Annotated[float, Field(ge=0)] | None = None
    history_days: Annotated[int, Field(ge=0, le=90)] | None = None


# The only profile fields that hold a list or a set; everything else is plain text or a number.
STRUCTURED = frozenset({"quick_replies", "drink_goals", "holiday_skip", "plan"})


def _plain(x: Any, depth: int) -> bool:
    """Text, numbers, true/false, or short flat lists / key-value sets of those."""
    if x is None or isinstance(x, (bool, int, float)):
        return True
    if isinstance(x, str):
        return len(x) <= 4_000
    if depth <= 0:
        return False
    if isinstance(x, list):
        return len(x) <= 60 and all(_plain(i, depth - 1) for i in x)
    if isinstance(x, dict):
        return len(x) <= 60 and all(
            isinstance(a, str) and len(a) <= 40 and _plain(b, depth - 1) for a, b in x.items()
        )
    return False


class MePatch(_In):
    display_name: Annotated[str, Field(min_length=1, max_length=40)] | None = None
    profile: dict[str, Any] | None = None
    sharing: SharingIn | None = None
    old_password: str | None = None
    password: Password | None = None
    email: Annotated[str, Field(max_length=254)] | None = None  # "" removes it
    username: Username | None = None

    @field_validator("profile")
    @classmethod
    def _small(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        if v is None:
            return v
        if len(str(v)) > 24_000 or len(v) > 120:
            raise ValueError("profile is too large")
        for k, x in v.items():
            if not isinstance(k, str) or len(k) > 40:
                raise ValueError("bad profile field")
            if k == "prefs":  # settings that follow you: key → string
                if x is not None and not (
                    isinstance(x, dict)
                    and all(
                        isinstance(a, str) and isinstance(b, str) and len(b) <= 8_000 for a, b in x.items()
                    )
                ):
                    raise ValueError("bad settings")
            elif not _plain(x, depth=2 if k in STRUCTURED else 0):
                raise ValueError(f"profile field {k} must be text, a number, or a short list of them")
        return v


class JoinIn(_In):
    code: Annotated[str, Field(min_length=4, max_length=12)]


class CouplePatch(_In):
    name: Annotated[str, Field(max_length=60)] | None = None
    anniversary: Annotated[str, Field(pattern=r"^(\d{4}-\d{2}-\d{2})?$")] | None = None


class MessageIn(_In):
    kind: Literal[
        "text",
        "nudge",
        "location",
        "sticker",
        "call",
        "voice",
        "video",
        "file",
        "photo",
        "poll",
        "gif",
        "event",
        "checklist",
    ] = "text"
    body: Annotated[str, Field(max_length=4000)] = ""
    meta: dict[str, Any] = {}
    reply_to: dict[str, Any] | None = None
    client_id: Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{8,40}$")] | None = None  # makes retries safe
    forwarded: bool = False

    @field_validator("meta")
    @classmethod
    def _small_meta(cls, v: dict[str, Any]) -> dict[str, Any]:
        if len(str(v)) > 6_000:
            raise ValueError("message details are too large")
        return v


class MessagePatch(_In):
    react: Annotated[str, Field(max_length=16)] | None = None
    body: Annotated[str, Field(max_length=4000)] | None = None
    unsend: bool = False
    star: bool | None = None
    hide: bool = False  # delete for me
    pin: Literal["", "24h", "7d", "30d"] | None = None  # "" unpins
    keep: bool | None = None  # keep in chat (disappearing messages)
    vote: Annotated[list[int], Field(max_length=12)] | None = None
    played: bool = False  # voice message listened to
    rsvp: Literal["", "yes", "no", "maybe"] | None = None  # event invitation answer
    check: Annotated[int, Field(ge=0, le=49)] | None = None  # tick/untick a checklist item
    add_item: Annotated[str, Field(min_length=1, max_length=120)] | None = None  # add to a checklist


class ChatSettingsIn(_In):
    disappear: int | None = None
    wallpaper: Annotated[str, Field(max_length=48)] | None = None
    theme: Annotated[str, Field(max_length=20)] | None = None  # bubble colours
    dim: Annotated[int, Field(ge=0, le=80)] | None = None  # wallpaper dimming, percent


class ReminderIn(_In):
    message_id: int
    at: float


class LibraryIn(_In):
    file: Annotated[str, Field(max_length=60)]
    kind: Literal["sticker", "gif"] = "sticker"


class GifSaveIn(_In):
    url: Annotated[str, Field(min_length=10, max_length=800, pattern=r"^https://")]
    kind: Literal["gifs", "stickers"] = "gifs"


class ScheduleIn(_In):
    body: Annotated[str, Field(min_length=1, max_length=4000)]
    send_at: float
    note: bool = False  # from your Notes: it arrives as a note to yourself


class FcmTokenIn(_In):
    """The Android app's Firebase Cloud Messaging token."""

    token: Annotated[str, Field(min_length=20, max_length=500, pattern=r"^[A-Za-z0-9_:\-]+$")]


class PushSubscriptionIn(_In):
    endpoint: Annotated[str, Field(min_length=10, max_length=600, pattern=r"^https://")]
    keys: dict[str, Annotated[str, Field(max_length=200)]]


class ReadIn(_In):
    upto: Annotated[int, Field(ge=0)]
