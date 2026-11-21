"""family trees: trees of their own, shared with members by role, with a trash and history

Each space's "relative" items are copied into a tree owned by the person who added most
of them ("My family"), shared with the space (the partner edits, as before). Someone's
private relatives go to a private tree of their own. The items themselves are left as
they were, so nothing is lost.

Revision ID: e5f1a7c3d920
Revises: b7c3e9a1d052
Create Date: 2026-11-21

"""

from collections import Counter
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "e5f1a7c3d920"
down_revision: str | None = "b7c3e9a1d052"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JSONType = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
BigId = sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def upgrade() -> None:
    op.create_table(
        "family_trees",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("owner_id", sa.Integer(), nullable=False),
        sa.Column("couple_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["couple_id"], ["couples.id"], name=op.f("fk_family_trees_couple_id_couples"), ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["users.id"], name=op.f("fk_family_trees_owner_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_family_trees")),
    )
    with op.batch_alter_table("family_trees", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_family_trees_couple_id"), ["couple_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_family_trees_owner_id"), ["owner_id"], unique=False)

    op.create_table(
        "family_members",
        sa.Column("tree_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("role", sa.String(length=5), nullable=False),
        sa.Column("added_by", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tree_id"],
            ["family_trees.id"],
            name=op.f("fk_family_members_tree_id_family_trees"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_family_members_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("tree_id", "user_id", name=op.f("pk_family_members")),
    )
    with op.batch_alter_table("family_members", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_family_members_user_id"), ["user_id"], unique=False)

    op.create_table(
        "family_people",
        sa.Column("id", BigId, nullable=False),
        sa.Column("tree_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("data", JSONType, nullable=False),
        sa.Column("legacy_item_id", BigId, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_by", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(
            ["tree_id"],
            ["family_trees.id"],
            name=op.f("fk_family_people_tree_id_family_trees"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_family_people")),
    )
    with op.batch_alter_table("family_people", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_family_people_legacy_item_id"), ["legacy_item_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_family_people_tree_id"), ["tree_id"], unique=False)

    op.create_table(
        "family_changes",
        sa.Column("id", BigId, nullable=False),
        sa.Column("tree_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("person_id", BigId, nullable=True),
        sa.Column("action", sa.String(length=12), nullable=False),
        sa.Column("summary", sa.String(length=200), nullable=False),
        sa.Column("before", JSONType, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tree_id"],
            ["family_trees.id"],
            name=op.f("fk_family_changes_tree_id_family_trees"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_family_changes")),
    )
    with op.batch_alter_table("family_changes", schema=None) as batch_op:
        batch_op.create_index("ix_family_changes_tree_id_id", ["tree_id", "id"], unique=False)

    with op.batch_alter_table("media", schema=None) as batch_op:
        batch_op.add_column(sa.Column("tree_id", sa.Integer(), nullable=True))
        batch_op.create_index(batch_op.f("ix_media_tree_id"), ["tree_id"], unique=False)

    migrate_relatives(op.get_bind())


def downgrade() -> None:
    with op.batch_alter_table("media", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_media_tree_id"))
        batch_op.drop_column("tree_id")
    op.drop_table("family_changes")
    op.drop_table("family_people")
    op.drop_table("family_members")
    op.drop_table("family_trees")


# ── copying the old "relative" items into trees ─────────────────────────────
_md = sa.MetaData()
_items = sa.Table(
    "items",
    _md,
    sa.Column("id", BigId, primary_key=True),
    sa.Column("couple_id", sa.Integer),
    sa.Column("user_id", sa.Integer),
    sa.Column("kind", sa.String(20)),
    sa.Column("data", JSONType),
    sa.Column("private", sa.Boolean),
    sa.Column("created_at", sa.DateTime(timezone=True)),
    sa.Column("updated_at", sa.DateTime(timezone=True)),
)
_trees = sa.Table(
    "family_trees",
    _md,
    sa.Column("id", sa.Integer, primary_key=True),
    sa.Column("name", sa.String(80)),
    sa.Column("owner_id", sa.Integer),
    sa.Column("couple_id", sa.Integer),
    sa.Column("created_at", sa.DateTime(timezone=True)),
)
_members = sa.Table(
    "family_members",
    _md,
    sa.Column("tree_id", sa.Integer, primary_key=True),
    sa.Column("user_id", sa.Integer, primary_key=True),
    sa.Column("role", sa.String(5)),
    sa.Column("added_by", sa.Integer),
    sa.Column("created_at", sa.DateTime(timezone=True)),
)
_people = sa.Table(
    "family_people",
    _md,
    sa.Column("id", BigId, primary_key=True),
    sa.Column("tree_id", sa.Integer),
    sa.Column("user_id", sa.Integer),
    sa.Column("data", JSONType),
    sa.Column("legacy_item_id", BigId),
    sa.Column("created_at", sa.DateTime(timezone=True)),
    sa.Column("updated_at", sa.DateTime(timezone=True)),
)
_changes = sa.Table(
    "family_changes",
    _md,
    sa.Column("id", BigId, primary_key=True),
    sa.Column("tree_id", sa.Integer),
    sa.Column("user_id", sa.Integer),
    sa.Column("action", sa.String(12)),
    sa.Column("summary", sa.String(200)),
    sa.Column("created_at", sa.DateTime(timezone=True)),
)
_media = sa.Table(
    "media",
    _md,
    sa.Column("id", sa.String(48), primary_key=True),
    sa.Column("couple_id", sa.Integer),
    sa.Column("tree_id", sa.Integer),
)


def migrate_relatives(conn) -> int:
    """Copy every "relative" item not copied yet into a tree. Safe to run again: items already
    copied (by `legacy_item_id`) are skipped. Returns how many people were copied."""
    done = set(
        conn.execute(
            sa.select(_people.c.legacy_item_id).where(_people.c.legacy_item_id.is_not(None))
        ).scalars()
    )
    rows = [
        r
        for r in conn.execute(sa.select(_items).where(_items.c.kind == "relative").order_by(_items.c.id))
        if r.id not in done
    ]
    groups: dict[tuple[int, int | None], list] = {}
    for r in rows:
        groups.setdefault((r.couple_id, r.user_id if r.private else None), []).append(r)
    now = datetime.now(UTC)
    copied = 0
    for (cid, private_to), rs in groups.items():
        if private_to:
            owner, name, couple = private_to, "My family (private)", None
        else:  # whoever added most of them; both of you keep editing it
            counts = Counter(r.user_id for r in rs)
            owner = sorted(counts, key=lambda u: (-counts[u], u))[0]
            name, couple = "My family", cid
        tid = conn.execute(
            _trees.insert()
            .values(name=name, owner_id=owner, couple_id=couple, created_at=now)
            .returning(_trees.c.id)
        ).scalar_one()
        conn.execute(_members.insert().values(tree_id=tid, user_id=owner, role="admin", created_at=now))
        new_id: dict[int, int] = {}
        for r in rs:
            new_id[r.id] = conn.execute(
                _people.insert()
                .values(
                    tree_id=tid,
                    user_id=r.user_id,
                    data=dict(r.data or {}),
                    legacy_item_id=r.id,
                    created_at=r.created_at or now,
                    updated_at=r.updated_at or now,
                )
                .returning(_people.c.id)
            ).scalar_one()
        files: set[str] = set()
        for r in rs:
            d = dict(r.data or {})
            d["parents"] = [new_id[x] for x in d.get("parents") or [] if x in new_id][:2]
            d["partners"] = [new_id[x] for x in d.get("partners") or [] if x in new_id][:6]
            d["me_user"] = r.user_id if d.get("me") else None
            d.pop("me", None)
            conn.execute(_people.update().where(_people.c.id == new_id[r.id]).values(data=d))
            files |= {str(m["file"]) for m in d.get("media") or [] if isinstance(m, dict) and m.get("file")}
            if d.get("photo"):
                files.add(str(d["photo"]))
        if files:
            conn.execute(
                _media.update()
                .where(_media.c.id.in_(sorted(files)), _media.c.couple_id == cid)
                .values(tree_id=tid)
            )
        conn.execute(
            _changes.insert().values(
                tree_id=tid,
                user_id=None,
                action="migrate",
                summary=f"Moved {len(rs)} people from the old family tree",
                created_at=now,
            )
        )
        copied += len(rs)
    return copied
