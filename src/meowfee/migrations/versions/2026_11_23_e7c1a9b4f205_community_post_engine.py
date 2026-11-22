"""community: one post engine — topic flairs, emoji reactions, saved posts, polls

Revision ID: e7c1a9b4f205
Revises: d9b3f6a1c742
Create Date: 2026-11-23 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "e7c1a9b4f205"
down_revision: str | None = "d9b3f6a1c742"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

BIG = sa.BigInteger().with_variant(sa.Integer(), "sqlite")
JSON = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")


def upgrade() -> None:
    with op.batch_alter_table("social_posts") as b:
        b.add_column(sa.Column("flair", sa.String(20), nullable=True))
        b.add_column(sa.Column("reactions", JSON, nullable=False, server_default="{}"))
        b.add_column(sa.Column("poll", JSON, nullable=True))
    op.create_index("ix_social_posts_flair_id", "social_posts", ["flair", "id"])
    with op.batch_alter_table("social_likes") as b:
        b.add_column(sa.Column("emoji", sa.String(8), nullable=False, server_default="❤️"))
    # existing likes on posts count as ❤️
    build = "jsonb_build_object" if op.get_bind().dialect.name == "postgresql" else "json_object"
    op.execute(
        {
            "jsonb_build_object": "UPDATE social_posts SET reactions = jsonb_build_object('❤️', like_count) "
            "WHERE like_count > 0",
            "json_object": "UPDATE social_posts SET reactions = json_object('❤️', like_count) WHERE like_count > 0",
        }[build]
    )
    op.create_table(
        "social_saves",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("post_id", BIG, sa.ForeignKey("social_posts.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_social_saves_post_id", "social_saves", ["post_id"])
    op.create_table(
        "social_poll_votes",
        sa.Column("post_id", BIG, sa.ForeignKey("social_posts.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("option", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_social_poll_votes_user_id", "social_poll_votes", ["user_id"])


def downgrade() -> None:
    op.drop_table("social_poll_votes")
    op.drop_table("social_saves")
    with op.batch_alter_table("social_likes") as b:
        b.drop_column("emoji")
    op.drop_index("ix_social_posts_flair_id", "social_posts")
    with op.batch_alter_table("social_posts") as b:
        b.drop_column("poll")
        b.drop_column("reactions")
        b.drop_column("flair")
