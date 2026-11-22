"""community: archived posts and story highlights

Revision ID: f3b8d2c6a917
Revises: e7c1a9b4f205
Create Date: 2026-11-23 14:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "f3b8d2c6a917"
down_revision: str | None = "e7c1a9b4f205"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

BIG = sa.BigInteger().with_variant(sa.Integer(), "sqlite")
JSON = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")


def upgrade() -> None:
    with op.batch_alter_table("social_posts") as b:
        b.add_column(sa.Column("archived", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_table(
        "social_highlights",
        sa.Column("id", BIG, primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(30), nullable=False),
        sa.Column("stories", JSON, nullable=False, server_default="[]"),
        sa.Column("cover", BIG, nullable=True),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_social_highlights_user_id", "social_highlights", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_social_highlights_user_id", "social_highlights")
    op.drop_table("social_highlights")
    with op.batch_alter_table("social_posts") as b:
        b.drop_column("archived")
