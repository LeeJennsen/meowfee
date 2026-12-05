"""Your pet: care, the shop, its room, and your partner's and friends' pets."""

from typing import Annotated, Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from meowfee.api.deps import CtxDep, UserDep
from meowfee.services import pets

router = APIRouter(prefix="/api/pet", tags=["pet"])


class _In(BaseModel):
    model_config = ConfigDict(extra="ignore")


class ActIn(_In):
    action: Literal["feed", "play", "bathe", "pet", "sleep", "wake", "care"]
    item: str | None = Field(default=None, max_length=30)


class GameIn(_In):
    game: str = Field(max_length=20)
    score: int = Field(ge=0, le=10_000)


class DayIn(_In):
    day: str | None = Field(default=None, max_length=10)


class BuyIn(_In):
    item: str = Field(max_length=30)
    qty: int = Field(default=1, ge=1, le=20)
    cat: Literal["acc", "outfit", "species"] | None = None


class RoomIn(_In):
    wall: str = Field(max_length=30)
    floor: str = Field(max_length=30)
    items: list[dict[str, Any]] = Field(default_factory=list, max_length=pets.MAX_ITEMS)


class LooksIn(_In):
    species: str | None = Field(default=None, max_length=20)
    coat: str | None = Field(default=None, max_length=40)
    acc: str | None = Field(default=None, max_length=20)
    outfit: str | None = Field(default=None, max_length=20)
    name: str | None = Field(default=None, max_length=20)


class OnIn(_In):
    on: bool


class GiveIn(_In):
    item: str = Field(max_length=30)
    to: int | None = None  # a friend's user id; your partner's pet when left out


@router.get("")
async def get_pet(user: UserDep, ctx: CtxDep, day: str | None = None):
    return await pets.state(ctx, user, day)


@router.get("/catalog")
async def catalog():
    return pets.catalog()


@router.post("/act")
async def act(body: ActIn, user: UserDep, ctx: CtxDep):
    return await pets.act(ctx, user, body.action, body.item)


@router.post("/game")
async def game(body: GameIn, user: UserDep, ctx: CtxDep):
    return await pets.game(ctx, user, body.game, body.score)


@router.post("/claim")
async def claim(body: DayIn, user: UserDep, ctx: CtxDep):
    """Collect coins for the self-care you logged today (water, habits, mood, sleep, exercise)."""
    return await pets.claim(ctx, user, body.day)


@router.post("/thrive")
async def thrive(user: UserDep, ctx: CtxDep):
    """The daily bonus for keeping every need high (with a streak for days in a row)."""
    return await pets.thrive(ctx, user)


@router.post("/daily")
async def daily(body: DayIn, user: UserDep, ctx: CtxDep):
    return await pets.daily_gift(ctx, user, body.day)


@router.post("/buy")
async def buy(body: BuyIn, user: UserDep, ctx: CtxDep):
    return await pets.buy(ctx, user, body.item, body.qty, body.cat)


class SetIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    set: Annotated[str, Field(max_length=30)]


@router.post("/buy-set")
async def buy_set(body: SetIn, user: UserDep, ctx: CtxDep):
    return await pets.buy_set(ctx, user, body.set)


@router.put("/room")
async def room(body: RoomIn, user: UserDep, ctx: CtxDep):
    return await pets.save_room(ctx, user, body.model_dump())


@router.post("/looks")
async def looks(body: LooksIn, user: UserDep, ctx: CtxDep):
    return await pets.set_looks(ctx, user, body.model_dump(exclude_none=True))


@router.post("/notify")
async def notify(body: OnIn, user: UserDep, ctx: CtxDep):
    return await pets.set_notify(ctx, user, body.on)


@router.get("/partner")
async def partner(user: UserDep, ctx: CtxDep):
    return await pets.partner_view(ctx, user)


@router.get("/visitable")
async def visitable(user: UserDep, ctx: CtxDep):
    """Your partner's pet and accepted friends' pets: who you can visit."""
    return await pets.visitable_pets(ctx, user)


@router.get("/friend/{uid}")
async def friend(uid: int, user: UserDep, ctx: CtxDep):
    return await pets.friend_view(ctx, user, uid)


@router.post("/friend/{uid}/pat")
async def pat(uid: int, user: UserDep, ctx: CtxDep):
    return await pets.pat(ctx, user, uid)


@router.post("/give")
async def give(body: GiveIn, user: UserDep, ctx: CtxDep):
    return await pets.give(ctx, user, body.item, body.to)


@router.post("/visit")
async def visit(body: OnIn, user: UserDep, ctx: CtxDep):
    return await pets.visit(ctx, user, body.on)
