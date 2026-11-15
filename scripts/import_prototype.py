"""Copy data from the first kopimew prototype (single SQLite file, pre-migrations)
into the current schema.

    uv run python scripts/import_prototype.py data/kopimew-v0.db

Writes to KOPIMEW_DATABASE_URL (default data/kopimew.db), which must be empty. Passwords
keep working (same scrypt parameters) and existing logins stay signed in.
"""

from __future__ import annotations

import asyncio
import base64
import json
import shutil
import sqlite3
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import func, select

from kopimew.config import get_settings
from kopimew.core.security import hash_token
from kopimew.db import Couple, Database, Item, LiveState, LocationPoint, Media, Message, Session, User


def ts(x: float | None) -> datetime | None:
    return datetime.fromtimestamp(x, UTC) if x else None


def js(s: str | None) -> dict:
    try:
        return json.loads(s) if s else {}
    except ValueError:
        return {}


async def main(src: Path) -> None:
    settings = get_settings()
    old = sqlite3.connect(src)
    old.row_factory = sqlite3.Row
    db = Database(settings.database_url)
    await db.migrate()
    async with db.session() as s:
        if await s.scalar(select(func.count()).select_from(User)):
            sys.exit("Target database already has users — refusing to import into it.")
        for r in old.execute("SELECT * FROM couples"):
            s.add(Couple(id=r["id"], invite_code=r["invite_code"], name=r["name"] or "",
                         anniversary=datetime.strptime(r["anniversary"], "%Y-%m-%d").date() if r["anniversary"] else None,
                         created_at=ts(r["created_at"])))  # fmt: skip
        await s.flush()
        for r in old.execute("SELECT * FROM users"):
            pw = f"scrypt$16384$8$1${base64.b64encode(r['pw_salt']).decode()}${base64.b64encode(r['pw_hash']).decode()}"
            s.add(User(id=r["id"], username=r["username"].lower(), display_name=r["display_name"], password_hash=pw,
                       couple_id=r["couple_id"], profile=js(r["profile"]), sharing=js(r["sharing"]),
                       created_at=ts(r["created_at"])))  # fmt: skip
        await s.flush()
        expires = datetime.now(UTC) + timedelta(days=settings.session_days)
        for r in old.execute("SELECT * FROM sessions"):
            s.add(Session(token_hash=hash_token(r["token"]), user_id=r["user_id"],
                          created_at=ts(r["created_at"]), expires_at=expires))  # fmt: skip
        for r in old.execute("SELECT * FROM live"):
            s.add(LiveState(user_id=r["user_id"], data=js(r["data"]), last_seen=ts(r["last_seen"])))
        for r in old.execute("SELECT * FROM locations"):
            s.add(LocationPoint(user_id=r["user_id"], lat=r["lat"], lng=r["lng"], accuracy=r["acc"],
                                recorded_at=ts(r["at"])))  # fmt: skip
        old_uploads = src.parent / "uploads"
        for r in old.execute("SELECT * FROM items ORDER BY id"):
            data = js(r["data"])
            s.add(Item(id=r["id"], couple_id=r["couple_id"], user_id=r["user_id"], kind=r["kind"], data=data,
                       private=bool(r["private"]), created_at=ts(r["created_at"]), updated_at=ts(r["updated_at"])))  # fmt: skip
            if r["kind"] == "photo" and data.get("file"):
                f = old_uploads / str(r["couple_id"]) / data["file"]
                if f.is_file():
                    dest = Path(settings.media_dir) / data["file"][:2] / data["file"]
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(f, dest)
                    ext = data["file"].rsplit(".", 1)[-1]
                    s.add(Media(id=data["file"], couple_id=r["couple_id"], user_id=r["user_id"],
                                content_type={"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp",
                                              "gif": "image/gif"}.get(ext, "image/jpeg"),
                                size=f.stat().st_size, private=bool(r["private"])))  # fmt: skip
        for r in old.execute("SELECT * FROM messages ORDER BY id"):
            s.add(Message(id=r["id"], couple_id=r["couple_id"], user_id=r["user_id"], kind=r["kind"], body=r["body"],
                          meta=js(r["meta"]), created_at=ts(r["created_at"]), read_at=ts(r["read_at"])))  # fmt: skip
        await s.commit()
        counts = {m.__tablename__: await s.scalar(select(func.count()).select_from(m))
                  for m in (Couple, User, Session, Item, Message, LocationPoint, Media)}  # fmt: skip
    await db.dispose()
    print("imported:", counts)
    if db.engine.dialect.name == "postgresql":
        print("note: on PostgreSQL, reset sequences with setval() before new inserts")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    asyncio.run(main(Path(sys.argv[1])))
