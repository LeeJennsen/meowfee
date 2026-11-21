"""Family tree files: GEDCOM 5.5.1 (the standard genealogy format, for other family tree
apps) and a JSON backup with everything (phones, notes; files as links), which can be
imported back as a new tree."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

FORMAT = "meowfee-family-tree"
MONTHS = ("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC")
APPROX = {"~": "ABT ", "<": "BEF ", ">": "AFT "}
KEEP = (
    "name", "gender", "born", "born_approx", "died", "place", "note", "phone", "kids_total",
    "parents", "partners",
)  # fmt: skip


def ged_date(d: str, approx: str = "") -> str:
    """1965-04-21 → 21 APR 1965; 1965-04 → APR 1965; "c. 1950" → ABT 1950."""
    parts = (d or "").split("-")
    if not parts[0]:
        return ""
    out = parts[0]
    if len(parts) > 1 and parts[1].isdigit() and 1 <= int(parts[1]) <= 12:
        out = f"{MONTHS[int(parts[1]) - 1]} {out}"
        if len(parts) > 2 and parts[2].isdigit():
            out = f"{int(parts[2])} {out}"
    return APPROX.get(approx, "") + out


def _text(level: int, tag: str, value: str) -> list[str]:
    """A long or multi-line value: CONT for new lines, CONC to keep lines short."""
    out = []
    for i, line in enumerate(str(value).replace("\r", "").split("\n")):
        chunks = [line[j : j + 200] for j in range(0, len(line), 200)] or [""]
        for k, chunk in enumerate(chunks):
            if i == 0 and k == 0:
                out.append(f"{level} {tag} {chunk}".rstrip())
            else:
                out.append(f"{level + 1} {'CONC' if k else 'CONT'} {chunk}".rstrip())
    return out


def gedcom(title: str, people: list[dict[str, Any]]) -> str:
    ids = {p["id"]: f"@I{n}@" for n, p in enumerate(people, 1)}
    by = {p["id"]: p for p in people}
    # families: each set of parents (with their children), and partners with no children together
    fams: dict[tuple[int, ...], list[int]] = {}
    for p in people:
        ps = tuple(sorted(x for x in p.get("parents") or [] if x in ids))
        if ps:
            fams.setdefault(ps, []).append(p["id"])
    for p in people:
        for q in p.get("partners") or []:
            if q in ids and q != p["id"]:
                fams.setdefault(tuple(sorted((p["id"], q))), [])
    fam_ids = {k: f"@F{n}@" for n, k in enumerate(fams, 1)}
    famc: dict[int, list[str]] = {}
    fams_of: dict[int, list[str]] = {}
    for k, kids in fams.items():
        for x in k:
            fams_of.setdefault(x, []).append(fam_ids[k])
        for c in kids:
            famc.setdefault(c, []).append(fam_ids[k])
    now = datetime.now(UTC)
    out = [
        "0 HEAD",
        "1 SOUR MEOWFEE",
        "2 NAME Meowfee",
        "1 GEDC",
        "2 VERS 5.5.1",
        "2 FORM LINEAGE-LINKED",
        "1 CHAR UTF-8",
        f"1 DATE {now.day} {MONTHS[now.month - 1]} {now.year}",
        *_text(1, "NOTE", title),
    ]
    for p in people:
        out.append(f"0 {ids[p['id']]} INDI")
        out += _text(1, "NAME", (p.get("name") or "?").replace("/", " "))
        out.append(f"1 SEX {({'f': 'F', 'm': 'M'}).get(p.get('gender') or '', 'U')}")
        if p.get("born"):
            out += ["1 BIRT", f"2 DATE {ged_date(p['born'], p.get('born_approx') or '')}"]
        if p.get("died"):
            out += ["1 DEAT", f"2 DATE {ged_date(p['died'])}"]
        if p.get("place") or p.get("phone"):
            out.append("1 RESI")
            if p.get("place"):
                out += _text(2, "PLAC", p["place"])
            if p.get("phone"):
                out.append(f"2 PHON {p['phone']}")
        if p.get("note"):
            out += _text(1, "NOTE", p["note"])
        out += [f"1 FAMC {f}" for f in famc.get(p["id"], [])]
        out += [f"1 FAMS {f}" for f in fams_of.get(p["id"], [])]
    for k, kids in fams.items():
        out.append(f"0 {fam_ids[k]} FAM")
        spouses = sorted(k, key=lambda x: {"m": 0, "f": 1}.get(by[x].get("gender") or "", 2))
        tags = ["HUSB", "WIFE"]
        if len(spouses) == 2 and by[spouses[0]].get("gender") == "f":
            tags = ["WIFE", "HUSB"]
        if len(spouses) == 1:
            tags = ["WIFE" if by[spouses[0]].get("gender") == "f" else "HUSB"]
        out += [f"1 {t} {ids[x]}" for t, x in zip(tags, spouses, strict=False)]
        out += [f"1 CHIL {ids[c]}" for c in kids]
    out.append("0 TRLR")
    return "\r\n".join(out) + "\r\n"


def to_json(tree_id: int, title: str, people: list[dict[str, Any]]) -> str:
    out = []
    for p in people:
        d = {k: p[k] for k in KEEP if k in p and p[k] not in (None, "", [])}
        d["id"] = p["id"]
        if p.get("photo"):
            d["photo"] = {"file": p["photo"], "url": f"/media/{p['photo']}"}
        if p.get("media"):
            d["media"] = [
                {**{k: m[k] for k in ("kind", "title", "duration") if m.get(k)}, "file": m["file"]}
                | {"url": f"/media/{m['file']}"}
                for m in p["media"]
            ]
        if p.get("friend"):
            d["friend"] = p["friend"]
        out.append(d)
    doc = {
        "format": FORMAT,
        "version": 1,
        "exported_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "tree": {"id": tree_id, "name": title},
        "people": out,
    }
    return json.dumps(doc, ensure_ascii=False, indent=1)


def read_json(raw: Any) -> dict[str, Any]:
    """{name, people: [(key, fields)]} from a JSON export; raises ValueError if it isn't one."""
    if not isinstance(raw, dict) or raw.get("format") != FORMAT or not isinstance(raw.get("people"), list):
        raise ValueError("That isn't a Meowfee family tree file")
    if not raw["people"] or len(raw["people"]) > 5000:
        raise ValueError("The file has no people in it, or too many")
    people, seen = [], set()
    for p in raw["people"]:
        if not isinstance(p, dict) or not isinstance(p.get("id"), int | str) or p["id"] in seen:
            raise ValueError("Each person needs their own id")
        seen.add(p["id"])
        d = {k: p[k] for k in KEEP if k in p}
        for k in ("parents", "partners"):
            d[k] = (
                [x for x in d.get(k) or [] if isinstance(x, int | str)] if isinstance(d.get(k), list) else []
            )
        people.append((p["id"], d))
    tree = raw.get("tree") if isinstance(raw.get("tree"), dict) else {}
    return {"name": str(tree.get("name") or ""), "people": people}
