"""Request bodies for the JSON API."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Username = Annotated[str, Field(min_length=3, max_length=32, pattern=r"^[A-Za-z0-9_.]+$")]
Password = Annotated[str, Field(min_length=8, max_length=256)]


class _In(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)


class RegisterIn(_In):
    username: Username
    password: Password
    display_name: Annotated[str, Field(max_length=40)] = ""


class LoginIn(_In):
    username: Annotated[str, Field(max_length=32)]
    password: Annotated[str, Field(max_length=256)]


class SharingIn(_In):
    location: bool | None = None
    battery: bool | None = None
    activity: bool | None = None
    last_seen: bool | None = None
    paused_until: Annotated[float, Field(ge=0)] | None = None
    history_days: Annotated[int, Field(ge=0, le=90)] | None = None


class MePatch(_In):
    display_name: Annotated[str, Field(min_length=1, max_length=40)] | None = None
    profile: dict[str, Any] | None = None
    sharing: SharingIn | None = None
    old_password: str | None = None
    password: Password | None = None

    @field_validator("profile")
    @classmethod
    def _small(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        if v is not None and len(str(v)) > 8_000:
            raise ValueError("profile is too large")
        return v


class JoinIn(_In):
    code: Annotated[str, Field(min_length=4, max_length=12)]


class CouplePatch(_In):
    name: Annotated[str, Field(max_length=60)] | None = None
    anniversary: Annotated[str, Field(pattern=r"^(\d{4}-\d{2}-\d{2})?$")] | None = None


class MessageIn(_In):
    kind: Literal["text", "nudge", "location", "sticker", "call"] = "text"
    body: Annotated[str, Field(max_length=4000)] = ""
    meta: dict[str, Any] = {}
    reply_to: dict[str, Any] | None = None


class MessagePatch(_In):
    react: Annotated[str, Field(max_length=8)] | None = None
    body: Annotated[str, Field(max_length=4000)] | None = None
    unsend: bool = False


class ReadIn(_In):
    upto: Annotated[int, Field(ge=0)]
