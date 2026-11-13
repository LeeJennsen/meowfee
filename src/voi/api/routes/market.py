"""Live market data for the Money "Live" section, holdings and price alerts."""

from __future__ import annotations

from fastapi import APIRouter, Request

from voi.api.deps import UserDep
from voi.core.errors import BadRequest
from voi.services import market

router = APIRouter(prefix="/api/market", tags=["market"])


def _base(request: Request) -> str | None:
    return request.app.state.settings.market_url


@router.get("/quotes")
async def quotes(request: Request, user: UserDep, s: str = ""):
    """Latest prices: ?s=1155.KL,USDMYR=X,BTC-USD (up to 60)."""
    try:
        data = await market.quotes(_base(request), s.split(","))
    except market.MarketError as e:
        raise BadRequest(str(e)) from e
    return {"quotes": data, "on": bool(_base(request))}


@router.get("/chart")
async def chart(request: Request, user: UserDep, s: str, range: str = "1mo"):  # noqa: A002
    try:
        return await market.chart(_base(request), s, range)
    except market.MarketError as e:
        raise BadRequest(str(e)) from e


@router.get("/search")
async def search(request: Request, user: UserDep, q: str = ""):
    return {"results": await market.search(_base(request), q)}
