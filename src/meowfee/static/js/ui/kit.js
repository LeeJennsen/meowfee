// ui/kit — the standard tool page. Every Life tool is built from these pieces so
// navigation, headers, lists, numbers, empty states and the add button look and
// behave the same everywhere, and every icon follows Settings → Appearance → Icons.
// Styles: css/kit.css (k-* classes; it uses the theme tokens, so looks, dark mode,
// density, corners and text size all apply).
//
// ── THE NAVIGATION STANDARD ────────────────────────────────────────────────────
// (Why: Material 3 tabs and Apple's segmented-control guidance both cap a row of
//  sibling destinations at about five; NN/g: one row of tabs only, never two rows,
//  the selected tab clearly marked; finance apps (Monzo, YNAB, Copilot) keep four
//  or five top-level places and push everything else one level down. Full notes:
//  docs/ui-kit.md.)
//
//  1. The global top bar stays the tool's title and back arrow. Tools never draw a
//     second title bar, prev/next arrows or a grid behind their title.
//  2. A tool with several sections gets ONE tab bar under the top bar: toolNav().
//     At most 4 tabs + "More" (the first tab is the tool's home). Sections beyond
//     that live in the More list (grouped rows: icon, name, one line, chevron),
//     one tap away. A tool with 2–5 sections shows them all as tabs, no More.
//  3. Each section has its own URL: #/<area>/<tool>/<section>. Back always works:
//       tab → tab      lateral: replaces history (tabs never pile up), but a tab
//                      left from home comes back home on Back (Android model);
//       More → section / a link inside a page to another section: drill-in,
//                      pushes history; Back returns to where you were, with the
//                      scroll position you left.
//     Use go(tool, key) for links between sections, never location.hash by hand.
//  4. Inside a section, switching between views of the same thing (spending /
//     income, 3 / 6 / 12 months, mine / ours) is a segmented() control: 2–5
//     options, no history. Filters with many values are <select>s, not chips.
//  5. One primary action per page: fab() (bottom right, icon + label). Anything
//     else is a card action (card({ action })) or a row's trailing button.
//  6. Secondary detail is folded with disclosure(), never a second page.
//  7. Icons in tool screens come from kicon() (line / soft colour / emoji, the
//     user's choice). Emoji only appear as icons when the user picked "Classic
//     emoji" — or as content the user chose (a category's emoji, a goal's emoji).
//     Headings, buttons and tabs carry no emoji.
//
// ── CONVERTING A TOOL (recipe) ────────────────────────────────────────────────
//   import { toolPage, card, list, row, stats, stat, empty, fab, segmented,
//            monthSwitch, disclosure, banner, kicon, keep, go } from "../ui/kit.js";
//
//   const SECTIONS = [                         // first = home; first 4 become tabs
//     { key: "today",   label: "Today",   icon: "water" },
//     { key: "history", label: "History", icon: "report", desc: "Last weeks and months" },
//     { key: "goals",   label: "Goals",   icon: "target" },
//   ];
//   export async function water(params, state, draw) {     // render(params, state, draw) as before
//     keep("water", state, ["month"]);         // carry these state keys across sections
//     const key = sectionKey(params, SECTIONS);  // "today" when the URL has none
//     return toolPage({ tool: "water", sections: SECTIONS, current: key, action: fab({ label: "Add a drink", onclick }) },
//       card({ title: "Today", action: { label: "Edit", onclick } },
//         stats([stat("Streak", "4 days"), stat("Average", "1.8 L")]),
//         list(items.map((x) => row({ icon: "cup", title: x.name, sub: x.when, value: "250 ml", onclick: () => edit(x) })))),
//       items.length ? null : empty({ icon: "water", title: "No drinks yet", text: "Tap Add to log your first.", action: { label: "Add a drink", onclick } }));
//   }
//   - Headings: card titles (h3) only; toolPage draws the section heading for More
//     sections. No h2 inside a tool, no emoji in titles.
//   - Small icons inside controls (a + on a button, an icon-btn) use glyph(name):
//     like kicon(), but never a soft-colour tile.
//   - Row icons: icon: "<icon name>" (see ui/primitives/icons.js ICON_NAMES) or emoji: x.emoji
//     for something the user picked. lead: <node> for anything else (avatar, chart).
//   - Strings are plain English; add 中文 / Melayu for each new one to
//     core/i18n-kit.js.
//   - Keep data and calculations untouched; the kit is presentation only.
import { toolPath } from "./shell/sections.js";
import { navigate as shellNavigate, back as shellBack } from "./shell/history.js";
import { h, sheet, pageScope } from "../core.js";
import { catArt } from "./brand.js";
import { kicon, glyph } from "./primitives/icons.js";
export { kicon, glyph };

// ── icons ─────────────────────────────────────────────────────────────────────

// What goes in a row's or tile's icon slot: an icon name, the user's own emoji, or a node.
function leadOf({ icon, emoji, lead, cat }) {
  if (lead instanceof Node) return lead;
  if (icon) return kicon(icon, { cat });
  if (emoji) return h("span.k-emoji", { "aria-hidden": "true" }, emoji);
  return null;
}

// ── navigation ────────────────────────────────────────────────────────────────
const MAX_TABS = 4;            // + More = 5, the most a phone row holds comfortably
// Tools live under #/<section>/<tool> (ui/shell/sections.js); a place of its own (the community) can set its own address.
const BASES = {};
export const setToolBase = (tool, url) => { BASES[tool] = url; };
const base = (tool) => BASES[tool] || toolPath(tool);
const urlOf = (tool, key, home) => (key && key !== home ? `${base(tool)}/${key}` : base(tool));
const visible = (sections) => sections.filter((s) => !s.show || s.show());

/** The section in the URL (params[0]), or the first (home) section. */
export function sectionKey(params, sections) {
  const all = visible(sections);
  return all.some((s) => s.key === params?.[0]) ? params[0] : all[0].key;
}

// Scroll positions per page, so Back lands where you left off.
const positions = new Map();
let restore = null, fromHash = "", tick = 0, shown = "";
addEventListener("scroll", () => {
  if (tick) return;
  tick = requestAnimationFrame(() => { tick = 0; positions.set(location.hash, scrollY); });
}, { passive: true });
// Only a real Back to another page restores that page's place. Closing a sheet also pops a
// history entry, but the page stays the same: it must keep where you are, not jump back to
// a position saved earlier (or the top) on the next redraw.
addEventListener("popstate", () => {
  if (location.hash === shown) { restore = null; return; }
  restore = { hash: location.hash, y: positions.get(location.hash) ?? 0 };
});
addEventListener("hashchange", (e) => { fromHash = e.oldURL ? new URL(e.oldURL).hash : ""; });

// History entries made here carry kitUp: where Back goes — true: the tool's home,
// "more": the More list, false: some other section.
const upOf = () => history.state?.kitUp;
function navigate(url, mode, up = upOf()) {
  if (url === location.hash && mode !== "back") return;
  positions.set(location.hash, scrollY);
  if (mode === "back") return shellBack();
  restore = null;
  shellNavigate(url, { replace: mode === "replace", state: { kitUp: up } });
}

/**
 * Open a section of a tool from anywhere inside it (a card's "See all", a tip, the
 * More list). Pushes history, so Back returns here. mode "replace" for lateral moves.
 */
export function go(tool, key, sections = null, { mode = "push" } = {}) {
  const home = sections ? visible(sections)[0].key : null;
  const here = location.hash.slice(base(tool).length + 1).split("/")[0] || null;
  const target = sections?.find((s) => s.key === key);
  // Into a section from its own tab: Back (and the ‹ crumb) return to that tab.
  const up = mode === "replace" ? upOf() : target?.parent && target.parent === (here || home) ? target.parent : !here || here === home;
  navigate(urlOf(tool, key, home), mode, up);
}

/**
 * Keep some of a tool's state (a chosen month, a filter) while you move between its
 * sections. Call first thing in render: keep("budget", state, ["month", "scope"]).
 */
const kept = {};
export function keep(tool, state, keys) {
  const prev = kept[tool];
  if (prev && prev !== state && fromHash.startsWith(base(tool))) for (const k of keys) if (state[k] === undefined && prev[k] !== undefined) state[k] = prev[k];
  kept[tool] = state;
  return state;
}

let tabFocus = false;   // the tab bar had focus: give it back after the page redraws
function tabBar(tool, items, current, home) {
  const onKey = (e) => {
    const tabs = [...e.currentTarget.querySelectorAll("[role=tab]")], i = tabs.indexOf(document.activeElement);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to == null || i < 0) return;
    e.preventDefault();
    const t = tabs[(to + tabs.length) % tabs.length];
    tabs.forEach((x) => x.setAttribute("tabindex", x === t ? "0" : "-1"));
    t.focus();
  };
  // The same pill bar as every main section (ui/primitives/subnav), as tabs: arrow keys move
  // between them and each one controls the panel below.
  const bar = h("nav.k-tabs.subnav", { "aria-label": "Sections" },
    h("div.k-tabs-row.subnav-row", { role: "tablist", onkeydown: onKey },
      items.map((s) => {
        const on = s.key === current;
        return h("button.k-tab.subnav-pill", {
          type: "button", role: "tab", id: `k-tab-${tool}-${s.key}`, "aria-selected": String(on), "aria-controls": "k-panel", tabindex: on ? "0" : "-1",
          onclick: () => {
            if (on && !(s.key === "more" && !location.hash.endsWith("/more"))) return;
            tabFocus = true;
            if (s.key === home) navigate(base(tool), upOf() === true ? "back" : "replace");
            else if (s.key === "more" && upOf() === "more") navigate(`${base(tool)}/more`, "back");
            else if (current === home) navigate(urlOf(tool, s.key, home), "push", true);
            else navigate(urlOf(tool, s.key, home), "replace");
          },
        }, h("span.k-tab-l", s.tab || s.label));
      })));
  requestAnimationFrame(() => {
    const on = bar.querySelector("[aria-selected=true]");
    const row = bar.querySelector(".k-tabs-row");
    if (on && row.scrollWidth > row.clientWidth) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
    if (tabFocus && on) { tabFocus = false; on.focus({ preventScroll: true }); }
  });
  return bar;
}

/** Grouped rows for the sections that don't fit as tabs (the More page). */
// `home` is the tool's first section: the More list only gets the sections that didn't
// fit as tabs, so its own first item must not be mistaken for the home page.
export function moreList(tool, sections, current = null, home = null) {
  const all = visible(sections);
  const groups = [];
  for (const s of all) {
    const g = s.group || "";
    let grp = groups.find((x) => x.name === g);
    if (!grp) groups.push((grp = { name: g, items: [] }));
    grp.items.push(s);
  }
  return h("div.k-more-list", groups.map((g) => h("section.k-group",
    g.name ? h("h3.k-group-title", g.name) : null,
    list(g.items.map((s) => row({
      icon: s.icon, cat: s.cat, title: s.label, sub: s.desc, chevron: true, current: s.key === current,
      onclick: s.open ? s.open : () => navigate(urlOf(tool, s.key, home), "push", "more"),
    }))))));
}

/**
 * A whole tool page: the tab bar, a heading for sections reached through More,
 * optional banners, the content and the page's one primary action.
 *   sections: [{ key, label, tab?, icon, emoji?, cat?, desc?, group?, show?(), open?() }]
 *     tab: a shorter label for the tab bar (≤ 9 letters fits a phone).
 *     open(): a "section" that is really a sheet (e.g. Settings): listed under More only.
 *   tabs: how many sections are tabs (default 4; all of them if there are ≤ 5).
 *   current: the section on screen, or "more" for the More list.
 */
export function toolPage({ tool, sections, current, tabs = MAX_TABS, tabKeys = null, banners = null, action = null, cls = "" }, ...content) {
  const all = visible(sections), pages = all.filter((s) => !s.open);
  const sec = all.find((s) => s.key === current);
  // tabKeys: exactly these sections are the tabs, no More. Every other section names its
  // tab (`parent`): that tab stays lit and a ‹ crumb above the section goes back to it.
  const hub = tabKeys ? all.find((s) => s.key === sec?.parent) : null;
  const fitsAll = !tabKeys && all.length <= MAX_TABS + 1 && !all.some((s) => s.open);
  const tabbed = tabKeys ? tabKeys.map((k) => all.find((s) => s.key === k)).filter(Boolean) : fitsAll ? all : pages.slice(0, tabs);
  const rest = tabKeys || fitsAll ? [] : all.filter((s) => !tabbed.includes(s));
  const inMore = rest.some((s) => s.key === current);
  const items = rest.length ? [...tabbed, { key: "more", label: "More", icon: "grid" }] : tabbed;
  const sel = inMore ? "more" : hub ? hub.key : current;
  const arrived = shown !== location.hash;
  shown = location.hash;
  if (restore && (restore.hash !== location.hash || !arrived)) restore = null; // a redraw of the same page keeps its place
  if (restore) {
    const { y } = restore; restore = null;
    let n = 0;
    const tryScroll = () => { if (document.documentElement.scrollHeight - innerHeight >= y - 2 || ++n > 40) scrollTo(0, y); else requestAnimationFrame(tryScroll); };
    requestAnimationFrame(tryScroll);
  }
  const page = h("div.k-page" + (cls ? "." + cls : ""),
    all.length > 1 ? tabBar(tool, items, sel, all[0].key) : null,
    h("div.k-panel", { id: "k-panel", role: all.length > 1 ? "tabpanel" : null, "aria-labelledby": all.length > 1 ? `k-tab-${tool}-${sel}` : null },
      hub && sec ? h("header.k-head",
        h("button.k-crumb", { type: "button", onclick: () => navigate(urlOf(tool, hub.key, all[0].key), upOf() === hub.key ? "back" : "replace") },
          glyph("back", { cat: sec.cat }), hub.label),
        h("h2.k-title", kicon(sec.icon, { emoji: sec.emoji, cat: sec.cat }), sec.label),
        sec.desc ? h("p.k-sub", sec.desc) : null) : null,
      inMore && sec ? h("header.k-head",
        h("button.k-crumb", { type: "button", onclick: () => navigate(`${base(tool)}/more`, upOf() === "more" ? "back" : "replace") },
          glyph("back", { cat: sec.cat }), "More"),
        h("h2.k-title", kicon(sec.icon, { emoji: sec.emoji, cat: sec.cat }), sec.label),
        sec.desc ? h("p.k-sub", sec.desc) : null) : null,
      banners, current === "more" ? moreList(tool, rest, null, all[0]?.key) : content));
  // One primary action per page: when an empty state already offers the same
  // button ("Add a medicine"), don't show it a second time at the bottom.
  const label = action?.getAttribute?.("aria-label");
  const dup = label && [...page.querySelectorAll(".k-empty > .btn")].some((b) => b.textContent.trim() === label);
  if (action && !dup) page.append(action);
  return page;
}

// ── page pieces ───────────────────────────────────────────────────────────────

/** A heading inside a page (rarely needed: cards carry their own titles). */
export function header({ title, icon, emoji, sub, action } = {}) {
  return h("header.k-head", h("div.k-head-row", h("h2.k-title", leadOf({ icon, emoji }), title), actionBtn(action)), sub ? h("p.k-sub", sub) : null);
}

// A card's or header's trailing action: { label, onclick, icon? } or a ready node.
function actionBtn(a) {
  if (!a) return null;
  if (a instanceof Node) return a;
  return h("button.k-act", { type: "button", onclick: a.onclick, "aria-label": a.aria || null }, a.icon ? glyph(a.icon) : null, a.label, a.icon ? null : glyph("chevron"));
}

/**
 * A card: optional title row (icon, title, small note, one action) then content.
 *   card({ title: "Recent", icon: "receipt", note: "May", action: { label: "See all", onclick } }, ...kids)
 *   tone: "warn" | "bad" | "good" for a tinted card.
 */
export function card({ title, icon, emoji, note, action, tone, cls, id } = {}, ...kids) {
  return h("section.card.k-card" + (tone ? ".k-" + tone : "") + (cls ? "." + cls : ""), { id: id || null },
    title || action ? h("div.k-card-head",
      h("h3.k-card-title", leadOf({ icon, emoji }), h("span", title || "")),
      note ? h("small.k-note", note) : null,
      actionBtn(action)) : null,
    kids);
}

/** A list of row()s. */
export const list = (rows, { cls } = {}) => h("ul.k-list" + (cls ? "." + cls : ""), rows);

/**
 * One list row: icon slot, title and subtitle, then a value and/or chevron.
 *   row({ icon | emoji | lead, title, sub, value, valueSub, tone: "in"|"out"|"muted",
 *         badge, trailing, chevron, onclick | href, current })
 *   sub may be a string or nodes (e.g. a progress bar under the text).
 */
export function row({ icon, emoji, lead, cat, title, sub, extra, value, valueSub, tone, badge, trailing, chevron, onclick, href, current, cls, label } = {}) {
  const main = [
    leadOf({ icon, emoji, lead, cat }) ? h("span.k-lead", leadOf({ icon, emoji, lead, cat })) : null,
    h("span.k-text", h("b.k-row-title", title, badge ? [" ", badge] : null), sub ? h("small.k-row-sub", sub) : null, extra || null),
    value != null || valueSub ? h("span.k-val" + (tone ? ".k-" + tone : ""), value != null ? h("b", value) : null, valueSub ? h("small", valueSub) : null) : null,
    chevron ? h("span.k-chev", glyph("chevron")) : null,
  ];
  const inner = href ? h("a.k-row-main", { href, "aria-current": current ? "page" : null }, main)
    : onclick ? h("button.k-row-main", { type: "button", onclick, "aria-label": label || null, "aria-current": current ? "page" : null }, main)
      : h("div.k-row-main", main);
  return h("li.k-row" + (cls ? "." + cls : "") + (current ? ".on" : ""), inner, trailing ? h("span.k-trail", trailing) : null);
}

/** Number tiles in a row: stats([stat("Spent", "RM 120", { sub: "▲ 4%", tone: "out" }), …]). */
export const stats = (tiles, { cols } = {}) => h("div.kpis.k-stats" + (cols === 2 ? ".two" : ""), tiles);
export function stat(label, value, { sub, tone, onclick, icon } = {}) {
  const v = String(value ?? "—");
  const size = v.length > 15 ? ".xlong" : v.length > 10 ? ".long" : "";
  const body = [h("small", icon ? glyph(icon) : null, label), h("b", v), sub ? h("span", sub) : null];
  return onclick ? h("button.kpi.k-stat.tap" + (tone ? "." + tone : "") + size, { type: "button", onclick }, body)
    : h("div.kpi.k-stat" + (tone ? "." + tone : "") + size, body);
}

/** Nothing here yet: an icon, one line and one clear action. */
export function empty({ icon = "sparkle", emoji, title, text, action, cat } = {}) {
  return h("div.k-empty" + (cat === false ? "" : ".has-cat"),
    cat === false ? h("span.k-empty-i", leadOf({ icon, emoji })) : catArt(cat || "auto", title || icon),
    title ? h("b", title) : null,
    text ? h("p", text) : null,
    action ? h("button.btn", { type: "button", onclick: action.onclick }, action.icon !== false ? glyph(action.icon || "add") : null, action.label) : null);
}

/** The page's one primary action (bottom right, icon and label). */
export function fab({ label = "Add", icon = "add", onclick } = {}) {
  return h("button.fab.k-fab", { type: "button", onclick, "aria-label": label }, glyph(icon), h("span.k-fab-l", label));
}

export { segmented } from "./primitives/segmented.js";

const monthLabelOf = (mk) => { const [y, m] = mk.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString([], { month: "long", year: "numeric" }); };
const shortLabelOf = (mk) => { const [y, m] = mk.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString([], { month: "short", year: "numeric" }); };
const shift = (mk, n) => { const [y, m] = mk.split("-").map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

/**
 * ‹ May 2026 › with a "This month" shortcut when you've moved away.
 * value: "YYYY-MM"; onChange(newKey). future: allow months after this one.
 */
export function monthSwitch(value, onChange, { future = true, label } = {}) {
  const now = thisMonth();
  return h("div.k-month", { role: "group", "aria-label": "Month" },
    h("button.k-month-b", { type: "button", onclick: () => onChange(shift(value, -1)), "aria-label": "Previous month" }, glyph("back")),
    h("div.k-month-l",
      h("button.k-month-pick", { type: "button", "aria-haspopup": "dialog", "aria-label": `${monthLabelOf(value)}: choose a month or year`,
        onclick: () => monthPicker(value, onChange, { future }) }, h("b", label || shortLabelOf(value)), glyph("chevron-down")),
      value !== now ? h("button.k-month-now", { type: "button", onclick: () => onChange(now) }, "This month") : null),
    h("button.k-month-b.next", { type: "button", onclick: () => onChange(shift(value, 1)), "aria-label": "Next month", disabled: !future && value >= now }, glyph("chevron")));
}

/**
 * Month & Year picker sheet: a year row and a 12-month grid. Tapping a year jumps straight
 * to the same month that year (two taps from anywhere: the label, then the year) and keeps
 * the sheet open to pick a month; tapping a month jumps there and closes. Jump to today too.
 */
export function monthPicker(value, onChange, { future = true } = {}) {
  const now = thisMonth(), nowY = Number(now.slice(0, 4));
  let cur = value, year = Number(value.slice(0, 4));
  const clamp = (mk) => (!future && mk > now ? now : mk);
  const apply = (mk) => { cur = clamp(mk); year = Number(cur.slice(0, 4)); onChange(cur); };
  sheet("Jump to a month", (close) => {
    const box = h("div.k-mpick");
    const draw = () => {
      const first = Math.min(nowY - 6, Number(cur.slice(0, 4))), last = Math.max(nowY + (future ? 1 : 0), Number(cur.slice(0, 4)));
      const years = Array.from({ length: last - first + 1 }, (_, i) => first + i);
      box.replaceChildren(
        h("div.k-mpick-years", { role: "radiogroup", "aria-label": "Year" }, years.map((y) => h("button.k-mpick-y" + (y === year ? ".on" : ""), {
          type: "button", role: "radio", "aria-checked": String(y === year), "data-year": String(y),
          onclick: () => { apply(`${y}-${cur.slice(5, 7)}`); draw(); } }, String(y)))),
        h("div.k-mpick-grid", { role: "group", "aria-label": `Months of ${year}` }, Array.from({ length: 12 }, (_, i) => {
          const mk = `${year}-${String(i + 1).padStart(2, "0")}`;
          return h("button.k-mpick-m" + (mk === cur ? ".on" : "") + (mk === now ? ".now" : ""), {
            type: "button", "aria-pressed": String(mk === cur), disabled: !future && mk > now, "data-month": mk,
            onclick: () => { close(); apply(mk); } }, new Date(year, i, 1).toLocaleDateString([], { month: "short" }));
        })),
        h("button.btn.ghost.block.k-mpick-today", { type: "button", onclick: () => { close(); apply(now); } }, "Jump to today"));
      requestAnimationFrame(() => box.querySelector(".k-mpick-y.on")?.scrollIntoView?.({ block: "nearest", inline: "center" }));
    };
    draw();
    return box;
  }, { label: "Month and year" });
}

/** Fold away secondary detail: disclosure("History & goals", { open, onToggle, sub }, …kids). */
export function disclosure(summary, { open = false, onToggle, sub, icon } = {}, ...kids) {
  return h("details.k-more", { open, ontoggle: onToggle ? (e) => onToggle(e.target.open) : null },
    h("summary", icon ? kicon(icon) : null, h("span.k-more-l", h("b", summary), sub ? h("small", sub) : null), h("span.k-more-chev", glyph("chevron-down"))),
    h("div.k-more-body", kids));
}

/** A one-line notice above the page: banner({ icon: "alert", tone: "warn", text, action: { label, onclick } }). */
export function banner({ icon = "info", tone = "info", text, action } = {}) {
  return h("div.k-banner.k-" + tone, { role: tone === "bad" ? "alert" : "status" },
    kicon(icon), h("span.k-banner-t", text),
    action ? h("button.btn.small.ghost", { type: "button", onclick: action.onclick }, action.label) : null);
}

/** A button with an icon in the user's style. kind: "" (primary), "ghost", "line". */
export function button(label, onclick, { icon, kind = "ghost", small = true, block = false, aria } = {}) {
  return h("button.btn" + (kind ? "." + kind : "") + (small ? ".small" : "") + (block ? ".block" : ""), { type: "button", onclick, "aria-label": aria || null },
    icon ? glyph(icon) : null, label);
}

/** A sheet with a list of choices (for "more actions" menus): choose("Add", [{ icon, label, sub, onclick }]). */
export function choose(title, items) {
  sheet(title, (close) => list(items.map((it) => row({ icon: it.icon, emoji: it.emoji, title: it.label, sub: it.sub, chevron: true, onclick: () => { close(); it.onclick(); } }))));
}

/** A long list drawn in batches: the first `first` items now, then `step` more each time its end
 * comes within about two screens of view (an IntersectionObserver tied to the page, so it ends
 * when you leave). draw(item, i) makes one item's element. `tag`: the box they go in. */
export function incremental(items, draw, { first = 30, step = 30, tag = "div.inc-list" } = {}) {
  const box = h(tag);
  let at = 0, io = null;
  const end = h("div.inc-more", { "aria-hidden": "true" });
  const more = (n) => {
    const frag = document.createDocumentFragment();
    for (const stop = Math.min(items.length, at + n); at < stop; at++) frag.append(draw(items[at], at));
    if (end.isConnected) end.before(frag); else box.append(frag);
    if (at >= items.length) { io?.disconnect(); end.remove(); return; }
    // still near the screen after this batch (a tall screen): look again
    if (io) { io.unobserve(end); io.observe(end); }
  };
  more(first);
  if (at < items.length) {
    box.append(end);
    io = new IntersectionObserver((es) => {
      if (!end.isConnected) return;   // not on the page (yet, or redrawn away): the page's end disconnects it
      if (es.some((e) => e.isIntersecting)) more(step);
    }, { rootMargin: "1200px 0px" });
    pageScope()?.observe(io);
    io.observe(end);
  }
  return box;
}
