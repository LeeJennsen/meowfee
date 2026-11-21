"""Family tree extras: importing a tree from Word, videos and voice recordings on each
person, and linking a person to one of your friends.

People in the tree are "relative" items (see services/items.py), so they're seen by
whoever sees the tree: both of you, or only the author for a private one. Their files
follow the same rule.
"""

from __future__ import annotations

import re
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import and_, or_, select

from meowfee.core.errors import BadRequest, TooLarge, Unsupported
from meowfee.core.time import utcnow
from meowfee.db import Item, Media, User
from meowfee.schemas.items import ALWAYS_PRIVATE, ItemValidationError, validate_item

from . import family_docx, media
from .context import Ctx
from .people import notify_couple, require_couple
from .serialize import item_out

KIND = "relative"


# ── hooks for relative items (called from services/items.py) ────────────────
def _files(data: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    return {
        str(m.get("file")): m
        for m in (data or {}).get("media") or []
        if isinstance(m, dict) and m.get("file")
    }


async def before_save(ctx: Ctx, user: User, old: Item | None, body: dict[str, Any]) -> dict[str, Any]:
    """Check what a change to a person brings in: new files must be your own audio or video
    uploads in this space, and a friend link must be to one of your accepted friends. Fields
    only the server sets (who added a file, whose friend it is) are kept as they were."""
    cid = require_couple(user)
    before = old.data if old is not None else {}
    body = dict(body)
    if "media" in body:
        if not isinstance(body["media"], list):
            raise BadRequest("media: should be a list")
        known = _files(before)
        out = []
        for entry in body["media"]:
            if not isinstance(entry, dict):
                raise BadRequest("media: each entry should be an object")
            name = str(entry.get("file") or "")
            if name in known:
                out.append({**entry, "by": known[name].get("by")})
                continue
            m = await ctx.db.get(Media, name)
            if not m or m.couple_id != cid or m.user_id != user.id:
                raise BadRequest("That file isn't one of yours")
            want = "video/" if entry.get("kind") == "video" else "audio/"
            if not (m.content_type or "").startswith(want) and not (
                want == "audio/"
                and m.content_type in ("video/webm", "video/mp4")  # a recording saved as webm/mp4
            ):
                raise Unsupported("Add an audio or video file")
            out.append({**entry, "by": user.id, "at": entry.get("at") or utcnow().timestamp()})
        body["media"] = out
    if "friend" in body and body["friend"] != before.get("friend"):
        fid = body["friend"]
        if fid in (None, "", 0):
            body["friend"], body["friend_by"] = None, None
        else:
            try:
                fid = int(fid)
            except (TypeError, ValueError):
                raise BadRequest("friend: should be a user id") from None
            if not await _are_friends(ctx, user.id, fid):
                raise BadRequest("You can only link someone on your friends list")
            body["friend"], body["friend_by"] = fid, user.id
    else:
        body.pop("friend", None)
        if old is not None:
            body.pop("friend_by", None)
        else:
            body["friend_by"] = None
    return body


async def after_save(ctx: Ctx, item: Item, before: dict[str, Any] | None) -> None:
    """Files taken off a person are deleted; a private person's files are private too."""
    now = _files(item.data)
    for name in set(_files(before)) - set(now):
        await _drop(ctx, item, name)
    for name in now:
        m = await ctx.db.get(Media, name)
        if m and m.couple_id == item.couple_id and m.user_id == item.user_id:
            m.private = bool(item.private or item.kind in ALWAYS_PRIVATE)


async def before_remove(ctx: Ctx, item: Item) -> None:
    for name in _files(item.data):
        await _drop(ctx, item, name)


async def _drop(ctx: Ctx, item: Item, name: str) -> None:
    m = await ctx.db.get(Media, name)
    if m and m.couple_id == item.couple_id:  # only files of this space
        await media.delete_file(ctx, name)


async def _are_friends(ctx: Ctx, a: int, b: int) -> bool:
    from meowfee.db import SocialFriend

    if a == b:
        return False
    x, y = (a, b) if a < b else (b, a)
    f = await ctx.db.get(SocialFriend, (x, y))
    return f is not None and f.status == "accepted"


# ── what everyone in the tree can see ───────────────────────────────────────
async def _visible(ctx: Ctx, user: User) -> list[Item]:
    rows = await ctx.db.scalars(
        select(Item).where(
            Item.couple_id == require_couple(user),
            Item.kind == KIND,
            or_(Item.user_id == user.id, and_(Item.private.is_(False), Item.kind.not_in(ALWAYS_PRIVATE))),
        )
    )
    return list(rows)


async def linked_friends(ctx: Ctx, user: User) -> dict[str, Any]:
    """The friends people in your tree are linked to: name and picture, and whether you can
    chat with them (they're your friend too). A link whose friendship has ended is left out."""
    from . import social

    pairs = {
        (int(d["friend"]), int(d.get("friend_by") or 0))
        for i in await _visible(ctx, user)
        if isinstance(d := (i.data or {}), dict) and d.get("friend")
    }
    ok = {fid for fid, by in pairs if by and await _are_friends(ctx, by, fid)}
    if not ok:
        return {"friends": {}}
    v = await social.viewer(ctx, user)
    people = await social._members(ctx, ok)
    out = {}
    for fid, (u, p) in people.items():
        if fid in v.blocked:
            continue
        out[str(fid)] = {**social.person_out(u, p), "chat": fid in v.friends}
    return {"friends": out}


# ── importing from Word ─────────────────────────────────────────────────────
def _norm(name: str) -> str:
    return re.sub(r"\s+", " ", (name or "")).strip().casefold()


def _match_key(name: str, born: str) -> tuple[str, str]:
    return _norm(name), (born or "")[:4]


async def preview_import(ctx: Ctx, user: User, body: bytes) -> dict[str, Any]:
    """Read a .docx and say who's in it (nothing is saved). People already in your tree
    (same name and birth year) are marked with `exists`."""
    require_couple(user)
    if len(body) > family_docx.MAX_DOCX_BYTES:
        raise TooLarge(f"Word files can be up to {family_docx.MAX_DOCX_BYTES // (1024 * 1024)} MB")
    try:
        out = family_docx.parse_docx(body)
    except family_docx.DocxError as e:
        raise BadRequest(str(e)) from None
    have = {
        _match_key(i.data.get("name", ""), i.data.get("born", "")): i.id for i in await _visible(ctx, user)
    }
    for p in out["people"]:
        p["exists"] = have.get(_match_key(p["name"], p["born"]))
    return out


Key = Annotated[str, Field(min_length=1, max_length=12)]


class ImportPerson(BaseModel):
    key: Key
    name: Annotated[str, Field(min_length=1, max_length=80)]
    gender: Literal["f", "m", "x"] | None = None
    born: str = ""
    born_approx: str = ""
    died: str = ""
    place: Annotated[str, Field(max_length=80)] = ""
    phone: str = ""
    note: Annotated[str, Field(max_length=1000)] = ""
    kids_total: int | None = None
    parents: Annotated[list[Key], Field(max_length=2)] = []
    partners: Annotated[list[Key], Field(max_length=6)] = []
    skip: bool = False


class ImportIn(BaseModel):
    people: Annotated[list[ImportPerson], Field(min_length=1, max_length=family_docx.MAX_PEOPLE)]
    private: bool = False


FILL = ("gender", "born", "born_approx", "died", "place", "phone", "kids_total", "note")


async def confirm_import(ctx: Ctx, user: User, raw: dict[str, Any]) -> dict[str, Any]:
    """Add the previewed people to your tree. Someone already there (same name and birth
    year) isn't added again: their empty fields are filled in and the new links join them."""
    cid = require_couple(user)
    try:
        body = ImportIn.model_validate(raw)
    except ValidationError as e:
        first = e.errors()[0]
        raise BadRequest(f"{'.'.join(str(x) for x in first['loc'])}: {first['msg']}") from None
    people = [p for p in body.people if not p.skip]
    keys = {p.key for p in people}
    if len(keys) != len(people):
        raise BadRequest("Each person needs their own key")
    existing = await _visible(ctx, user)
    have = {_match_key(i.data.get("name", ""), i.data.get("born", "")): i for i in existing}
    target: dict[str, Item] = {}
    created, matched = [], []
    now = utcnow()
    for p in people:
        doc = {k: v for k, v in p.model_dump().items() if k in ("name", *FILL) and v not in (None, "")}
        k = _match_key(p.name, p.born)
        if k in have:
            item = have[k]
            if item not in matched:
                matched.append(item)
            target[p.key] = item
            continue
        try:
            data = validate_item(KIND, {**doc, "parents": [], "partners": []})
        except ItemValidationError as e:
            raise BadRequest(f"{p.name}: {e}") from None
        item = Item(
            couple_id=cid,
            user_id=user.id,
            kind=KIND,
            data=data,
            private=body.private,
            created_at=now,
            updated_at=now,
        )
        ctx.db.add(item)
        have[k] = item  # the same person twice in one file is one person
        target[p.key] = item
        created.append(item)
    await ctx.db.flush()  # ids for the links

    def merged(item: Item, p: ImportPerson) -> dict[str, Any]:
        d = dict(item.data or {})
        if item in matched:  # fill in what's missing, never overwrite
            for f in FILL:
                v = getattr(p, f)
                if v not in (None, "") and not d.get(f):
                    d[f] = v
        parents = list(d.get("parents") or [])
        for q in p.parents:
            if q in target and target[q].id not in parents and target[q] is not item and len(parents) < 2:
                parents.append(target[q].id)
        partners = list(d.get("partners") or [])
        for q in p.partners:
            if q in target and target[q].id not in partners and target[q] is not item and len(partners) < 6:
                partners.append(target[q].id)
        d["parents"], d["partners"] = parents, partners
        return d

    changed: dict[int, Item] = {}
    for p in people:
        item = target[p.key]
        item.data = merged(item, p)
        changed[id(item)] = item
    # partners both ways
    for item in list(changed.values()):
        for q in item.data.get("partners") or []:
            other = next((x for x in changed.values() if x.id == q), None) or next(
                (x for x in existing if x.id == q), None
            )
            if other is not None and item.id not in (other.data or {}).get("partners", []):
                ps = list((other.data or {}).get("partners") or [])
                if len(ps) < 6:
                    other.data = {**(other.data or {}), "partners": [*ps, item.id]}
                    changed[id(other)] = other
    for item in changed.values():
        try:
            item.data = validate_item(KIND, item.data)
        except ItemValidationError as e:
            raise BadRequest(f"{item.data.get('name', '')}: {e}") from None
        item.updated_at = now
    await ctx.db.commit()
    await notify_couple(ctx, cid, {"t": "items", "kind": KIND, "by": user.id, "action": "reload"})
    return {
        "created": len(created),
        "matched": len(matched),
        "people": [item_out(i) for i in changed.values()],
    }
