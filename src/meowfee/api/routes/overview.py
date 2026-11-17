from fastapi import APIRouter
from fastapi.responses import Response

from meowfee.api.deps import CtxDep, UserDep
from meowfee.services import overview

router = APIRouter(prefix="/api", tags=["overview"])


@router.get("/search")
async def search(q: str, user: UserDep, ctx: CtxDep, limit: int = 40):
    return await overview.search(ctx, user, q, limit)


@router.get("/activity")
async def activity(user: UserDep, ctx: CtxDep, limit: int = 40):
    return await overview.activity(ctx, user, limit)


@router.get("/insights")
async def insights(user: UserDep, ctx: CtxDep, days: int = 30):
    return await overview.insights(ctx, user, days)


@router.get("/export/{kind}.csv")
async def export_csv(kind: str, user: UserDep, ctx: CtxDep):
    return Response(
        await overview.csv_export(ctx, user, kind),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="meowfee-{kind}.csv"'},
    )
