"""items: a `day` column for the Daily Log (the day a check-in is about), with an index

Daily check-ins (mood, water, sleep, food, exercise, weight, medicines, symptoms, period,
diary, memos, voice memos, Calm) get the day they're about: their own "day" field, or the
local day they were made. Other items keep day empty. Nothing is removed or changed
otherwise; downgrading just drops the column again.

Revision ID: c4e8a2d6f913
Revises: b7c2e9d4f318
Create Date: 2026-11-22 18:00:00
"""

import os
import re
from collections.abc import Sequence
from datetime import UTC, timedelta

import sqlalchemy as sa
from alembic import op

revision: str = "c4e8a2d6f913"
down_revision: str | None = "b7c2e9d4f318"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

DAY_KINDS = (
    "mood",
    "sleep",
    "water",
    "food",
    "exercise",
    "weight",
    "dose",
    "symptom",
    "cycle",
    "diary",
    "memo",
    "recording",
    "calm",
)
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

_items = sa.table(
    "items",
    sa.column("id", sa.BigInteger),
    sa.column("kind", sa.String),
    sa.column("data", sa.JSON),
    sa.column("created_at", sa.DateTime(timezone=True)),
    sa.column("day", sa.String),
)


def _tz_hours() -> float:
    try:
        return float(os.environ.get("MEOWFEE_TZ_OFFSET_HOURS", "8"))
    except ValueError:
        return 8.0


def upgrade() -> None:
    with op.batch_alter_table("items") as b:
        b.add_column(sa.Column("day", sa.String(length=10), nullable=True))
    op.create_index("ix_items_couple_user_day", "items", ["couple_id", "user_id", "day"], unique=False)

    conn = op.get_bind()
    tz = timedelta(hours=_tz_hours())
    last = 0
    while True:
        rows = conn.execute(
            sa.select(_items.c.id, _items.c.data, _items.c.created_at)
            .where(_items.c.kind.in_(DAY_KINDS), _items.c.id > last)
            .order_by(_items.c.id)
            .limit(1000)
        ).all()
        if not rows:
            break
        for rid, data, created in rows:
            last = rid
            d = (data or {}).get("day") if isinstance(data, dict) else None
            if not (isinstance(d, str) and _DATE.match(d)):
                if created is None:
                    continue
                if created.tzinfo is None:
                    created = created.replace(tzinfo=UTC)
                d = (created + tz).date().isoformat()
            conn.execute(sa.update(_items).where(_items.c.id == rid).values(day=d))


def downgrade() -> None:
    op.drop_index("ix_items_couple_user_day", table_name="items")
    with op.batch_alter_table("items") as b:
        b.drop_column("day")
