"""Medicines: mark a dose taken or skipped (from the app or a notification), snooze."""

from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field

from kopimew.api.deps import CtxDep, UserDep, has_app_header
from kopimew.core.errors import Forbidden, NotFound
from kopimew.core.time import utcnow
from kopimew.db import Item
from kopimew.services.serialize import item_out

router = APIRouter(prefix="/api/medicines", tags=["health"])


class DoseIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    slot: str = Field(default="", max_length=5)
    status: Literal["taken", "skipped"] = "taken"
    day: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")  # the phone's date


async def _mine(ctx, user, item_id: int, request: Request) -> Item:
    if not has_app_header(request):
        raise Forbidden("Missing request header")
    row = await ctx.db.get(Item, item_id)
    if not row or row.kind != "medicine" or row.user_id != user.id:
        raise NotFound("Not found")
    return row


@router.post("/{item_id}/dose")
async def dose(item_id: int, request: Request, user: UserDep, ctx: CtxDep, body: DoseIn | None = None):
    """Log a dose; taking one counts down the stock."""
    from datetime import timedelta

    b = body or DoseIn()
    row = await _mine(ctx, user, item_id, request)
    m = dict(row.data or {})
    day = b.day or (utcnow() + timedelta(hours=ctx.settings.tz_offset_hours)).date().isoformat()
    if b.status == "taken" and m.get("stock") is not None:
        m["stock"] = max(0.0, float(m["stock"]) - float(m.get("per_dose") or 1))
    m["snooze"] = None
    row.data, row.updated_at = m, utcnow()
    log = Item(
        couple_id=row.couple_id, user_id=user.id, kind="dose", private=row.private,
        data={"medicine": row.id, "name": m.get("name", ""), "day": day, "slot": b.slot,
              "at": utcnow().timestamp(), "status": b.status},
    )  # fmt: skip
    ctx.db.add(log)
    await ctx.db.commit()
    return {"medicine": item_out(row), "dose": item_out(log)}


@router.post("/{item_id}/snooze")
async def snooze(
    item_id: int, request: Request, user: UserDep, ctx: CtxDep, minutes: int = 10, slot: str = ""
):
    row = await _mine(ctx, user, item_id, request)
    row.data = {
        **(row.data or {}),
        "snooze": utcnow().timestamp() + max(1, min(minutes, 120)) * 60,
        "snooze_slot": slot[:5],
    }
    row.updated_at = utcnow()
    await ctx.db.commit()
    return {"ok": True}
