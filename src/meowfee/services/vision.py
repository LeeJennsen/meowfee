"""Photo analysis with Claude: calories in a meal, and what a pet in a photo looks like.

Optional: only when MEOWFEE_ANTHROPIC_API_KEY is set. The photo the person picked is
checked, shrunk (longest side 1024 px) and re-encoded as a JPEG in memory, sent once to
the Claude Messages API and then dropped: it is never written to disk or logged, and
neither is the key. Each person has a small hourly and daily allowance.

A plain HTTPS call (urllib in a worker thread) keeps the dependencies as they are.
Claude answers in a fixed JSON shape (structured outputs), which is checked and
tidied here before the app sees it.
"""

from __future__ import annotations

import asyncio
import base64
import io
import json
import logging
import urllib.error
import urllib.request
from typing import Any

from meowfee.core.errors import AppError, BadRequest, Conflict, TooLarge, TooMany, Unsupported
from meowfee.db import User

from .context import Ctx

log = logging.getLogger("meowfee.vision")

API_URL = "https://api.anthropic.com/v1/messages"
API_VERSION = "2026-10-21"
FALLBACK_BETA = "server-side-fallback-2026-07-01"
# Models that accept server-side fallbacks on a safety decline ("default" routing).
FALLBACK_MODELS = {
    "claude-opus-5-5",
    "claude-opus-5",
    "claude-sonnet-5-5",
    "claude-fable-5-2",
    "claude-fable-5-1",
}
MAX_BYTES = 8 * 1024 * 1024  # what the app may send
MAX_SIDE = 1024  # what Claude gets
PER_HOUR, PER_DAY = 10, 30
TIMEOUT_S = 120


class Unavailable(AppError):
    status = 503


def enabled(ctx: Ctx) -> bool:
    return bool(ctx.settings.anthropic_api_key)


def status(ctx: Ctx) -> dict[str, Any]:
    return {"enabled": enabled(ctx)}


# ── the photo ───────────────────────────────────────────────────────────────
def shrink(body: bytes) -> bytes:
    """Any image the browser can send -> a small RGB JPEG (no metadata, no location)."""
    if len(body) > MAX_BYTES:
        raise TooLarge("That photo is too big (8 MB at most)")
    from PIL import Image, ImageOps

    try:
        img = Image.open(io.BytesIO(body))
        if img.width * img.height > 60_000_000:
            raise TooLarge("That photo is too big")
        img.load()
    except TooLarge:
        raise
    except Exception:
        raise Unsupported("That file isn't a photo") from None
    img = ImageOps.exif_transpose(img).convert("RGB")
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=85)
    return out.getvalue()


# ── talking to Claude ───────────────────────────────────────────────────────
def _post(key: str, payload: dict[str, Any], beta: str | None) -> tuple[int, dict[str, Any]]:
    headers = {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": API_VERSION,
    }
    if beta:
        headers["anthropic-beta"] = beta
    req = urllib.request.Request(API_URL, data=json.dumps(payload).encode(), headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:  # noqa: S310
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            body = json.loads(e.read() or b"{}")
        except ValueError:
            body = {}
        return e.code, body


async def _call(ctx: Ctx, jpeg: bytes, prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
    """One Messages API request with the photo; returns Claude's JSON answer."""
    model = ctx.settings.anthropic_model or "claude-opus-5-5"
    payload: dict[str, Any] = {
        "model": model,
        "max_tokens": 16000,
        "messages": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": "image/jpeg",
                            "data": base64.standard_b64encode(jpeg).decode(),
                        },
                    },
                    {"type": "text", "text": prompt},
                ],
            }
        ],
        "output_config": {"format": {"type": "json_schema", "schema": schema}},
    }
    beta = None
    if model in FALLBACK_MODELS:
        payload["fallbacks"] = "default"
        beta = FALLBACK_BETA
    try:
        code, body = await asyncio.to_thread(_post, ctx.settings.anthropic_api_key or "", payload, beta)
    except (urllib.error.URLError, TimeoutError, OSError):
        raise Unavailable("Couldn't reach the photo service. Try again in a moment.") from None
    if code != 200:
        kind = (body.get("error") or {}).get("type", "")
        log.warning("photo analysis failed: HTTP %s %s", code, kind)  # never the key or the photo
        if code in (401, 403):
            raise Unavailable("Photo analysis isn't working on this server (check the API key)")
        if code == 429:
            raise TooMany("The photo service is busy. Try again in a minute.")
        if code == 400:
            raise BadRequest("That photo couldn't be analysed")
        raise Unavailable("The photo service is having a moment. Try again soon.")
    if body.get("stop_reason") == "refusal":
        raise BadRequest("That photo couldn't be analysed")
    text = "".join(b.get("text", "") for b in body.get("content") or [] if b.get("type") == "text")
    try:
        out = json.loads(text)
    except ValueError:
        raise Unavailable("The answer didn't come back right. Try again.") from None
    if not isinstance(out, dict):
        raise Unavailable("The answer didn't come back right. Try again.")
    return out


def _need_key(ctx: Ctx) -> None:
    if not enabled(ctx):
        raise Conflict("Photo analysis isn't set up on this server")


async def _allow(ctx: Ctx, user: User) -> None:
    if not await ctx.limiter.hit(f"vision:h:{user.id}", PER_HOUR, 3600):
        raise TooMany("That's a lot of photos for one hour. Try again later.")
    if not await ctx.limiter.hit(f"vision:d:{user.id}", PER_DAY, 86400):
        raise TooMany("That's today's photo analyses used up. Try again tomorrow.")


def _num(v: Any, hi: float = 10_000) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return 0.0
    return round(max(0.0, min(hi, f)), 1)


def _str(v: Any, n: int = 80) -> str:
    return str(v or "").strip()[:n]


# ── meals ───────────────────────────────────────────────────────────────────
NUTRIENTS = ("kcal", "protein", "carbs", "fat", "fibre", "sugar", "sodium_mg")
_N = {"type": "number"}
MEAL_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "is_food": {"type": "boolean"},
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"name": {"type": "string"}, "portion": {"type": "string"}, "grams": _N}
                | dict.fromkeys(NUTRIENTS, _N),
                "required": ["name", "portion", "grams", *NUTRIENTS],
                "additionalProperties": False,
            },
        },
        "confidence": {"type": "string", "enum": ["low", "medium", "high"]},
        "notes": {"type": "string"},
    },
    "required": ["is_food", "items", "confidence", "notes"],
    "additionalProperties": False,
}
MEAL_PROMPT = (
    "Estimate the nutrition of the meal in this photo for a food diary. List each separate food or "
    "drink you can see with a short everyday name (Malaysian and other Asian dishes are common: use "
    "their usual names, e.g. nasi lemak, roti canai, teh tarik), the visible portion in plain words "
    "(e.g. '1 plate', 'half a bowl', '2 pieces'), its estimated weight in grams, and for that portion: "
    "kcal, protein, carbs, fat, fibre and sugar in grams and sodium in mg. Judge portion size from the "
    "plate, cutlery and hands. Include sauces, oils and drinks you can see. Give an overall confidence "
    "(low, medium or high) and one or two short notes about anything uncertain (hidden oil, unclear "
    "portion). If there is no food in the photo, set is_food to false and return no items."
)


def tidy_meal(raw: dict[str, Any]) -> dict[str, Any]:
    items = []
    for it in (raw.get("items") or [])[:20]:
        if not isinstance(it, dict) or not _str(it.get("name")):
            continue
        row = {
            "name": _str(it.get("name")),
            "portion": _str(it.get("portion"), 60),
            "grams": _num(it.get("grams")),
        }
        row |= {k: _num(it.get(k), 50_000 if k == "sodium_mg" else 10_000) for k in NUTRIENTS}
        items.append(row)
    total = {k: round(sum(i[k] for i in items), 1) for k in NUTRIENTS}
    conf = raw.get("confidence") if raw.get("confidence") in ("low", "medium", "high") else "low"
    return {
        "is_food": bool(raw.get("is_food", True)) and bool(items),
        "items": items,
        "total": total,
        "confidence": conf,
        "notes": _str(raw.get("notes"), 300),
    }


async def analyse_meal(ctx: Ctx, user: User, body: bytes) -> dict[str, Any]:
    _need_key(ctx)
    jpeg = shrink(body)
    await _allow(ctx, user)
    try:
        return tidy_meal(await _call(ctx, jpeg, MEAL_PROMPT, MEAL_SCHEMA))
    finally:
        del jpeg, body  # nothing kept


# ── pets ────────────────────────────────────────────────────────────────────
PATTERNS = ["solid", "two-tone", "tabby", "spots", "tuxedo"]


def pet_schema(species: list[str]) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "is_animal": {"type": "boolean"},
            "species": {"type": "string", "enum": [*species, "other"]},
            "breed": {"type": "string"},
            "pattern": {"type": "string", "enum": PATTERNS},
            "colours": {"type": "array", "items": {"type": "string"}},
            "eye": {"type": "string"},
            "markings": {"type": "string"},
        },
        "required": ["is_animal", "species", "breed", "pattern", "colours", "eye", "markings"],
        "additionalProperties": False,
    }


PET_PROMPT = (
    "This photo shows someone's pet (or an animal or toy they like). It will be turned into a cute "
    "cartoon pet. Say which of the listed species it is closest to ('other' if none fits), its likely "
    "breed or type in a few words, its coat pattern (solid, two-tone, tabby stripes, spots, or tuxedo: "
    "dark with a white chest and face), its main coat colours as 1 to 3 hex codes like #c8823a, main "
    "colour first, its eye colour as a hex code, and its markings in one short sentence. If there is "
    "no animal, set is_animal to false."
)


def _hex(v: Any) -> str | None:
    s = str(v or "").strip().lower()
    if len(s) == 7 and s[0] == "#" and all(c in "0123456789abcdef" for c in s[1:]):
        return s
    return None


def tidy_pet(raw: dict[str, Any], species: list[str]) -> dict[str, Any]:
    sp = raw.get("species")
    return {
        "is_animal": bool(raw.get("is_animal", True)),
        "species": sp if sp in species else None,
        "breed": _str(raw.get("breed"), 60),
        "pattern": raw.get("pattern") if raw.get("pattern") in PATTERNS else None,
        "colours": [c for c in (_hex(x) for x in (raw.get("colours") or [])[:3]) if c],
        "eye": _hex(raw.get("eye")),
        "markings": _str(raw.get("markings"), 200),
    }


async def analyse_pet(ctx: Ctx, user: User, body: bytes, species: list[str]) -> dict[str, Any]:
    _need_key(ctx)
    jpeg = shrink(body)
    await _allow(ctx, user)
    prompt = PET_PROMPT + " Species: " + ", ".join(species) + "."
    try:
        return tidy_pet(await _call(ctx, jpeg, prompt, pet_schema(species)), species)
    finally:
        del jpeg, body
