"""Database rows → API JSON. One place, so every endpoint returns the same shapes."""

from __future__ import annotations

from typing import Any

from meowfee.core.time import epoch
from meowfee.db import Couple, Item, Message, User

# Profile keys only you ever get (your partner's copy leaves them out).
OWN_ONLY = frozenset({"prefs", "wallpaper", "wall_dim", "wall_off", "mail_log"})


def own_profile(profile: dict[str, Any] | None) -> dict[str, Any]:
    """Your own profile as sent to your app: without server-only secrets (the unsubscribe token)."""
    out = {k: v for k, v in (profile or {}).items() if k != "prefs"}
    if isinstance(out.get("mail_log"), dict):
        out["mail_log"] = {k: v for k, v in out["mail_log"].items() if k != "unsub"}
    return out


def user_out(u: User, partner: bool = False) -> dict[str, Any]:
    profile = own_profile(u.profile)
    if partner:
        profile = {k: v for k, v in profile.items() if k not in OWN_ONLY}
        # cycle settings are health data: a partner only learns if a summary is shared
        from .cycle import partner_profile

        profile = partner_profile(profile)
    return {"id": u.id, "username": u.username, "display_name": u.display_name, "profile": profile}


def couple_out(c: Couple) -> dict[str, Any]:
    return {
        "id": c.id,
        "invite_code": c.invite_code,
        "name": c.name,
        "anniversary": c.anniversary.isoformat() if c.anniversary else "",
        "created_at": epoch(c.created_at),
    }


def item_out(i: Item) -> dict[str, Any]:
    return {
        **(i.data or {}),
        "id": i.id,
        "user_id": i.user_id,
        "kind": i.kind,
        "private": i.private,
        "created_at": epoch(i.created_at),
        "updated_at": epoch(i.updated_at),
    }


def message_out(m: Message) -> dict[str, Any]:
    return {
        "id": m.id,
        "couple_id": m.couple_id,
        "user_id": m.user_id,
        "kind": m.kind,
        "body": m.body,
        "meta": m.meta or {},
        "created_at": epoch(m.created_at),
        "read_at": epoch(m.read_at),
    }
