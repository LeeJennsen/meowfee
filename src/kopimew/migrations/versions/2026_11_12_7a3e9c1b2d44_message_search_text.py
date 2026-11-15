"""message search text (accent/format-insensitive, includes list items, file names…)

Revision ID: 7a3e9c1b2d44
Revises: 5fb8d6af4370
Create Date: 2026-11-12 18:00:00
"""

import json
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "7a3e9c1b2d44"
down_revision: str | None = "5fb8d6af4370"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("messages") as b:
        b.add_column(sa.Column("search_text", sa.Text(), nullable=True))
    # Fill it in for the messages already there.
    from kopimew.core.textsearch import message_text

    conn = op.get_bind()
    messages = sa.table(
        "messages",
        sa.column("id", sa.BigInteger),
        sa.column("kind", sa.String),
        sa.column("body", sa.Text),
        sa.column("meta", sa.JSON),
        sa.column("search_text", sa.Text),
    )
    last = 0
    while True:
        rows = conn.execute(
            sa.select(messages.c.id, messages.c.kind, messages.c.body, messages.c.meta)
            .where(messages.c.id > last)
            .order_by(messages.c.id)
            .limit(1000)
        ).all()
        if not rows:
            break
        for mid, kind, body, meta in rows:
            if isinstance(meta, str):
                meta = json.loads(meta or "{}")
            conn.execute(
                messages.update()
                .where(messages.c.id == mid)
                .values(search_text=message_text(kind, body, meta))
            )
        last = rows[-1][0]


def downgrade() -> None:
    with op.batch_alter_table("messages") as b:
        b.drop_column("search_text")
