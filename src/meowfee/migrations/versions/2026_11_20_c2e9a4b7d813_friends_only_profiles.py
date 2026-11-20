"""friends-only profiles: social_profiles.community

Revision ID: c2e9a4b7d813
Revises: 8fb612b15500
Create Date: 2026-11-20

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c2e9a4b7d813"
down_revision: str | None = "8fb612b15500"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Everyone who already has a profile joined the community on purpose.
    with op.batch_alter_table("social_profiles") as b:
        b.add_column(sa.Column("community", sa.Boolean(), server_default=sa.true(), nullable=False))


def downgrade() -> None:
    with op.batch_alter_table("social_profiles") as b:
        b.drop_column("community")
