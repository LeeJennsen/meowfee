"""Static audit of the Android RemoteViews surfaces (the live notification and home-screen widgets).

A notification or widget layout that the system can't inflate doesn't fail in our process: SystemUI
or the launcher refuses it, and for a notification the system then kills the app ("Bad
notification posted ... Couldn't inflate contentViews") — v1.25.3 force-closed on launch that way
over a bare <View> spacer. These checks catch that class of bug before an APK is built:

* every view in res/layout/notif_*.xml and widget_*.xml is a class RemoteViews may inflate;
* every @drawable/@color/@string/@dimen/@style/@layout/@mipmap reference in those layouts, the
  widget provider infos, the drawables, styles and the manifest resolves to a resource we define;
* every R.id the notification / widget code touches exists in the layout(s) it draws, and is the
  right kind of view for the call (text on a TextView, progress on a ProgressBar);
* every R.drawable / R.layout / R.id named in Java exists.

Run with pytest, or directly: python tests/test_android_resources.py
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAIN = ROOT / "android" / "app" / "src" / "main"
RES = MAIN / "res"
JAVA = MAIN / "java" / "com" / "meowfee" / "app"
A = "{http://schemas.android.com/apk/res/android}"

# Classes RemoteViews will inflate (@RemoteView). Subclasses and plain android.view.View are not.
REMOTE_VIEWS = {
    "FrameLayout",
    "LinearLayout",
    "RelativeLayout",
    "GridLayout",
    "AnalogClock",
    "Button",
    "Chronometer",
    "ImageButton",
    "ImageView",
    "ProgressBar",
    "TextClock",
    "TextView",
    "ViewFlipper",
    "ListView",
    "GridView",
    "StackView",
    "AdapterViewFlipper",
    "ViewStub",
    # API 31+ only; keep out of layouts that must work on older phones
}
TEXT_VIEWS = {"TextView", "Button", "Chronometer", "TextClock"}
PROGRESS_VIEWS = {"ProgressBar"}
# Styles that come from AndroidX / the platform rather than our values/styles.xml
LIBRARY_STYLES = ("Theme.", "TextAppearance.Compat.", "Widget.", "Base.")

REF = re.compile(r"@(\+?)(drawable|color|string|dimen|style|layout|mipmap|xml|id)/([A-Za-z0-9_.]+)")


def remote_layouts() -> list[Path]:
    return sorted([*RES.glob("layout/notif_*.xml"), *RES.glob("layout/widget_*.xml")])


def defined() -> dict[str, set[str]]:
    out: dict[str, set[str]] = {
        k: set() for k in ("drawable", "color", "string", "dimen", "style", "layout", "mipmap", "xml", "id")
    }
    for d in RES.iterdir():
        if not d.is_dir():
            continue
        kind = d.name.split("-")[0]
        for f in d.iterdir():
            name = f.name.split(".")[0]
            if kind in ("drawable", "mipmap", "layout", "xml", "color"):
                out[kind].add(name)
            if kind == "values" and f.suffix == ".xml":
                for el in ET.parse(f).getroot():
                    if el.tag in out and el.get("name"):
                        out[el.tag].add(el.get("name"))
            if f.suffix == ".xml" and kind in ("layout", "xml", "drawable", "values"):
                out["id"].update(
                    m.group(3) for m in REF.finditer(f.read_text()) if m.group(2) == "id" and m.group(1)
                )
    return out


def layout_ids(path: Path) -> dict[str, str]:
    """id → view class name, for every view with an android:id in the layout."""
    ids: dict[str, str] = {}
    for el in ET.parse(path).getroot().iter():
        v = el.get(A + "id")
        if v and v.startswith("@+id/"):
            ids[v[5:]] = el.tag
    return ids


def test_remote_layouts_only_use_remoteviews_classes() -> None:
    bad = []
    for path in remote_layouts():
        for el in ET.parse(path).getroot().iter():
            if el.tag not in REMOTE_VIEWS:
                bad.append(f"{path.name}: <{el.tag}> can't be inflated by RemoteViews")
    assert not bad, "\n".join(bad)


def test_resource_references_resolve() -> None:
    have = defined()
    files = [
        *remote_layouts(),
        *RES.glob("xml/widget_*_info.xml"),
        *RES.glob("drawable*/*.xml"),
        *RES.glob("values*/*.xml"),
        *RES.glob("mipmap-anydpi*/*.xml"),
        MAIN / "AndroidManifest.xml",
    ]
    bad = []
    for f in files:
        for m in REF.finditer(f.read_text()):
            plus, kind, name = m.groups()
            if plus or (kind == "style" and name.startswith(LIBRARY_STYLES)):
                continue
            # values-* files are scanned for references only; "@android:..." never matches REF
            if name not in have[kind]:
                bad.append(f"{f.relative_to(MAIN)}: @{kind}/{name} is not defined")
    assert not bad, "\n".join(bad)


def test_widget_infos_preview_layouts_are_remoteviews_safe() -> None:
    allowed = {p.stem for p in remote_layouts()}
    for info in RES.glob("xml/widget_*_info.xml"):
        root = ET.parse(info).getroot()
        for attr in ("initialLayout", "previewLayout"):
            v = root.get(A + attr)
            if v:
                assert v.startswith("@layout/") and v[8:] in allowed, f"{info.name}: {attr}={v}"
        assert root.get(A + "previewImage"), f"{info.name}: keep android:previewImage for Android < 12"


# ── Java ↔ layout ───────────────────────────────────────────────────────────


def _need(method: str) -> set[str] | None:
    if method in ("setTextViewText", "setTextColor", "text", "button", "link", "setTextViewTextSize"):
        return TEXT_VIEWS
    if method in ("setProgressBar", "bar", "progress"):
        return PROGRESS_VIEWS
    return None  # any View (visibility, clicks, background resource / tint)


def _check(calls: list[tuple[str, str]], layouts: list[Path], where: str) -> list[str]:
    bad = []
    for path in layouts:
        ids = layout_ids(path)
        for method, rid in calls:
            if rid not in ids:
                bad.append(f"{where}: R.id.{rid} ({method}) is missing from {path.name}")
                continue
            need = _need(method)
            if need and ids[rid] not in need:
                bad.append(
                    f"{where}: {method}(R.id.{rid}) needs {'/'.join(sorted(need))}, {path.name} has <{ids[rid]}>"
                )
    return bad


def _arrays(src: str) -> dict[str, list[str]]:
    return {
        m.group(1): re.findall(r"R\.id\.(\w+)", m.group(2))
        for m in re.finditer(r"int\[\]\s+(\w+)\s*=\s*\{([^}]*)\}", src)
    }


def test_live_notice_ids_match_their_layouts() -> None:
    src = (JAVA / "LiveNotice.java").read_text()
    per = {"small": [], "big": []}
    for var, method, rid in re.findall(r"\b(small|big)\.(\w+)\(R\.id\.(\w+)", src):
        per[var].append((method, rid))
    for var, rid in re.findall(r"tint\((small|big),\s*R\.id\.(\w+)", src):
        per[var].append(("tint", rid))
    for ids, var, method in re.findall(r"new int\[\]\s*\{([^}]*)\}\)\s*(small|big)\.(\w+)\(id", src):
        per[var] += [(method, r) for r in re.findall(r"R\.id\.(\w+)", ids)]
    assert per["small"] and per["big"]
    bad = _check(per["small"], [RES / "layout/notif_live.xml"], "LiveNotice small")
    bad += _check(per["big"], [RES / "layout/notif_live_big.xml"], "LiveNotice big")
    assert not bad, "\n".join(bad)


def test_widget_ids_exist_in_every_widget_layout() -> None:
    """BaseWidget themes every card the same way, so every widget layout carries every id."""
    layouts = sorted(RES.glob("layout/widget_*.xml"))
    calls: list[tuple[str, str]] = []
    for f in (JAVA / "widgets").glob("*.java"):
        src = f.read_text()
        arrays = _arrays(src)
        calls += re.findall(r"\bv\.(\w+)\(R\.id\.(\w+)", src)
        calls += re.findall(r"\b(text|bar|show|button|link)\((?:c,\s*)?v,\s*R\.id\.(\w+)", src)
        calls += [("tint", r) for r in re.findall(r"tint\(v,\s*R\.id\.(\w+)", src)]
        # loops over the id arrays, and helpers indexing into them
        for name, kind in (
            ("INK", "setTextColor"),
            ("MUTED", "setTextColor"),
            ("KEYS", "text"),
            ("VALUES", "text"),
            ("BARS", "bar"),
            ("TILE_BARS", "bar"),
            ("TILES", "show"),
        ):
            calls += [(kind, r) for r in arrays.get(name, [])]
    assert calls
    bad = _check(sorted(set(calls)), layouts, "widgets")
    assert not bad, "\n".join(bad)


def test_java_resource_names_exist() -> None:
    have = defined()
    bad = []
    for f in JAVA.rglob("*.java"):
        for kind, name in re.findall(r"\bR\.(drawable|layout|id|mipmap|string|xml)\.(\w+)", f.read_text()):
            if name not in have[kind]:
                bad.append(f"{f.name}: R.{kind}.{name} is not defined")
    assert not bad, "\n".join(bad)


if __name__ == "__main__":
    import sys

    failed = 0
    for n, fn in list(globals().items()):
        if n.startswith("test_") and callable(fn):
            try:
                fn()
                print(f"ok    {n}")
            except AssertionError as e:
                failed += 1
                print(f"FAIL  {n}\n{e}")
    sys.exit(1 if failed else 0)
