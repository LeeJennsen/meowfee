"""Read a family tree written in Word (.docx) into people and links.

Only the standard library: a .docx is a ZIP with ``word/document.xml`` inside.
Family trees typed by hand are paragraphs, not tables, for example::

    WONG FAMILY (黄家)              <- a title
    黄大明                           <- the eldest person (generation 0)
    Dob: <1910                      <- fields under each person
    Gender: male
    Spouse: 苏美丽 (<1912)
    Children: 3
    First – 黄文 Wong Man           <- a child: "Heading 1", an ordinal, "1)", a list level or an indent
    Dob: 1935
    1)黄小 Wong Siu                 <- a grandchild ("Heading 2", or numbering that starts again at 1)

How deep someone is in the tree comes from, in order: the paragraph's outline level
(Word's "Heading N" styles), its list level (numbering), its indentation, and last the
list markers people type ("First –", "1)", "a)"):

* a list that starts again at 1 is the children of the person just above;
* "n)" continues the nearest list above whose last entry was "n-1)" — the nearest one,
  never an older generation's list just because a "Children: N" count was used up
  (counts in hand-typed trees are often wrong);
* the explicit levels are cross-checked against the numbering and the counts.

When the signals disagree, or can't decide (two lists could continue, a level is skipped,
a parent has several spouses), the person is placed by the most local reading and marked
``unsure`` with the reason, so the preview can ask instead of guessing silently. The other
parent of a child is the parent's spouse: the one whose surname the child shares, else
the one not marked divorced.
"""

from __future__ import annotations

import datetime as _dt
import io
import re
import zipfile
from dataclasses import dataclass, field
from typing import Any
from xml.etree import ElementTree as ET

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

MAX_DOCX_BYTES = 10 * 1024 * 1024  # the .docx itself
MAX_XML_BYTES = 20 * 1024 * 1024  # document.xml / styles.xml once unzipped
MAX_ENTRIES = 2_000
MAX_RATIO = 200  # a part that unzips to more than 200× its size is a zip bomb
MAX_PEOPLE = 2_000
MAX_LINES = 50_000


class DocxError(ValueError):
    """The file isn't a Word document we can read (the message is shown to the person)."""


# ── reading the file safely ─────────────────────────────────────────────────
def _read_part(z: zipfile.ZipFile, name: str, required: bool = True) -> bytes | None:
    try:
        info = z.getinfo(name)
    except KeyError:
        if required:
            raise DocxError("This doesn't look like a Word document (word/document.xml is missing)") from None
        return None
    if info.file_size > MAX_XML_BYTES or (
        info.compress_size
        and info.file_size > max(1, info.compress_size) * MAX_RATIO
        and info.file_size > 1e6
    ):
        raise DocxError("This document is too large to read")
    # Don't trust the sizes in the header: stop reading once it's too big.
    with z.open(info) as f:
        data = f.read(MAX_XML_BYTES + 1)
    if len(data) > MAX_XML_BYTES:
        raise DocxError("This document is too large to read")
    if b"<!DOCTYPE" in data[:4096] or b"<!ENTITY" in data:
        raise DocxError("This document has parts we can't read safely")
    return data


def _parse_xml(data: bytes) -> ET.Element:
    try:
        return ET.fromstring(data)  # noqa: S314 -- DOCTYPE and ENTITY are refused in _read_part
    except ET.ParseError:
        raise DocxError("This Word document is damaged and can't be read") from None


@dataclass
class Line:
    text: str
    outline: int | None = None  # Heading 1 → 1 …
    ilvl: int | None = None  # list level (numbering)
    indent: int = 0  # left indent in twips
    title: bool = False  # Word's "Title" style


def _styles(z: zipfile.ZipFile) -> dict[str, dict[str, Any]]:
    """styleId → {"outline": n | None, "title": bool, "based": id}."""
    data = _read_part(z, "word/styles.xml", required=False)
    out: dict[str, dict[str, Any]] = {}
    if not data:
        return out
    root = _parse_xml(data)
    for st in root.iter(W + "style"):
        sid = st.get(W + "styleId") or ""
        name_el = st.find(W + "name")
        name = (name_el.get(W + "val") if name_el is not None else "") or ""
        outline = None
        m = re.fullmatch(r"heading\s*(\d)", name.strip().lower())
        if m:
            outline = int(m.group(1))
        ol = st.find(f"{W}pPr/{W}outlineLvl")
        if ol is not None and (ol.get(W + "val") or "").isdigit() and int(ol.get(W + "val")) < 9:
            outline = int(ol.get(W + "val")) + 1
        based = st.find(W + "basedOn")
        out[sid] = {
            "outline": outline,
            "title": name.strip().lower() == "title",
            "based": based.get(W + "val") if based is not None else None,
        }
    return out


def _style_outline(styles: dict[str, dict[str, Any]], sid: str) -> tuple[int | None, bool]:
    seen = set()
    title = bool(styles.get(sid, {}).get("title"))
    while sid and sid not in seen:
        seen.add(sid)
        st = styles.get(sid)
        if not st:
            break
        if st["outline"] is not None:
            return st["outline"], title
        sid = st["based"] or ""
    return None, title


def read_lines(data: bytes) -> list[Line]:
    """The document's paragraphs, in order, with what we know about each one's level."""
    if len(data) > MAX_DOCX_BYTES:
        raise DocxError(f"Word files can be up to {MAX_DOCX_BYTES // (1024 * 1024)} MB")
    if not data.startswith(b"PK\x03\x04"):
        raise DocxError("That isn't a Word .docx file (old .doc files: open in Word and save as .docx)")
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except (zipfile.BadZipFile, ValueError):
        raise DocxError("This Word document is damaged and can't be read") from None
    with z:
        if len(z.infolist()) > MAX_ENTRIES:
            raise DocxError("This document has too many parts")
        try:
            body = _read_part(z, "word/document.xml")
            styles = _styles(z)
        except (zipfile.BadZipFile, OSError, RuntimeError, NotImplementedError):
            raise DocxError("This Word document is damaged or encrypted and can't be read") from None
    assert body is not None
    root = _parse_xml(body)
    lines: list[Line] = []
    for p in root.iter(W + "p"):
        outline = ilvl = None
        indent = 0
        title = False
        ppr = p.find(W + "pPr")
        if ppr is not None:
            st = ppr.find(W + "pStyle")
            if st is not None:
                outline, title = _style_outline(styles, st.get(W + "val") or "")
            ol = ppr.find(W + "outlineLvl")
            if ol is not None and (ol.get(W + "val") or "").isdigit():
                v = int(ol.get(W + "val"))
                outline = v + 1 if v < 9 else None  # 9 = body text
            num = ppr.find(W + "numPr")
            if num is not None:
                lv = num.find(W + "ilvl")
                nid = num.find(W + "numId")
                if nid is None or nid.get(W + "val") != "0":
                    val = lv.get(W + "val") if lv is not None else "0"
                    ilvl = int(val) if (val or "").isdigit() else 0
            ind = ppr.find(W + "ind")
            if ind is not None:
                raw = ind.get(W + "left") or ind.get(W + "start") or "0"
                indent = int(raw) if re.fullmatch(r"-?\d+", raw) else 0
        parts: list[str] = []
        for el in p.iter():
            if el.tag == W + "t":
                parts.append(el.text or "")
            elif el.tag in (W + "tab", W + "ptab"):
                parts.append(" ")
            elif el.tag in (W + "br", W + "cr"):
                parts.append("\n")
        text = "".join(parts).replace(" ", " ")
        # A line break inside a paragraph starts a new line; only the first keeps the level.
        for i, chunk in enumerate(text.split("\n")):
            chunk = re.sub(r"\s+", " ", chunk).strip()
            if i and not chunk:
                continue
            lines.append(Line(chunk, outline if i == 0 else None, ilvl if i == 0 else None, indent, title))
            if len(lines) > MAX_LINES:
                raise DocxError("This document is too long")
    return lines


# ── dates ───────────────────────────────────────────────────────────────────
MONTHS = {
    m: i + 1
    for i, names in enumerate(
        [
            ("jan", "january"), ("feb", "february"), ("mar", "march"), ("apr", "april"), ("may",),
            ("jun", "june"), ("jul", "july"), ("aug", "august"), ("sep", "sept", "september"),
            ("oct", "october"), ("nov", "november"), ("dec", "december"),
        ]
    )
    for m in names
}  # fmt: skip
APPROX = [
    (re.compile(r"^(<=?|≤|before|bef\.?|earlier than|之前|以前)\s*", re.I), "<"),
    (re.compile(r"^(>=?|≥|after|aft\.?|later than|之后|以后)\s*", re.I), ">"),
    (
        re.compile(
            r"^(~|≈|c\.|ca\.?|circa|about|abt\.?|approx\.?|approximately|around|est\.?|约|大约|大概)\s*", re.I
        ),
        "~",
    ),
]


def _year(y: str) -> int:
    n = int(y)
    if len(y) <= 2:  # "79" → 1979, "05" → 2005
        now = _dt.date.today().year % 100
        n += 2000 if n <= now else 1900
    return n


def _ymd(y: int, m: int | None = None, d: int | None = None) -> str:
    if not 1000 <= y <= _dt.date.today().year + 1:
        raise ValueError("year")
    if m is None:
        return f"{y:04d}"
    if d is None:
        if not 1 <= m <= 12:
            raise ValueError("month")
        return f"{y:04d}-{m:02d}"
    return _dt.date(y, m, d).isoformat()


def parse_date(raw: str) -> tuple[str, str]:
    """(date, approx) from what people type: "1965", "<1910", "c. 1950", "21/4/1965",
    "April 1965", "1965年4月21日", "79". ("", "") when there's no date. Raises ValueError
    for text that isn't a date."""
    s = (raw or "").strip().strip(".,;").strip()
    if not s or re.fullmatch(r"[-–—?/.\s]*|unknown|n/?a|nil|不详|不明|未知", s, re.I):
        return "", ""
    if re.fullmatch(r"\d{2}[-–?x]{2}", s, re.I):  # "19--": some time in the 1900s
        return "", ""
    approx = ""
    for rx, mark in APPROX:
        m = rx.match(s)
        if m:
            approx, s = mark, s[m.end() :].strip()
            break
    if s.endswith("?"):
        approx, s = approx or "~", s.rstrip("?").strip()
    m = re.fullmatch(r"(\d{4})'?s", s)  # 1950s
    if m:
        return _ymd(int(m.group(1))), approx or "~"
    m = re.fullmatch(r"(\d{4})\s*年(?:\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*日)?)?", s)
    if m:
        y, mo, d = m.groups()
        return _ymd(int(y), int(mo) if mo else None, int(d) if d else None), approx
    m = re.fullmatch(r"(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?", s)
    if m:
        y, mo, d = m.groups()
        return _ymd(int(y), int(mo), int(d) if d else None), approx
    m = re.fullmatch(r"(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})", s)
    if m:  # day first (as written in Malaysia, Singapore and the UK), unless that can't be
        a, b, y = int(m.group(1)), int(m.group(2)), _year(m.group(3))
        d, mo = (b, a) if b > 12 >= a else (a, b)
        return _ymd(y, mo, d), approx
    m = re.fullmatch(r"(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})", s, re.I)
    if m and m.group(2).lower() in MONTHS:
        return _ymd(int(m.group(3)), MONTHS[m.group(2).lower()], int(m.group(1))), approx
    m = re.fullmatch(r"([a-z]+)\.?\s+(?:(\d{1,2})(?:st|nd|rd|th)?,?\s+)?(\d{4})", s, re.I)
    if m and m.group(1).lower() in MONTHS:
        d = int(m.group(2)) if m.group(2) else None
        return _ymd(int(m.group(3)), MONTHS[m.group(1).lower()], d), approx
    m = re.fullmatch(r"(\d{4}|\d{2})", s)
    if m:
        return _ymd(_year(m.group(1))), approx
    raise ValueError(f"not a date: {raw}")


def _span(raw: str) -> tuple[str, str, str] | None:
    """(born, approx, died) from "1950", "<1910" or "1968-2005"; None if it's not dates."""
    s = raw.strip()
    m = re.fullmatch(r"(.*?\d{2,4}\s*\??)\s*(?:-|–|—|to|~)\s*(\d{4}\s*\??)", s)
    if m and not re.fullmatch(r"\d{4}[-/.]\d{1,2}([-/.]\d{1,2})?", s):
        try:
            born, approx = parse_date(m.group(1))
            died, _ = parse_date(m.group(2))
            return born, approx, died
        except ValueError:
            pass
    try:
        born, approx = parse_date(s)
    except ValueError:
        return None
    return born, approx, ""


# ── lines: fields, people, markers ──────────────────────────────────────────
FIELDS = {
    "born": r"dob|d\.o\.b\.?|date of birth|birth ?date|born|birthday|birth|b\.|出生日期|出生|生日|生于",
    "died": r"dod|d\.o\.d\.?|date of death|died|death|passed away|d\.|逝世|去世|卒",
    "gender": r"gender|sex|性别",
    "spouse": r"spouses?|wife|wives|husband|partner|married to|married|配偶|妻子|丈夫|太太|夫人|妻|夫",
    "children": r"children|kids|no\.? of children|number of children|子女|孩子|儿女",
    "phone": r"tel\.?|telephone|phone|mobile|h/?p|cell|contact( no\.?)?|whatsapp|电话|手机|联系",
    "place": r"place|place of birth|birthplace|address|lives in|lives|location|hometown|from|住址|地址|籍贯|出生地",
    "note": r"notes?|remarks?|comments?|occupation|job|备注|职业",
}
FIELD_RX = re.compile(
    r"^\s*(?P<key>" + "|".join(f"(?P<{k}>{v})" for k, v in FIELDS.items()) + r")\s*[:：]\s*(?P<val>.*)$", re.I
)
OTHER_FIELD_RX = re.compile(r"^\s*(?P<key>[A-Za-z][A-Za-z ./]{1,18}|[㐀-鿿]{1,6})\s*[:：]\s*(?P<val>.*)$")
ORDINALS = {
    w: i + 1
    for i, w in enumerate(
        [
            "first",
            "second",
            "third",
            "fourth",
            "fifth",
            "sixth",
            "seventh",
            "eighth",
            "ninth",
            "tenth",
            "eleventh",
            "twelfth",
            "thirteenth",
            "fourteenth",
            "fifteenth",
            "sixteenth",
            "seventeenth",
            "eighteenth",
            "nineteenth",
            "twentieth",
        ]
    )
}
CN_NUM = {c: i for i, c in enumerate("零一二三四五六七八九十", 0)}
CN_NUM["两"] = 2
MARKER_RX = [
    # "First –", "Second-", "3rd:"
    (
        "ord",
        re.compile(
            r"^(?P<n>"
            + "|".join(ORDINALS)
            + r"|\d{1,2}(?:st|nd|rd|th))\b\s*(?:child|son|daughter)?\s*[-–—:.)]+\s*",
            re.I,
        ),
    ),
    # "第一", "老二", "大"
    ("cn", re.compile(r"^(?:第|老)(?P<n>[一二三四五六七八九十]{1,3})(?:子|女|个)?\s*[-–—:：.、)）]?\s*")),
    # "1)", "(2)", "3.", "4、"
    ("num", re.compile(r"^[(（]?(?P<n>\d{1,2})\s*[)）.、:]\s*(?!\d)")),
    # "a)", "(b)"
    ("alpha", re.compile(r"^[(（]?(?P<n>[a-hA-H])[)）]\s*")),
    # bullets
    ("bullet", re.compile(r"^[•●○◦▪■□\-–—*·]\s+")),
]
DIVORCED = re.compile(r"divorc|separated|ex[- ]?(wife|husband|spouse)|离婚|离异|已离", re.I)
DECEASED = re.compile(
    r"deceased|late\b|passed( away)?|died|\bdec'?d\b|往生|已故|去世|过世|逝世|已逝|仙逝|\bRIP\b|†", re.I
)
CJK = re.compile(r"[㐀-鿿豈-﫿]")


def _cn_number(s: str) -> int:
    if s == "十":
        return 10
    if "十" in s:
        a, _, b = s.partition("十")
        return (CN_NUM.get(a, 1) if a else 1) * 10 + (CN_NUM.get(b, 0) if b else 0)
    return CN_NUM.get(s, 0)


def _field(text: str) -> tuple[str, str, str] | None:
    """(kind, key as written, value) for "Dob: 1950"; kind "other" for an unknown "Key: value"."""
    m = FIELD_RX.match(text)
    if m:
        kind = next(k for k in FIELDS if m.group(k) is not None)
        return kind, m.group("key").strip(), m.group("val").strip()
    m = OTHER_FIELD_RX.match(text)
    if m and not MARKER_RX[2][1].match(text):
        return "other", m.group("key").strip(), m.group("val").strip()
    return None


def _marker(text: str) -> tuple[str | None, int | None, str]:
    """(marker kind, number, the rest) for "First – 黄文", "1)黄小", "• Ann"."""
    for kind, rx in MARKER_RX:
        m = rx.match(text)
        if not m:
            continue
        rest = text[m.end() :].strip()
        if not rest:
            continue
        n = m.groupdict().get("n")
        if kind == "ord":
            n = ORDINALS.get(n.lower()) or int(re.match(r"\d+", n).group(0))
        elif kind == "cn":
            n = _cn_number(n)
        elif kind == "num":
            n = int(n)
        elif kind == "alpha":
            n = ord(n.lower()) - 96
        return kind, n, rest
    return None, None, text


def _clean_name(raw: str) -> tuple[str, dict[str, Any]]:
    """The name, and what else the name line said: "(1950-2001)", "(Divorced)", a place before
    a comma ("Singapore, Wong Ah Kow")."""
    extra: dict[str, Any] = {}
    s = raw.strip()
    alias = []
    for grp in re.findall(r"[(（]([^()（）]*)[)）]", s):
        span = _span(grp)
        if span and any(span):
            extra["born"], extra["born_approx"], extra["died"] = span
        elif DIVORCED.search(grp):
            extra["divorced"] = True
        elif DECEASED.search(grp):
            extra["deceased"] = True
        elif CJK.search(grp):
            alias.append(grp.strip())  # "Wong Man (黄文)": the Chinese name stays part of the name
        elif grp.strip():
            extra.setdefault("notes", []).append(grp.strip())
    s = re.sub(r"[(（][^()（）]*[)）]", " ", s)
    if re.match(r"^late\s+", s, re.I):
        extra["deceased"] = True
        s = re.sub(r"^late\s+", "", s, flags=re.I)
    # a year written after the name: "Yap Ah Beng 79", "Kwok Mei <1930"
    m = re.search(r"\s([<>~]?\s*(?:\d{4}|\d{2}))\s*$", s)
    if m and "born" not in extra:
        try:
            extra["born"], extra["born_approx"] = parse_date(m.group(1))
            s = s[: m.start()]
        except ValueError:
            pass
    # "Singapore, Wong Ah Kow": a one-word place, then the name
    m = re.match(r"^([A-Za-z][A-Za-z.'-]*|[㐀-鿿]{2,4}),\s*(.+)$", s)
    if m and (len(m.group(2).split()) >= 2 or CJK.search(m.group(2))) and not CJK.search(m.group(1)):
        extra["place"] = m.group(1)
        s = m.group(2)
    s = re.sub(r"\s+", " ", " ".join([s, *alias])).strip(" -–—,;:")
    return s[:80], extra


def _gender(v: str) -> str | None:
    v = v.strip().lower()
    if re.match(r"^(f|female|woman|girl|daughter|女)", v):
        return "f"
    if re.match(r"^(m|male|man|boy|son|男)", v):
        return "m"
    return None


def _count(v: str) -> int | None:
    m = re.search(r"\d+", v)
    if m:
        return min(int(m.group(0)), 99)
    m = re.search(r"[一二三四五六七八九十两]+", v)
    return _cn_number(m.group(0)) if m else None


PHONE_RX = re.compile(r"^\+?[\d\s\-().]{3,30}$")


@dataclass
class Person:
    key: str
    name: str
    gen: int = 0
    gender: str | None = None
    born: str = ""
    born_approx: str = ""
    died: str = ""
    place: str = ""
    phone: str = ""
    notes: list[str] = field(default_factory=list)
    kids_total: int | None = None
    parents: list[str] = field(default_factory=list)
    partners: list[str] = field(default_factory=list)
    divorced: set[str] = field(default_factory=set)  # partners marked divorced
    spouse_of: str | None = None
    level: int = 0
    marker: tuple[str | None, int | None] = (None, None)
    line: int = 0
    deceased: bool = False
    why: str = ""  # why the place in the tree is unsure ("" when it isn't)

    def out(self) -> dict[str, Any]:
        note = "\n".join(self.notes)[:1000]
        return {
            "key": self.key,
            "name": self.name,
            "gen": self.gen,
            "gender": self.gender,
            "born": self.born,
            "born_approx": self.born_approx if self.born else "",
            "died": self.died,
            "place": self.place[:80],
            "phone": self.phone,
            "note": note,
            "kids_total": self.kids_total,
            "parents": self.parents,
            "partners": self.partners,
            "spouse_of": self.spouse_of,
            "lineage": "spouse" if self.spouse_of else "blood",
            "living": "deceased" if self.died or self.deceased else "unknown",
            "unsure": bool(self.why),
            "why": self.why,
        }


class _Builder:
    def __init__(self) -> None:
        self.people: list[Person] = []
        self.warnings: list[str] = []

    def new(self, name: str, **kw: Any) -> Person:
        if len(self.people) >= MAX_PEOPLE:
            raise DocxError(f"This tree has more than {MAX_PEOPLE} people; split it into smaller files")
        p = Person(key=f"p{len(self.people) + 1}", name=name, **kw)
        self.people.append(p)
        return p

    def warn(self, msg: str) -> None:
        if len(self.warnings) < 200:
            self.warnings.append(msg)

    def apply(self, p: Person, kind: str, key: str, val: str) -> None:
        if kind in ("born", "died"):
            span = _span(val) if kind == "born" else None
            if span:
                p.born, p.born_approx, died = span
                p.died = died or p.died
                return
            try:
                d, approx = parse_date(val)
            except ValueError:
                if val:
                    p.notes.append(f"{key}: {val}")
                return
            if kind == "born":
                p.born, p.born_approx = d, approx
            else:
                p.died = d
                if not d and val.strip(" -"):
                    p.notes.append(f"{key}: {val}")
        elif kind == "gender":
            p.gender = _gender(val) or p.gender
        elif kind == "children":
            p.kids_total = _count(val)
        elif kind == "phone":
            if PHONE_RX.match(val) and not p.phone:
                p.phone = re.sub(r"\s+", " ", val).strip()
            elif val:
                p.notes.append(f"{key}: {val}")
        elif kind == "place":
            if val and not p.place:
                p.place = val[:80]
            elif val:
                p.notes.append(f"{key}: {val}")
        elif kind == "spouse":
            self.spouses(p, val)
        elif val:
            plain = kind == "note" and re.fullmatch(r"notes?|remarks?|comments?|备注", key, re.I)
            p.notes.append(val if plain else f"{key}: {val}")

    def spouses(self, p: Person, val: str) -> None:
        # split "A (1950), B" / "A、B" / "A; B" — but not commas inside brackets
        parts, depth, cur = [], 0, ""
        for ch in val:
            depth += ch in "(（"
            depth -= ch in ")）"
            if depth <= 0 and ch in ",，、;；/":
                parts.append(cur)
                cur = ""
            else:
                cur += ch
        parts.append(cur)
        for raw in parts:
            if not raw.strip(" -–—"):
                continue
            name, extra = _clean_name(raw)
            if not name or name.lower() in ("none", "nil", "n/a", "-", "无", "single", "unmarried"):
                continue
            s = self.new(name, gen=p.gen, level=p.level, spouse_of=p.key)
            s.born, s.born_approx, s.died = (
                extra.get("born", ""),
                extra.get("born_approx", ""),
                extra.get("died", ""),
            )
            s.place = extra.get("place", "")
            s.notes += extra.get("notes", [])
            if extra.get("deceased"):
                s.notes.append("Passed away")
                s.deceased = True
            s.partners.append(p.key)
            p.partners.append(s.key)
            if extra.get("divorced"):
                p.divorced.add(s.key)
                s.notes.append("Divorced")


def parse_lines(lines: list[Line]) -> dict[str, Any]:
    """Build people and their links from the document's lines."""
    b = _Builder()
    texts = [ln for ln in lines if ln.text]
    if not texts:
        raise DocxError("This document is empty")

    def next_is_field(i: int) -> bool:
        return i + 1 < len(texts) and _field(texts[i + 1].text) is not None

    title = ""
    start = 0
    first = texts[0]
    if (
        first.title
        or re.search(
            r"family|famili|keluarga|genealog|tree|家族|族谱|家谱|家$|家\)|家）|家\s*[(（]", first.text, re.I
        )
        or (not next_is_field(0) and len(texts) > 1 and _marker(first.text)[0] is None)
    ) and _field(first.text) is None:
        title, start = first.text[:120], 1

    has_indent = len({ln.indent for ln in texts[start:]}) > 1
    indents = sorted({ln.indent for ln in texts[start:]})
    current: Person | None = None
    for i in range(start, len(texts)):
        ln = texts[i]
        f = _field(ln.text)
        kind, n, rest = _marker(ln.text)
        if f and f[0] == "other" and (kind or ln.outline is not None or ln.ilvl is not None):
            f = None  # "Second: Wong Man" is a person, not a field
        if f and current is not None:
            b.apply(current, *f)
            continue
        is_person = bool(kind) or ln.outline is not None or ln.ilvl is not None or next_is_field(i)
        if not is_person or (f and current is None):
            if current is not None:
                current.notes.append(ln.text[:300])
            elif ln.text != title:
                b.warn(f"Skipped a line before the first person: “{ln.text[:40]}”")
            continue
        name, extra = _clean_name(rest)
        if not name:
            continue
        p = b.new(name, line=i)
        p.marker = (kind, n)
        p.born, p.born_approx, p.died = (
            extra.get("born", ""),
            extra.get("born_approx", ""),
            extra.get("died", ""),
        )
        p.place = extra.get("place", "")
        p.notes += extra.get("notes", [])
        if extra.get("deceased"):
            p.notes.append("Passed away")
            p.deceased = True
        if ln.outline is not None:
            p.level = ln.outline
        elif ln.ilvl is not None:
            p.level = ln.ilvl + 1
        elif has_indent and ln.indent > indents[0]:
            p.level = indents.index(ln.indent)
        else:
            p.level = -1  # decided from the markers below
        current = p

    _structure(b)
    people = [p.out() for p in b.people]
    gens = {p["gen"] for p in people}
    incomplete = []
    for p in b.people:
        if p.spouse_of is None and p.kids_total is not None:
            listed = sum(1 for q in b.people if p.key in q.parents)
            if listed < p.kids_total:
                incomplete.append({"key": p.key, "name": p.name, "listed": listed, "total": p.kids_total})
            elif listed > p.kids_total:
                b.warn(f"{p.name}: {listed} children listed, but the file says {p.kids_total}")
    if not people:
        raise DocxError("No people found. Each person needs a name line followed by lines like “Dob: 1950”.")
    return {
        "title": title,
        "people": people,
        "generations": len(gens),
        "incomplete": incomplete,
        "warnings": b.warnings,
    }


def _surnames(name: str) -> set[str]:
    """What a name's family name could be: the first Chinese character, and the first and
    last romanised words ("Ooi Su Yi" → ooi/yi, "Mary Yap" → mary/yap)."""
    out = set()
    cjk = CJK.search(name)
    if cjk:
        out.add(cjk.group(0))
    words = re.findall(r"[A-Za-z]+", name)
    if words:
        out.add(words[0].lower())
        if len(words) > 1:
            out.add(words[-1].lower())
    return out


def _other_parent(parent: Person, child: Person, by: dict[str, Person]) -> tuple[list[str], str]:
    """The child's other parent among `parent`'s spouses, and why that's unsure ("" if it isn't)."""
    sp = parent.partners
    if len(sp) <= 1:
        return sp[:1], ""
    mine = _surnames(child.name) - _surnames(parent.name)  # the parent's own surname says nothing
    same = [k for k in sp if mine & _surnames(by[k].name)]
    if len(same) == 1:
        return same, ""
    live = [k for k in sp if k not in parent.divorced]
    if len(live) == 1:
        return live, ""
    return (live or sp)[:1], f"{parent.name} has {len(sp)} spouses; check who the other parent is"


def _plausible(parent: Person | None, child: Person) -> bool | None:
    """Could `parent` be `child`'s parent, going by birth years? None if a year is missing."""
    if parent is None or not parent.born[:4].isdigit() or not child.born[:4].isdigit():
        return None
    return 13 <= int(child.born[:4]) - int(parent.born[:4]) <= 65


def _structure(b: _Builder) -> None:
    """Each person's level, parents and generation (see the module's docstring)."""
    by = {p.key: p for p in b.people}
    stack: list[Person] = []  # the line above the current person: stack[i] is stack[i + 1]'s parent
    kids: dict[str | None, list[Person]] = {}  # parent key (None: the eldest) → children so far
    prev: Person | None = None

    def parent_at(i: int) -> Person | None:
        return stack[i - 1] if i > 0 else None

    def full(q: Person | None) -> bool:
        return bool(q and q.kids_total is not None and len(kids.get(q.key, [])) >= q.kids_total)

    def ages_fit(i: int, p: Person) -> bool | None:
        """Do birth years fit p being in the list stack[i] ends: their parent's, and the
        sibling just before? None if they don't say."""
        sib = stack[i]
        sib_ok = None
        if sib.born[:4].isdigit() and p.born[:4].isdigit():
            sib_ok = abs(int(p.born[:4]) - int(sib.born[:4])) <= 22
        votes = {_plausible(parent_at(i), p), sib_ok} - {None}
        return None if not votes else all(votes)

    def _pick(exact: list[int], p: Person) -> int:
        """Which of the lists that could continue: the nearest, unless its parent already has
        all their children (by the count) or is too young to be the parent (by birth years)."""

        def score(j: int) -> float:
            q = parent_at(exact[j])
            s = 0.5 if j == 0 else 0.0
            if q is not None and q.kids_total is not None:
                s += -2 if full(q) else 1
            s += {True: 1, False: -4, None: 0}[ages_fit(exact[j], p)]
            return s

        return exact[max(range(len(exact)), key=score)]  # ties go to the nearest

    for p in (q for q in b.people if q.spouse_of is None):
        kind, n = p.marker
        why = ""
        if p.level < 0:  # nothing in the paragraph itself: the markers decide
            if prev is None:
                p.level = 0
            elif kind is None:
                p.level = 0
                why = "no numbering or heading says where they belong"
            elif n == 1 or (kind == "bullet" and prev.marker[0] != "bullet"):
                p.level = prev.level + 1
            else:
                same = [i for i in range(len(stack) - 1, -1, -1) if stack[i].marker[0] == kind]
                exact = [i for i in same if n is None or stack[i].marker[1] == n - 1]
                pick = _pick(exact, p) if exact else (same[0] if same else None)
                if pick is None:
                    p.level = prev.level + 1
                    why = f"numbered {n}, but there's no list here it continues"
                else:
                    p.level = stack[pick].level
                    near = parent_at(exact[0]) if exact else None
                    if not exact:
                        why = f"numbered {n}, but the list above it ends at {stack[pick].marker[1]}"
                    elif pick != exact[0] and ages_fit(exact[0], p) is not False:
                        # only a count says they're not in the nearest list: counts can be wrong
                        why = (
                            f"could also be {near.name if near else ''}'s child (the file's counts disagree)"
                        )
                    elif (
                        pick == exact[0]
                        and len(exact) > 1
                        and full(near)
                        and any(ages_fit(i, p) is not False for i in exact[1:])
                    ):
                        why = f"{near.name if near else ''} would have more children than the file says"
        while stack and stack[-1].level >= p.level:
            stack.pop()
        parent = stack[-1] if stack else None
        if parent is not None and p.level > parent.level + 1 and not why:
            why = "a level is skipped above them"
        if not why and kind not in (None, "bullet") and n is not None and p.level >= 0:
            want = len(kids.get(parent.key if parent else None, [])) + 1
            if n != want and parent is not None:
                why = f"numbered {n}, but is child {want} of {parent.name} here"
        kids.setdefault(parent.key if parent else None, []).append(p)
        if parent is not None:
            other, doubt = _other_parent(parent, p, by)
            p.parents = [parent.key, *other]
            p.gen = parent.gen + 1
            why = why or doubt
        else:
            p.gen = 0
        p.why = why
        for k in p.partners:
            by[k].gen = p.gen
        stack.append(p)
        prev = p


def parse_docx(data: bytes) -> dict[str, Any]:
    """The preview for a .docx: {title, people, generations, incomplete, warnings}."""
    return parse_lines(read_lines(data))
