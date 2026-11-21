"""game matches: live games between two friends (moves pass only between the two)

Revision ID: b7c3e9a1d052
Revises: 8e2b6c4d1f37
Create Date: 2026-11-21 10:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b7c3e9a1d052"
down_revision: str | None = "8e2b6c4d1f37"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "game_matches",
        sa.Column("id", sa.String(length=24), nullable=False),
        sa.Column("game", sa.String(length=16), nullable=False),
        sa.Column("a_id", sa.Integer(), nullable=False),
        sa.Column("b_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["a_id"], ["users.id"], name=op.f("fk_game_matches_a_id_users"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["b_id"], ["users.id"], name=op.f("fk_game_matches_b_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_game_matches")),
    )
    with op.batch_alter_table("game_matches", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_game_matches_a_id"), ["a_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_game_matches_b_id"), ["b_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_game_matches_created_at"), ["created_at"], unique=False)


def downgrade() -> None:
    with op.batch_alter_table("game_matches", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_game_matches_created_at"))
        batch_op.drop_index(batch_op.f("ix_game_matches_b_id"))
        batch_op.drop_index(batch_op.f("ix_game_matches_a_id"))

    op.drop_table("game_matches")
