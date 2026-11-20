"""Watch Together rooms (see services/rooms.py)."""

from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from meowfee.api.deps import CtxDep, UserDep
from meowfee.services import mediasearch, rooms

router = APIRouter(prefix="/api/rooms", tags=["rooms"])
Vis = Literal["public", "private", "invisible", "partner"]


class RoomIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: Annotated[str, Field(min_length=1, max_length=60)]
    visibility: Vis = "public"
    emoji: Annotated[str, Field(max_length=8)] = "📺"


class RoomEdit(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: Annotated[str, Field(max_length=60)] | None = None
    visibility: Vis | None = None
    emoji: Annotated[str, Field(max_length=8)] | None = None
    new_code: bool = False


class JoinIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    code: Annotated[str, Field(max_length=12)] = ""
    room: int | None = None


@router.get("")
async def list_rooms(user: UserDep, ctx: CtxDep):
    return await rooms.listing(ctx, user)


@router.post("")
async def create_room(body: RoomIn, user: UserDep, ctx: CtxDep):
    return await rooms.create(ctx, user, body.name, body.visibility, body.emoji)


@router.post("/join")
async def join_room(body: JoinIn, user: UserDep, ctx: CtxDep):
    return await rooms.join(ctx, user, room_id=body.room, code=body.code)


@router.post("/partner")
async def partner_room(user: UserDep, ctx: CtxDep):
    return await rooms.with_partner(ctx, user)


@router.post("/friend/{friend_id}")
async def friend_room(friend_id: int, user: UserDep, ctx: CtxDep):
    return await rooms.with_friend(ctx, user, friend_id)


@router.get("/search")
async def search_media(user: UserDep, ctx: CtxDep, q: str = "", source: str = "youtube"):
    """Find something to play in a room (YouTube, Spotify, SoundCloud), asked by the server."""
    return await mediasearch.search(ctx.settings, source, q)


@router.get("/{room_id}")
async def room(room_id: int, user: UserDep, ctx: CtxDep):
    return await rooms.detail(ctx, user, room_id)


@router.patch("/{room_id}")
async def edit_room(room_id: int, body: RoomEdit, user: UserDep, ctx: CtxDep):
    return await rooms.update(ctx, user, room_id, body.model_dump())


@router.post("/{room_id}/leave")
async def leave_room(room_id: int, user: UserDep, ctx: CtxDep):
    """Leave the room. Its owner leaving hands it to someone else, or closes it if nobody's left."""
    return await rooms.leave(ctx, user, room_id)


@router.post("/{room_id}/kick/{user_id}")
async def kick(room_id: int, user_id: int, user: UserDep, ctx: CtxDep):
    await rooms.leave(ctx, user, room_id, kick=user_id)
    return {"ok": True}


@router.delete("/{room_id}")
async def delete_room(room_id: int, user: UserDep, ctx: CtxDep):
    await rooms.remove(ctx, user, room_id)
    return {"ok": True}
