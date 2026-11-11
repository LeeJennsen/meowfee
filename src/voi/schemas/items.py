"""Validation for each tracker kind.

Every kind is a JSON document. Known fields are type-checked and bounded;
unknown extra fields are allowed so the app can grow without a migration.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

DateStr = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
TimeStr = Annotated[str, Field(pattern=r"^(\d{2}:\d{2})?$")]
Text200 = Annotated[str, Field(max_length=200)]
Money = Annotated[float, Field(ge=0, le=1e10)]

RESERVED = {"id", "user_id", "kind", "private", "created_at", "updated_at"}


class _Doc(BaseModel):
    model_config = ConfigDict(extra="allow")


class Event(_Doc):
    title: Text200
    date: DateStr
    time: TimeStr | None = None
    end: TimeStr | None = None
    repeat: Literal["", "daily", "weekly", "monthly", "yearly"] | None = None
    who: Literal["both", "me"] | None = None


class Expense(_Doc):
    type: Literal["expense", "income", "settle"] = "expense"
    amount: Money
    split: Literal["mine", "shared", "for_partner"] | None = None
    payer: Literal["me", "partner"] | None = None
    date: DateStr | None = None
    title: Text200 | None = None
    cat: Annotated[str, Field(max_length=40)] | None = None


class Budget(_Doc):
    cat: Annotated[str, Field(max_length=40)]
    amount: Money


class Food(_Doc):
    name: Text200
    kcal: Annotated[float, Field(ge=0, le=50_000)]
    day: DateStr | None = None
    meal: Literal["Breakfast", "Lunch", "Dinner", "Snack"] | None = None
    protein: Annotated[float, Field(ge=0, le=5_000)] | None = None
    carbs: Annotated[float, Field(ge=0, le=5_000)] | None = None
    fat: Annotated[float, Field(ge=0, le=5_000)] | None = None


class Exercise(_Doc):
    type: Text200
    minutes: Annotated[float, Field(gt=0, le=1440)]
    kcal: Annotated[float, Field(ge=0, le=50_000)] | None = None
    day: DateStr | None = None


class Sleep(_Doc):
    day: DateStr
    hours: Annotated[float, Field(ge=0, le=24)]
    quality: Annotated[int, Field(ge=1, le=5)] | None = None


class Water(_Doc):
    day: DateStr
    glasses: Annotated[int, Field(ge=0, le=100)]


class Weight(_Doc):
    kg: Annotated[float, Field(gt=0, le=700)]
    day: DateStr | None = None


class Mood(_Doc):
    day: DateStr
    emoji: Annotated[str, Field(max_length=16)]
    score: Annotated[int, Field(ge=1, le=5)] | None = None


class Place(_Doc):
    name: Annotated[str, Field(min_length=1, max_length=60)]
    lat: Annotated[float, Field(ge=-90, le=90)]
    lng: Annotated[float, Field(ge=-180, le=180)]
    radius: Annotated[float, Field(ge=10, le=10_000)] = 150


class Countdown(_Doc):
    title: Text200
    date: DateStr


class Diary(_Doc):
    text: Annotated[str, Field(min_length=1, max_length=20_000)]


class Memo(_Doc):
    text: Annotated[str, Field(max_length=20_000)] = ""


class ListDoc(_Doc):
    title: Text200
    items: Annotated[list[dict[str, Any]], Field(max_length=1000)] = []


class Letter(_Doc):
    prompt: Text200
    text: Annotated[str, Field(min_length=1, max_length=20_000)]
    unlock: DateStr | None = None


class Habit(_Doc):
    name: Text200
    done: dict[str, list[DateStr]] = {}


class Wish(_Doc):
    title: Text200
    price: Money | None = None
    link: Annotated[str, Field(max_length=2000)] | None = None

    @field_validator("link")
    @classmethod
    def _http_only(cls, v: str | None) -> str | None:
        if v and not v.startswith(("http://", "https://")):
            raise ValueError("link must start with http:// or https://")
        return v


class Answer(_Doc):
    day: DateStr | None = None
    game: Annotated[str, Field(max_length=20)] | None = None


class Score(_Doc):
    game: Annotated[str, Field(max_length=20)]


class Photo(_Doc):
    file: Annotated[str, Field(max_length=48)]
    caption: Annotated[str, Field(max_length=500)] = ""
    likes: list[int] = []


SCHEMAS: dict[str, type[_Doc]] = {
    "event": Event, "expense": Expense, "budget": Budget, "food": Food, "exercise": Exercise,
    "sleep": Sleep, "water": Water, "weight": Weight, "mood": Mood, "place": Place,
    "countdown": Countdown, "diary": Diary, "memo": Memo, "list": ListDoc, "letter": Letter,
    "habit": Habit, "wish": Wish, "answer": Answer, "score": Score, "photo": Photo,
}  # fmt: skip
KINDS = frozenset(SCHEMAS)
# Kinds only the author may delete, even though both partners can see them.
AUTHOR_ONLY_DELETE = frozenset({"diary", "photo", "answer", "mood", "letter"})


class ItemValidationError(ValueError):
    pass


def validate_item(kind: str, data: dict[str, Any]) -> dict[str, Any]:
    """Check a full document for `kind`; returns the cleaned document."""
    doc = {k: v for k, v in data.items() if k not in RESERVED}
    try:
        return SCHEMAS[kind].model_validate(doc).model_dump(exclude_unset=True)
    except ValidationError as e:
        first = e.errors()[0]
        where = ".".join(str(p) for p in first["loc"]) or kind
        raise ItemValidationError(f"{where}: {first['msg']}") from None
