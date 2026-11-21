"""Photo analysis (optional, with Claude): a meal's calories, a pet from a photo."""

from fastapi import APIRouter, Request

from meowfee.api.deps import CtxDep, UserDep
from meowfee.core.errors import TooLarge
from meowfee.services import pets, vision

router = APIRouter(tags=["vision"])


async def _photo(request: Request) -> bytes:
    """The request body, read only up to the size limit (held in memory, never saved)."""
    if int(request.headers.get("content-length") or 0) > vision.MAX_BYTES:
        raise TooLarge("That photo is too big (8 MB at most)")
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > vision.MAX_BYTES:
            raise TooLarge("That photo is too big (8 MB at most)")
        chunks.append(chunk)
    return b"".join(chunks)


@router.get("/api/vision")
async def status(user: UserDep, ctx: CtxDep):
    """Whether photo analysis is set up on this server."""
    return vision.status(ctx)


@router.post("/api/food/photo")
async def meal(request: Request, user: UserDep, ctx: CtxDep):
    """Estimate a meal's calories and nutrients from a photo."""
    return await vision.analyse_meal(ctx, user, await _photo(request))


@router.post("/api/pet/photo")
async def pet(request: Request, user: UserDep, ctx: CtxDep):
    """Suggest a species, breed, colours and markings for a pet from a photo."""
    return await vision.analyse_pet(ctx, user, await _photo(request), sorted(pets.SPECIES_PRICE))
