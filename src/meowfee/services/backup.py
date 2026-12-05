"""Restore your own items from a "Download my data" file (GET /api/export).

Safe by design:
- A dry run (the default) only counts what would happen.
- Nothing newer is overwritten: an item that still exists is updated only when the file's
  copy was changed later than the one here.
- Importing the same file twice changes nothing the second time: items created by an
  import remember the id they had in the file (``imported_from``).
- Only items of known kinds that pass the same validation as normal saves go in. Items that
  point at an uploaded file (photos, voice notes…) are skipped: the export holds no files.
Messages and location history in the file are not imported.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from typing import Any

from sqlalchemy import select

from meowfee.core.errors import BadRequest
from meowfee.core.time import aware, from_epoch, utcnow
from meowfee.db import Item, User
from meowfee.schemas.items import ALWAYS_PRIVATE, KINDS, RESERVED

from . import items as items_svc
from .context import Ctx
from .daylog import day_of
from .people import notify_couple, require_couple

MAX_ITEMS = 50_000
SKIP_KINDS = frozenset(items_svc.FILE_KINDS) | {"relative"}
MARK = "imported_from"


def _payload(raw: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in raw.items() if k not in RESERVED}


async def import_items(ctx: Ctx, user: User, body: Any, *, dry_run: bool = True) -> dict[str, Any]:
    if not isinstance(body, dict) or not isinstance(body.get("items"), list):
        raise BadRequest("That isn't a Meowfee data file")
    rows = body["items"]
    if len(rows) > MAX_ITEMS:
        raise BadRequest(f"Too many items in one file (at most {MAX_ITEMS:,})")
    cid = require_couple(user)
    mine = list(await ctx.db.scalars(select(Item).where(Item.user_id == user.id, Item.couple_id == cid)))
    by_id = {i.id: i for i in mine}
    by_mark = {(i.kind, (i.data or {}).get(MARK)): i for i in mine if (i.data or {}).get(MARK) is not None}

    counts: dict[str, Counter[str]] = defaultdict(Counter)
    problems: list[str] = []
    touched: set[str] = set()
    now = utcnow()
    for raw in rows:
        kind = raw.get("kind") if isinstance(raw, dict) else None
        if kind not in KINDS:
            counts[str(kind)]["skipped"] += 1
            continue
        if kind in SKIP_KINDS:
            counts[kind]["skipped"] += 1
            continue
        src_id = raw.get("id")
        here = by_id.get(src_id) if isinstance(src_id, int) else None
        if here is not None and here.kind != kind:
            here = None
        here = here or by_mark.get((kind, src_id))
        try:
            data = items_svc._check(ctx, kind, _payload(raw))
        except Exception as e:  # any validation failure is reported, not fatal
            counts[kind]["invalid"] += 1
            if len(problems) < 20:
                problems.append(f"{kind} {src_id}: {getattr(e, 'detail', None) or e}")
            continue
        updated = raw.get("updated_at")
        if here is not None:
            newer = isinstance(updated, int | float) and from_epoch(float(updated)) > aware(here.updated_at)
            same = {k: v for k, v in (here.data or {}).items() if k != MARK} == {
                k: v for k, v in data.items() if k != MARK
            }
            if same or not newer:
                counts[kind]["unchanged" if same else "kept_newer"] += 1
                continue
            counts[kind]["updated"] += 1
            if not dry_run:
                mark = (here.data or {}).get(MARK)
                here.data = {**data, **({MARK: mark} if mark is not None else {})}
                here.day = day_of(kind, here.data, here.created_at, ctx.settings.tz_offset_hours)
                here.updated_at = now
                touched.add(kind)
            continue
        counts[kind]["created"] += 1
        if not dry_run:
            created = raw.get("created_at")
            item = Item(
                couple_id=cid,
                user_id=user.id,
                kind=kind,
                data={**data, MARK: src_id} if src_id is not None else data,
                private=kind in ALWAYS_PRIVATE or bool(raw.get("private")),
                created_at=from_epoch(float(created))
                if isinstance(created, int | float) and created > 0
                else now,
                updated_at=now,
            )
            item.day = day_of(kind, item.data, item.created_at, ctx.settings.tz_offset_hours)
            ctx.db.add(item)
            if src_id is not None:
                by_mark[(kind, src_id)] = item
            touched.add(kind)

    if not dry_run and touched:
        await ctx.db.commit()
        for kind in sorted(touched):
            await notify_couple(ctx, cid, {"t": "items", "kind": kind, "by": user.id, "action": "reload"})
    total: Counter[str] = Counter()
    for c in counts.values():
        total.update(c)
    return {
        "dry_run": dry_run,
        "total": dict(total),
        "kinds": {k: dict(v) for k, v in sorted(counts.items())},
        "problems": problems,
    }
