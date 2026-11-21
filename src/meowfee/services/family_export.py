"""Family tree files: GEDCOM 5.5.1 (the standard genealogy format, for other family tree
apps) and a JSON backup with everything (phones, notes; files as links), both of which can
be read back (``read_gedcom``, ``read_json``) into the same preview as a Word file.

The JSON format (what ``to_json`` writes and ``read_json`` accepts, checked strictly)::

    {
      "format": "meowfee-family-tree",       required, exactly this
      "version": 1,                          optional; 1
      "tree": {"name": "Wong family"},       optional
      "people": [                            required, 1 to 5000 people
        {
          "id": "p1",                        required, unique: a string (≤ 40) or a number
          "name": "Wong Ah Kow 黄亚狗",       required, 1 to 80 characters
          "gender": "m",                     "f" | "m" | "x"
          "born": "1930-04-21",              "YYYY", "YYYY-MM" or "YYYY-MM-DD"
          "born_approx": "~",                "" | "<" (before) | ">" (after) | "~" (about)
          "died": "1999", "died_approx": "", like born
          "living": "deceased",              "living" | "deceased" | "unknown"
          "lineage": "blood",                "blood" (a child of people here) | "spouse" (married in)
          "place": "Ipoh",                   ≤ 80 characters
          "phone": "+60 12 345 6789",        digits, spaces, + - ( ) .
          "note": "short note",              ≤ 1000 characters
          "about": "their life story",       ≤ 5000 characters, plain text
          "kids_total": 3,                   how many children they had, 0 to 99
          "parents": ["p0"],                 ids of people in this file, at most 2
          "partners": ["p2"]                 ids of people in this file, at most 6
        }
      ]
    }

Exports also carry "photo", "media" and "friend" (links to files and accounts), which an
import ignores. Any other field is an error, so a typo is caught rather than lost.
"""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime
from typing import Any

FORMAT = "meowfee-family-tree"
MONTHS = ("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC")
APPROX = {"~": "ABT ", "<": "BEF ", ">": "AFT "}
KEEP = (
    "name", "gender", "born", "born_approx", "died", "died_approx", "living", "lineage", "place", "note",
    "about", "phone", "kids_total", "parents", "partners",
)  # fmt: skip
IGNORED = ("photo", "media", "friend")  # in exports, but they're links to files and accounts
MAX_PEOPLE = 5000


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
            out += ["1 DEAT", f"2 DATE {ged_date(p['died'], p.get('died_approx') or '')}"]
        elif p.get("living") == "deceased":
            out.append("1 DEAT Y")
        if p.get("place") or p.get("phone"):
            out.append("1 RESI")
            if p.get("place"):
                out += _text(2, "PLAC", p["place"])
            if p.get("phone"):
                out.append(f"2 PHON {p['phone']}")
        if p.get("note"):
            out += _text(1, "NOTE", p["note"])
        if p.get("about"):
            out += _text(1, "NOTE", p["about"])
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


DATE_RX = re.compile(r"^\d{4}(-\d{2}(-\d{2})?)?$")
PHONE_RX = re.compile(r"^\+?[\d\s\-().]{3,30}$")
LIMITS = {"name": 80, "place": 80, "note": 1000, "about": 5000}
CHOICES = {
    "gender": ("f", "m", "x"),
    "born_approx": ("", "<", ">", "~"),
    "died_approx": ("", "<", ">", "~"),
    "living": ("", "living", "deceased", "unknown"),
    "lineage": ("", "blood", "spouse"),
}


class FileError(ValueError):
    """The file can't be imported; the message says what's wrong and where."""


def _check_person(i: int, p: Any) -> dict[str, Any]:
    if not isinstance(p, dict):
        raise FileError(f"people[{i}]: each person should be an object {{…}}")
    who = f"people[{i}]" + (f" ({str(p.get('name'))[:40]})" if p.get("name") else "")
    pid = p.get("id")
    if isinstance(pid, bool) or not isinstance(pid, int | str) or not str(pid).strip() or len(str(pid)) > 40:
        raise FileError(f'{who}: "id" is required (a short text or a number)')
    for k in p:
        if k not in (*KEEP, *IGNORED, "id"):
            raise FileError(f'{who}: unknown field "{k}" (see the format help)')
    name = p.get("name")
    if not isinstance(name, str) or not name.strip():
        raise FileError(f'{who}: "name" is required')
    d: dict[str, Any] = {}
    for k in KEEP:
        if k not in p or p[k] is None:
            continue
        v = p[k]
        if k in ("parents", "partners"):
            most = 2 if k == "parents" else 6
            if not isinstance(v, list) or len(v) > most:
                raise FileError(f'{who}: "{k}" should be a list of at most {most} ids')
            if any(isinstance(x, bool) or not isinstance(x, int | str) for x in v):
                raise FileError(f'{who}: "{k}" should hold ids (texts or numbers)')
            d[k] = [str(x) for x in v]
        elif k == "kids_total":
            if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v <= 99:
                raise FileError(f'{who}: "kids_total" should be a whole number from 0 to 99')
            d[k] = v
        else:
            if not isinstance(v, str):
                raise FileError(f'{who}: "{k}" should be text')
            v = v.strip()
            if k in CHOICES and v not in CHOICES[k]:
                raise FileError(
                    f'{who}: "{k}" should be one of {", ".join(repr(c) for c in CHOICES[k] if c)}'
                )
            if k in ("born", "died") and v and not DATE_RX.match(v):
                raise FileError(f'{who}: "{k}" should be YYYY, YYYY-MM or YYYY-MM-DD, not {v!r}')
            if k == "phone" and v and not PHONE_RX.match(v):
                raise FileError(f'{who}: "phone" can only have digits, spaces and + - ( ) .')
            if k in LIMITS and len(v) > LIMITS[k]:
                raise FileError(f'{who}: "{k}" is longer than {LIMITS[k]} characters')
            d[k] = v
    return {"id": str(pid).strip(), "who": who, **d}


def read_json(raw: Any) -> dict[str, Any]:
    """A JSON family file (the format in this module's docstring) as an import preview.
    Raises FileError, saying where, for anything that doesn't follow the format."""
    if not isinstance(raw, dict):
        raise FileError("The file should be one JSON object { … } (see the format help)")
    if raw.get("format") != FORMAT:
        raise FileError(f'"format" should be "{FORMAT}": that marks it as a family tree file')
    if raw.get("version", 1) != 1:
        raise FileError('"version" should be 1')
    people = raw.get("people")
    if not isinstance(people, list) or not people:
        raise FileError('"people" should be a list with at least one person')
    if len(people) > MAX_PEOPLE:
        raise FileError(f"A file can have up to {MAX_PEOPLE} people")
    tree = raw.get("tree")
    if tree is not None and not (isinstance(tree, dict) and isinstance(tree.get("name", ""), str)):
        raise FileError('"tree" should be an object like {"name": "Wong family"}')
    checked = [_check_person(i, p) for i, p in enumerate(people)]
    ids: dict[str, dict[str, Any]] = {}
    for p in checked:
        if p["id"] in ids:
            raise FileError(f"{p['who']}: the id {p['id']!r} is used twice")
        ids[p["id"]] = p
    for p in checked:
        for k in ("parents", "partners"):
            for x in p.get(k, []):
                if x == p["id"]:
                    raise FileError(f"{p['who']}: can't be their own {k[:-1]}")
                if x not in ids:
                    raise FileError(f"{p['who']}: {k[:-1]} id {x!r} isn't anyone in the file")
    keys = {pid: f"p{n}" for n, pid in enumerate(ids, 1)}
    out = []
    for p in checked:
        d = {k: v for k, v in p.items() if k not in ("id", "who")}
        d["parents"] = [keys[x] for x in d.get("parents", [])]
        d["partners"] = [keys[x] for x in d.get("partners", [])]
        out.append({**_blank(keys[p["id"]], d["name"]), **d})
    return preview(str((tree or {}).get("name") or ""), out, [])


def _blank(key: str, name: str) -> dict[str, Any]:
    return {
        "key": key, "name": name.strip()[:80], "gen": 0, "gender": None, "born": "", "born_approx": "",
        "died": "", "died_approx": "", "living": "", "lineage": "", "place": "", "phone": "", "note": "",
        "about": "", "kids_total": None, "parents": [], "partners": [], "spouse_of": None,
        "unsure": False, "why": "",
    }  # fmt: skip


def preview(title: str, people: list[dict[str, Any]], warnings: list[str]) -> dict[str, Any]:
    """The import preview for people with keys and links: partners both ways, a generation
    for each (parents above children; never loops, even if the file has a cycle), who's
    married in, and whose children aren't all listed."""
    by = {p["key"]: p for p in people}
    for p in people:
        p["parents"] = [k for k in dict.fromkeys(p["parents"]) if k in by and k != p["key"]][:2]
        for k in p["partners"]:
            q = by.get(k)
            if q is not None and p["key"] not in q["partners"] and len(q["partners"]) < 6:
                q["partners"].append(p["key"])
    gen: dict[str, int] = {}

    def depth(k: str, seen: frozenset[str]) -> int:
        if k in gen:
            return gen[k]
        if k in seen:  # a cycle in the file: stop here
            return 0
        ps = by[k]["parents"]
        gen[k] = max((depth(q, seen | {k}) + 1 for q in ps), default=0)
        return gen[k]

    for p in people:
        depth(p["key"], frozenset())
    for p in people:  # married in (no parents here, a partner who has them): on their partner's row
        if not p["parents"] and p["partners"]:
            p["gen"] = max(gen.get(k, 0) for k in p["partners"])
            if not p["lineage"] and any(by[k]["parents"] for k in p["partners"] if k in by):
                p["lineage"] = "spouse"
        else:
            p["gen"] = gen[p["key"]]
        if not p["lineage"]:
            p["lineage"] = "blood"
        if not p["living"]:
            p["living"] = "deceased" if p["died"] else "unknown"
    incomplete = []
    for p in people:
        listed = sum(1 for q in people if p["key"] in q["parents"])
        if p.get("kids_total") is not None and listed < p["kids_total"]:
            incomplete.append(
                {"key": p["key"], "name": p["name"], "listed": listed, "total": p["kids_total"]}
            )
    return {
        "title": title[:120],
        "people": people,
        "generations": len({p["gen"] for p in people}),
        "incomplete": incomplete,
        "warnings": warnings[:200],
    }


# ── GEDCOM ──────────────────────────────────────────────────────────────────
GED_LINE = re.compile(r"^\s*(\d{1,2})\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?:\s(.*))?$")
GED_APPROX = {"ABT": "~", "EST": "~", "CAL": "~", "BEF": "<", "AFT": ">", "BET": "~", "FROM": "", "TO": ""}
GED_MONTHS = {m: i + 1 for i, m in enumerate(MONTHS)}


def ged_parse_date(raw: str) -> tuple[str, str]:
    """("1965-04-21", "") from "21 APR 1965"; ("1910", "<") from "BEF 1910"; ("", "") if unreadable."""
    s = re.sub(r"\(.*?\)", " ", raw or "").upper().replace("@#DGREGORIAN@", " ").split()
    approx = ""
    if s and s[0] in ("INT",):
        s = s[1:]
    if s and s[0] in GED_APPROX:
        approx, s = GED_APPROX[s[0]], s[1:]
    if "AND" in s:
        s = s[: s.index("AND")]
    if "TO" in s:
        s = s[: s.index("TO")]
    nums = [x for x in s if re.fullmatch(r"\d{1,4}(/\d{1,2})?", x)]
    year = next((x.split("/")[0] for x in reversed(nums) if len(x.split("/")[0]) >= 3), None)
    if not year:
        return "", ""
    y = int(year)
    if not 1000 <= y <= datetime.now(UTC).year + 1:
        return "", ""
    month = next((GED_MONTHS[x] for x in s if x in GED_MONTHS), None)
    day = (
        next((int(x) for x in s if x.isdigit() and len(x) <= 2 and 1 <= int(x) <= 31), None)
        if month
        else None
    )
    out = f"{y:04d}" + (f"-{month:02d}" if month else "") + (f"-{day:02d}" if day and month else "")
    try:
        if day and month:
            datetime(y, month, day)
    except ValueError:
        out = f"{y:04d}-{month:02d}"
    return out, approx


def _decode(data: bytes) -> str:
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16", errors="replace")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("latin-1")


def read_gedcom(data: bytes) -> dict[str, Any]:
    """A GEDCOM file (5.5.1 or 7) as an import preview: people (INDI: NAME, SEX, BIRT/DEAT
    with DATE and PLAC, RESI, PHON, NOTE) and families (FAM: HUSB, WIFE, CHIL). Other
    records and tags are skipped. Raises FileError if it isn't GEDCOM."""
    text = _decode(data)
    lines = [ln for ln in text.replace("\r\n", "\n").replace("\r", "\n").split("\n") if ln.strip()]
    if not lines or not re.match(r"^\s*0\s+HEAD\b", lines[0].lstrip("﻿")):
        raise FileError("That isn't a GEDCOM file: it should start with “0 HEAD”")
    # records: [(xref, tag, value, [(level, tag, value)…])]
    records: list[tuple[str | None, str, str, list[tuple[int, str, str]]]] = []
    for n, ln in enumerate(lines, 1):
        m = GED_LINE.match(ln.lstrip("﻿"))
        if not m:
            raise FileError(f"GEDCOM line {n} can't be read: “{ln[:40]}”")
        level, xref, tag, value = int(m.group(1)), m.group(2), m.group(3).upper(), (m.group(4) or "")
        if level == 0:
            records.append((xref, tag, value, []))
        elif records:
            sub = records[-1][3]
            if tag in ("CONT", "CONC") and sub:
                lv, t, v = sub[-1]
                sub[-1] = (lv, t, v + ("\n" if tag == "CONT" else "") + value)
            else:
                sub.append((level, tag, value))
    notes = {x: v + "".join(("\n" + vv) for _, t, vv in sub if t == "NOTE") for x, t, v, sub in records
             if x and t in ("NOTE", "SNOTE")}  # fmt: skip
    title = next(
        (v for _, t, _, sub in records if t == "HEAD" for lv, t2, v in sub if lv == 1 and t2 == "NOTE"), ""
    )
    people: dict[str, dict[str, Any]] = {}
    warnings: list[str] = []
    for xref, tag, _, sub in records:
        if tag != "INDI" or not xref:
            continue
        if len(people) >= MAX_PEOPLE:
            raise FileError(f"A file can have up to {MAX_PEOPLE} people")
        names: list[str] = []
        d = _blank(f"p{len(people) + 1}", "?")
        texts: list[str] = []
        ctx = ""  # the level-1 tag we're under
        for lv, t, v in sub:
            if lv == 1:
                ctx = t
                if t == "NAME":
                    nm = re.sub(r"\s+", " ", v.replace("/", " ")).strip()
                    if nm and nm not in names:
                        names.append(nm)
                elif t == "SEX":
                    d["gender"] = {"M": "m", "F": "f"}.get(v.strip().upper()[:1], "x" if v.strip() else None)
                elif t == "DEAT":
                    d["living"] = "deceased"
                elif t == "PHON" and PHONE_RX.match(v.strip()) and not d["phone"]:
                    d["phone"] = v.strip()
                elif t == "NOTE":
                    texts.append(notes.get(v.strip(), v) if v.strip().startswith("@") else v)
                elif t == "SNOTE":
                    texts.append(notes.get(v.strip(), ""))
            elif lv == 2:
                if t == "DATE" and ctx in ("BIRT", "DEAT"):
                    date, approx = ged_parse_date(v)
                    k = "born" if ctx == "BIRT" else "died"
                    d[k], d[f"{k}_approx"] = date, approx if date else ""
                elif t == "PLAC" and ctx in ("BIRT", "RESI") and not d["place"]:
                    d["place"] = v.strip()[:80]
                elif t == "PHON" and PHONE_RX.match(v.strip()) and not d["phone"]:
                    d["phone"] = v.strip()
        name = " ".join(names)
        if len(name) > 80:
            name = names[0]
        if not name.strip():
            warnings.append(f"{xref}: a person with no name was left out")
            continue
        d["name"] = name[:80]
        texts = [x.strip() for x in texts if x and x.strip()]
        if texts and len(texts[0]) <= 1000:
            d["note"] = texts.pop(0)
        d["about"] = "\n\n".join(texts)[:5000]
        people[xref] = d
    for xref, tag, _, sub in records:
        if tag != "FAM":
            continue
        spouses = [
            people[v.strip()]["key"]
            for lv, t, v in sub
            if lv == 1 and t in ("HUSB", "WIFE") and v.strip() in people
        ]
        for a in spouses:
            for b in spouses:
                if a != b:
                    pa = next(p for p in people.values() if p["key"] == a)
                    if b not in pa["partners"] and len(pa["partners"]) < 6:
                        pa["partners"].append(b)
        for lv, t, v in sub:
            if lv == 1 and t == "CHIL":
                kid = people.get(v.strip())
                if kid is None:
                    warnings.append(f"{xref}: child {v.strip()} isn't in the file")
                elif kid["parents"]:
                    warnings.append(f"{kid['name']}: in more than one family; kept the first")
                else:
                    kid["parents"] = spouses[:2]
    if not people:
        raise FileError("No people (INDI records) in this GEDCOM file")
    return preview(title, list(people.values()), warnings)


def detect(data: bytes) -> str:
    """ "docx", "json" or "ged" from a file's first bytes; "" if it's none of them."""
    head = data[:64].lstrip(b"\xef\xbb\xbf \t\r\n")
    if data.startswith(b"PK\x03\x04"):
        return "docx"
    if head.startswith(b"{"):
        return "json"
    if re.match(rb"^0\s+HEAD", head) or data.startswith((b"\xff\xfe0\x00", b"\xfe\xff\x000")):
        return "ged"
    return ""
