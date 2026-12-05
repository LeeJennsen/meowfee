// life/family — Family tree: add your family (parents, partners, children, siblings),
// with photos, dates and places, and see everyone as a tree you can pan and zoom, or as
// a list. Each person shows how they're related to you (mother, cousin, sister-in-law…).
// People belong to a tree (services/family.py), linked by their parents and partners;
// children and siblings follow from those links. You can have several trees, share one
// with friends (admin, edit or view), keep your own copy of a tree, undo changes (trash
// and history), export it (GEDCOM, JSON) and colour the tree by gender, generation,
// branch or living/deceased. Each person can have a phone number, videos and voice
// recordings, and a link to one of your friends. Trees can be imported (Word, GEDCOM, JSON)
// and merged; the tree's logic and layout live in life/familytree.js.
import { h, store, toast, fail, sheet, confirmBox, trustedHTML, esc } from "../core.js";
import { toolPage, sectionKey, empty, button, list as klist, row, choose } from "../ui/kit.js";
import { uploadChatFile, compressImage } from "../chat/media.js";
import { startRecording, voicePlayer } from "../chat/voice.js";
import { clock } from "../chat/format.js";
import { plainIcon } from "../ui/primitives/icons.js";
import { sapi, post as socialPost, chatHref, avatar as friendAvatar } from "../community/shared.js";
import { W, HGT, VGAP, graph, relationsTo, relText, layout, around } from "./familytree.js";
import { api, del, patch, post } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";
import { navigate } from "../ui/shell/history.js";

// A branch picked from Everyone, carried to the tree page (each page starts with fresh state).
let pendingBranch = null;
const SECTIONS = [{ key: "tree", label: "Tree", icon: "tree", cat: "us" }, { key: "list", label: "Everyone", icon: "users", cat: "us" }];
const year = (d) => (d ? String(d).slice(0, 4) : "");
const approxYear = (d, a) => (d ? `${a === "~" ? "c." : a || ""}${year(d)}` : "");
// "<1910" (before), ">2000" (after), "c.1950" (about): years from old family records
const bornYear = (p) => approxYear(p.born, p.born_approx);
// living: "living" | "deceased" | "unknown"; older people only had a death date to go on
const isDead = (p) => p.living === "deceased" || (!p.living && !!p.died);
const lifespan = (p) => {
  const d = p.died ? approxYear(p.died, p.died_approx) : isDead(p) ? "†" : "";
  return p.born || d ? `${bornYear(p) || "?"}${d ? `–${d}` : ""}` : "";
};
const BIG = 600;   // more people than this: show a part of the tree at a time
function ageOf(p) {
  if (!p.born || p.born_approx === "<" || p.born_approx === ">") return null;
  const at = (d) => new Date(d.length === 4 ? `${d}-07-01` : d.length === 7 ? `${d}-15` : d);
  const dead = isDead(p), end = dead && p.died ? at(p.died) : new Date();
  const a = Math.floor((end - at(p.born)) / 31557600000);
  if (!Number.isFinite(a) || a < 0 || a > 130) return null;
  if (dead && p.died) return `lived ${a} years`;
  if (dead || p.living === "unknown") return a > 110 ? null : `would be ${a}`;
  return `${a} years old`;
}

const branchOf = (g, id) => {
  // a person's close family: parents (and their partners), partners, siblings, children (and
  // their partners) and grandchildren. Big trees read better a branch at a time.
  const out = new Set([id]);
  const add = (xs) => xs.forEach((q) => out.add(q));
  const ps = g.parents(id);
  add(ps); ps.forEach((q) => add([...g.partners.get(q)]));
  add([...g.partners.get(id)]); add(g.siblings(id));
  for (const k of g.kids.get(id)) { out.add(k); add([...g.partners.get(k)]); add(g.kids.get(k)); }
  return out;
};
const norm = (t) => String(t || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
const matches = (p, q) => !q || norm([p.name, p.place, p.note, p.about].join(" ")).includes(norm(q));

// Shorten to fit a card: wide (CJK) characters count double.
function fitText(t, units) {
  let n = 0, out = "";
  for (const ch of String(t || "")) { n += /[⺀-鿿가-힯＀-￯]/.test(ch) ? 2 : 1; if (n > units) return out.trimEnd() + "…"; out += ch; }
  return out;
}

// The tree as SVG pieces, each with its box, so only what's on screen is drawn.
function treeParts(people, focus, ctx, opts) {
  const lay = layout(people, focus, opts);
  const { g, x, y } = lay;
  const parts = [];   // { x0, y0, x1, y1, svg, line }
  const line = (cls, d, x0, y0, x1, y1) => parts.push({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1), svg: `<path class="${cls}" d="${d}"/>`, line: true });
  for (const [a, b] of lay.couples) {
    const [l, r] = [a, b].sort((m, n) => x.get(m) - x.get(n)), cy = y.get(l) + HGT / 2;
    line("ft-couple", `M${x.get(l) + W},${cy}H${x.get(r)}`, x.get(l) + W, cy, x.get(r), cy);
  }
  // parents to children: each family's bar sits just above its own children
  lay.families.forEach(({ ps, kids }, i) => {
    if (!ps.length) return;
    const top = Math.max(...ps.map((q) => y.get(q))) + (ps.length === 2 ? HGT / 2 : HGT);
    const from = ps.reduce((s, q) => s + x.get(q) + W / 2, 0) / ps.length;
    const kidTop = Math.min(...kids.map((k) => y.get(k)));
    const mid = kidTop - VGAP / 2 + ((i % 3) - 1) * 6;
    const xs = kids.map((k) => x.get(k) + W / 2), lo = Math.min(from, ...xs), hi = Math.max(from, ...xs);
    line("ft-line", `M${from},${top}V${mid}M${lo},${mid}H${hi}${xs.map((cx, j) => `M${cx},${mid}V${y.get(kids[j])}`).join("")}`, lo, top, hi, kidTop);
  });
  // marriages across families and generations, and parents in another branch: curves
  for (const e of lay.extra) {
    const ax = x.get(e.a) + W / 2, bx = x.get(e.b) + W / 2;
    if (e.kind === "marriage") {
      const ay = y.get(e.a), by = y.get(e.b), lift = Math.min(160, 40 + Math.abs(ax - bx) / 6);
      const cy = Math.min(ay, by) - lift;
      line("ft-xmarry", `M${ax},${ay}C${ax},${cy} ${bx},${cy} ${bx},${by}`, Math.min(ax, bx), cy, Math.max(ax, bx), Math.max(ay, by));
    } else {
      const ay = y.get(e.a) + HGT, by = y.get(e.b), my = (ay + by) / 2;
      line("ft-xparent", `M${ax},${ay}C${ax},${my} ${bx},${my} ${bx},${by}`, ax, ay, bx, by);
    }
  }
  const { rel, colour, state } = ctx;
  for (const p of people) {
    if (!x.has(p.id)) continue;
    const px = x.get(p.id), py = y.get(p.id), r = rel.get(p.id);
    const pic = p.photo ? `<clipPath id="c${p.id}"><circle cx="${px + 30}" cy="${py + HGT / 2}" r="20"/></clipPath><image href="/media/${esc(p.photo)}" x="${px + 10}" y="${py + HGT / 2 - 20}" width="40" height="40" preserveAspectRatio="xMidYMid slice" clip-path="url(#c${p.id})"/>`
      : `<circle cx="${px + 30}" cy="${py + HGT / 2}" r="20" class="ft-av ft-${p.gender || "x"}"/><text x="${px + 30}" y="${py + HGT / 2 + 6}" text-anchor="middle" class="ft-ini">${esc((p.name || "?").trim().charAt(0).toUpperCase())}</text>`;
    const c = colour ? colour.of(p) : "";
    const kids = g.kids.get(p.id).length, hid = lay.hiddenBelow.get(p.id);
    // the fold toggle: under the card, on anyone with children
    const fold = kids ? `<g class="ft-fold" data-fold="${p.id}" role="button" tabindex="0" aria-label="${hid ? "Show" : "Hide"} ${esc(p.name)}'s descendants"><rect x="${px + W / 2 - (hid ? 26 : 11)}" y="${py + HGT - 9}" width="${hid ? 52 : 22}" height="18" rx="9"/><text x="${px + W / 2}" y="${py + HGT + 4}" text-anchor="middle">${hid ? `+${hid}` : "−"}</text></g>` : "";
    parts.push({ x0: px, y0: py, x1: px + W, y1: py + HGT + 10, svg: `<g class="ft-node${p.me ? " me" : ""}${isDead(p) ? " gone" : ""}${p.id === state.hl ? " hl" : ""}"${c ? ` style="--ft-c:${esc(c)}"` : ""} data-id="${p.id}" tabindex="0" role="button" aria-label="${esc(p.name)}">
      <rect x="${px}" y="${py}" width="${W}" height="${HGT}" rx="16"/>${pic}<clipPath id="t${p.id}"><rect x="${px + 54}" y="${py}" width="${W - 60}" height="${HGT}"/></clipPath><g clip-path="url(#t${p.id})">
      <text x="${px + 58}" y="${py + 30}" class="ft-name">${esc(fitText(p.name, 13))}</text>
      <text x="${px + 58}" y="${py + 48}" class="ft-sub">${esc(lifespan(p))}</text>
      ${r ? `<text x="${px + 58}" y="${py + 65}" class="ft-rel">${esc(fitText(r, 15))}</text>` : ""}</g></g>${fold}` });
  }
  const xsAll = [...x.values()], ysAll = [...y.values()];
  const box = xsAll.length ? { x: Math.min(...xsAll) - 30, y: Math.min(...ysAll) - 30, w: Math.max(...xsAll) - Math.min(...xsAll) + W + 60, h: Math.max(...ysAll) - Math.min(...ysAll) + HGT + 60 } : { x: 0, y: 0, w: 300, h: 200 };
  return { ...lay, parts, box };
}

// ── trees: which one is open, and talking to the server ─────────────────────
const TREE_KEY = "meowfee.family.tree", COLOUR_KEY = "meowfee.family.colours";
let T = null;                       // the open tree: { id, name, role, owner, partner }
let cache = { trees: null, tree: null };
const base = () => `/api/family/trees/${T.id}`;
const canEdit = () => !!T && T.role !== "view";
const isAdmin = () => !!T && T.role === "admin";
const dirty = (all) => { cache.tree = null; if (all) cache.trees = null; };
const savePerson = async (id, body) => { const r = await patch(`${base()}/people/${id}`, body); dirty(); return r; };
const addPerson = async (body) => { const r = await post(`${base()}/people`, body); dirty(); return r; };
const removePerson = async (id) => { await del(`${base()}/people/${id}`); dirty(); };
const lsGet = (k) => { try { return devicePrefs.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { devicePrefs.setItem(k, v); } catch {} };
function openTree(id) { lsSet(TREE_KEY, String(id)); dirty(true); }

// ── colours ─────────────────────────────────────────────────────────────────
const MODES = [["gender", "Gender"], ["generation", "Generation"], ["branch", "Family branch"], ["living", "Living or not"]];
const THEMES = {
  pastel: { label: "Soft pastel", c: ["#f6c3d3", "#bcd5f2", "#c9e4c5", "#fde2b3", "#cfc2dd", "#b8e3e0", "#f3d1b5", "#e5d9a8"], gone: "#c9c4c0" },
  warm: { label: "Warm", c: ["#e8875b", "#d9a441", "#c2604f", "#e3b17a", "#b5735a", "#f0a07c", "#c98b3c", "#a85d4a"], gone: "#a39a92" },
  contrast: { label: "High contrast", c: ["#d7263d", "#1b6ca8", "#2e933c", "#f49d00", "#7b2cbf", "#00a6a6", "#c2185b", "#5d4037"], gone: "#6e6e6e" },
};
// The canvas behind the tree, whatever the app's theme: cards, text and lines follow it (app.css).
const BGS = { auto: "Like the app", paper: "Paper", white: "White", dark: "Dark", night: "Night blue", green: "Soft green" };
function colourPref() {
  let v = {};
  try { v = JSON.parse(lsGet(COLOUR_KEY) || "{}") || {}; } catch {}
  return { mode: MODES.some(([k]) => k === v.mode) ? v.mode : "gender", theme: THEMES[v.theme] ? v.theme : "pastel",
    bg: BGS[v.bg] ? v.bg : "auto", dots: v.dots !== false };
}
// A colour for each person, and the legend that explains them.
function colourer(ctx, gen, keys) {
  const { mode, theme } = colourPref(), pal = THEMES[theme].c, gone = THEMES[theme].gone;
  const { g, people, me } = ctx;
  if (mode === "generation") {
    return { mode, of: (p) => pal[((gen.get(p.id) ?? 0) - keys[0]) % pal.length], legend: keys.slice(0, pal.length).map((k, i) => [pal[i], `Generation ${i + 1}`]) };
  }
  if (mode === "living") {
    const unk = pal[3];
    return { mode, of: (p) => (isDead(p) ? gone : p.living === "unknown" ? unk : pal[2]), legend: [[pal[2], "Living"], [gone, "Deceased"], [unk, "Not known"]] };
  }
  if (mode === "branch") {
    // the root: walk up from you (or the first person) to the eldest ancestor; each of their children's lines is a hue
    let root = me?.id ?? people[0]?.id; const seen = new Set();
    while (root != null && !seen.has(root) && g.parents(root).length) { seen.add(root); root = g.parents(root)[0]; }
    const hue = new Map(), legend = [];
    (root != null ? g.kids.get(root) : []).forEach((kid, i) => {
      const c = pal[i % pal.length]; legend.push([c, `${g.by.get(kid)?.name || ""}'s line`]);
      const q = [kid];
      // down the line; partners who married in take its colour, blood relatives keep their own
      for (let j = 0; j < q.length; j++) { const id = q[j]; if (hue.has(id)) continue; hue.set(id, c); g.partners.get(id).forEach((x) => { if (!hue.has(x) && g.lineage(x) === "spouse") hue.set(x, c); }); q.push(...g.kids.get(id)); }
    });
    return { mode, of: (p) => hue.get(p.id) || gone, legend: [...legend.slice(0, 8), [gone, root != null ? `${g.by.get(root)?.name || ""} and others` : "Others"]] };
  }
  const by = { f: pal[0], m: pal[1], x: pal[4] };
  return { mode, of: (p) => by[p.gender || "x"], legend: [[by.f, "Female"], [by.m, "Male"], [by.x, "Other"]] };
}
let colourOf = null;   // set while drawing, for avatars in lists and sheets

function coloursSheet(ctx) {
  sheet("Colours", (close) => {
    const cur = colourPref();
    const set = (k, v) => { lsSet(COLOUR_KEY, JSON.stringify({ ...colourPref(), [k]: v })); close(); ctx.draw(); };
    return h("div.stack",
      h("b", "Colour people by"),
      h("div.chips", MODES.map(([k, l]) => h("button.chip" + (cur.mode === k ? ".on" : ""), { type: "button", onclick: () => set("mode", k) }, l))),
      h("b", "Palette"),
      h("div.stack", Object.entries(THEMES).map(([k, t]) => h("button.ft-theme" + (cur.theme === k ? ".on" : ""), { type: "button", onclick: () => set("theme", k) },
        h("span", t.label), h("span.ft-swatches", t.c.slice(0, 6).map((c) => h("i", { style: { background: c } })))))),
      h("b", "Background"),
      h("div.chips", Object.entries(BGS).map(([k, l]) => h("button.chip.ft-bgchip" + (cur.bg === k ? ".on" : ""), { type: "button", "data-bg": k, onclick: () => set("bg", k) }, h("i"), l))),
      h("label.row", h("input", { type: "checkbox", checked: cur.dots, onchange: (e) => set("dots", e.target.checked) }), h("span", "Dotted background")),
      h("small.muted", "Remembered for your account, on every device."));
  });
}

// ── the tool ────────────────────────────────────────────────────────────────
async function loadTrees() {
  if (!cache.trees) cache.trees = (await api("/api/family/trees")).trees;
  return cache.trees;
}
async function loadTree(id) {
  if (!cache.tree || cache.tree.tree.id !== id) cache.tree = await api(`/api/family/trees/${id}`);
  return cache.tree;
}
async function newTree(name) {
  const t = await post("/api/family/trees", { name });
  openTree(t.id); T = t;
  return t;
}

export async function family(params, state, draw) {
  if (pendingBranch != null) { state.focus = state.hl = pendingBranch; state.view = null; pendingBranch = null; }
  const key = sectionKey(params, SECTIONS);
  const trees = await loadTrees();
  const page = (...body) => toolPage({ tool: "family", sections: SECTIONS, current: key, cls: "life-tool family" }, h("div.stack", ...body));
  const start = { me: true, name: store.me.display_name, gender: { female: "f", male: "m" }[store.me.profile?.gender] || null };
  if (!trees.length) {
    T = null;
    const ctx0 = { people: [], g: graph([]), rel: new Map(), rels: new Map(), draw, me: null, trees };
    const begin = (then) => async () => { try { await newTree("My family"); then(); } catch (e) { fail(e); } };
    return page(empty({ icon: "tree", title: "Start your family tree", text: "Begin with yourself, then add your parents, partner, children and siblings. Add photos, birthdays and places.",
      action: { label: "Start with me", onclick: begin(() => editSheet(null, ctx0, start)) } }),
      h("div.row.wrap.center", button("Import a family file", () => importSheet(ctx0), { icon: "download" })));
  }
  const want = Number(lsGet(TREE_KEY));
  const id = trees.some((t) => t.id === want) ? want : trees[0].id;
  let data;
  try { data = await loadTree(id); } catch (e) { if (e.status === 404) { dirty(true); lsSet(TREE_KEY, ""); } throw e; }
  T = data.tree;
  const people = data.people;
  const me = people.find((p) => p.me);
  const g = graph(people);
  const rels = me ? relationsTo(g, me.id) : new Map();
  const rel = new Map(people.map((p) => [p.id, relText(rels.get(p.id))]));
  const ctx = { people, g, rel, rels, draw, me, trees };
  const bar = treeBar(ctx, state);
  const add = () => editSheet(null, ctx, {});
  const importBtn = () => button("Import", () => importSheet(ctx), { icon: "download" });
  if (!people.length) {
    colourOf = null;
    return page(bar, empty({ icon: "tree", title: "No one in this tree yet",
      text: canEdit() ? "Begin with yourself, then add your parents, partner, children and siblings." : "Whoever shared it hasn't added anyone yet.",
      action: canEdit() ? { label: "Start with me", onclick: () => editSheet(null, ctx, start) } : null }),
      canEdit() ? h("div.center", importBtn()) : null);
  }
  ctx.state = state;
  if (state.focus && !g.by.has(state.focus)) state.focus = null;
  const lay = layout(people, me?.id || people[0].id, { g });
  ctx.colour = colourer(ctx, lay.gen, lay.keys);
  colourOf = ctx.colour.mode === "gender" ? null : ctx.colour.of;
  let body;
  try { body = key === "list" ? listView(ctx, state) : treeView(ctx, state); } catch (e) {
    console.error(e);   // never leave a blank page: the list always works
    body = h("div.stack", h("div.card.ft-imp-note", "The tree couldn't be drawn, so here's everyone as a list."), listView(ctx, state));
  }
  ctx.relist = () => { const nb = listView(ctx, state); body.replaceWith(nb); body = nb; };   // search filters in place, keeping the keyboard open
  return page(bar,
    h("div.row.between.wrap", h("small.muted", `${people.length} ${people.length === 1 ? "person" : "people"}${me ? "" : " · tap someone and choose “This is me” to see how everyone's related to you"}`),
      canEdit() ? h("div.row.wrap", importBtn(), button("Add someone", add, { icon: "add", kind: "" })) : null),
    searchBox(ctx, state, key),
    body);
}

// The switcher at the top: which tree, who it's shared with, and everything you can do with it.
function treeBar(ctx, state) {
  const sel = h("select.ft-switch", { "aria-label": "Family tree", onchange: () => {
    if (sel.value === "new") { sel.value = String(T.id); return askName("New family tree", "", async (n) => { await newTree(n); reset(state); ctx.draw(); }); }
    openTree(Number(sel.value)); reset(state); ctx.draw();
  } },
    ctx.trees.map((t) => h("option", { value: String(t.id), selected: t.id === T.id }, t.owner.id === store.me.id ? t.name : `${t.name} · ${t.owner.name}`)),
    h("option", { value: "new" }, "+ New tree…"));
  const roleText = { admin: "Admin", edit: "Can edit", view: "View only" }[T.role];
  return h("div.ft-bar", sel, h("span.chip.small.ft-role", roleText),
    h("div.row.wrap.ft-bar-btns",
      button("Colours", () => coloursSheet(ctx), { icon: "settings" }),
      button(isAdmin() ? "Share" : "Members", () => membersSheet(ctx, state), { icon: "users" }),
      button("More", () => moreMenu(ctx, state), { icon: "more" })));
}
const reset = (state) => { state.focus = null; state.hl = null; state.view = null; state.q = ""; state.all = false; };

function askName(title, value, onOk) {
  sheet(title, (close) => {
    const input = h("input.no-i18n", { value, maxlength: 80, placeholder: "Name of the tree" });
    const go = async () => { const n = input.value.trim(); if (!n) return toast("Give it a name"); try { await onOk(n); close(); } catch (e) { fail(e); } };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    setTimeout(() => input.focus(), 60);
    return h("div.stack", input, h("button.btn.block", { type: "button", onclick: go }, "Save"));
  });
}

function download(fmt) {
  const a = h("a", { href: `${base()}/export.${fmt}`, download: "" });
  document.body.append(a); a.click(); a.remove();
}

function moreMenu(ctx, state) {
  const others = ctx.trees.filter((t) => t.id !== T.id);
  const items = [
    { emoji: "📥", label: "Import a family file", sub: "Word, GEDCOM or JSON, into this tree or a new one", onclick: () => importSheet(ctx) },
    isAdmin() && others.length ? { emoji: "🔗", label: "Merge another tree into this one", sub: "E.g. when two families join: duplicates are matched", onclick: () => mergePick(ctx, others) } : null,
    { emoji: "📄", label: "Download as GEDCOM (.ged)", sub: "For other family tree apps", onclick: () => download("ged") },
    { emoji: "💾", label: "Download a backup (JSON)", sub: "Everyone, with phones and notes", onclick: () => download("json") },
    { emoji: "🌿", label: "Keep a copy", sub: "A tree of your own with everyone in this one", onclick: async () => {
      if (!(await confirmBox(`Make your own copy of “${T.name}”? Changes to either won't affect the other.`, { ok: "Make a copy" }))) return;
      try { const t = await post(`${base()}/fork`, {}); openTree(t.id); reset(state); toast("Copied: this is your own tree"); ctx.draw(); } catch (e) { fail(e); }
    } },
    { emoji: "🕘", label: "History", sub: "Who changed what (undo imports and merges here)", onclick: () => historySheet(ctx) },
    canEdit() ? { emoji: "🗑️", label: "Trash", sub: "Restore people who were removed", onclick: () => trashSheet(ctx) } : null,
    isAdmin() ? { emoji: "✏️", label: "Rename this tree", onclick: () => askName("Rename the tree", T.name, async (n) => { await patch(base(), { name: n }); dirty(true); ctx.draw(); }) } : null,
    isAdmin() ? { emoji: "⚠️", label: "Delete this tree", sub: "Everyone in it, for everyone it's shared with", onclick: async () => {
      if (!(await confirmBox(`Delete “${T.name}” and everyone in it, for everyone? This can't be undone.`, { danger: true, ok: "Delete" }))) return;
      try { await del(base()); lsSet(TREE_KEY, ""); dirty(true); reset(state); ctx.draw(); } catch (e) { fail(e); }
    } } : null,
  ].filter(Boolean);
  choose(T.name, items);
}

function membersSheet(ctx, state) {
  sheet(isAdmin() ? `Share “${T.name}”` : "Members", (close) => {
    const box = h("div.stack", h("small.muted", "Loading…"));
    const roleSel = (m) => {
      const s = h("select", { "aria-label": `${m.name}'s role`, onchange: async () => {
        try { paint(await patch(`${base()}/members/${m.id}`, { role: s.value })); } catch (e) { fail(e); }
      } }, [["admin", "Admin"], ["edit", "Can edit"], ["view", "View only"]].map(([k, l]) => h("option", { value: k, selected: m.role === k }, l)));
      return s;
    };
    const paint = (r) => {
      const rows = r.members.map((m) => row({ title: h("span.no-i18n", m.name), sub: h("span.no-i18n", `@${m.username} · ${m.owner ? "owner" : `${m.partner ? "partner · " : ""}${{ admin: "admin", edit: "can edit", view: "view only" }[m.role]}`}`),
        trailing: isAdmin() && !m.owner && m.id !== store.me.id ? h("div.row", roleSel(m), h("button.icon-btn", { type: "button", "aria-label": `Remove ${m.name}`, onclick: async () => {
          if (!(await confirmBox(`Stop sharing with ${m.name}?`, { ok: "Remove" }))) return;
          try { paint(await del(`${base()}/members/${m.id}`)); } catch (e) { fail(e); }
        } }, plainIcon("delete"))) : null }));
      const partner = isAdmin() && T.owner.id === store.me.id ? h("label.row", h("input", { type: "checkbox", checked: T.partner, onchange: async (e) => {
        try { T = await patch(base(), { partner: e.target.checked }); dirty(true); toast(T.partner ? "Your partner can edit it" : "Not shared with your partner"); } catch (err) { fail(err); }
      } }), h("span", "Your partner can edit it")) : null;
      const amMember = !r.members.some((m) => m.id === store.me.id && m.owner);
      box.replaceChildren(klist(rows), partner || "",
        isAdmin() ? button("Share with a friend", () => inviteSheet((res) => paint(res)), { icon: "add", kind: "" }) : h("small.muted", "Only the tree's admins can share it."),
        !isAdmin() && amMember ? button("Leave this tree", async () => {
          if (!(await confirmBox(`Leave “${T.name}”? You won't see it any more.`, { danger: true, ok: "Leave" }))) return;
          try { await del(`${base()}/members/${store.me.id}`); lsSet(TREE_KEY, ""); dirty(true); reset(state); close(); ctx.draw(); } catch (e) { fail(e); }
        }, { icon: "close" }) : "");
    };
    api(`${base()}/members`).then(paint).catch((e) => box.replaceChildren(h("p.muted", e.message)));
    return box;
  }, { onClose: () => { dirty(true); } });
}

function inviteSheet(done) {
  sheet("Share with a friend", (close) => {
    const body = h("div.stack", h("small.muted", "Loading your friends…"));
    let role = "view";
    const roles = h("div.chips");
    const paintRoles = () => roles.replaceChildren(...[["view", "View only"], ["edit", "Can edit"], ["admin", "Admin"]].map(([k, l]) => h("button.chip" + (role === k ? ".on" : ""), { type: "button", onclick: () => { role = k; paintRoles(); } }, l)));
    paintRoles();
    sapi("/friends").then((fr) => {
      if (!fr.friends.length) { body.replaceChildren(h("p.muted", "No friends yet. Add them in Friends; once they accept, you can share trees with them.")); return; }
      body.replaceChildren(h("small.muted", "They can"), roles,
        h("small.muted", "View: see it and keep a copy. Edit: also add and change people. Admin: also share it."),
        klist(fr.friends.map((f) => row({ lead: friendAvatar(f), title: h("span.no-i18n", f.name), sub: h("span.no-i18n", `@${f.username}`), onclick: async () => {
          try { const r = await post(`${base()}/members`, { user_id: f.id, role }); toast(`Shared with ${f.name}`); close(); done(r); } catch (e) { fail(e); }
        } }))));
    }).catch((e) => body.replaceChildren(h("p.muted", e.message)));
    return body;
  });
}

const when = (t) => new Date(t * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

function trashSheet(ctx) {
  sheet("Trash", (close) => {
    const box = h("div.stack", h("small.muted", "Loading…"));
    const paint = (r) => {
      if (!r.people.length) { box.replaceChildren(h("p.muted", "The trash is empty.")); return; }
      box.replaceChildren(h("small.muted", "People removed from the tree. Restore them with their links, photos and recordings."),
        klist(r.people.map((p) => row({ lead: avatarOf(p), title: h("span.no-i18n", p.name), sub: `Removed ${when(p.deleted_at)}`,
          trailing: button("Restore", async () => { try { await post(`${base()}/people/${p.id}/restore`); dirty(); toast(`${p.name} is back`); paint(await api(`${base()}/trash`)); ctx.draw(); } catch (e) { fail(e); } }, { icon: "undo" }) }))),
        isAdmin() ? button("Empty the trash", async () => {
          if (!(await confirmBox(`Delete ${r.people.length} ${r.people.length === 1 ? "person" : "people"} for good, with their recordings? This can't be undone.`, { danger: true, ok: "Delete for good" }))) return;
          try { await del(`${base()}/trash`); close(); ctx.draw(); } catch (e) { fail(e); }
        }, { icon: "delete" }) : h("small.muted", "Only admins can empty the trash."));
    };
    api(`${base()}/trash`).then(paint).catch((e) => box.replaceChildren(h("p.muted", e.message)));
    return box;
  });
}

function historySheet(ctx) {
  sheet("History", () => {
    const box = h("div.stack", h("small.muted", "Loading…"));
    const paint = (r) => {
      if (!r.changes.length) { box.replaceChildren(h("p.muted", "No changes yet.")); return; }
      box.replaceChildren(klist(r.changes.map((c) => row({ title: h("span.no-i18n", c.summary), sub: h("span.no-i18n", [c.by?.name, when(c.at)].filter(Boolean).join(" · ")),
        trailing: c.undo && canEdit() ? button("Undo", async () => {
          try { await post(`${base()}/history/${c.id}/revert`); dirty(); toast("Undone"); paint(await api(`${base()}/history`)); ctx.draw(); } catch (e) { fail(e); }
        }, { icon: "undo" }) : null }))));
    };
    api(`${base()}/history`).then(paint).catch((e) => box.replaceChildren(h("p.muted", e.message)));
    return box;
  });
}

// Folded branches (and "only down to generation N"), per tree, synced with your account.
const FOLD_KEY = "meowfee.family.collapsed";
function foldAll() { try { return JSON.parse(lsGet(FOLD_KEY) || "{}") || {}; } catch { return {}; } }
function folds() { const v = foldAll()[T.id] || {}; return { ids: new Set(Array.isArray(v.ids) ? v.ids : []), upTo: Number.isInteger(v.upTo) ? v.upTo : null }; }
function setFolds(f) { const all = foldAll(); all[T.id] = { ids: [...f.ids].slice(-500), upTo: f.upTo }; lsSet(FOLD_KEY, JSON.stringify(all)); }

function treeView(ctx, state) {
  const { me } = ctx;
  const branch = state.focus ? branchOf(ctx.g, state.focus) : null;
  const centreId = state.focus || me?.id || ctx.people[0].id;
  // a big tree starts with the generations around you; "Show everyone" lifts that
  const big = !branch && !state.all && ctx.people.length > BIG;
  let people = branch ? ctx.people.filter((p) => branch.has(p.id)) : big ? around(ctx.g, ctx.people, centreId, 3) : ctx.people;
  const g = people === ctx.people ? ctx.g : graph(people);
  const f = folds();
  let upTo = null;
  if (f.upTo && !branch) { const ks = layout(people, centreId, { g }).keys; upTo = ks[Math.min(f.upTo, ks.length) - 1]; }
  const T0 = performance.now();
  const lay = treeParts(people, centreId, ctx, { g, collapsed: f.ids, maxGen: upTo });
  if (performance.now() - T0 > 1500) console.warn("family tree layout took", Math.round(performance.now() - T0), "ms");
  const { parts, box, x, y, gen, keys } = lay;
  const centreOn = state.hl && x.has(state.hl) ? state.hl : x.has(centreId) ? centreId : null;
  const wrap = h("div.ft-wrap");
  const { theme, bg, dots } = colourPref();
  wrap.dataset.bg = bg; wrap.dataset.dots = dots ? "1" : "0";
  const el = trustedHTML("div", `<svg class="ft-svg ft-c-${ctx.colour.mode} ft-t-${theme}" xmlns="http://www.w3.org/2000/svg"><g class="ft-world"></g></svg>`).firstElementChild;
  wrap.append(el);
  const world = el.querySelector(".ft-world");
  const v = state.view || { k: 1, tx: 0, ty: 0 };
  // draw only what's near the screen when there's a lot (lines first, then cards on top)
  const CULL = parts.length > 1200;
  let painted = null;
  const paint = () => {
    const r = wrap.getBoundingClientRect(), w = r.width || 360, hh = r.height || 480;
    const vx = -v.tx / v.k, vy = -v.ty / v.k, vw = w / v.k, vh = hh / v.k;
    if (painted && vx >= painted.x0 && vy >= painted.y0 && vx + vw <= painted.x1 && vy + vh <= painted.y1) return;
    painted = CULL ? { x0: vx - vw, y0: vy - vh, x1: vx + 2 * vw, y1: vy + 2 * vh } : { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity };
    const inView = (p) => p.x1 >= painted.x0 && p.x0 <= painted.x1 && p.y1 >= painted.y0 && p.y0 <= painted.y1;
    const on = parts.filter(inView);
    const html = on.filter((p) => p.line).map((p) => p.svg).join("") + on.filter((p) => !p.line).map((p) => p.svg).join("");
    const g2 = trustedHTML("div", `<svg xmlns="http://www.w3.org/2000/svg"><g>${html}</g></svg>`).querySelector("g");
    world.replaceChildren(...g2.childNodes);
  };
  let raf = 0;
  const apply = () => { world.setAttribute("transform", `translate(${v.tx} ${v.ty}) scale(${v.k})`); state.view = v; if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); };
  const fit = (on) => {
    const r = wrap.getBoundingClientRect(); const w = r.width || 360, hh = r.height || 480;
    if (on != null) { v.k = Math.min(1.1, Math.max(0.5, Math.min(w / (W * 3), 1))); v.tx = w / 2 - (x.get(on) + W / 2) * v.k; v.ty = hh / 2 - (y.get(on) + HGT / 2) * v.k; }
    else { v.k = Math.max(0.2, Math.min(1.1, w / box.w, hh / box.h)); v.tx = (w - box.w * v.k) / 2 - box.x * v.k; v.ty = (hh - box.h * v.k) / 2 - box.y * v.k; }
    apply();
  };
  const toggleFold = (id) => { if (f.ids.has(id)) f.ids.delete(id); else f.ids.add(id); setFolds(f); ctx.draw(); };
  // pan and zoom: drag, wheel, pinch
  const pts = new Map(); let last = null, moved = 0;
  el.addEventListener("pointerdown", (e) => { pts.set(e.pointerId, [e.clientX, e.clientY]); el.setPointerCapture(e.pointerId); last = null; moved = 0; });
  el.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) { v.tx += e.clientX - prev[0]; v.ty += e.clientY - prev[1]; moved += Math.abs(e.clientX - prev[0]) + Math.abs(e.clientY - prev[1]); apply(); }
    else if (pts.size === 2) {
      const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (last) { const r = el.getBoundingClientRect(), cx = (a[0] + b[0]) / 2 - r.left, cy = (a[1] + b[1]) / 2 - r.top; zoomAt(cx, cy, d / last); }
      last = d; moved = 99;
    }
  });
  const up = (e) => {
    pts.delete(e.pointerId); if (pts.size < 2) last = null;
    // the pointer is captured by the tree, so find what's under the finger
    if (moved < 6) {
      const t = document.elementFromPoint(e.clientX, e.clientY);
      const fold = t?.closest?.(".ft-fold");
      if (fold) return toggleFold(Number(fold.dataset.fold));
      const n = t?.closest?.(".ft-node"); if (n) personSheet(ctx.g.by.get(Number(n.dataset.id)), ctx);
    }
  };
  el.addEventListener("pointerup", up); el.addEventListener("pointercancel", (e) => pts.delete(e.pointerId));
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const fold = e.target.closest?.(".ft-fold"); if (fold) { e.preventDefault(); return toggleFold(Number(fold.dataset.fold)); }
    const n = e.target.closest?.(".ft-node"); if (n) { e.preventDefault(); personSheet(ctx.g.by.get(Number(n.dataset.id)), ctx); }
  });
  const zoomAt = (cx, cy, fct) => { const k = Math.max(0.1, Math.min(2.5, v.k * fct)); v.tx = cx - ((cx - v.tx) * k) / v.k; v.ty = cy - ((cy - v.ty) * k) / v.k; v.k = k; apply(); };
  el.addEventListener("wheel", (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.12 : 1 / 1.12); }, { passive: false });
  const zoomBtn = (fct) => () => { const r = el.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, fct); };
  requestAnimationFrame(() => (state.view ? apply() : fit(centreOn ?? null)));
  // jump to a generation: centre that row
  const toGen = (k) => {
    const ids = [...gen].filter(([id, l]) => l === k && x.has(id)).map(([id]) => id);
    if (!ids.length) return;
    const r = wrap.getBoundingClientRect(); const w = r.width || 360, hh = r.height || 480;
    const xs = ids.map((id) => x.get(id) + W / 2);
    v.k = Math.max(0.45, Math.min(1, v.k)); v.tx = w / 2 - ((Math.min(...xs) + Math.max(...xs)) / 2) * v.k; v.ty = hh / 2 - (y.get(ids[0]) + HGT / 2) * v.k; apply();
  };
  const head = branch
    ? h("div.ft-branch", h("span", "Branch of ", h("b.no-i18n", ctx.g.by.get(state.focus)?.name || "")),
      button("Whole tree", () => { state.focus = null; state.view = null; ctx.draw(); }, { icon: "tree", kind: "" }))
    : keys.length > 1 ? h("div.chips.ft-gens", keys.map((k, i) => h("button.chip", { type: "button", onclick: () => toGen(k) }, `Generation ${i + 1}`))) : null;
  const notice = big ? h("div.ft-branch", h("span", `Showing the ${people.length} people within 3 generations of ${me ? "you" : "the first person"} (of ${ctx.people.length}).`),
    button("Show everyone", () => { state.all = true; state.view = null; ctx.draw(); }, { icon: "tree", kind: "" })) : null;
  const allGens = branch ? [] : layout(people, centreId, { g }).keys;
  const foldBar = branch ? null : h("div.row.wrap.ft-foldbar",
    allGens.length > 2 ? h("select", { "aria-label": "Generations to show", onchange: (e) => { f.upTo = Number(e.target.value) || null; setFolds(f); state.view = null; ctx.draw(); } },
      h("option", { value: "" }, "All generations"),
      allGens.slice(0, -1).map((_, i) => h("option", { value: String(i + 1), selected: f.upTo === i + 1 }, `Collapse below generation ${i + 1}`))) : null,
    f.ids.size || f.upTo ? button("Expand all", () => { f.ids.clear(); f.upTo = null; setFolds(f); ctx.draw(); }, { icon: "tree" }) : null);
  const ctl = h("div.ft-ctl", h("button.icon-btn", { type: "button", "aria-label": "Zoom in", onclick: zoomBtn(1.25) }, "+"), h("button.icon-btn", { type: "button", "aria-label": "Zoom out", onclick: zoomBtn(0.8) }, "−"),
      h("button.icon-btn", { type: "button", "aria-label": "Show everyone", title: "Show everyone", onclick: () => fit(null) }, "⤢"),
      me && x.has(me.id) ? h("button.icon-btn", { type: "button", "aria-label": "Centre on me", title: "Centre on me", onclick: () => fit(me.id) }, "◎") : null);
  wrap.append(ctl);   // inside the frame, so the buttons sit in its corner
  const legend = h("div.ft-legend", ctx.colour.legend.map(([c, l]) => h("span", h("i", { style: { background: c } }), h("span.no-i18n", l))),
    lay.extra.some((e) => e.kind === "marriage") ? h("span", h("i.ft-key-x"), "Married, from another branch") : null);
  return h("div.ft", notice, head, foldBar, wrap, legend,
    h("small.muted", "Drag to move, pinch or scroll to zoom, tap someone to see or add family, tap − under a card to fold their branch."));
}

function listView(ctx, state) {
  const { people, rel, me } = ctx;
  const { gen, keys } = layout(people, me?.id || people[0].id);
  const shown = people.filter((p) => matches(p, state.q));
  if (!shown.length) return h("p.muted.center", "No one matches that search.");
  const byBorn = (a, b) => (a.born || "9999").localeCompare(b.born || "9999") || a.name.localeCompare(b.name);
  const rowOf = (p) => row({ lead: avatarOf(p), title: h("span.no-i18n", p.name), sub: [rel.get(p.id), lifespan(p), p.place].filter(Boolean).join(" · "), chevron: true, onclick: () => personSheet(p, ctx) });
  if (state.q) return klist(shown.sort(byBorn).map(rowOf));
  return h("div.stack", keys.map((k, i) => {
    const ps = shown.filter((p) => gen.get(p.id) === k).sort(byBorn);
    return ps.length ? h("details.ft-genlist", { open: i < 2 }, h("summary", h("b", `Generation ${i + 1}`), h("small.muted", ` · ${ps.length}`)), klist(ps.map(rowOf))) : null;
  }));
}

// Search by name (Chinese or English), place or notes. In the tree a result opens
// that person's branch, highlighted; in Everyone it filters the list.
function searchBox(ctx, state, key) {
  const input = h("input", { type: "search", placeholder: "Search a name, place or note", value: state.q || "", "aria-label": "Search the family tree", enterkeyhint: "search" });
  const results = h("div.ft-results");
  const paint = () => {
    const q = input.value.trim();
    if (key === "list") return;
    if (!q) { results.replaceChildren(); return; }
    const hits = ctx.people.filter((p) => matches(p, q)).slice(0, 8);
    results.replaceChildren(...(hits.length ? hits.map((p) => h("button.ft-hit", { type: "button", onclick: () => { state.q = ""; state.focus = p.id; state.hl = p.id; state.view = null; ctx.draw(); } },
      avatarOf(p), h("span", h("b.no-i18n", p.name), h("small.muted", [ctx.rel.get(p.id), lifespan(p)].filter(Boolean).join(" · "))))) : [h("small.muted", "No one matches.")]));
  };
  let t = 0;
  input.addEventListener("input", () => {
    state.q = input.value;
    if (key === "list") { clearTimeout(t); t = setTimeout(() => ctx.relist(), 200); } else paint();
  });
  paint();
  return h("div.ft-search", h("span.ft-search-i", plainIcon("search", "🔍")), input, results);
}

function avatarOf(p, size = "") {
  const el = h("span.avatar.ft-avatar" + (size ? "." + size : "") + ".ft-" + (p.gender || "x"));
  if (colourOf) el.style.background = colourOf(p);
  if (p.photo) el.append(h("img.av-img", { src: `/media/${p.photo}`, alt: "" })); else el.append((p.name || "?").charAt(0).toUpperCase());
  return el;
}

function personSheet(p, ctx) {
  if (!p) return;
  const { g, rel } = ctx;
  const link = (ids, label) => (ids.length ? h("div.ft-rels", h("small.muted", label), h("div.chips", ids.map((id) => g.by.get(id)).filter(Boolean).map((q) => h("button.chip", { type: "button", onclick: () => { close(); personSheet(q, ctx); } }, q.name)))) : null);
  let close = () => {};
  sheet(null, (c) => {
    close = c;
    const age = ageOf(p);
    const kids = g.kids.get(p.id).length;
    const f = T ? folds() : null;
    const foldBtn = ctx.state && kids && f ? button(f.ids.has(p.id) ? "Show their descendants" : "Fold their descendants", () => {
      if (f.ids.has(p.id)) f.ids.delete(p.id); else f.ids.add(p.id); setFolds(f); close(); ctx.draw();
    }, { icon: "tree" }) : null;
    const canSibling = g.parents(p.id).length > 0;
    const claim = p.me ? null : button("This is me", async () => {
      try {
        await savePerson(p.id, { me: true }); toast("Now everyone shows how they're related to you"); close(); ctx.draw();
      } catch (e) { fail(e); }
    }, { icon: "user" });
    const branchBtn = ctx.state ? button("Show their branch", () => {
      ctx.state.focus = p.id; ctx.state.hl = p.id; ctx.state.view = null; close();
      // from Everyone, switch to the tree so the branch is actually shown
      if (/^#\/plans\/family\/(list|everyone)/.test(location.hash)) { pendingBranch = p.id; navigate("#/life/family"); } else ctx.draw();
    }, { icon: "tree" }) : null;
    const status = isDead(p) ? "Deceased" : p.living === "living" || (!p.living && !p.died) ? "" : "Not known if living";
    const about = (p.about || "").split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
    return h("div.stack.ft-person", h("div.row.wrap", claim, branchBtn, foldBtn),
      h("div.ft-head", avatarOf(p, "xl"), h("div", h("h2.no-i18n", p.name), h("p.muted", [rel.get(p.id), lifespan(p), age, status].filter(Boolean).join(" · ")),
        g.lineage(p.id) === "spouse" ? h("small.muted", "Married into the family") : null,
        p.place ? h("small.muted.no-i18n", `📍 ${p.place}`) : null)),
      p.note ? h("p.no-i18n.ft-note", p.note) : null,
      about.length ? h("div.ft-about.no-i18n", h("b", "About"), about.map((t) => h("p", t))) : null,
      phoneRow(p),
      link(g.parents(p.id), "Parents"), link([...g.partners.get(p.id)], "Partners"), link(g.siblings(p.id), "Siblings"), link(g.kids.get(p.id), "Children"),
      p.kids_total && g.kids.get(p.id).length < p.kids_total ? h("small.muted", `${g.kids.get(p.id).length} of ${p.kids_total} children are in the tree so far`) : null,
      extrasOf(p, () => close()),
      canEdit() ? h("b", "Add") : null,
      !canEdit() ? null : h("div.chips",
        g.parents(p.id).length < 2 && g.lineage(p.id) !== "spouse" ? h("button.chip", { type: "button", onclick: () => { close(); editSheet(null, ctx, { childOf: p }); } }, "+ Parent") : null,
        h("button.chip", { type: "button", onclick: () => { close(); editSheet(null, ctx, { partnerOf: p }); } }, "+ Partner"),
        h("button.chip", { type: "button", onclick: () => { close(); editSheet(null, ctx, { parentOf: p }); } }, "+ Child"),
        h("button.chip", { type: "button", onclick: () => { close(); if (!canSibling) { toast("Add a parent first, so the sibling shares them"); editSheet(null, ctx, { childOf: p }); } else editSheet(null, ctx, { siblingOf: p }); } }, "+ Sibling")),
      !canEdit() ? null : h("div.row", h("button.btn.ghost", { type: "button", onclick: () => { close(); editSheet(p, ctx, {}); } }, "Edit"),
        h("button.btn.line", { type: "button", onclick: async () => {
          if (!(await confirmBox(`Remove ${p.name} from the tree? You can restore them from the trash.`, { danger: true, ok: "Remove" }))) return;
          try {
            await removePerson(p.id); close(); ctx.draw();
          } catch (e) { fail(e); }
        } }, "Remove")));
  });
}

function editSheet(p, ctx, how) {
  const title = p ? `Edit ${p.name}` : how.me ? "You" : how.childOf ? `${how.childOf.name}'s parent` : how.partnerOf ? `${how.partnerOf.name}'s partner` : how.parentOf ? `${how.parentOf.name}'s child` : how.siblingOf ? `${how.siblingOf.name}'s sibling` : "Add someone";
  sheet(title, (close) => {
    const st = { name: p?.name || how.name || "", gender: p?.gender ?? how.gender ?? null, born: p?.born ? `${p.born_approx || ""}${p.born}` : "", died: p?.died ? `${p.died_approx || ""}${p.died}` : "", place: p?.place || "", phone: p?.phone || "", note: p?.note || "", about: p?.about || "", photo: p?.photo || "", me: p?.me ?? !!how.me,
      living: p ? (p.living || (p.died ? "deceased" : "living")) : "living",
      lineage: p ? ctx.g.lineage(p.id) : how.partnerOf ? "spouse" : "blood" };
    const chips = (key, opts, after) => { const box = h("div.chips"); const paint = () => box.replaceChildren(...opts.map(([k, l]) => h("button.chip" + (st[key] === k ? ".on" : ""), { type: "button", onclick: () => { st[key] = k; paint(); after?.(); } }, l))); paint(); return box; };
    const name = h("input.no-i18n", { value: st.name, maxlength: 80, placeholder: "Name" });
    const gbox = h("div.chips");
    const paintG = () => gbox.replaceChildren(...[["f", "Female"], ["m", "Male"], ["x", "Other"]].map(([k, l]) => h("button.chip" + (st.gender === k ? ".on" : ""), { type: "button", onclick: () => { st.gender = st.gender === k ? null : k; paintG(); } }, l)));
    paintG();
    const dateIn = (k, ph) => { const i = h("input", { value: st[k], placeholder: ph, maxlength: 18, inputmode: "text", "aria-label": ph }); i.addEventListener("input", () => { st[k] = i.value.trim(); }); return i; };
    const place = h("input.no-i18n", { value: st.place, maxlength: 80, placeholder: "Place (born in, lives in)" });
    const phone = h("input.no-i18n", { value: st.phone, maxlength: 30, type: "tel", inputmode: "tel", autocomplete: "off", placeholder: "Phone (optional), e.g. +60 12 345 6789", "aria-label": "Phone" });
    const note = h("textarea.no-i18n", { rows: 2, maxlength: 1000, placeholder: "Short note: job, nickname" }); note.value = st.note;
    const about = h("textarea.no-i18n", { rows: 5, maxlength: 5000, placeholder: "About them: their story, in as many paragraphs as you like", "aria-label": "About" }); about.value = st.about;
    const diedBox = h("label.field", h("span", "Died"));
    const paintDied = () => { diedBox.hidden = st.living !== "deceased"; };
    const me = h("input", { type: "checkbox", checked: st.me });
    const photoPrev = h("span.ft-photo-prev", st.photo ? h("img", { src: `/media/${st.photo}`, alt: "" }) : "📷");
    const fileIn = h("input.hidden", { type: "file", accept: "image/*" });
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files[0]; if (!f) return;
      try { toast("Uploading…", { ms: 1200 }); const small = await compressImage(f, 600).catch(() => f); const up = await uploadChatFile(small, "photo.jpg"); st.photo = up.file; photoPrev.replaceChildren(h("img", { src: `/media/${up.file}`, alt: "" })); } catch (e) { fail(e); }
    });
    const save = async () => {
      st.name = name.value.trim(); st.place = place.value.trim(); st.note = note.value.trim(); st.about = about.value.replace(/\r/g, "").trim(); st.me = me.checked; st.phone = phone.value.trim();
      if (st.living !== "deceased") st.died = "";
      if (!st.name) return toast("Add a name");
      // "<1910", "before 1910", "c. 1950", "~1950": roughly, as old records often are
      const bm = st.born.match(/^(<|>|~|c\.?|ca\.?|about|before|after)?\s*(\d{4}(-\d{2}(-\d{2})?)?)$/i);
      const keptBorn = p && st.born === `${p.born_approx || ""}${p.born || ""}`;
      if (st.born && !bm && !keptBorn) return toast("Born: a year (1965), a date (1965-04-21) or roughly (<1910, c. 1950)");
      const dm = st.died.match(/^(<|>|~|c\.?|ca\.?|about|before|after)?\s*(\d{4}(-\d{2}(-\d{2})?)?)$/i);
      const keptDied = p && st.died === `${p.died_approx || ""}${p.died || ""}`;
      if (st.died && !dm && !keptDied) return toast("Died: a year (1990), a date (1990-04-21) or roughly (c. 1990)");
      if (st.phone && !/^\+?[\d\s\-().]{3,30}$/.test(st.phone)) return toast("Phone: digits, spaces and + only");
      const pre = (bm?.[1] || "").toLowerCase();
      st.born_approx = pre === "<" || pre === "before" ? "<" : pre === ">" || pre === "after" ? ">" : pre ? "~" : "";
      if (keptBorn && !bm) { st.born_approx = p.born_approx || ""; st.born = p.born || ""; } else st.born = bm ? bm[2] : "";
      const dpre = (dm?.[1] || "").toLowerCase();
      st.died_approx = dpre === "<" || dpre === "before" ? "<" : dpre === ">" || dpre === "after" ? ">" : dpre ? "~" : "";
      if (keptDied && !dm) { st.died_approx = p.died_approx || ""; st.died = p.died || ""; } else st.died = dm ? dm[2] : "";
      try {
        if (p) { await savePerson(p.id, st); close(); ctx.draw(); return; }
        const data = { ...st, parents: [], partners: [] };
        if (how.parentOf) data.parents = [how.parentOf.id, ...[...ctx.g.partners.get(how.parentOf.id)].slice(0, 1)];
        if (how.siblingOf) data.parents = ctx.g.parents(how.siblingOf.id);
        if (how.partnerOf) data.partners = [how.partnerOf.id];
        const made = await addPerson(data);
        if (how.partnerOf) await savePerson(how.partnerOf.id, { partners: [...new Set([...(how.partnerOf.partners || []), made.id])].slice(0, 6) });
        if (how.childOf) {
          const kid = how.childOf, ps = [...ctx.g.parents(kid.id), made.id].slice(0, 2);
          await savePerson(kid.id, { parents: ps });
          const other = ps.find((x) => x !== made.id);   // the other parent becomes their partner
          if (other) { await savePerson(made.id, { partners: [other] }); const o = ctx.g.by.get(other); if (o) await savePerson(other, { partners: [...new Set([...(o.partners || []), made.id])].slice(0, 6) }); }
        }
        close(); toast(`${st.name} added`); ctx.draw();
      } catch (e) { fail(e); }
    };
    setTimeout(() => name.focus(), 60);
    return h("div.stack",
      h("div.ft-edit-top", h("button.ft-photo", { type: "button", onclick: () => fileIn.click(), "aria-label": "Photo" }, photoPrev), h("div.grow.stack", name, gbox)),
      chips("living", [["living", "Living"], ["deceased", "Deceased"], ["unknown", "Not known"]], paintDied),
      h("div.grid2", h("label.field", h("span", "Born"), dateIn("born", "1965, 1965-04-21 or <1910")), (diedBox.append(dateIn("died", "1990, c. 1990 or empty")), paintDied(), diedBox)),
      h("small.muted", "In this family as"), chips("lineage", [["blood", "Born into it (a child here)"], ["spouse", "Married in"]]),
      place, phone, note, about, h("label.row", me, h("span", "This is me")), fileIn,
      h("button.btn.block", { type: "button", onclick: save }, p ? "Save" : "Add"));
  });
}

// ── phone, friend, videos and voice recordings on a person ─────────────────
function phoneRow(p) {
  if (!p.phone) return null;
  const digits = p.phone.replace(/[^\d+]/g, ""), wa = digits.replace(/^\+/, "");
  return h("div.row.wrap.ft-phone",
    h("a.btn.small.ghost.no-i18n", { href: `tel:${digits}`, "aria-label": `Call ${p.phone}` }, plainIcon("phone"), " ", p.phone),
    wa.length >= 7 ? h("a.btn.small.ghost", { href: `https://wa.me/${wa}`, target: "_blank", rel: "noopener noreferrer" }, plainIcon("chat"), " WhatsApp") : null);
}

function extrasOf(p, closeSheet) {
  const box = h("div.stack.ft-extras");
  const save = async (patch) => {
    try { const item = await savePerson(p.id, patch); Object.assign(p, item); paint(); return true; } catch (e) { fail(e); return false; }
  };
  const friendBox = h("div.ft-friend-box");
  const mediaList = h("div.stack.ft-media-list");
  const paint = () => { paintFriend(p, friendBox, save, closeSheet); paintMedia(p, mediaList, save); };
  const fileIn = h("input.hidden", { type: "file", accept: "audio/*,video/*" });
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0]; fileIn.value = ""; if (!f) return;
    const video = (f.type || "").startsWith("video/") || /\.(mp4|mov|webm)$/i.test(f.name);
    if (!video && !(f.type || "").startsWith("audio/") && !/\.(mp3|m4a|aac|wav|ogg|weba|opus)$/i.test(f.name)) return toast("Choose an audio or video file");
    try {
      toast("Uploading…", { ms: 1500 });
      const up = await uploadChatFile(f, f.name);
      const title = f.name.replace(/\.[^.]+$/, "").slice(0, 80);
      if (await save({ media: [...(p.media || []), { file: up.file, kind: video ? "video" : "voice", title }] })) toast(video ? "Video added" : "Recording added");
    } catch (e) { fail(e); }
  });
  const record = () => recordSheet(async ({ blob, duration, peaks }) => {
    if (!blob.size) return toast("Nothing was recorded");
    try {
      const ext = { "audio/ogg": "ogg", "audio/mp4": "m4a" }[blob.type] || "weba";
      const up = await uploadChatFile(blob, `voice.${ext}`);
      if (await save({ media: [...(p.media || []), { file: up.file, kind: "voice", duration: Math.round(duration * 10) / 10, peaks }] })) toast("Recording added");
    } catch (e) { fail(e); }
  });
  paint();
  return h("div.stack", friendBox,
    h("b", "Videos and voice"), mediaList,
    canEdit() ? h("div.row.wrap", button("Record", record, { icon: "mic" }), button("Add a video or audio file", () => fileIn.click(), { icon: "video" }), fileIn) : null);
}

function paintMedia(p, box, save) {
  const media = p.media || [];
  if (!media.length) { box.replaceChildren(h("small.muted", "Keep their voice and stories: record a voice note, or add videos and audio files.")); return; }
  box.replaceChildren(...media.map((m) => {
    const src = `/media/${m.file}`;
    const player = m.kind === "video"
      ? h("video.ft-video", { src, controls: true, preload: "metadata", playsinline: true })
      : voicePlayer({ meta: { peaks: m.peaks || [], duration: m.duration || 0 } }, { getSrc: () => src, mine: true });
    const del = !canEdit() ? null : h("button.icon-btn", { type: "button", "aria-label": m.kind === "video" ? "Delete video" : "Delete recording", title: "Delete", onclick: async () => {
      if (!(await confirmBox(m.kind === "video" ? "Delete this video?" : "Delete this recording?", { danger: true, ok: "Delete" }))) return;
      await save({ media: (p.media || []).filter((x) => x.file !== m.file) });
    } }, plainIcon("delete"));
    return h("div.ft-media", h("div.row.between", h("small.muted.no-i18n", m.title || (m.kind === "video" ? "Video" : "Voice recording")), del), player);
  }));
}

async function paintFriend(p, box, save, closeSheet) {
  if (p.me) { box.replaceChildren(); return; }   // that's you: no friend link, no messaging yourself
  const link = canEdit() ? button("Link to a friend", () => pickFriend((f) => save({ friend: f.id })), { icon: "link" }) : "";
  if (!p.friend) { box.replaceChildren(link); return; }
  box.replaceChildren(h("small.muted", "Linked to a friend…"));
  let info = null;
  try { info = (await api(`${base()}/friends`)).friends[String(p.friend)] || null; } catch {}
  const unlink = !canEdit() ? null : button("Unlink", async () => { if (await confirmBox("Unlink this friend from them?", { ok: "Unlink" })) save({ friend: null }); }, { icon: "close" });
  if (!info) { box.replaceChildren(h("div.row.between.wrap", h("small.muted", "Linked to someone who isn't on the friends list any more."), unlink || "")); return; }
  const message = info.chat ? button("Message", async () => {
    try { const c = await socialPost(`/chats/dm/${info.id}`); closeSheet(); navigate(c.partner ? c.href || "#/chat/partner" : chatHref(c.id)); } catch (e) { fail(e); }
  }, { icon: "chat", kind: "" }) : null;
  box.replaceChildren(h("div.ft-friend", friendAvatar(info), h("div.grow", h("b.no-i18n", info.name), h("small.muted.no-i18n", ` @${info.username}`)), h("div.row", message, unlink)));
}

function pickFriend(onPick) {
  sheet("Link to a friend", (close) => {
    const body = h("div.stack", h("small.muted", "Loading your friends…"));
    sapi("/friends").then((fr) => {
      if (!fr.friends.length) {
        body.replaceChildren(h("p.muted", "No friends yet. Add them in Friends; once they accept, you can link them here."),
          button("Go to Friends", () => { close(); navigate("#/friends/add"); }, { icon: "users", kind: "" }));
        return;
      }
      body.replaceChildren(h("small.muted", "Pick who this is. Only your accepted friends are listed."),
        klist(fr.friends.map((f) => row({ lead: friendAvatar(f), title: h("span.no-i18n", f.name), sub: h("span.no-i18n", `@${f.username}`), onclick: () => { close(); onPick(f); } }))));
    }).catch((e) => body.replaceChildren(h("p.muted", e.message)));
    return body;
  });
}

function recordSheet(onDone) {
  let rec = null, closed = false, saved = false;
  sheet("Record a voice note", (close) => {
    const time = h("b.ft-rec-time", "0:00");
    const bars = h("div.wave.ft-rec-wave");
    const stop = h("button.btn.block", { type: "button", disabled: true, onclick: async () => {
      if (!rec) return;
      saved = true; stop.disabled = true;
      const r = await rec.stop(); close(); onDone(r);
    } }, plainIcon("stop"), " Stop and save");
    startRecording((t, levels) => { time.textContent = clock(t); bars.replaceChildren(...levels.slice(-40).map((l) => h("i.on", { style: { height: `${Math.max(8, l)}%` } }))); })
      .then((r) => { if (closed) r.cancel(); else { rec = r; stop.disabled = false; } })
      .catch((e) => { close(); fail(e); });
    return h("div.stack.center.ft-rec", h("p.muted", "Recording… speak close to the microphone."), time, bars, stop,
      h("button.btn.line.block", { type: "button", onclick: () => close() }, "Cancel"));
  }, { onClose: () => { closed = true; if (!saved) rec?.cancel(); } });
}

// ── importing: Word, GEDCOM or JSON, always previewed first ─────────────────
// The JSON format is documented in services/family_export.py; this is the short version.
const JSON_EXAMPLE = {
  format: "meowfee-family-tree", version: 1, tree: { name: "Tan family" },
  people: [
    { id: "p1", name: "Tan Ah Kow 陈亚狗", gender: "m", born: "1930", born_approx: "~", living: "deceased", died: "1999-04-21", place: "Ipoh", kids_total: 2, partners: ["p2"] },
    { id: "p2", name: "Lim Mei 林美", gender: "f", born: "1935", living: "deceased", lineage: "spouse", partners: ["p1"] },
    { id: "p3", name: "Tan Boon 陈文", gender: "m", born: "1960-05-02", living: "living", phone: "+60 12 345 6789", parents: ["p1", "p2"], about: "Grew up in Ipoh.\n\nMoved to Penang in 1985." },
  ],
};
const AI_PROMPT = `Turn the family information I give you into a family tree file in EXACTLY this JSON format (output only the JSON, nothing else):

{
  "format": "meowfee-family-tree",      // required, exactly this text
  "version": 1,
  "tree": { "name": "<family name>" },
  "people": [                           // everyone, one object each
    {
      "id": "p1",                       // required, unique short text: p1, p2, p3…
      "name": "Full name",              // required; keep Chinese and English names together, e.g. "陈文 Tan Boon"
      "gender": "m",                    // "m", "f" or "x"; leave out if unknown
      "born": "1960-05-02",             // "YYYY", "YYYY-MM" or "YYYY-MM-DD"; leave out if unknown
      "born_approx": "~",               // only if the year is rough: "~" about, "<" before, ">" after
      "living": "living",               // "living", "deceased" or "unknown"
      "died": "1999",                   // only if deceased and known, same date format as born
      "died_approx": "",                // like born_approx
      "lineage": "blood",               // "blood" = child of people in this file; "spouse" = married in
      "place": "Ipoh",                  // where they live or were born, up to 80 characters
      "phone": "+60 12 345 6789",       // digits, spaces and + only
      "note": "short note",             // up to 1000 characters
      "about": "Longer life story.",    // up to 5000 characters, plain text, blank line between paragraphs
      "kids_total": 3,                  // how many children they had, if known (even if not all are listed)
      "parents": ["p0"],                // ids of their parents in this file, at most 2
      "partners": ["p2"]                // ids of their husband/wife/partners, at most 6
    }
  ]
}

Rules: use only these fields; every id in "parents" and "partners" must be the id of someone in the file; list partners on both people; leave out anything you don't know instead of guessing; don't invent people. Here is the family information:
`;

function importSheet(ctx) {
  sheet("Import a family file", (close) => {
    let into = T && canEdit() ? "this" : "new";
    const where = h("div.chips");
    const paintWhere = () => where.replaceChildren(...[["this", T ? `Into “${T.name}”` : ""], ["new", "As a new tree"]].filter(([k, l]) => l && (k === "new" || canEdit()))
      .map(([k, l]) => h("button.chip" + (into === k ? ".on" : ""), { type: "button", onclick: () => { into = k; paintWhere(); } }, l)));
    paintWhere();
    const input = h("input.hidden", { type: "file", accept: ".docx,.ged,.gedcom,.json,application/json,text/plain" });
    input.addEventListener("change", async () => {
      const f = input.files[0]; input.value = ""; if (!f) return;
      if (!/\.(docx|ged|gedcom|json)$/i.test(f.name)) return toast("Choose a .docx, .ged or .json file");
      const url = into === "this" ? `${base()}/import` : "/api/family/import";
      try {
        const prev = await api(url, { method: "POST", raw: f, type: f.type || "application/octet-stream", label: "Reading your family file" });
        close(); previewSheet(prev, ctx, into === "this" ? null : (prev.title || f.name.replace(/\.[^.]+$/, "")).slice(0, 80));
      } catch (e) { fail(e); }
    });
    const copyPrompt = async () => { try { await navigator.clipboard.writeText(AI_PROMPT); toast("Copied: paste it into your AI assistant, then add your family's details"); } catch { toast("Couldn't copy here"); } };
    const template = () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(JSON_EXAMPLE, null, 1)], { type: "application/json" }));
      const a = h("a", { href: url, download: "family-tree-template.json" }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
    return h("div.stack",
      h("p", "A Word document, a GEDCOM file from another family tree app, or a JSON family file. You'll see everyone before anything is added."),
      where, button("Choose a file", () => input.click(), { icon: "download", kind: "" }), input,
      h("details.ft-help", h("summary", h("b", "File format")),
        h("b", "JSON (best: nothing is guessed)"),
        h("p.muted", "One object with \"format\": \"meowfee-family-tree\" and a list of \"people\". Each person needs an \"id\" and a \"name\"; parents and partners refer to other people's ids. Dates are YYYY, YYYY-MM or YYYY-MM-DD. Anything else is checked, and a mistake is shown with where it is."),
        h("pre.ft-code.no-i18n", JSON.stringify(JSON_EXAMPLE, null, 1)),
        h("p.muted", "Fields: id, name, gender (m/f/x), born, born_approx (~ about, < before, > after), living (living/deceased/unknown), died, died_approx, lineage (blood or spouse), place, phone, note (1000 characters), about (5000), kids_total, parents (up to 2), partners (up to 6)."),
        h("b", "GEDCOM (.ged, 5.5.1 or 7)"),
        h("p.muted", "People (INDI) with NAME, SEX, BIRT and DEAT (DATE, with ABT/BEF/AFT/EST, and PLAC; DEAT Y for deceased), RESI, PHON and NOTE; families (FAM) with HUSB, WIFE and CHIL. Other records are skipped."),
        h("b", "Word (.docx)"),
        h("p.muted", "The eldest person first, then lines like “Dob: 1950”, “Gender: male”, “Spouse: Name (1952)”, “Children: 3”. Each child starts with “First –”, “1)” or a numbered list, and is best typed in Heading 1, 2, 3… (one level per generation). Lists starting again at 1) are the children of the person just above. Anyone the document leaves unclear is marked “check” in the preview."),
        h("div.row.wrap", button("Copy instructions for an AI", copyPrompt, { icon: "doc" }), button("Download template", template, { icon: "download" }))));
  });
}

// Who's in the file: untick people, fix who someone's parents are, mark who married in.
function previewSheet(prev, ctx, newName) {
  const by = new Map(prev.people.map((p) => [p.key, p]));
  const skip = new Set();
  const nameOf = (k) => by.get(k)?.name || "";
  const unsure = prev.people.filter((p) => p.unsure).length;
  sheet(newName ? "Import as a new tree" : "Import into this tree", (close) => {
    const go = h("button.btn.block", { type: "button" });
    const nameIn = newName ? h("input.no-i18n", { value: newName, maxlength: 80, placeholder: "Name of the new tree" }) : null;
    const paintGo = () => {
      const n = prev.people.filter((p) => !p.exists && !skip.has(p.key)).length;
      go.textContent = newName ? `Make the tree with ${n} ${n === 1 ? "person" : "people"}` : n ? `Add ${n} ${n === 1 ? "person" : "people"} to the tree` : "Add the links to the tree";
      go.disabled = prev.people.every((p) => skip.has(p.key));
    };
    go.addEventListener("click", async () => {
      go.disabled = true;
      const people = prev.people.map((p) => ({ ...p, skip: skip.has(p.key) }));
      try {
        if (newName) {
          const r = await post("/api/family/import/confirm", { name: nameIn.value.trim() || newName, people });
          openTree(r.tree.id); close(); toast(`Made “${r.tree.name}” with ${r.created} people`); ctx.draw(); return;
        }
        const r = await post(`${base()}/import/confirm`, { people });
        close();
        toast(r.created ? `Added ${r.created} ${r.created === 1 ? "person" : "people"}${r.matched ? ` (${r.matched} already there)` : ""}` : "Everyone was already in your tree; links updated");
        dirty(); ctx.draw();
      } catch (e) { fail(e); paintGo(); }
    });
    // parents: anyone who isn't married in, with their partner
    const parentChoices = prev.people.filter((q) => q.lineage !== "spouse");
    const list = h("div.stack");
    const personRow = (p) => {
      const cb = h("input", { type: "checkbox", checked: !skip.has(p.key), "aria-label": `Include ${p.name}` });
      cb.addEventListener("change", () => { if (cb.checked) skip.delete(p.key); else skip.add(p.key); paintGo(); });
      const sel = h("select.ft-imp-parent", { "aria-label": `${p.name}'s parents`, onchange: () => {
        const k = sel.value, q = by.get(k);
        p.parents = k ? [k, ...(q?.partners || []).filter((x) => by.get(x)?.lineage === "spouse").slice(0, 1)] : [];
        p.unsure = false; p.lineage = k ? "blood" : p.lineage; paint();
      } }, h("option", { value: "" }, p.lineage === "spouse" ? "Married in (no parents here)" : "No parents in this file"),
        parentChoices.filter((q) => q.key !== p.key).map((q) => h("option", { value: q.key, selected: p.parents[0] === q.key },
          `Child of ${q.name}${q.partners.length ? ` & ${q.partners.map(nameOf).slice(0, 1).join("")}` : ""}`)));
      const married = h("label.row.small", h("input", { type: "checkbox", checked: p.lineage === "spouse", onchange: (e) => { p.lineage = e.target.checked ? "spouse" : "blood"; if (p.lineage === "spouse") p.parents = []; paint(); } }), h("span", "married in"));
      const sub = [bornYear(p) ? `born ${bornYear(p)}` : null, p.died ? `died ${year(p.died)}` : p.living === "deceased" ? "deceased" : null,
        p.partners.length ? `partner of ${p.partners.map(nameOf).join(", ")}` : null, p.phone ? `☎ ${p.phone}` : null, p.place || null].filter(Boolean).join(" · ");
      return h("div.ft-imp-row" + (p.unsure ? ".unsure" : ""), cb, h("span.grow", h("b.no-i18n", p.name),
        p.exists ? h("span.chip.small.ft-imp-have", "Already in your tree") : null,
        p.unsure ? h("span.chip.small.ft-imp-check", `Check: ${p.why || "unclear in the file"}`) : null,
        sub ? h("small.muted.no-i18n", sub) : null, h("div.row.wrap", sel, married)));
    };
    const paint = () => {
      const gens = [...new Set(prev.people.map((p) => p.gen))].sort((a, b) => a - b);
      list.replaceChildren(...gens.map((g) => h("div.ft-imp-gen", h("b.muted", g === gens[0] ? "Eldest generation" : `Generation ${g - gens[0] + 1}`), prev.people.filter((p) => p.gen === g).map(personRow))));
    };
    paint(); paintGo();
    return h("div.stack.ft-import",
      h("p", prev.title ? h("b.no-i18n", prev.title) : null, prev.title ? h("br") : null,
        `${prev.people.length} ${prev.people.length === 1 ? "person" : "people"} in ${prev.generations} ${prev.generations === 1 ? "generation" : "generations"}. Untick anyone you don't want, and fix anyone's parents with the menu under their name.${newName ? "" : " People already in your tree (same name and birth year) aren't added twice."}`),
      nameIn,
      unsure ? h("div.card.ft-imp-note", h("b", `${unsure} ${unsure === 1 ? "person needs" : "people need"} checking`), h("small.muted", "The file doesn't say clearly where they belong. They're placed by the best reading and marked “Check”: pick their parents if it's wrong.")) : null,
      prev.incomplete.length ? h("div.card.ft-imp-note", h("b", "Incomplete in the file"),
        h("ul", prev.incomplete.map((i) => h("li", h("span.no-i18n", i.name), `: ${i.listed} of ${i.total} children listed`))),
        h("small.muted", "Add the others later with “+ Child”.")) : null,
      prev.warnings.length ? h("details", h("summary", `${prev.warnings.length} note${prev.warnings.length === 1 ? "" : "s"} about the file`), h("ul.no-i18n", prev.warnings.map((w) => h("li", w)))) : null,
      list, go);
  });
}

// ── merging another tree into this one ──────────────────────────────────────
function mergePick(ctx, others) {
  choose("Merge which tree into this one?", others.map((t) => ({ emoji: "🌳", label: t.name, sub: t.owner.id === store.me.id ? "Yours" : `${t.owner.name}'s`, onclick: async () => {
    try { mergeSheet(ctx, await api(`${base()}/merge/${t.id}`)); } catch (e) { fail(e); }
  } })));
}

function mergeSheet(ctx, prev) {
  const off = new Set();    // matched pairs to unlink (their person is added as new instead)
  const skip = new Set();   // new people to leave out
  sheet(`Merge “${prev.source.name}” in`, (close) => {
    const who = (p) => [p.name, bornYear(p)].filter(Boolean).join(", ");
    const pairRow = (x) => h("label.ft-imp-row", h("input", { type: "checkbox", checked: x.sure, onchange: (e) => { if (e.target.checked) off.delete(x.source.id); else off.add(x.source.id); } }),
      h("span.grow", h("b.no-i18n", who(x.source)), h("small.muted.no-i18n", `is ${who(x.target)} in this tree${x.sure ? "" : " (not sure: tick to merge them)"}`)));
    prev.pairs.forEach((x) => { if (!x.sure) off.add(x.source.id); });
    const newRow = (p) => h("label.ft-imp-row", h("input", { type: "checkbox", checked: true, onchange: (e) => { if (e.target.checked) skip.delete(p.id); else skip.add(p.id); } }),
      h("span.grow", h("b.no-i18n", who(p))));
    const mine = h("select", { "aria-label": "Someone in this tree" }, h("option", { value: "" }, "Someone in this tree…"), prev.target.map((p) => h("option", { value: `t:${p.id}` }, who(p))));
    const theirs = h("select", { "aria-label": `Someone from ${prev.source.name}` }, h("option", { value: "" }, `Someone from “${prev.source.name}”…`),
      [...prev.pairs.map((x) => x.source), ...prev.new].map((p) => h("option", { value: `s:${p.id}` }, who(p))));
    const go = h("button.btn.block", { type: "button", onclick: async () => {
      const link = mine.value && theirs.value ? [mine.value, theirs.value] : null;
      if (!!mine.value !== !!theirs.value) return toast("Pick both partners, or neither");
      go.disabled = true;
      try {
        const r = await post(`${base()}/merge`, { source: prev.source.id, pairs: prev.pairs.filter((x) => !off.has(x.source.id)).map((x) => [x.source.id, x.target.id]), skip: [...skip], link });
        close(); dirty(); toast(`Merged: ${r.created} added, ${r.matched} matched. Undo it from History if needed.`); ctx.draw();
      } catch (e) { fail(e); go.disabled = false; }
    } }, "Merge");
    return h("div.stack.ft-import",
      h("p.muted", `Everyone in “${prev.source.name}” is copied in with their links, photos and recordings. People who are the same person become one: empty details are filled in and both notes are kept. “${prev.source.name}” itself isn't changed.`),
      prev.pairs.length ? h("b", `The same person (${prev.pairs.length})`) : null, ...prev.pairs.map(pairRow),
      prev.new.length ? h("b", `New to this tree (${prev.new.length})`) : null, ...prev.new.map(newRow),
      h("b", "Make two people partners (optional)"), h("small.muted", "E.g. the couple whose marriage joins the two families."), mine, theirs, go);
  });
}
