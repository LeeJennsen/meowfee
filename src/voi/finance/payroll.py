"""Pick the right country's payroll rules. Every country returns the same shape."""

from __future__ import annotations

from typing import Any

from . import custom, indonesia, malaysia, singapore
from .common import Allowance, PayInput
from .rules import public

COUNTRIES: dict[str, dict[str, Any]] = {
    "MY": {"name": "Malaysia", "flag": "🇲🇾", "currency": "MYR", "pension": "EPF", "module": malaysia},
    "SG": {"name": "Singapore", "flag": "🇸🇬", "currency": "SGD", "pension": "CPF", "module": singapore},
    "ID": {"name": "Indonesia", "flag": "🇮🇩", "currency": "IDR", "pension": "BPJS", "module": indonesia},
    "XX": {
        "name": "Another country (your own rules)",
        "flag": "🌏",
        "currency": None,
        "pension": "Pension",
        "module": custom,
    },
}


def calculate(country: str, inp: PayInput) -> dict[str, Any]:
    out = COUNTRIES[country]["module"].calculate(inp)
    out["local_employer"] = inp.local_employer
    return out


def rules(country: str) -> dict[str, Any]:
    """All official rule sets for a country, newest first, JSON-safe."""
    mod = COUNTRIES[country]["module"]
    sets = getattr(mod, "RULES", {})
    return {
        "default_year": getattr(mod, "DEFAULT_YEAR", None),
        "years": {y: public(r) for y, r in sets.items()},
    }


def catalogue() -> list[dict[str, Any]]:
    out = []
    for code, c in COUNTRIES.items():
        mod = c["module"]
        sets = getattr(mod, "RULES", {})
        default = getattr(mod, "DEFAULT_YEAR", None)
        reliefs = sets.get(default, {}).get("reliefs", {}) if sets else {}
        out.append({
            "code": code, "name": c["name"], "flag": c["flag"], "currency": c["currency"], "pension": c["pension"],
            "year": sets[default]["meta"]["label"] if sets else "",
            "default_year": default,
            "years": [{"key": y, "label": r["meta"]["label"], "status": r["meta"]["status"]} for y, r in sets.items()],
            "reliefs": [{"key": k, **{f: v.get(f) for f in ("label", "cap", "kind", "group", "info", "within")}} for k, v in reliefs.items()],
        })  # fmt: skip
    return out


__all__ = ["COUNTRIES", "Allowance", "PayInput", "calculate", "catalogue", "rules"]
