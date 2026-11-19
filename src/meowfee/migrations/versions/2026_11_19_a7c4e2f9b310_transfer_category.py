"""transfer category: money sent to or received from someone, imported before the
Transfer category existed (saved under Other / Other income), moves to Transfer

Revision ID: a7c4e2f9b310
Revises: f3b8d2c4a6e1
Create Date: 2026-11-19 14:00:00
"""

import json
import re
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "a7c4e2f9b310"
down_revision: str | None = "f3b8d2c4a6e1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# A frozen copy of statements.PERSON_TRANSFER / NOT_A_PLAIN_TRANSFER as of this change.
PERSON = re.compile(
    r"\bTRANSFER(RED)?\b|\bTRF\b|\bIBG\b|\bIBFT\b|DUITNOW[ _]?(TRANSFER|TRANS|RECEIVED?|RECEI)|\bRECEIVE[DS]? FROM\b|"
    r"\bFROM WALLET\b|\bTO WALLET\b|\bPINDAHAN\b|\bMONEY SENT\b|\bSEND MONEY\b|\bINTERBANK\b",
    re.I,
)
NOT_PLAIN = re.compile(
    r"SALARY|GAJI|PAYROLL|BONUS|DIVIDEN|INTEREST|FAEDAH|HIBAH|REFUND|CASH ?BACK|REVERSAL|\bQR\b|RELOAD|TOP ?UP|ZAKAT",
    re.I,
)
JSON = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")


def upgrade() -> None:
    conn = op.get_bind()
    items = sa.table(
        "items",
        sa.column("id", sa.BigInteger),
        sa.column("kind", sa.String),
        sa.column("data", JSON),
        sa.column("updated_at", sa.DateTime(timezone=True)),
    )
    now = datetime.now(UTC)
    last = 0
    while True:
        rows = conn.execute(
            sa.select(items.c.id, items.c.data)
            .where(items.c.kind == "expense", items.c.id > last)
            .order_by(items.c.id)
            .limit(1000)
        ).all()
        if not rows:
            break
        for iid, data in rows:
            if isinstance(data, str):
                data = json.loads(data or "{}")
            data = data or {}
            title = str(data.get("title") or "")
            if (
                data.get("type", "expense") in ("expense", "income")
                and (data.get("cat") or "") in ("", "Other", "Other income")
                and PERSON.search(title)
                and not NOT_PLAIN.search(title)
            ):
                conn.execute(
                    items.update()
                    .where(items.c.id == iid)
                    .values(data={**data, "cat": "Transfer"}, updated_at=now)
                )
        last = rows[-1][0]


def downgrade() -> None:
    pass  # the category is just a label; nothing to undo
