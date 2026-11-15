"""Tax-rule updates you approve.

No tax authority in Malaysia, Singapore or Indonesia publishes its rules as
data, so kopimew checks a rules file instead: a JSON document (kept, for example,
in your own GitHub repo) that lists corrections to the official rule sets
after a Budget or a gazette. kopimew validates every number with the same checks
as your own overrides, shows what would change, and applies nothing until one
of you taps Apply.

    {"version": 2, "updated": "2026-11-20", "title": "Budget 2027 gazetted",
     "changes": [{"country": "MY", "year": "YA2026", "note": "...", "source": "https://...",
                  "set": {"reliefs": {"lifestyle": {"cap": 2500}}}}]}

Without a configured URL the copy bundled with the app (finance/feed.json) is
used, so the feature works offline and in tests.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
import urllib.request
from pathlib import Path
from typing import Any

from kopimew.finance import payroll
from kopimew.finance.rules import RuleError, merge, public

log = logging.getLogger("kopimew.rules_feed")
BUNDLED = Path(__file__).resolve().parent.parent / "finance" / "feed.json"
TTL = 6 * 3600
MAX_BYTES = 200_000
_cache: dict[str, tuple[float, dict[str, Any]]] = {}


def _get(url: str, token: str | None) -> dict[str, Any]:
    headers = {"User-Agent": "kopimew-rules/1.0", "Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
        if "api.github.com" in url:
            headers["Accept"] = "application/vnd.github.raw+json"
    req = urllib.request.Request(url, headers=headers)  # noqa: S310 (https URL from settings)
    with urllib.request.urlopen(req, timeout=10) as r:  # noqa: S310
        body = r.read(MAX_BYTES + 1)
    if len(body) > MAX_BYTES:
        raise ValueError("rules file is too large")
    return json.loads(body.decode())


def _flat(d: Any, path: str = "") -> dict[str, Any]:
    if isinstance(d, dict):
        out: dict[str, Any] = {}
        for k, v in d.items():
            if k == "meta":
                continue
            out.update(_flat(v, f"{path}.{k}" if path else k))
        return out
    return {path: d}


def check(feed: dict[str, Any]) -> dict[str, Any]:
    """Validate a feed and describe each change against the official rules."""
    if not isinstance(feed, dict) or not isinstance(feed.get("version"), int):
        raise ValueError("rules file needs a whole-number version")
    changes, problems, sets = [], [], {}
    for i, ch in enumerate(feed.get("changes") or []):
        c, y = str(ch.get("country", "")).upper(), str(ch.get("year", ""))
        mod = payroll.COUNTRIES.get(c, {}).get("module")
        official = getattr(mod, "RULES", {}).get(y) if mod else None
        if official is None:
            problems.append(
                f"Change {i + 1}: no {c} {y} rules in this version of KopiMew (update the app for new years)"
            )
            continue
        try:
            merged = merge(official, ch.get("set") or {})
        except RuleError as e:
            problems.append(f"Change {i + 1} ({c} {y}): {e}")
            continue
        before, after = _flat(public(official)), _flat(public(merged))
        diff = [{"path": k, "from": before.get(k), "to": v} for k, v in after.items() if before.get(k) != v]
        if not diff:
            continue
        changes.append(
            {
                "country": c,
                "year": y,
                "note": str(ch.get("note") or "")[:500],
                "source": str(ch.get("source") or "")[:300],
                "diff": diff,
            }
        )
        sets.setdefault(c, {}).setdefault(y, {}).update(ch.get("set") or {})
    return {"version": feed["version"], "updated": str(feed.get("updated") or ""), "title": str(feed.get("title") or "")[:200],
            "changes": changes, "sets": sets, "problems": problems}  # fmt: skip


async def latest(url: str | None, token: str | None = None, fetch=_get) -> dict[str, Any]:
    key, now = url or "bundled", time.time()
    hit = _cache.get(key)
    if hit and now - hit[0] < TTL:
        return hit[1]
    try:
        raw = await asyncio.to_thread(fetch, url, token) if url else json.loads(BUNDLED.read_text())
        out = {
            **check(raw),
            "source": "your rules file" if url else "built into KopiMew",
            "checked": int(now),
            "error": None,
        }
    except Exception as e:  # unreachable, not JSON, bad shape…
        log.warning("rules file unavailable: %s", e)
        if hit:
            return {**hit[1], "error": "Couldn't check just now; showing the last check."}
        out = {"version": 0, "updated": "", "title": "", "changes": [], "sets": {}, "problems": [], "source": "unavailable",
               "checked": int(now), "error": "Couldn't reach the rules file."}  # fmt: skip
    _cache[key] = (now, out)
    return out
