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
//   - Row icons: icon: "<icon name>" (see app/icons.js ICON_NAMES) or emoji: x.emoji
//     for something the user picked. lead: <node> for anything else (avatar, chart).
//   - Strings are plain English; add 中文 / Melayu for each new one to
//     core/i18n-kit.js.
//   - Keep data and calculations untouched; the kit is presentation only.
import { toolPath } from "../app/sections.js";
import { h, sheet, pageScope } from "../core.js";
import { catArt } from "./brand.js";
import { toolIcon, hasIcon, currentIconStyle } from "../app/icons.js";

// ── icons ─────────────────────────────────────────────────────────────────────

/**
 * An icon in the user's style (line, soft colour tile or emoji).
 * name: an icon from app/icons.js; emoji: what to show in the emoji style (defaults
 * to the icon's own); cat: soft-colour group ("us", "together", "body", "words",
 * "day", "play"). Unknown names fall back to the emoji.
 */
export function kicon(name, { emoji, cat = "together", label } = {}) {
  const el = toolIcon(hasIcon(name) ? name : "", emoji || "", { cat });
  el.classList.add("k-ic");
  if (label) { el.removeAttribute("aria-hidden"); el.setAttribute("role", "img"); el.setAttribute("aria-label", label); }
  return el;
}
/**
 * A small icon inside a control (a chevron, the + on a button, a segment's icon): in
 * the soft-colour style it is drawn as a plain line icon, a tile would be too busy.
 */
export function glyph(name, opts = {}) {
  if (currentIconStyle() !== "soft" || !hasIcon(name)) return kicon(name, opts);
  const el = toolIcon(name, "", { style: "line" });
  el.classList.add("k-ic");
  return el;
}
// What goes in a row's or tile's icon slot: an icon name, the user's own emoji, or a node.
function leadOf({ icon, emoji, lead, cat }) {
  if (lead instanceof Node) return lead;
  if (icon) return kicon(icon, { cat });
  if (emoji) return h("span.k-emoji", { "aria-hidden": "true" }, emoji);
  return null;
}

// ── navigation ────────────────────────────────────────────────────────────────
const MAX_TABS = 4;            // + More = 5, the most a phone row holds comfortably
// Tools live under #/<section>/<tool> (app/sections.js); a place of its own (the community) can set its own address.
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
  const run = () => {
    if (mode === "back") return history.back();
    restore = null;
    const old = location.href, st = { kitUp: up };
    if (mode === "replace") history.replaceState(st, "", url); else history.pushState(st, "", url);
    dispatchEvent(new HashChangeEvent("hashchange", { oldURL: old, newURL: location.href }));
  };
  // A sheet that is closing still owns a history entry for a moment; go after it.
  if (history.state?.meowfeeLayer) {
    let done = false;
    const once = () => { if (done) return; done = true; removeEventListener("popstate", once); setTimeout(run, 0); };
    addEventListener("popstate", once);
    setTimeout(once, 350);
  } else run();
}

/**
 * Open a section of a tool from anywhere inside it (a card's "See all", a tip, the
 * More list). Pushes history, so Back returns here. mode "replace" for lateral moves.
 */
export function go(tool, key, sections = null, { mode = "push" } = {}) {
  const home = sections ? visible(sections)[0].key : null;
  const here = location.hash.slice(base(tool).length + 1).split("/")[0] || null;
  navigate(urlOf(tool, key, home), mode, mode === "replace" ? upOf() : !here || here === home);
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
  const bar = h("nav.k-tabs" + (items.length > 5 ? ".scroll" : ""), { "aria-label": "Sections" },
    h("div.k-tabs-row", { role: "tablist", onkeydown: onKey },
      items.map((s) => {
        const on = s.key === current;
        return h("button.k-tab", {
          type: "button", role: "tab", id: `k-tab-${tool}-${s.key}`, "aria-selected": String(on), "aria-controls": "k-panel", tabindex: on ? "0" : "-1",
          onclick: () => {
            if (on && !(s.key === "more" && !location.hash.endsWith("/more"))) return;
            tabFocus = true;
            if (s.key === home) navigate(base(tool), upOf() === true ? "back" : "replace");
            else if (s.key === "more" && upOf() === "more") navigate(`${base(tool)}/more`, "back");
            else if (current === home) navigate(urlOf(tool, s.key, home), "push", true);
            else navigate(urlOf(tool, s.key, home), "replace");
          },
        }, h("span.k-tab-i", kicon(s.icon, { emoji: s.emoji, cat: s.cat })), h("span.k-tab-l", s.tab || s.label));
      })));
  requestAnimationFrame(() => {
    const on = bar.querySelector("[aria-selected=true]");
    if (bar.classList.contains("scroll") && on) bar.querySelector(".k-tabs-row").scrollLeft = on.offsetLeft - 24;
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
export function toolPage({ tool, sections, current, tabs = MAX_TABS, banners = null, action = null, cls = "" }, ...content) {
  const all = visible(sections), pages = all.filter((s) => !s.open);
  const fitsAll = all.length <= MAX_TABS + 1 && !all.some((s) => s.open);
  const tabbed = fitsAll ? all : pages.slice(0, tabs);
  const rest = fitsAll ? [] : all.filter((s) => !tabbed.includes(s));
  const inMore = rest.some((s) => s.key === current);
  const items = rest.length ? [...tabbed, { key: "more", label: "More", icon: "grid" }] : tabbed;
  const sel = inMore ? "more" : current;
  const sec = all.find((s) => s.key === current);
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

/**
 * A segmented control: 2–5 views of the same thing. options: [[value, label, icon?], …].
 * Arrow keys move the choice (radio group). Many options scroll sideways.
 */
export function segmented(options, value, onChange, { label = "View", small = false, cls = "" } = {}) {
  // Show the new choice straight away (callers that redraw anyway don't mind), then tell them.
  const pick = (v) => {
    if (v === value) return;
    value = v;
    el.querySelectorAll(".k-seg-b").forEach((b, i) => { const on = options[i][0] === v; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; });
    onChange(v);
  };
  const onKey = (e) => {
    const i = options.findIndex(([v]) => v === value);
    const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    const next = options[(to + options.length) % options.length][0];
    segFocus = label;
    pick(next);
  };
  const el = h("div.k-seg" + (options.length > 5 ? ".scroll" : "") + (small ? ".small" : "") + (cls ? "." + cls : ""), { role: "radiogroup", "aria-label": label, onkeydown: onKey },
    options.map(([v, l, ic]) => h("button.k-seg-b", {
      type: "button", role: "radio", "aria-checked": String(v === value), tabindex: v === value ? "0" : "-1", onclick: () => pick(v),
    }, ic ? glyph(ic) : null, h("span", l))));
  if (segFocus === label) requestAnimationFrame(() => { segFocus = null; el.querySelector("[aria-checked=true]")?.focus({ preventScroll: true }); });
  return el;
}
let segFocus = null;

const monthLabelOf = (mk) => { const [y, m] = mk.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString([], { month: "long", year: "numeric" }); };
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
    h("div.k-month-l", h("b", label || monthLabelOf(value)),
      value !== now ? h("button.k-month-now", { type: "button", onclick: () => onChange(now) }, "This month") : null),
    h("button.k-month-b.next", { type: "button", onclick: () => onChange(shift(value, 1)), "aria-label": "Next month", disabled: !future && value >= now }, glyph("chevron")));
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
