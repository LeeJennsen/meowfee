"""The body plan: targets and a weekly schedule from your body, goal and routine."""

from datetime import date

from fastapi import APIRouter, Query
from sqlalchemy import select

from meowfee.api.deps import CtxDep, UserDep
from meowfee.db import Item
from meowfee.services import bodyplan

router = APIRouter(prefix="/api/bodyplan", tags=["bodyplan"])
KINDS = ("food", "exercise", "water", "sleep", "weight")


@router.get("")
async def get_plan(
    user: UserDep, ctx: CtxDep, day: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
):
    try:
        today = date.fromisoformat(day) if day else date.today()
    except ValueError:
        today = date.today()
    profile = user.profile or {}
    plan = bodyplan.build(profile, today)
    if not plan["ready"]:
        return {"plan": plan, "review": {"advice": []}}
    rows = await ctx.db.scalars(
        select(Item)
        .where(Item.user_id == user.id, Item.kind.in_(KINDS))
        .order_by(Item.created_at.desc())
        .limit(3000)
    )
    days: dict[str, dict] = {}
    for it in rows:
        d = it.data or {}
        k = d.get("day") or (it.created_at.date().isoformat() if it.created_at else None)
        if not k:
            continue
        slot = days.setdefault(k, {})
        if it.kind == "food":
            slot["kcal"] = (slot.get("kcal") or 0) + float(d.get("kcal") or 0)
        elif it.kind == "exercise":
            slot["minutes"] = (slot.get("minutes") or 0) + float(d.get("minutes") or 0)
        elif it.kind == "water":
            ml = d.get("ml")
            slot["water_ml"] = (slot.get("water_ml") or 0) + float(
                ml if ml is not None else (d.get("glasses") or 0) * 250
            )
        elif it.kind == "sleep":
            slot["sleep"] = float(d.get("hours") or 0)
        elif it.kind == "weight":
            slot.setdefault("weights", []).append(float(d.get("kg") or 0))
    return {"plan": plan, "review": bodyplan.review(plan, days, today)}
