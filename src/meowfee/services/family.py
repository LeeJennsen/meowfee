"""Family trees: people (with videos, voice recordings, phone numbers and friend links),
sharing a tree with friends by role, a trash and change history, keeping your own copy,
exporting (GEDCOM, JSON) and importing (Word, JSON).

Who may do what in a tree, checked on every call:
  view   see the tree and its files, export it, keep a copy of it
  edit   also add, change and remove people (and restore them from the trash)
  admin  also share it (members and roles), rename it, empty the trash, delete it
The owner is always an admin. While the tree is shared with the owner's space
(`couple_id`), the partner is an editor, as before trees were their own thing.
Someone with no access gets 404, as if the tree weren't there.
"""

from __future__ import annotations

import asyncio
import re
import uuid
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import or_, select

from meowfee.core.errors import BadRequest, Forbidden, NotFound, TooLarge, Unsupported
from meowfee.core.time import epoch, utcnow
from meowfee.db import FamilyChange, FamilyMember, FamilyPerson, FamilyTree, Media, User
from meowfee.schemas.items import ItemValidationError, validate_item

from . import family_docx, family_export, media
from .context import Ctx

KIND = "relative"
ROLES = {"view": 1, "edit": 2, "admin": 3}


# ── access ──────────────────────────────────────────────────────────────────
async def tree_role(ctx: Ctx, user: User, tree_id: int) -> str | None:
    tree = await ctx.db.get(FamilyTree, tree_id)
    return _role(tree, await ctx.db.get(FamilyMember, (tree_id, user.id)), user) if tree else None


def _role(tree: FamilyTree, m: FamilyMember | None, user: User) -> str | None:
    if tree.owner_id == user.id:
        return "admin"
    role = m.role if m else None
    if tree.couple_id and user.couple_id == tree.couple_id and ROLES.get(role or "", 0) < ROLES["edit"]:
        role = "edit"
    return role


async def _access(ctx: Ctx, user: User, tree_id: int, need: str = "view") -> tuple[FamilyTree, str]:
    tree = await ctx.db.get(FamilyTree, tree_id)
    role = _role(tree, await ctx.db.get(FamilyMember, (tree_id, user.id)), user) if tree else None
    if not tree or not role:
        raise NotFound("Not found")
    if ROLES[role] < ROLES[need]:
        raise Forbidden(
            {"edit": "You can only view this tree", "admin": "Only the tree's admins can do that"}[need]
        )
    return tree, role


async def _log(
    ctx: Ctx, tree: FamilyTree, user: User | None, action: str, summary: str, person=None, before=None
) -> None:
    ctx.db.add(
        FamilyChange(
            tree_id=tree.id,
            user_id=user.id if user else None,
            person_id=person.id if person is not None else None,
            action=action,
            summary=summary[:200],
            before=before,
            created_at=utcnow(),
        )
    )


def person_out(p: FamilyPerson, viewer: User) -> dict[str, Any]:
    d = dict(p.data or {})
    return {
        **d,
        "id": p.id,
        "tree_id": p.tree_id,
        "user_id": p.user_id,
        "me": bool(d.get("me_user")) and d.get("me_user") == viewer.id,
        "created_at": epoch(p.created_at),
        "updated_at": epoch(p.updated_at),
        "deleted_at": epoch(p.deleted_at) if p.deleted_at else None,
    }


async def _people(ctx: Ctx, tree_id: int, deleted: bool = False) -> list[FamilyPerson]:
    cond = FamilyPerson.deleted_at.is_not(None) if deleted else FamilyPerson.deleted_at.is_(None)
    rows = await ctx.db.scalars(
        select(FamilyPerson).where(FamilyPerson.tree_id == tree_id, cond).order_by(FamilyPerson.id)
    )
    return list(rows)


async def _person(ctx: Ctx, tree: FamilyTree, pid: int, deleted: bool = False) -> FamilyPerson:
    p = await ctx.db.get(FamilyPerson, pid)
    if not p or p.tree_id != tree.id or (p.deleted_at is not None) != deleted:
        raise NotFound("Not found")
    return p


# ── trees ───────────────────────────────────────────────────────────────────
async def _tree_out(ctx: Ctx, tree: FamilyTree, role: str) -> dict[str, Any]:
    owner = await ctx.db.get(User, tree.owner_id)
    return {
        "id": tree.id,
        "name": tree.name,
        "role": role,
        "owner": {"id": tree.owner_id, "name": owner.display_name if owner else ""},
        "partner": tree.couple_id is not None,
        "created_at": epoch(tree.created_at),
    }


async def list_trees(ctx: Ctx, user: User) -> dict[str, Any]:
    mine = select(FamilyMember.tree_id).where(FamilyMember.user_id == user.id)
    conds = [FamilyTree.owner_id == user.id, FamilyTree.id.in_(mine)]
    if user.couple_id:
        conds.append(FamilyTree.couple_id == user.couple_id)
    trees = list(await ctx.db.scalars(select(FamilyTree).where(or_(*conds)).order_by(FamilyTree.id)))
    members = {
        m.tree_id: m
        for m in await ctx.db.scalars(
            select(FamilyMember).where(
                FamilyMember.user_id == user.id, FamilyMember.tree_id.in_([t.id for t in trees])
            )
        )
    }
    out = []
    for t in trees:
        role = _role(t, members.get(t.id), user)
        if role:
            out.append(await _tree_out(ctx, t, role))
    return {"trees": out}


def _name(raw: Any, default: str = "") -> str:
    name = re.sub(r"\s+", " ", str(raw or default)).strip()[:80]
    if not name:
        raise BadRequest("Give the tree a name")
    return name


async def _new_tree(ctx: Ctx, user: User, name: str) -> FamilyTree:
    tree = FamilyTree(name=name, owner_id=user.id, couple_id=user.couple_id, created_at=utcnow())
    ctx.db.add(tree)
    await ctx.db.flush()
    ctx.db.add(FamilyMember(tree_id=tree.id, user_id=user.id, role="admin", created_at=utcnow()))
    return tree


async def create_tree(ctx: Ctx, user: User, body: dict[str, Any]) -> dict[str, Any]:
    tree = await _new_tree(ctx, user, _name(body.get("name"), "My family"))
    await _log(ctx, tree, user, "create", f"Started “{tree.name}”")
    await ctx.db.commit()
    return await _tree_out(ctx, tree, "admin")


async def get_tree(ctx: Ctx, user: User, tree_id: int) -> dict[str, Any]:
    tree, role = await _access(ctx, user, tree_id)
    people = await _people(ctx, tree.id)
    return {"tree": await _tree_out(ctx, tree, role), "people": [person_out(p, user) for p in people]}


async def update_tree(ctx: Ctx, user: User, tree_id: int, body: dict[str, Any]) -> dict[str, Any]:
    tree, role = await _access(ctx, user, tree_id, "admin")
    if "name" in body:
        old, tree.name = tree.name, _name(body["name"])
        await _log(ctx, tree, user, "rename", f"Renamed “{old}” to “{tree.name}”")
    if "partner" in body:  # share with the owner's space (their partner edits) or not
        owner = await ctx.db.get(User, tree.owner_id)
        tree.couple_id = owner.couple_id if body["partner"] and owner else None
        await _log(
            ctx, tree, user, "share", "Shared with the owner's partner" if tree.couple_id else "Unshared"
        )
    await ctx.db.commit()
    return await _tree_out(ctx, tree, role)


async def delete_tree(ctx: Ctx, user: User, tree_id: int) -> None:
    tree, _ = await _access(ctx, user, tree_id, "admin")
    for name in await ctx.db.scalars(select(Media.id).where(Media.tree_id == tree.id)):
        await media.delete_file(ctx, name)
    await ctx.db.delete(tree)
    await ctx.db.commit()


# ── members ─────────────────────────────────────────────────────────────────
async def _are_friends(ctx: Ctx, a: int, b: int) -> bool:
    from meowfee.db import SocialFriend

    if a == b:
        return False
    x, y = (a, b) if a < b else (b, a)
    f = await ctx.db.get(SocialFriend, (x, y))
    return f is not None and f.status == "accepted"


async def _blocked(ctx: Ctx, a: int, b: int) -> bool:
    from meowfee.db import SocialBlock

    return bool(await ctx.db.get(SocialBlock, (a, b)) or await ctx.db.get(SocialBlock, (b, a)))


async def list_members(ctx: Ctx, user: User, tree_id: int) -> dict[str, Any]:
    tree, role = await _access(ctx, user, tree_id)
    rows = {
        m.user_id: m.role
        for m in await ctx.db.scalars(select(FamilyMember).where(FamilyMember.tree_id == tree.id))
    }
    rows[tree.owner_id] = "admin"
    partners = set()
    if tree.couple_id:
        for u in await ctx.db.scalars(select(User.id).where(User.couple_id == tree.couple_id)):
            if u not in rows or ROLES[rows[u]] < ROLES["edit"]:
                rows[u] = "edit"
            partners.add(u)
    users = {u.id: u for u in await ctx.db.scalars(select(User).where(User.id.in_(list(rows))))}
    out = [
        {
            "id": uid,
            "name": users[uid].display_name,
            "username": users[uid].username,
            "role": r,
            "owner": uid == tree.owner_id,
            "partner": uid in partners and uid != tree.owner_id,
        }
        for uid, r in rows.items()
        if uid in users
    ]
    out.sort(key=lambda m: (not m["owner"], -ROLES[m["role"]], m["name"].casefold()))
    return {"members": out, "role": role}


def _want_role(body: dict[str, Any]) -> str:
    role = body.get("role")
    if role not in ROLES:
        raise BadRequest("role: admin, edit or view")
    return str(role)


async def add_member(ctx: Ctx, user: User, tree_id: int, body: dict[str, Any]) -> dict[str, Any]:
    """Share the tree with one of your friends (accepted, and neither has blocked the other)."""
    tree, _ = await _access(ctx, user, tree_id, "admin")
    role = _want_role(body)
    try:
        uid = int(body.get("user_id"))
    except (TypeError, ValueError):
        raise BadRequest("user_id: should be a user id") from None
    if uid == tree.owner_id or uid == user.id:
        raise BadRequest("They already have this tree")
    if not await _are_friends(ctx, user.id, uid) or await _blocked(ctx, user.id, uid):
        raise BadRequest("You can only share with people on your friends list")
    target = await ctx.db.get(User, uid)
    if not target:
        raise NotFound("Not found")
    m = await ctx.db.get(FamilyMember, (tree.id, uid))
    if m:
        m.role = role
    else:
        ctx.db.add(
            FamilyMember(tree_id=tree.id, user_id=uid, role=role, added_by=user.id, created_at=utcnow())
        )
    await _log(ctx, tree, user, "share", f"Shared with {target.display_name} ({role})")
    await ctx.db.commit()
    await ctx.hub.send([uid], {"t": "family", "tree": tree.id, "action": "shared"})
    return await list_members(ctx, user, tree.id)


async def update_member(ctx: Ctx, user: User, tree_id: int, uid: int, body: dict[str, Any]) -> dict[str, Any]:
    tree, _ = await _access(ctx, user, tree_id, "admin")
    role = _want_role(body)
    m = await ctx.db.get(FamilyMember, (tree.id, uid))
    if uid == tree.owner_id or not m:
        raise BadRequest("The owner stays an admin" if uid == tree.owner_id else "They're not a member")
    m.role = role
    target = await ctx.db.get(User, uid)
    await _log(ctx, tree, user, "share", f"{target.display_name if target else 'Someone'} can now {role}")
    await ctx.db.commit()
    return await list_members(ctx, user, tree.id)


async def remove_member(ctx: Ctx, user: User, tree_id: int, uid: int) -> dict[str, Any]:
    """An admin takes someone off the tree, or anyone leaves it themselves."""
    tree, _ = await _access(ctx, user, tree_id, "view" if uid == user.id else "admin")
    if uid == tree.owner_id:
        raise BadRequest("The owner can't leave their own tree")
    m = await ctx.db.get(FamilyMember, (tree.id, uid))
    if m:
        await ctx.db.delete(m)
        target = await ctx.db.get(User, uid)
        await _log(ctx, tree, user, "share", f"{target.display_name if target else 'Someone'} was removed")
        await ctx.db.commit()
    if uid == user.id:
        return {"members": [], "role": None}
    return await list_members(ctx, user, tree.id)


# ── people ──────────────────────────────────────────────────────────────────
def _files(data: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    return {
        str(m.get("file")): m
        for m in (data or {}).get("media") or []
        if isinstance(m, dict) and m.get("file")
    }


def _refs(data: dict[str, Any] | None) -> set[str]:
    out = set(_files(data))
    if (data or {}).get("photo"):
        out.add(str(data["photo"]))
    return out


async def _claim(ctx: Ctx, user: User, tree: FamilyTree, name: str, want: str) -> None:
    """A file put on someone must already be this tree's, or one you uploaded (it becomes the tree's)."""
    m = await ctx.db.get(Media, name)
    if not m or not (m.tree_id == tree.id or (m.tree_id is None and m.user_id == user.id)):
        raise BadRequest("That file isn't one of yours")
    ctype = m.content_type or ""
    if want == "image/":
        ok = ctype.startswith("image/")
    else:
        ok = ctype.startswith(want) or (want == "audio/" and ctype in ("video/webm", "video/mp4"))
    if not ok:
        raise Unsupported("Add a photo" if want == "image/" else "Add an audio or video file")
    m.tree_id = tree.id


async def _before_save(
    ctx: Ctx, user: User, tree: FamilyTree, old: FamilyPerson | None, body: dict[str, Any]
) -> dict[str, Any]:
    """Check what a change brings in: new files must be your own uploads (or already the tree's),
    a friend link must be to one of your accepted friends, links must be to people in this tree.
    Fields only the server sets (who added a file, whose friend it is, who "me" is) stay as they were."""
    before = old.data if old is not None else {}
    body = {k: v for k, v in body.items() if k not in ("me_user", "friend_by", "id", "tree_id", "user_id")}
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
            await _claim(ctx, user, tree, name, "video/" if entry.get("kind") == "video" else "audio/")
            out.append({**entry, "by": user.id, "at": entry.get("at") or utcnow().timestamp()})
        body["media"] = out
    if body.get("photo") and body["photo"] != before.get("photo"):
        await _claim(ctx, user, tree, str(body["photo"]), "image/")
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
    if "parents" in body or "partners" in body:
        ids = set(await ctx.db.scalars(select(FamilyPerson.id).where(FamilyPerson.tree_id == tree.id)))
        for k in ("parents", "partners"):
            if k in body:
                if not isinstance(body[k], list):
                    raise BadRequest(f"{k}: should be a list")
                body[k] = [
                    x for x in body[k] if isinstance(x, int) and x in ids and (old is None or x != old.id)
                ]
    if "me" in body:  # "This is me" is kept per person, for whoever said it
        me = bool(body.pop("me"))
        if me:
            body["me_user"] = user.id
            for q in await _people(ctx, tree.id):
                if (q.data or {}).get("me_user") == user.id and q is not old:
                    q.data = {**q.data, "me_user": None}
        elif before.get("me_user") == user.id:
            body["me_user"] = None
    return body


def _valid(doc: dict[str, Any]) -> dict[str, Any]:
    try:
        return validate_item(KIND, doc)
    except ItemValidationError as e:
        raise BadRequest(str(e)) from None


def _check_size(ctx: Ctx, doc: dict[str, Any]) -> None:
    import json

    if len(json.dumps(doc)) > ctx.settings.max_item_bytes:
        raise TooLarge("Too much data in one person")


async def add_person(ctx: Ctx, user: User, tree_id: int, body: dict[str, Any]) -> dict[str, Any]:
    tree, _ = await _access(ctx, user, tree_id, "edit")
    data = _valid(await _before_save(ctx, user, tree, None, body))
    _check_size(ctx, data)
    now = utcnow()
    p = FamilyPerson(tree_id=tree.id, user_id=user.id, data=data, created_at=now, updated_at=now)
    ctx.db.add(p)
    await ctx.db.flush()
    await _log(ctx, tree, user, "add", f"Added {data.get('name', '')}", p)
    await ctx.db.commit()
    return person_out(p, user)


async def update_person(ctx: Ctx, user: User, tree_id: int, pid: int, body: dict[str, Any]) -> dict[str, Any]:
    tree, _ = await _access(ctx, user, tree_id, "edit")
    p = await _person(ctx, tree, pid)
    before = dict(p.data or {})
    data = _valid({**before, **await _before_save(ctx, user, tree, p, body)})
    _check_size(ctx, data)
    if data != before:
        p.data, p.updated_at = data, utcnow()
        await _log(ctx, tree, user, "edit", f"Changed {data.get('name', '')}", p, before)
    await ctx.db.commit()
    return person_out(p, user)


async def remove_person(ctx: Ctx, user: User, tree_id: int, pid: int) -> None:
    """Into the trash: their links and files stay, so restoring brings everything back."""
    tree, _ = await _access(ctx, user, tree_id, "edit")
    p = await _person(ctx, tree, pid)
    p.deleted_at, p.deleted_by = utcnow(), user.id
    await _log(ctx, tree, user, "remove", f"Removed {(p.data or {}).get('name', '')}", p, dict(p.data or {}))
    await ctx.db.commit()


async def trash(ctx: Ctx, user: User, tree_id: int) -> dict[str, Any]:
    tree, _ = await _access(ctx, user, tree_id, "edit")
    people = await _people(ctx, tree.id, deleted=True)
    return {"people": [{**person_out(p, user), "deleted_by": p.deleted_by} for p in people]}


async def restore_person(ctx: Ctx, user: User, tree_id: int, pid: int) -> dict[str, Any]:
    tree, _ = await _access(ctx, user, tree_id, "edit")
    p = await _person(ctx, tree, pid, deleted=True)
    p.deleted_at, p.deleted_by, p.updated_at = None, None, utcnow()
    await _log(ctx, tree, user, "restore", f"Restored {(p.data or {}).get('name', '')}", p)
    await ctx.db.commit()
    return person_out(p, user)


async def empty_trash(ctx: Ctx, user: User, tree_id: int) -> dict[str, Any]:
    """Delete the people in the trash for good, and the tree's files no one uses any more."""
    tree, _ = await _access(ctx, user, tree_id, "admin")
    gone = await _people(ctx, tree.id, deleted=True)
    ids = {p.id for p in gone}
    live = await _people(ctx, tree.id)
    for q in live:  # links to them go
        d = q.data or {}
        if ids & set(d.get("parents") or []) or ids & set(d.get("partners") or []):
            q.data = {
                **d,
                "parents": [x for x in d.get("parents") or [] if x not in ids],
                "partners": [x for x in d.get("partners") or [] if x not in ids],
            }
    used = set().union(*(_refs(q.data) for q in live)) if live else set()
    for name in await ctx.db.scalars(select(Media.id).where(Media.tree_id == tree.id)):
        if name not in used:
            await media.delete_file(ctx, name)
    for p in gone:
        await ctx.db.delete(p)
    if gone:
        await _log(ctx, tree, user, "purge", f"Emptied the trash ({len(gone)})")
    await ctx.db.commit()
    return {"deleted": len(gone)}


async def history(ctx: Ctx, user: User, tree_id: int, limit: int = 200) -> dict[str, Any]:
    tree, _ = await _access(ctx, user, tree_id)
    rows = list(
        await ctx.db.scalars(
            select(FamilyChange)
            .where(FamilyChange.tree_id == tree.id)
            .order_by(FamilyChange.id.desc())
            .limit(max(1, min(limit, 500)))
        )
    )
    uids = {r.user_id for r in rows if r.user_id}
    names = {u.id: u.display_name for u in await ctx.db.scalars(select(User).where(User.id.in_(uids)))}
    return {
        "changes": [
            {
                "id": r.id,
                "at": epoch(r.created_at),
                "by": {"id": r.user_id, "name": names.get(r.user_id, "")} if r.user_id else None,
                "action": r.action,
                "summary": r.summary,
                "person_id": r.person_id,
                "undo": r.action == "edit" and r.before is not None,
            }
            for r in rows
        ]
    }


async def revert(ctx: Ctx, user: User, tree_id: int, change_id: int) -> dict[str, Any]:
    """Put a person back the way they were before a change."""
    tree, _ = await _access(ctx, user, tree_id, "edit")
    ch = await ctx.db.get(FamilyChange, change_id)
    if not ch or ch.tree_id != tree.id or ch.action != "edit" or not ch.before or not ch.person_id:
        raise NotFound("Not found")
    p = await ctx.db.get(FamilyPerson, ch.person_id)
    if not p or p.tree_id != tree.id:
        raise NotFound("That person was deleted for good")
    before = dict(p.data or {})
    p.data, p.updated_at = _valid(dict(ch.before)), utcnow()
    if p.deleted_at is not None:
        p.deleted_at, p.deleted_by = None, None
    await _log(ctx, tree, user, "revert", f"Undid a change to {p.data.get('name', '')}", p, before)
    await ctx.db.commit()
    return person_out(p, user)


# ── keeping a copy ──────────────────────────────────────────────────────────
async def _copy_file(ctx: Ctx, user: User, name: str, tree: FamilyTree) -> str | None:
    m = await ctx.db.get(Media, name)
    path = ctx.storage.path(name) if m else None
    if not m or not path:
        return None
    ext = name.rsplit(".", 1)[-1]
    new = f"{uuid.uuid4().hex}.{ext}"
    await ctx.storage.save(new, await asyncio.to_thread(path.read_bytes))
    ctx.db.add(
        Media(
            id=new,
            couple_id=user.couple_id or m.couple_id,
            user_id=user.id,
            content_type=m.content_type,
            size=m.size,
            private=False,
            name=m.name,
            tree_id=tree.id,
        )
    )
    return new


async def fork(ctx: Ctx, user: User, tree_id: int, body: dict[str, Any]) -> dict[str, Any]:
    """A tree of your own with everyone in this one: new people, links and copies of the files,
    so nothing done to the original changes it. Anyone who can see a tree may keep a copy."""
    src, _ = await _access(ctx, user, tree_id)
    people = await _people(ctx, src.id)
    tree = await _new_tree(ctx, user, _name(body.get("name"), f"Copy of {src.name}"))
    now = utcnow()
    copies = {}
    for p in people:
        q = FamilyPerson(tree_id=tree.id, user_id=user.id, data={}, created_at=now, updated_at=now)
        ctx.db.add(q)
        copies[p.id] = q
    await ctx.db.flush()
    files: dict[str, str | None] = {}
    for p in people:
        d = dict(p.data or {})
        for name in _refs(d):
            if name not in files:
                files[name] = (
                    await _copy_file(ctx, user, name, tree) if await _file_of(ctx, name, src) else None
                )
        d["parents"] = [copies[x].id for x in d.get("parents") or [] if x in copies]
        d["partners"] = [copies[x].id for x in d.get("partners") or [] if x in copies]
        d["media"] = [
            {**m, "file": files[m["file"]]} for m in d.get("media") or [] if files.get(m.get("file"))
        ]
        d["photo"] = files.get(d.get("photo") or "") or ""
        if d.get("me_user") != user.id:
            d["me_user"] = None
        copies[p.id].data = _valid(d)
    await _log(ctx, tree, user, "fork", f"Copied {len(people)} people from “{src.name}”")
    await ctx.db.commit()
    return await _tree_out(ctx, tree, "admin")


async def _file_of(ctx: Ctx, name: str, tree: FamilyTree) -> bool:
    m = await ctx.db.get(Media, name)
    return bool(m) and m.tree_id == tree.id


# ── export and import ───────────────────────────────────────────────────────
async def export(ctx: Ctx, user: User, tree_id: int, fmt: str) -> tuple[str, str, str]:
    """(file body, content type, file name) for a .ged or .json download."""
    tree, _ = await _access(ctx, user, tree_id)
    people = [person_out(p, user) for p in await _people(ctx, tree.id)]
    safe = re.sub(r"[^\w\- ]+", "", tree.name).strip().replace(" ", "-") or "family-tree"
    if fmt == "ged":
        return family_export.gedcom(tree.name, people), "text/plain; charset=utf-8", f"{safe}.ged"
    return family_export.to_json(tree.id, tree.name, people), "application/json", f"{safe}.json"


async def import_json(ctx: Ctx, user: User, raw: dict[str, Any]) -> dict[str, Any]:
    """A new tree from a JSON export. Files and friend links aren't brought in (they belong to
    someone's account); everything else is: names, dates, places, phones, notes and links."""
    try:
        doc = family_export.read_json(raw)
    except ValueError as e:
        raise BadRequest(str(e)) from None
    tree = await _new_tree(ctx, user, _name(doc["name"], "Imported family"))
    now = utcnow()
    made: dict[Any, FamilyPerson] = {}
    for key, d in doc["people"]:
        p = FamilyPerson(tree_id=tree.id, user_id=user.id, data={}, created_at=now, updated_at=now)
        ctx.db.add(p)
        made[key] = p
    await ctx.db.flush()
    for key, d in doc["people"]:
        d = dict(d)
        d["parents"] = [made[x].id for x in d.get("parents") or [] if x in made and x != key][:2]
        d["partners"] = [made[x].id for x in d.get("partners") or [] if x in made and x != key][:6]
        try:
            made[key].data = validate_item(KIND, d)
        except ItemValidationError as e:
            raise BadRequest(f"{d.get('name', '')}: {e}") from None
    await _log(ctx, tree, user, "import", f"Imported {len(made)} people from a file")
    await ctx.db.commit()
    return await _tree_out(ctx, tree, "admin")


# ── the friends people in a tree are linked to ──────────────────────────────
async def linked_friends(ctx: Ctx, user: User, tree_id: int) -> dict[str, Any]:
    """Name and picture, and whether you can chat with them (they're your friend too). A link
    whose friendship has ended is left out."""
    from . import social

    tree, _ = await _access(ctx, user, tree_id)
    pairs = {
        (int(d["friend"]), int(d.get("friend_by") or 0))
        for p in await _people(ctx, tree.id)
        if isinstance(d := (p.data or {}), dict) and d.get("friend")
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


async def preview_import(ctx: Ctx, user: User, tree_id: int, body: bytes) -> dict[str, Any]:
    """Read a .docx and say who's in it (nothing is saved). People already in the tree
    (same name and birth year) are marked with `exists`."""
    tree, _ = await _access(ctx, user, tree_id, "edit")
    if len(body) > family_docx.MAX_DOCX_BYTES:
        raise TooLarge(f"Word files can be up to {family_docx.MAX_DOCX_BYTES // (1024 * 1024)} MB")
    try:
        out = family_docx.parse_docx(body)
    except family_docx.DocxError as e:
        raise BadRequest(str(e)) from None
    have = {
        _match_key(p.data.get("name", ""), p.data.get("born", "")): p.id for p in await _people(ctx, tree.id)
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


FILL = ("gender", "born", "born_approx", "died", "place", "phone", "kids_total", "note")


async def confirm_import(ctx: Ctx, user: User, tree_id: int, raw: dict[str, Any]) -> dict[str, Any]:
    """Add the previewed people to the tree. Someone already there (same name and birth
    year) isn't added again: their empty fields are filled in and the new links join them."""
    tree, _ = await _access(ctx, user, tree_id, "edit")
    try:
        body = ImportIn.model_validate(raw)
    except ValidationError as e:
        first = e.errors()[0]
        raise BadRequest(f"{'.'.join(str(x) for x in first['loc'])}: {first['msg']}") from None
    people = [p for p in body.people if not p.skip]
    keys = {p.key for p in people}
    if len(keys) != len(people):
        raise BadRequest("Each person needs their own key")
    existing = await _people(ctx, tree.id)
    have = {_match_key(i.data.get("name", ""), i.data.get("born", "")): i for i in existing}
    target: dict[str, FamilyPerson] = {}
    created: list[FamilyPerson] = []
    matched: list[FamilyPerson] = []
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
        item = FamilyPerson(tree_id=tree.id, user_id=user.id, data=data, created_at=now, updated_at=now)
        ctx.db.add(item)
        have[k] = item  # the same person twice in one file is one person
        target[p.key] = item
        created.append(item)
    await ctx.db.flush()  # ids for the links

    def merged(item: FamilyPerson, p: ImportPerson) -> dict[str, Any]:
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

    changed: dict[int, FamilyPerson] = {}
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
    await _log(
        ctx, tree, user, "import", f"Imported {len(created)} people from Word ({len(matched)} matched)"
    )
    await ctx.db.commit()
    return {
        "created": len(created),
        "matched": len(matched),
        "people": [person_out(i, user) for i in changed.values()],
    }
