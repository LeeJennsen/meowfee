"""Normalising text for forgiving search: "Café" finds "cafe", "*Pizza*" finds
"pizza", and "0123456789" finds "012-345 6789"."""

from __future__ import annotations

import re
import unicodedata
from typing import Any

_MARKS = re.compile(r"[*_~`|]+")
_SPACE = re.compile(r"\s+")
_DIGIT_GAPS = re.compile(r"(?<=\d)[\s\-.()/]+(?=\d)")
_NUMBERISH = re.compile(r"^\+?[\d\s\-.()/]*\d[\d\s\-.()/]*$")


def fold(text: str) -> str:
    """Lower case, accents removed, formatting marks dropped, spaces collapsed."""
    t = unicodedata.normalize("NFKD", text or "")
    t = "".join(c for c in t if not unicodedata.combining(c)).casefold()
    return _SPACE.sub(" ", _MARKS.sub(" ", t)).strip()


def terms(query: str) -> list[list[str]]:
    """Ways a message can match: any one of these lists, where every word in the
    list must appear (in any order). A number like "012-345 6789" also matches
    as one run of digits."""
    q = fold(query)
    words = [w for w in q.split(" ") if w][:8]
    if _NUMBERISH.match(q):
        joined = _DIGIT_GAPS.sub("", q).lstrip("+")
        return [[joined], words] if [joined] != words else [words]
    return [words] if words else []


def message_text(kind: str, body: str | None, meta: dict[str, Any] | None) -> str:
    """Everything searchable about a message, folded."""
    meta = meta or {}
    parts = [body or ""]
    preview = meta.get("preview") or {}
    if isinstance(preview, dict):
        parts += [str(preview.get(k) or "") for k in ("title", "description", "site", "url")]
    for k in ("name", "title", "place", "note", "text"):
        if isinstance(meta.get(k), str):
            parts.append(meta[k])
    parts += [str(o) for o in meta.get("options") or []]
    parts += [str(i.get("t", "")) for i in meta.get("items") or [] if isinstance(i, dict)]
    text = fold(" ".join(p for p in parts if p))
    digits = _DIGIT_GAPS.sub("", text)
    return text if digits == text else f"{text} \n{digits}"
