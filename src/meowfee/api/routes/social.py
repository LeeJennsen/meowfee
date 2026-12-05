"""The community API: profiles, people, friends, follows, blocks, posts, stories,
comments, likes, chats, notifications and reports. See services/social.py."""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field

from meowfee.api.deps import CtxDep, UserDep, session_token
from meowfee.core import uploads
from meowfee.core.errors import Conflict, NotFound
from meowfee.services import accounts
from meowfee.services import social as s

router = APIRouter(tags=["community"])
P = "/api/social"


async def _community(user: UserDep, ctx: CtxDep) -> None:
    """Posts, stories, follows and suggestions: only while the community is switched on,
    and for people who joined it. Friends, friend chats, blocks and reports always work."""
    s.require_community(ctx)
    p = await s.profile_of(ctx, user.id)
    if p is None or not p.community:
        raise Conflict("Join the community first")


ON = [Depends(_community)]


class JoinIn(BaseModel):
    accept: bool = False
    bio: Annotated[str, Field(max_length=300)] = ""


class MeIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    bio: Annotated[str, Field(max_length=300)] | None = None
    private: bool | None = None
    searchable: bool | None = None
    dm: Annotated[str, Field(max_length=10)] | None = None
    avatar: Annotated[str, Field(max_length=48)] | None = None


class FileRef(BaseModel):
    id: Annotated[str, Field(max_length=48)]


class PollIn(BaseModel):
    options: Annotated[list[Annotated[str, Field(max_length=80)]], Field(min_length=2, max_length=4)]


class ReactIn(BaseModel):
    emoji: Annotated[str, Field(max_length=8)] | None = None


class VoteIn(BaseModel):
    option: Annotated[int, Field(ge=0, le=3)] | None = None


class PostIn(BaseModel):
    kind: Annotated[str, Field(max_length=8)] = "post"
    text: Annotated[str, Field(max_length=3000)] = ""
    files: Annotated[list[FileRef], Field(max_length=10)] = []
    visibility: Annotated[str, Field(max_length=10)] = "public"
    repost_of: int | None = None
    topics: Annotated[list[Annotated[str, Field(max_length=31)]], Field(max_length=5)] = []
    flair: Annotated[str, Field(max_length=20)] | None = None
    poll: PollIn | None = None


class PostEdit(BaseModel):
    model_config = ConfigDict(extra="ignore")
    text: Annotated[str, Field(max_length=3000)] | None = None
    visibility: Annotated[str, Field(max_length=10)] | None = None
    flair: Annotated[str, Field(max_length=20)] | None = None
    archived: bool | None = None


class HighlightIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    title: Annotated[str, Field(max_length=30)] | None = None
    stories: Annotated[list[int], Field(max_length=100)] | None = None
    cover: int | None = None


class CommentIn(BaseModel):
    text: Annotated[str, Field(max_length=1000)]
    parent: int | None = None


class GroupIn(BaseModel):
    title: Annotated[str, Field(max_length=60)]
    users: Annotated[list[int], Field(max_length=60)]


class MessageIn(BaseModel):
    kind: Annotated[str, Field(max_length=10)] = "text"
    body: Annotated[str, Field(max_length=4000)] = ""
    file: FileRef | None = None
    post: int | None = None
    reply_to: int | None = None
    duration: Annotated[float, Field(ge=0, le=3600)] | None = None
    name: Annotated[str, Field(max_length=200)] = ""
    size: Annotated[int, Field(ge=0)] = 0
    peaks: Annotated[list[int], Field(max_length=64)] = []
    lib: Annotated[str, Field(max_length=48)] = ""  # one of your saved stickers / GIFs
    # what the richer kinds carry: view once, effects, polls, events, checklists, places, stickers
    meta: Annotated[dict[str, Any], Field(max_length=20)] = {}


class ActIn(BaseModel):
    """Answer a poll or an event, or tick / add to a checklist."""

    vote: Annotated[list[int], Field(max_length=12)] | None = None
    rsvp: Literal["", "yes", "no", "maybe"] | None = None
    check: Annotated[int, Field(ge=0, le=49)] | None = None
    add_item: Annotated[str, Field(min_length=1, max_length=120)] | None = None


class ReportIn(BaseModel):
    target: Annotated[str, Field(max_length=8)]
    target_id: int
    reason: Annotated[str, Field(max_length=20)]
    note: Annotated[str, Field(max_length=500)] = ""


def _clean(model: BaseModel) -> dict[str, Any]:
    return model.model_dump(exclude_none=True)


# ── you ──
@router.get(f"{P}/me")
async def get_me(user: UserDep, ctx: CtxDep):
    return await s.me(ctx, user)


@router.post(f"{P}/join")
async def join(body: JoinIn, user: UserDep, ctx: CtxDep):
    return await s.join(ctx, user, bio=body.bio, accept=body.accept)


@router.patch(f"{P}/me")
async def patch_me(body: MeIn, user: UserDep, ctx: CtxDep):
    data = body.model_dump(exclude_unset=True)
    return await s.update_me(ctx, user, data)


@router.post(f"{P}/leave")
async def leave(user: UserDep, ctx: CtxDep):
    return await s.leave(ctx, user)


@router.get(f"{P}/summary")
async def summary(user: UserDep, ctx: CtxDep):
    return await s.summary(ctx, user)


# ── files ──
@router.post(f"{P}/upload")
async def upload(request: Request, user: UserDep, ctx: CtxDep, kind: str = "post", name: str = ""):
    ct = request.headers.get("content-type", "")
    body = await uploads.read_body(
        request, uploads.limit_mb(ctx.settings, ct, "file" if kind == "chat" else "photo")
    )
    return await s.upload(ctx, user, kind, ct, body, name[:200])


@router.get("/social/media/{name}")
@router.get("/api/social/media/{name}")  # the Android app passes only /api/… and /media/… on to the server
async def media(name: str, request: Request, ctx: CtxDep):
    # <img> and <audio> can't send the app header: the session cookie is enough to read.
    user = await accounts.user_for_token(ctx, session_token(request))
    if not user:
        raise NotFound("Not found")
    path, content_type, once = await s.media_file(ctx, user, name)
    docs = content_type.startswith(("image/", "video/", "audio/")) is False
    return FileResponse(path, media_type=content_type, headers={
        **({"Content-Disposition": "attachment"} if docs else {}),
        "Cache-Control": "no-store" if once else "private, max-age=86400",
        "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; media-src 'self'",
        "X-Content-Type-Options": "nosniff",
    })  # fmt: skip


# ── people ──
@router.get(f"{P}/search")
async def search(user: UserDep, ctx: CtxDep, q: str = ""):
    return await s.search_people(ctx, user, q)


@router.get(f"{P}/suggestions", dependencies=ON)
async def suggestions(user: UserDep, ctx: CtxDep):
    return await s.suggestions(ctx, user)


@router.get(f"{P}/people/{{username}}")
async def person(username: str, user: UserDep, ctx: CtxDep):
    return await s.profile(ctx, user, username)


@router.get(f"{P}/people/{{uid}}/posts", dependencies=ON)
async def person_posts(
    uid: int, user: UserDep, ctx: CtxDep, before: int | None = None, archived: bool = False
):
    return await s.user_posts(ctx, user, uid, before, archived)


@router.get(f"{P}/people/{{uid}}/highlights", dependencies=ON)
async def person_highlights(uid: int, user: UserDep, ctx: CtxDep):
    return await s.highlights(ctx, user, uid)


@router.get(f"{P}/people/{{uid}}/{{which}}", dependencies=ON)
async def person_list(uid: int, which: str, user: UserDep, ctx: CtxDep):
    if which == "friends":
        return (await s.friends(ctx, user, of=uid))["friends"]
    return await s.follows(ctx, user, uid, which)


@router.get(f"{P}/presence")
async def presence(user: UserDep, ctx: CtxDep, ids: str = ""):
    """Online / last seen for some of your friends (ids=1,2,3), for those who share it."""
    wanted = [int(x) for x in ids.split(",") if x.strip().isdigit()]
    return await s.presence_of(ctx, user, wanted)


@router.get(f"{P}/friends")
async def my_friends(user: UserDep, ctx: CtxDep):
    return await s.friends(ctx, user)


@router.post(f"{P}/friends/{{uid}}/{{action}}")
async def friend(uid: int, action: str, user: UserDep, ctx: CtxDep):
    return await s.friend_action(ctx, user, uid, action)


@router.post(f"{P}/follow/{{uid}}/{{action}}", dependencies=ON)
async def follow(uid: int, action: str, user: UserDep, ctx: CtxDep):
    return await s.follow_action(ctx, user, uid, action)


@router.get(f"{P}/blocks")
async def blocks(user: UserDep, ctx: CtxDep):
    return await s.blocked_list(ctx, user)


@router.post(f"{P}/block/{{uid}}")
async def block(uid: int, user: UserDep, ctx: CtxDep):
    return await s.block(ctx, user, uid, True)


@router.delete(f"{P}/block/{{uid}}")
async def unblock(uid: int, user: UserDep, ctx: CtxDep):
    return await s.block(ctx, user, uid, False)


# ── posts and stories ──
@router.get(f"{P}/feed", dependencies=ON)
async def feed(user: UserDep, ctx: CtxDep, before: int | None = None):
    return await s.feed(ctx, user, before)


@router.get(f"{P}/explore", dependencies=ON)
async def explore(
    user: UserDep,
    ctx: CtxDep,
    before: int | None = None,
    q: str = "",
    sort: str = "new",
    topic: str = "",
    kind: str = "",
):
    return await s.explore(ctx, user, before, q, sort, topic, kind)


@router.get(f"{P}/community", dependencies=ON)
async def community_feed(
    user: UserDep,
    ctx: CtxDep,
    tab: Literal["trending", "latest", "saved"] = "latest",
    flair: str = "",
    q: Annotated[str, Query(max_length=80)] = "",
    cursor: int | None = None,
):
    return await s.community(ctx, user, tab, flair, q, cursor)


@router.get(f"{P}/community/tags", dependencies=ON)
async def community_tags(user: UserDep, ctx: CtxDep):
    return {"tags": await s.trending_tags(ctx, user), "flairs": s.flairs()}


@router.post(f"{P}/posts/{{pid}}/react", dependencies=ON)
async def react_post(pid: int, body: ReactIn, user: UserDep, ctx: CtxDep):
    return await s.react_post(ctx, user, pid, body.emoji)


@router.post(f"{P}/posts/{{pid}}/save", dependencies=ON)
async def save_post(pid: int, user: UserDep, ctx: CtxDep):
    return await s.save(ctx, user, pid, True)


@router.delete(f"{P}/posts/{{pid}}/save", dependencies=ON)
async def unsave_post(pid: int, user: UserDep, ctx: CtxDep):
    return await s.save(ctx, user, pid, False)


@router.post(f"{P}/posts/{{pid}}/vote", dependencies=ON)
async def vote_post(pid: int, body: VoteIn, user: UserDep, ctx: CtxDep):
    return await s.vote(ctx, user, pid, body.option)


@router.get(f"{P}/reels", dependencies=ON)
async def reels(user: UserDep, ctx: CtxDep, before: int | None = None):
    return await s.reels(ctx, user, before)


@router.get(f"{P}/topics", dependencies=ON)
async def topics(user: UserDep, ctx: CtxDep):
    return await s.topics(ctx, user)


@router.post(f"{P}/posts", dependencies=ON)
async def new_post(body: PostIn, user: UserDep, ctx: CtxDep):
    data = body.model_dump()
    data["files"] = [f.id for f in body.files]
    data["poll"] = body.poll.model_dump() if body.poll else None
    return await s.create_post(ctx, user, data)


@router.get(f"{P}/posts/{{pid}}", dependencies=ON)
async def get_post(pid: int, user: UserDep, ctx: CtxDep):
    return await s.get_post(ctx, user, pid)


@router.patch(f"{P}/posts/{{pid}}", dependencies=ON)
async def edit_post(pid: int, body: PostEdit, user: UserDep, ctx: CtxDep):
    return await s.edit_post(ctx, user, pid, _clean(body))


@router.delete(f"{P}/posts/{{pid}}", dependencies=ON)
async def delete_post(pid: int, user: UserDep, ctx: CtxDep):
    return await s.delete_post(ctx, user, pid)


@router.post(f"{P}/posts/{{pid}}/like", dependencies=ON)
async def like_post(pid: int, user: UserDep, ctx: CtxDep):
    return await s.like(ctx, user, "post", pid, True)


@router.delete(f"{P}/posts/{{pid}}/like", dependencies=ON)
async def unlike_post(pid: int, user: UserDep, ctx: CtxDep):
    return await s.like(ctx, user, "post", pid, False)


@router.get(f"{P}/posts/{{pid}}/likes", dependencies=ON)
async def post_likers(pid: int, user: UserDep, ctx: CtxDep):
    return await s.likers(ctx, user, pid)


@router.post(f"{P}/posts/{{pid}}/comments", dependencies=ON)
async def comment(pid: int, body: CommentIn, user: UserDep, ctx: CtxDep):
    return await s.add_comment(ctx, user, pid, body.text, body.parent)


@router.delete(f"{P}/comments/{{cid}}", dependencies=ON)
async def delete_comment(cid: int, user: UserDep, ctx: CtxDep):
    return await s.delete_comment(ctx, user, cid)


@router.post(f"{P}/comments/{{cid}}/like", dependencies=ON)
async def like_comment(cid: int, user: UserDep, ctx: CtxDep):
    return await s.like(ctx, user, "comment", cid, True)


@router.delete(f"{P}/comments/{{cid}}/like", dependencies=ON)
async def unlike_comment(cid: int, user: UserDep, ctx: CtxDep):
    return await s.like(ctx, user, "comment", cid, False)


@router.get(f"{P}/stories/archive", dependencies=ON)
async def story_archive(user: UserDep, ctx: CtxDep):
    return await s.story_archive(ctx, user)


@router.post(f"{P}/highlights", dependencies=ON)
async def new_highlight(body: HighlightIn, user: UserDep, ctx: CtxDep):
    return await s.save_highlight(ctx, user, body.model_dump())


@router.patch(f"{P}/highlights/{{hid}}", dependencies=ON)
async def edit_highlight(hid: int, body: HighlightIn, user: UserDep, ctx: CtxDep):
    return await s.save_highlight(ctx, user, _clean(body), hid)


@router.delete(f"{P}/highlights/{{hid}}", dependencies=ON)
async def delete_highlight(hid: int, user: UserDep, ctx: CtxDep):
    return await s.delete_highlight(ctx, user, hid)


@router.get(f"{P}/stories", dependencies=ON)
async def stories(user: UserDep, ctx: CtxDep):
    return await s.stories(ctx, user)


@router.post(f"{P}/stories/{{sid}}/view", dependencies=ON)
async def view_story(sid: int, user: UserDep, ctx: CtxDep):
    return await s.view_story(ctx, user, sid)


@router.get(f"{P}/stories/{{sid}}/viewers", dependencies=ON)
async def story_viewers(sid: int, user: UserDep, ctx: CtxDep):
    return await s.story_viewers(ctx, user, sid)


# ── chats ──
@router.get(f"{P}/chats")
async def chats(user: UserDep, ctx: CtxDep):
    return await s.chats(ctx, user)


@router.post(f"{P}/chats/dm/{{uid}}")
async def open_dm(uid: int, user: UserDep, ctx: CtxDep):
    return await s.open_dm(ctx, user, uid)


@router.post(f"{P}/chats/group")
async def new_group(body: GroupIn, user: UserDep, ctx: CtxDep):
    return await s.create_group(ctx, user, body.title, body.users)


@router.get(f"{P}/chats/{{chat_id}}")
async def chat_messages(chat_id: int, user: UserDep, ctx: CtxDep, before: int | None = None):
    return await s.messages(ctx, user, chat_id, before)


@router.get(f"{P}/chats/{{chat_id}}/search")
async def search_chat(
    chat_id: int, user: UserDep, ctx: CtxDep, q: str = "", kind: str = "", sender: str = ""
):
    return await s.search_messages(ctx, user, chat_id, q, kind, sender)


@router.post(f"{P}/chats/{{chat_id}}/messages")
async def send(chat_id: int, body: MessageIn, user: UserDep, ctx: CtxDep):
    data = body.model_dump()
    data["file"] = body.file.id if body.file else None
    return await s.send(ctx, user, chat_id, data)


@router.post(f"{P}/chats/{{chat_id}}/read")
async def read(chat_id: int, user: UserDep, ctx: CtxDep, last: int = 0):
    return await s.mark_read(ctx, user, chat_id, last)


@router.post(f"{P}/chats/{{chat_id}}/typing")
async def typing(chat_id: int, user: UserDep, ctx: CtxDep):
    await s.typing(ctx, user, chat_id)
    return {"ok": True}


@router.post(f"{P}/chats/{{chat_id}}")
async def chat_action(chat_id: int, body: dict[str, Any], user: UserDep, ctx: CtxDep):
    return {"chat": await s.chat_action(ctx, user, chat_id, body)}


@router.patch(f"{P}/messages/{{mid}}")
async def edit_message(mid: int, body: dict[str, Any], user: UserDep, ctx: CtxDep):
    return await s.edit_message(ctx, user, mid, str(body.get("body") or "")[:4000])


@router.delete(f"{P}/messages/{{mid}}")
async def unsend(mid: int, user: UserDep, ctx: CtxDep):
    return await s.unsend(ctx, user, mid)


@router.post(f"{P}/messages/{{mid}}/act")
async def act(mid: int, body: ActIn, user: UserDep, ctx: CtxDep):
    return await s.act(ctx, user, mid, body.model_dump(exclude_none=True))


@router.post(f"{P}/messages/{{mid}}/react")
async def react(mid: int, body: dict[str, Any], user: UserDep, ctx: CtxDep):
    return await s.react(ctx, user, mid, str(body.get("emoji") or "")[:8])


# ── notifications ──
@router.get(f"{P}/notifications")
async def notifications(user: UserDep, ctx: CtxDep):
    return await s.notifications(ctx, user)


@router.post(f"{P}/notifications/read")
async def read_notifications(user: UserDep, ctx: CtxDep):
    return await s.read_notifications(ctx, user)


# ── reports ──
@router.post(f"{P}/reports")
async def report(body: ReportIn, user: UserDep, ctx: CtxDep):
    return await s.report(ctx, user, body.target, body.target_id, body.reason, body.note)


@router.get(f"{P}/reports")
async def reports(user: UserDep, ctx: CtxDep, status: str = "open"):
    return await s.reports(ctx, user, status)


@router.post(f"{P}/reports/{{rid}}/{{action}}")
async def handle_report(rid: int, action: str, user: UserDep, ctx: CtxDep):
    return await s.handle_report(ctx, user, rid, action)
