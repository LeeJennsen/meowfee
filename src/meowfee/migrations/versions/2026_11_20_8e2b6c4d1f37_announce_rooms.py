"""announce Watch Together rooms, Talking Meowfee and the family tree (they shipped,
so "Coming next" says what's planned now)

Revision ID: 8e2b6c4d1f37
Revises: 571932092a2c
Create Date: 2026-11-20
"""

from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision: str = "8e2b6c4d1f37"
down_revision: str | None = "571932092a2c"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ann = sa.table(
    "announcements",
    sa.column("title", sa.String),
    sa.column("body", sa.Text),
    sa.column("kind", sa.String),
    sa.column("pinned", sa.Boolean),
    sa.column("created_at", sa.DateTime(timezone=True)),
    sa.column("updated_at", sa.DateTime(timezone=True)),
)
NEWS = [
    (
        "feature",
        "Watch Together rooms with friends",
        "Make a room in Rooms (in the menu): public rooms your friends can walk into, private rooms that need the code, or invisible rooms only people with the code can find. Watch YouTube, Spotify and videos in sync, keep a queue, chat, react and share your screen. Turn on “Use my YouTube account” to play as your own YouTube account.",
    ),
    (
        "feature",
        "Admin dashboard and this Updates page",
        "Admins now have a dashboard with active people, retention, sign-ins, devices and what's used most. And this page keeps everyone up to date.",
    ),
    (
        "feature",
        "Talking Meowfee",
        "Pet → Talk: talk to your cat and it says it back in a squeaky voice. Poke, tickle, stroke and feed it, or type something for it to say.",
    ),
    (
        "feature",
        "Family tree",
        "Life → Family tree: add parents, partners, children and siblings with photos and dates, and see how everyone is related to you.",
    ),
]


def upgrade() -> None:
    op.execute(ann.delete().where(ann.c.kind == "plan", ann.c.title == "Coming next"))
    now = datetime.now(UTC).replace(microsecond=0)
    op.bulk_insert(
        ann,
        [
            {"title": t, "body": b, "kind": k, "pinned": False, "created_at": now, "updated_at": now}
            for k, t, b in NEWS
        ],
    )
    op.bulk_insert(
        ann,
        [
            {
                "title": "Coming next",
                "body": "More is on the way. Tell us what you'd like next in Feedback (in the menu).",
                "kind": "plan",
                "pinned": True,
                "created_at": now,
                "updated_at": now,
            }
        ],
    )


def downgrade() -> None:
    op.execute(ann.delete().where(ann.c.title.in_([t for _, t, _ in NEWS])))
