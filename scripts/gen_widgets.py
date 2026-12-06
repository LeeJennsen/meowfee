"""Generates the home-screen widgets' layouts (res/layout/widget_*.xml) and their picker
previews for Android < 12 (res/drawable/widget_preview_*.xml) from one spec, so all ten stay alike.

    python3 scripts/gen_widgets.py [android/app/src/main/res]
"""

import sys
from pathlib import Path

RES = Path(
    sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "android/app/src/main/res"
)
A = 'xmlns:android="http://schemas.android.com/apk/res/android"'
L = dict(
    card="#F6F3EC",
    stroke="#E2DDD2",
    surface="#EFECE3",
    ink="#1F1B18",
    muted="#6E665F",
    accent="#7C3A2D",
    badge="#E9DCD3",
    track="#E2DDD2",
)

# tiles: (label, value, bar%|None); flat: tiles without a surface (the pet's stat bars)
SPECS = {
    "finance": dict(
        name="Safe to spend",
        eyebrow="Safe to spend",
        badge="32%",
        hero="RM 48.50",
        hero_sp=26,
        sub="left today · on track",
        hbar=32,
        small=dict(tiles=[("Spent RM 860", "Left RM 1,240", None)], btns=["+ Log"]),
        wide=dict(
            tiles=[
                ("Spent this month", "RM 860", None),
                ("Budget left", "RM 1,240", None),
                ("Spent today", "RM 12.00", None),
            ],
            btns=["+ Log", "Activity"],
        ),
    ),
    "pet": dict(
        name="Pet",
        eyebrow="Pet companion",
        badge="😸 Happy",
        hero="Mochi",
        hero_sp=24,
        sub="",
        hbar=None,
        flat=True,
        small=dict(
            tiles=[("🍗 Hunger", "80%", 80), ("💗 Joy", "88%", 88), ("⚡ Energy", "64%", 64)],
            btns=["🍗 Feed"],
        ),
        wide=dict(
            tiles=[("🍗 Hunger", "80%", 80), ("💗 Joy", "88%", 88), ("⚡ Energy", "64%", 64)],
            btns=["🍗 Feed", "🤍 Pet"],
        ),
    ),
    "daily": dict(
        name="Today",
        eyebrow="Today's focus",
        badge="😊",
        hero="3/5",
        hero_sp=28,
        sub="Next: 🧘 Stretch",
        hbar=60,
        small=dict(tiles=[], btns=["✓ Check in"]),
        wide=dict(
            tiles=[("💧 Water", "4 / 8", 50), ("✈️ Trip", "3 days", None)], btns=["✓ Check in", "💧 +1 Water"]
        ),
    ),
    "schedule": dict(
        name="Schedule",
        eyebrow="Up next",
        badge="In 45m",
        hero="⏰ Gym",
        hero_sp=22,
        sub="Today · 19:30",
        hbar=None,
        small=dict(tiles=[("💊 Vitamin D", "21:00", None)], btns=["⏰ Alarms"]),
        wide=dict(
            tiles=[("⏰ Gym", "19:30", None), ("💊 Vitamin D", "21:00", None), ("✈️ Trip", "3 days", None)],
            btns=["💊 Take", "⏰ Alarms"],
        ),
    ),
    "partner": dict(
        name="Partner",
        eyebrow="Partner",
        badge="1.2 km away",
        hero="Jen",
        hero_sp=24,
        sub="● Online · 📍 Home",
        hbar=None,
        small=dict(tiles=[("🔋 82%", "⛅ 29°", None)], btns=["💗 Send heart"]),
        wide=dict(
            tiles=[("🔋 Battery", "82%", None), ("Weather", "⛅ 29°", None), ("🚶 Moving", "Still", None)],
            btns=["💗 Send heart", "💬 Chat"],
        ),
    ),
}
# file suffix per size: which of the two is the "default" name (the old ids are kept: *_small is 2×2, *_wide 4×2)
FILES = {
    "finance": {"small": "widget_finance", "wide": "widget_finance_wide"},
    "pet": {"small": "widget_pet", "wide": "widget_pet_wide"},
    "daily": {"small": "widget_daily_small", "wide": "widget_daily"},
    "schedule": {"small": "widget_schedule_small", "wide": "widget_schedule"},
    "partner": {"small": "widget_partner_small", "wide": "widget_partner"},
}


def vis(on):
    return "" if on else ' android:visibility="gone"'


def tile(i, t, flat, on, first):
    label, value, bar = t if t else ("", "", None)
    style = "WidgetStat" if flat else "WidgetTile"
    mt = "" if first else ' android:layout_marginTop="6dp"'
    return f"""            <LinearLayout android:id="@+id/p{i}" style="@style/{style}"{mt}{vis(on)}>
                <LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:gravity="center_vertical" android:orientation="horizontal">
                    <TextView android:id="@+id/k{i}" style="@style/WidgetTileLabel" android:text="{label}" />
                    <TextView android:id="@+id/v{i}" style="@style/WidgetTileValue" android:text="{value}" />
                </LinearLayout>
                <ProgressBar android:id="@+id/bar{i}" style="@style/WidgetBar" android:progress="{bar or 0}"{vis(bar is not None)} />
            </LinearLayout>"""


def hero_block(s, indent):
    p = " " * indent
    return f"""{p}<TextView android:id="@+id/hero" style="@style/WidgetHero" android:textSize="{s["hero_sp"]}sp" android:text="{s["hero"]}" />
{p}<TextView android:id="@+id/sub" style="@style/WidgetSub" android:text="{s["sub"]}"{vis(bool(s["sub"]))} />
{p}<ProgressBar android:id="@+id/hbar" style="@style/WidgetBar" android:layout_marginTop="8dp" android:progress="{s["hbar"] or 0}"{vis(s["hbar"] is not None)} />"""


def esc(t):
    return t.replace("'", "\\'")


def layout(key, size):
    s, z = SPECS[key], SPECS[key][size]
    flat = s.get("flat", False)
    tiles = "\n".join(
        tile(i, z["tiles"][i - 1] if i <= len(z["tiles"]) else None, flat, i <= len(z["tiles"]), i == 1)
        for i in (1, 2, 3)
    )
    btn2 = z["btns"][1] if len(z["btns"]) > 1 else ""
    shown = vis(bool(z["tiles"]))
    weight = "" if size == "small" else 'android:layout_weight="1.1" '
    top = 'android:layout_marginTop="8dp" ' if size == "small" else ""
    tiles_attrs = f'{weight}{top}android:orientation="vertical"{shown}'
    if size == "small":
        body = f"""        <LinearLayout
            android:id="@+id/rows"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:orientation="vertical">
{hero_block(s, 12)}
            <LinearLayout android:id="@+id/tiles" android:layout_width="match_parent" android:layout_height="wrap_content" {tiles_attrs}>
{tiles}
            </LinearLayout>
        </LinearLayout>"""
    else:
        body = f"""        <LinearLayout
            android:id="@+id/rows"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:gravity="center_vertical"
            android:orientation="horizontal">
            <LinearLayout android:layout_width="0dp" android:layout_height="wrap_content" android:layout_weight="1" android:orientation="vertical">
{hero_block(s, 16)}
            </LinearLayout>
            <LinearLayout android:id="@+id/tiles" android:layout_width="0dp" android:layout_height="wrap_content" android:layout_marginLeft="12dp" {tiles_attrs}>
{tiles}
            </LinearLayout>
        </LinearLayout>"""
    dims = "2×2" if size == "small" else "4×2"
    return f"""<?xml version="1.0" encoding="utf-8"?>
<!-- Meowfee · {s["name"]} ({dims}). Generated with the others: the same ids in every widget (BaseWidget
     themes them: Kinari light / Evening Kissaten dark / holiday accent). Eyebrow and badge, a hero
     figure with its line and bar, surface tiles, then the action pills. The sample text is the
     preview in the widget picker on Android 12+ (android:previewLayout). -->
<LinearLayout {A}
    android:id="@+id/root"
    style="@style/WidgetCard">
    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:gravity="center_vertical"
        android:orientation="horizontal">
        <TextView android:id="@+id/title" style="@style/WidgetEyebrow" android:text="{s["eyebrow"]}" />
        <TextView android:id="@+id/badge" style="@style/WidgetBadge" android:text="{s["badge"]}" />
    </LinearLayout>
    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_marginTop="6dp"
        android:layout_weight="1"
        android:gravity="center_vertical"
        android:orientation="vertical">
        <TextView
            android:id="@+id/empty"
            style="@style/WidgetSub"
            android:gravity="center"
            android:text="Open Meowfee to sign in"
            android:textSize="13sp"
            android:visibility="gone" />
{body}
    </LinearLayout>
    <LinearLayout
        android:id="@+id/actions"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="10dp"
        android:orientation="horizontal">
        <TextView android:id="@+id/btn1" style="@style/WidgetBtn" android:text="{z["btns"][0]}" />
        <TextView android:id="@+id/btn2" style="@style/WidgetBtnSoft" android:layout_marginLeft="8dp" android:text="{btn2}"{vis(bool(btn2))} />
    </LinearLayout>
</LinearLayout>
"""


# ── the picker's picture on Android < 12 ─────────────────────────────────────
def rect(x, y, w, h, color, r, stroke=None):
    st = f'<stroke android:width="1dp" android:color="{stroke}" />' if stroke else ""
    return (
        f'    <item android:left="{x:g}dp" android:top="{y:g}dp" android:width="{w:g}dp" android:height="{h:g}dp" '
        f'android:gravity="left|top">\n        <shape><solid android:color="{color}" />{st}'
        f'<corners android:radius="{r:g}dp" /></shape>\n    </item>'
    )


def preview(key, size):
    s, z = SPECS[key], SPECS[key][size]
    W, H, P = (140 if size == "small" else 290), 140, 14
    out = [rect(0, 0, W, H, L["card"], 20, L["stroke"])]
    out.append(rect(P, P + 2, 56, 5, L["muted"], 3))  # eyebrow
    out.append(rect(W - P - 38, P - 2, 38, 14, L["badge"], 7))  # badge
    col_w = W - 2 * P if size == "small" else (W - 2 * P - 12) / 2.1
    y = P + 22
    hero_h = 10 + (s["hero_sp"] - 22) / 2
    out.append(rect(P, y, min(col_w * 0.62, 84), hero_h, L["ink"], 4))  # hero figure
    y += hero_h + 6
    if s["sub"]:
        out.append(rect(P, y, col_w * 0.55, 5, L["muted"], 3))
        y += 10
    if s["hbar"] is not None:
        out.append(rect(P, y, col_w, 5, L["track"], 3))
        out.append(rect(P, y, col_w * s["hbar"] / 100, 5, L["accent"], 3))
        y += 10
    if size == "small":
        ty = y + 2
        tx, tw = P, W - 2 * P
    else:
        ty, tx = P + 20, P + col_w + 12
        tw = W - P - tx
    th = 13 if s.get("flat") else 17
    for _label, _value, bar in z["tiles"]:
        if ty + th > H - P - 26:
            break
        if not s.get("flat"):
            out.append(rect(tx, ty, tw, th, L["surface"], 8))
        pad = 0 if s.get("flat") else 6
        out.append(rect(tx + pad, ty + (3 if s.get("flat") else 6), tw * 0.42, 4, L["muted"], 2))
        out.append(
            rect(tx + tw - pad - tw * 0.24, ty + (2 if s.get("flat") else 5), tw * 0.24, 6, L["ink"], 3)
        )
        if bar is not None:
            out.append(rect(tx + pad, ty + th - 4, tw - 2 * pad, 3, L["track"], 2))
            out.append(rect(tx + pad, ty + th - 4, (tw - 2 * pad) * bar / 100, 3, L["accent"], 2))
        ty += th + 4
    by, bw = H - P - 22, W - 2 * P
    if len(z["btns"]) > 1:
        half = (bw - 8) / 2
        out.append(rect(P, by, half, 22, L["accent"], 11))
        out.append(rect(P + half + 8, by, half, 22, L["surface"], 11, L["stroke"]))
    else:
        out.append(rect(P, by, bw, 22, L["accent"], 11))
    dims = "2×2" if size == "small" else "4×2"
    return (
        f'<?xml version="1.0" encoding="utf-8"?>\n<!-- The picker\'s picture of Meowfee · {s["name"]} ({dims}) on '
        f"Android &lt; 12; 12+ draws layout/{FILES[key][size]}.xml itself. Generated with the layouts. -->\n"
        f"<layer-list {A}>\n" + "\n".join(out) + "\n</layer-list>\n"
    )


for key in SPECS:
    for size in ("small", "wide"):
        name = FILES[key][size]
        (RES / "layout" / f"{name}.xml").write_text(esc(layout(key, size)))
        prev = name.replace("widget_", "widget_preview_")
        (RES / "drawable" / f"{prev}.xml").write_text(preview(key, size))
print("ok")
