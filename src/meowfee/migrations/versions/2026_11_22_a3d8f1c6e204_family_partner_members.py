"""family trees: the owner's partner becomes a real member (edit), so an admin can change it

Until now a partner could edit a tree shared with the space without a membership row. Each
such partner gets a row with the access they already had (edit). Nothing is removed.

Revision ID: a3d8f1c6e204
Revises: e5f1a7c3d920
Create Date: 2026-11-22

"""

from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision: str = "a3d8f1c6e204"
down_revision: str | None = "e5f1a7c3d920"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_trees = sa.table(
    "family_trees",
    sa.column("id", sa.Integer),
    sa.column("owner_id", sa.Integer),
    sa.column("couple_id", sa.Integer),
)
_users = sa.table("users", sa.column("id", sa.Integer), sa.column("couple_id", sa.Integer))
_members = sa.table(
    "family_members",
    sa.column("tree_id", sa.Integer),
    sa.column("user_id", sa.Integer),
    sa.column("role", sa.String),
    sa.column("added_by", sa.Integer),
    sa.column("created_at", sa.DateTime(timezone=True)),
)


def upgrade() -> None:
    conn = op.get_bind()
    now = datetime.now(UTC)
    have = {(r.tree_id, r.user_id) for r in conn.execute(sa.select(_members.c.tree_id, _members.c.user_id))}
    rows = conn.execute(
        sa.select(_trees.c.id, _trees.c.owner_id, _users.c.id.label("uid"))
        .select_from(_trees.join(_users, _users.c.couple_id == _trees.c.couple_id))
        .where(_trees.c.couple_id.is_not(None), _users.c.id != _trees.c.owner_id)
    ).all()
    new = [
        {"tree_id": r.id, "user_id": r.uid, "role": "edit", "added_by": r.owner_id, "created_at": now}
        for r in rows
        if (r.id, r.uid) not in have
    ]
    if new:
        op.bulk_insert(_members, new)


def downgrade() -> None:
    pass  # the rows give the same access as before; keep them
