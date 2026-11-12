"""Dated, sourced rule sets for each country, and safe user overrides.

Every number the payroll and tax engines use lives in a rule set like:

    {"meta": {"status": "law" | "proposal", "effective": "...", "sources": [...], "updated": "..."},
     "tax_bands": [[upper or None, rate], ...], "epf": {...}, "reliefs": {key: {...}}, ...}

People can override any number (a rate changed, a relief cap revised) from the
app. Overrides are merged onto the official set after validation: only keys
that exist in the official set, only numbers in sane ranges, and well-formed
tax bands. Text (labels, sources) can't be overridden.
"""

from __future__ import annotations

import copy
import math
from typing import Any

MAX_NUMBER = 1e13


class RuleError(ValueError):
    pass


def bands(rows: list[list[Any]]) -> list[tuple[float, float]]:
    """[[upper|None, rate]…] → [(upper|inf, rate)…], validated and sorted."""
    out = []
    for row in rows:
        if not isinstance(row, list | tuple) or len(row) != 2:
            raise RuleError("each tax band needs [upper limit, rate]")
        upper, rate = row
        upper = math.inf if upper in (None, "", 0) else float(upper)
        rate = float(rate)
        if not (0 <= rate <= 1) or upper <= 0:
            raise RuleError("tax band rates must be between 0 and 1 and limits positive")
        out.append((upper, rate))
    out.sort(key=lambda x: x[0])
    if not out or out[-1][0] != math.inf:
        out.append((math.inf, out[-1][1] if out else 0.0))
    return out


def _check_number(path: str, value: Any, default: float) -> float:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        raise RuleError(f"{path} must be a number")
    value = float(value)
    if value < 0 or value > MAX_NUMBER:
        raise RuleError(f"{path} is out of range")
    if (
        0 <= default <= 1
        and path.split(".")[-1] not in ("cap", "ceiling", "switch", "limit", "amount")
        and value > 1
    ):
        raise RuleError(f"{path} is a rate: use a fraction like 0.11 for 11%")
    return value


def merge(official: dict[str, Any], overrides: dict[str, Any] | None, path: str = "") -> dict[str, Any]:
    """Official rules with validated overrides applied (a new dict)."""
    out = copy.deepcopy(official)
    for key, value in (overrides or {}).items():
        here = f"{path}.{key}" if path else key
        if key == "meta" or key not in official:
            continue  # unknown keys are ignored, never stored into the maths
        default = official[key]
        if key.endswith("bands"):
            bands(value)  # validate
            out[key] = [[None if u == math.inf else u, r] for u, r in bands(value)]
        elif isinstance(default, dict) and isinstance(value, dict):
            out[key] = merge(default, value, here)
        elif isinstance(default, bool):
            out[key] = bool(value)
        elif isinstance(default, int | float):
            out[key] = _check_number(here, value, float(default))
        elif isinstance(default, list) and isinstance(value, list) and key.endswith("rates"):
            # Tables like cpf_rates: [age limit, rate, rate, …]: first column is a number, the rest are rates.
            out[key] = [
                [
                    _check_number(f"{here}[{i}].limit", x, 100.0)
                    if j == 0
                    else _check_number(f"{here}[{i}]", x, 0.5)
                    for j, x in enumerate(row)
                ]
                for i, row in enumerate(value)
            ]
        # strings and other text stay official
    return out


def public(rule_set: dict[str, Any]) -> dict[str, Any]:
    """JSON-safe copy (infinite limits become None)."""

    def fix(x: Any) -> Any:
        if isinstance(x, float) and math.isinf(x):
            return None
        if isinstance(x, dict):
            return {k: fix(v) for k, v in x.items()}
        if isinstance(x, list | tuple):
            return [fix(v) for v in x]
        return x

    return fix(rule_set)
