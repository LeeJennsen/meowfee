"""updates: a news post about the new layout (Today, Together, Finance, Wellbeing,
Plans & Memories, Play), the Daily Log and the merged tools

Revision ID: d9b3f6a1c742
Revises: c4e8a2d6f913
Create Date: 2026-11-22 19:00:00
"""

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

import sqlalchemy as sa
from alembic import op

revision: str = "d9b3f6a1c742"
down_revision: str | None = "c4e8a2d6f913"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# (date, kind, pinned, title, body). Plain words; newest first on the Updates page.
NEWS = [
    (
        "2026-11-22",
        "feature",
        False,
        "A simpler Meowfee: six sections and a Daily Log",
        "Everything now lives in six sections, so it's easier to find:\n\n"
        "• Today: your day at a glance (it replaces Home), with the Daily Log, your pet, weather and what to wear, "
        "a fun fact and what's coming up.\n"
        "• Together: every chat in one inbox (your partner pinned on top), calls, Rooms, Map & sharing and Community.\n"
        "• Finance: spending, bills & subscriptions, pay & tax, investments and calculators.\n"
        "• Wellbeing: moods, water, sleep, food, exercise, weight, habits, Body plan, Health, Period, Calm and Insights.\n"
        "• Plans & Memories: Calendar (with Countdowns and Alarms & reminders), Lists (with the Wishlist), "
        "Notes (diary, memos and voice memos together), Memories (your story, photos and letters) and the Family tree.\n"
        "• Play: your pet, all the games, and Discover (books, music & films, Learn, Fun facts and the Equation solver).\n\n"
        "The Daily Log is one screen for your day: tap your mood, add water a glass at a time, sleep, a meal, a quick workout, "
        "weight, medicines, symptoms, period, habits and a note. Your pet notices and cheers you on.\n\n"
        "On a phone the tabs are Today, Together, Finance, Wellbeing and More. Help, Feedback, Updates, My apps and Devices "
        "are behind your picture at the top. Type a sum into Search for a quick answer.\n\n"
        "Nothing was removed: your entries, pins and settings came along, and old links still open the right place.",
    ),
]

TABLE = sa.table(
    "announcements",
    sa.column("title", sa.String),
    sa.column("body", sa.Text),
    sa.column("kind", sa.String),
    sa.column("pinned", sa.Boolean),
    sa.column("created_at", sa.DateTime(timezone=True)),
    sa.column("updated_at", sa.DateTime(timezone=True)),
)


def upgrade() -> None:
    rows = []
    for i, (day, kind, pinned, title, body) in enumerate(reversed(NEWS)):
        at = datetime.fromisoformat(day).replace(hour=10, minute=i, tzinfo=UTC)
        at = min(at, datetime.now(UTC) - timedelta(minutes=len(NEWS) - i))  # never dated in the future
        rows.append(
            {"title": title, "body": body, "kind": kind, "pinned": pinned, "created_at": at, "updated_at": at}
        )
    op.bulk_insert(TABLE, rows)


def downgrade() -> None:
    titles = [n[3] for n in NEWS]
    op.execute(sa.delete(TABLE).where(TABLE.c.title.in_(titles)))
