// life/family — Family tree: add your family (parents, partners, children, siblings),
// with photos, dates and places, and see everyone as a tree you can pan and zoom, or as
// a list. Each person shows how they're related to you (mother, cousin, sister-in-law…).
// People belong to a tree (services/family.py), linked by their parents and partners;
// children and siblings follow from those links. You can have several trees, share one
// with friends (admin, edit or view), keep your own copy of a tree, undo changes (trash
// and history), export it (GEDCOM, JSON) and colour the tree by gender, generation,
// branch or living/deceased. Each person can have a phone number, videos and voice
// recordings, and a link to one of your friends; a whole tree can be imported from Word.
import { h, store, toast, fail, sheet, confirmBox, trustedHTML, esc, api, post, patch, del } from "../core.js";
import { toolPage, sectionKey, empty, button, list as klist, row, choose } from "../ui/kit.js";
import { uploadChatFile, compressImage } from "../chat/media.js";
import { startRecording, voicePlayer } from "../chat/voice.js";
import { clock } from "../chat/format.js";
import { plainIcon } from "../app/icons.js";
import { sapi, post as socialPost, chatHref, avatar as friendAvatar } from "../community/shared.js";

const SECTIONS = [{ key: "tree", label: "Tree", icon: "tree", cat: "us" }, { key: "list", label: "Everyone", icon: "users", cat: "us" }];
const W = 150, HGT = 84, GAP = 26, PGAP = 18, VGAP = 70;
const year = (d) => (d ? String(d).slice(0, 4) : "");
// "<1910" (before), ">2000" (after), "c.1950" (about): years from old family records
const bornYear = (p) => (p.born ? `${p.born_approx === "~" ? "c." : p.born_approx || ""}${year(p.born)}` : "");
const lifespan = (p) => (p.born || p.died ? `${bornYear(p) || "?"}${p.died ? `–${year(p.died)}` : ""}` : "");
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
function ageOf(p) {
  if (!p.born || p.born_approx === "<" || p.born_approx === ">") return null;
  const end = p.died ? new Date(p.died.length === 4 ? `${p.died}-07-01` : p.died) : new Date();
  const b = new Date(p.born.length === 4 ? `${p.born}-07-01` : p.born);
  const a = Math.floor((end - b) / 31557600000);
  return Number.isFinite(a) && a >= 0 && a < 130 ? a : null;
}

// ── relationships ───────────────────────────────────────────────────────────
function graph(people) {
  const by = new Map(people.map((p) => [p.id, p]));
  const kids = new Map(people.map((p) => [p.id, []]));
  const partners = new Map(people.map((p) => [p.id, new Set()]));
  for (const p of people) {
    for (const q of p.parents || []) if (by.has(q)) kids.get(q).push(p.id);
    for (const q of p.partners || []) if (by.has(q)) { partners.get(p.id).add(q); partners.get(q).add(p.id); }
  }
  const parents = (id) => (by.get(id)?.parents || []).filter((q) => by.has(q));
  const siblings = (id) => { const ps = parents(id); return ps.length ? [...new Set(ps.flatMap((q) => kids.get(q)))].filter((x) => x !== id) : []; };
  return { by, kids, partners, parents, siblings };
}
// The shortest path from you: U = to a parent, D = to a child, P = to a partner.
function pathsFrom(g, start) {
  const out = new Map([[start, ""]]), q = [start];
  while (q.length) {
    const id = q.shift(), path = out.get(id);
    if (path.length >= 6) continue;
    const step = (x, s) => { if (!out.has(x)) { out.set(x, path + s); q.push(x); } };
    g.parents(id).forEach((x) => step(x, "U"));
    g.kids.get(id).forEach((x) => step(x, "D"));
    g.partners.get(id).forEach((x) => step(x, "P"));
  }
  return out;
}
const G = (p, f, m, x) => (p.gender === "f" ? f : p.gender === "m" ? m : x);
function kinship(path, p) {
  const great = (n) => "great-".repeat(Math.max(0, n));
  if (path === "") return "You";
  if (/^U+$/.test(path)) { const n = path.length; return n === 1 ? G(p, "Mother", "Father", "Parent") : `${great(n - 2)}${G(p, "grandmother", "grandfather", "grandparent")}`.replace(/^./, (c) => c.toUpperCase()); }
  if (/^D+$/.test(path)) { const n = path.length; return n === 1 ? G(p, "Daughter", "Son", "Child") : `${great(n - 2)}${G(p, "granddaughter", "grandson", "grandchild")}`.replace(/^./, (c) => c.toUpperCase()); }
  const T = {
    P: G(p, "Wife", "Husband", "Partner"), UD: G(p, "Sister", "Brother", "Sibling"), UP: G(p, "Stepmother", "Stepfather", "Step-parent"),
    UUD: G(p, "Aunt", "Uncle", "Aunt or uncle"), UUDP: G(p, "Aunt", "Uncle", "Aunt or uncle"), UDD: G(p, "Niece", "Nephew", "Niece or nephew"), UUDD: "Cousin", UUUDD: "First cousin once removed", UUDDD: "First cousin once removed", UUUDDD: "Second cousin",
    PU: G(p, "Mother-in-law", "Father-in-law", "Parent-in-law"), PUU: G(p, "Grandmother-in-law", "Grandfather-in-law", "Grandparent-in-law"), PUD: G(p, "Sister-in-law", "Brother-in-law", "Sibling-in-law"), UDP: G(p, "Sister-in-law", "Brother-in-law", "Sibling-in-law"),
    DP: G(p, "Daughter-in-law", "Son-in-law", "Child-in-law"), PD: G(p, "Stepdaughter", "Stepson", "Stepchild"), UUUD: G(p, "Great-aunt", "Great-uncle", "Great-aunt or uncle"), UDDD: G(p, "Grandniece", "Grandnephew", "Grandniece or nephew"),
    PUDD: G(p, "Niece", "Nephew", "Niece or nephew"), PUUD: G(p, "Aunt", "Uncle", "Aunt or uncle"), DPU: "Co-parent-in-law", UDPU: "Relative by marriage",
  };
  return T[path] || (path.includes("P") ? "Relative by marriage" : "Relative");
}

// ── layout ──────────────────────────────────────────────────────────────────
function layout(people, focus) {
  const g = graph(people);
  const gen = new Map(), order = [];
  const visit = (start, base) => {
    gen.set(start, base); const q = [start];
    while (q.length) {
      const id = q.shift(); order.push(id);
      const at = gen.get(id);
      for (const [xs, d] of [[g.parents(id), -1], [g.kids.get(id), 1], [[...g.partners.get(id)], 0]]) for (const x of xs) if (!gen.has(x)) { gen.set(x, at + d); q.push(x); }
    }
  };
  if (focus && g.by.has(focus)) visit(focus, 0);
  for (const p of people) if (!gen.has(p.id)) visit(p.id, 0);
  const levels = new Map();
  for (const id of order) { const l = gen.get(id); if (!levels.has(l)) levels.set(l, []); levels.get(l).push(id); }
  const keys = [...levels.keys()].sort((a, b) => a - b);
  // units: a person with their partners on the same row, kept side by side
  const unitsOf = (ids) => {
    const seen = new Set(), units = [];
    for (const id of ids) {
      if (seen.has(id)) continue;
      const u = [id]; seen.add(id);
      for (const q of g.partners.get(id)) if (gen.get(q) === gen.get(id) && !seen.has(q)) { u.push(q); seen.add(q); }
      units.push(u);
    }
    return units;
  };
  const rows = new Map(keys.map((k) => [k, unitsOf(levels.get(k))]));
  const x = new Map();
  const widthOf = (u) => u.length * W + (u.length - 1) * PGAP;
  const place = (k) => { let at = 0; for (const u of rows.get(k)) { u.forEach((id, i) => x.set(id, at + i * (W + PGAP))); at += widthOf(u) + GAP; } };
  keys.forEach(place);
  const centre = (u) => u.reduce((s, id) => s + x.get(id) + W / 2, 0) / u.length;
  const anchor = (u, dir) => { const xs = u.flatMap((id) => (dir < 0 ? g.parents(id) : g.kids.get(id))).filter((q) => x.has(q)).map((q) => x.get(q) + W / 2); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
  // a few sweeps: order each row by where its parents (then children) are, then pull
  // each unit towards them without overlapping
  for (let pass = 0; pass < 4; pass++) {
    const seq = pass % 2 ? [...keys].reverse() : keys;
    for (const k of seq) {
      const dir = pass % 2 ? 1 : -1;
      const us = rows.get(k);
      us.sort((a, b) => (anchor(a, dir) ?? centre(a)) - (anchor(b, dir) ?? centre(b)));
      let min = -Infinity;
      for (const u of us) {
        const want = (anchor(u, dir) ?? anchor(u, -dir) ?? centre(u)) - widthOf(u) / 2;
        const start = Math.max(min, want);
        u.forEach((id, i) => x.set(id, start + i * (W + PGAP)));
        min = start + widthOf(u) + GAP;
      }
    }
  }
  const y = new Map([...gen].map(([id, l]) => [id, (l - keys[0]) * (HGT + VGAP)]));
  return { g, x, y, gen, keys };
}

function treeSVG(people, focus, rel, hl, colour) {
  const { g, x, y, gen, keys } = layout(people, focus);
  const lines = [], nodes = [];
  // couples
  for (const p of people) for (const q of g.partners.get(p.id)) if (p.id < q && y.get(p.id) === y.get(q)) {
    const [a, b] = [p.id, q].sort((m, n) => x.get(m) - x.get(n));
    lines.push(`<path class="ft-couple" d="M${x.get(a) + W},${y.get(a) + HGT / 2}H${x.get(b)}"/>`);
  }
  // children, grouped by their parents
  const fam = new Map();
  for (const p of people) { const ps = g.parents(p.id); if (!ps.length) continue; const key = [...ps].sort().join(","); if (!fam.has(key)) fam.set(key, { ps, kids: [] }); fam.get(key).kids.push(p.id); }
  for (const { ps, kids } of fam.values()) {
    const top = Math.max(...ps.map((q) => y.get(q))) + (ps.length === 2 ? HGT / 2 : HGT);
    const from = ps.reduce((s, q) => s + x.get(q) + W / 2, 0) / ps.length;
    const kidTop = Math.min(...kids.map((k) => y.get(k)));
    const mid = kidTop - VGAP / 2;
    const xs = kids.map((k) => x.get(k) + W / 2);
    lines.push(`<path class="ft-line" d="M${from},${top}V${mid}M${Math.min(from, ...xs)},${mid}H${Math.max(from, ...xs)}${xs.map((cx, i) => `M${cx},${mid}V${y.get(kids[i])}`).join("")}"/>`);
  }
  for (const p of people) {
    const px = x.get(p.id), py = y.get(p.id), r = rel.get(p.id);
    const pic = p.photo ? `<clipPath id="c${p.id}"><circle cx="${px + 30}" cy="${py + HGT / 2}" r="20"/></clipPath><image href="/media/${esc(p.photo)}" x="${px + 10}" y="${py + HGT / 2 - 20}" width="40" height="40" preserveAspectRatio="xMidYMid slice" clip-path="url(#c${p.id})"/>`
      : `<circle cx="${px + 30}" cy="${py + HGT / 2}" r="20" class="ft-av ft-${p.gender || "x"}"/><text x="${px + 30}" y="${py + HGT / 2 + 6}" text-anchor="middle" class="ft-ini">${esc((p.name || "?").trim().charAt(0).toUpperCase())}</text>`;
    const c = colour ? colour.of(p) : "";
    nodes.push(`<g class="ft-node${p.me ? " me" : ""}${p.died ? " gone" : ""}${p.id === hl ? " hl" : ""}"${c ? ` style="--ft-c:${esc(c)}"` : ""} data-id="${p.id}" tabindex="0" role="button" aria-label="${esc(p.name)}">
      <rect x="${px}" y="${py}" width="${W}" height="${HGT}" rx="16"/>${pic}<clipPath id="t${p.id}"><rect x="${px + 54}" y="${py}" width="${W - 60}" height="${HGT}"/></clipPath><g clip-path="url(#t${p.id})">
      <text x="${px + 58}" y="${py + 30}" class="ft-name">${esc(fitText(p.name, 13))}</text>
      <text x="${px + 58}" y="${py + 48}" class="ft-sub">${esc(lifespan(p))}</text>
      ${r ? `<text x="${px + 58}" y="${py + 65}" class="ft-rel">${esc(fitText(r, 15))}</text>` : ""}</g></g>`);
  }
  const xsAll = people.map((p) => x.get(p.id)), ysAll = people.map((p) => y.get(p.id));
  const box = { x: Math.min(...xsAll) - 30, y: Math.min(...ysAll) - 30, w: Math.max(...xsAll) - Math.min(...xsAll) + W + 60, h: Math.max(...ysAll) - Math.min(...ysAll) + HGT + 60 };
  return { svg: `<g class="ft-lines">${lines.join("")}</g>${nodes.join("")}`, box, x, y, gen, keys };
}

// A person's close family: parents (and their partners), partners, siblings,
// children (and their partners) and grandchildren. Big trees read better a branch at a time.
function branchOf(g, id) {
  const out = new Set([id]);
  const add = (xs) => xs.forEach((q) => out.add(q));
  const ps = g.parents(id);
  add(ps); ps.forEach((q) => add([...g.partners.get(q)]));
  add([...g.partners.get(id)]); add(g.siblings(id));
  for (const k of g.kids.get(id)) { out.add(k); add([...g.partners.get(k)]); add(g.kids.get(k)); }
  return out;
}
const norm = (t) => String(t || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const matches = (p, q) => !q || norm([p.name, p.place, p.note].join(" ")).includes(norm(q));

// Shorten to fit a card: wide (CJK) characters count double.
function fitText(t, units) {
  let n = 0, out = "";
  for (const ch of String(t || "")) { n += /[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 2 : 1; if (n > units) return out.trimEnd() + "…"; out += ch; }
  return out;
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
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
function openTree(id) { lsSet(TREE_KEY, String(id)); dirty(true); }

// ── colours ─────────────────────────────────────────────────────────────────
const MODES = [["gender", "Gender"], ["generation", "Generation"], ["branch", "Family branch"], ["living", "Living or not"]];
const THEMES = {
  pastel: { label: "Soft pastel", c: ["#f6c3d3", "#bcd5f2", "#c9e4c5", "#fde2b3", "#cfc2dd", "#b8e3e0", "#f3d1b5", "#e5d9a8"], gone: "#c9c4c0" },
  warm: { label: "Warm", c: ["#e8875b", "#d9a441", "#c2604f", "#e3b17a", "#b5735a", "#f0a07c", "#c98b3c", "#a85d4a"], gone: "#a39a92" },
  contrast: { label: "High contrast", c: ["#d7263d", "#1b6ca8", "#2e933c", "#f49d00", "#7b2cbf", "#00a6a6", "#c2185b", "#5d4037"], gone: "#6e6e6e" },
};
function colourPref() {
  let v = {};
  try { v = JSON.parse(lsGet(COLOUR_KEY) || "{}") || {}; } catch {}
  return { mode: MODES.some(([k]) => k === v.mode) ? v.mode : "gender", theme: THEMES[v.theme] ? v.theme : "pastel" };
}
// A colour for each person, and the legend that explains them.
function colourer(ctx, gen, keys) {
  const { mode, theme } = colourPref(), pal = THEMES[theme].c, gone = THEMES[theme].gone;
  const { g, people, me } = ctx;
  if (mode === "generation") {
    return { mode, of: (p) => pal[((gen.get(p.id) ?? 0) - keys[0]) % pal.length], legend: keys.slice(0, pal.length).map((k, i) => [pal[i], `Generation ${i + 1}`]) };
  }
  if (mode === "living") return { mode, of: (p) => (p.died ? gone : pal[2]), legend: [[pal[2], "Living"], [gone, "Deceased"]] };
  if (mode === "branch") {
    // the root: walk up from you (or the first person) to the eldest ancestor; each of their children's lines is a hue
    let root = me?.id ?? people[0]?.id; const seen = new Set();
    while (root != null && !seen.has(root) && g.parents(root).length) { seen.add(root); root = g.parents(root)[0]; }
    const hue = new Map(), legend = [];
    (root != null ? g.kids.get(root) : []).forEach((kid, i) => {
      const c = pal[i % pal.length]; legend.push([c, `${g.by.get(kid)?.name || ""}'s line`]);
      const q = [kid];
      while (q.length) { const id = q.shift(); if (hue.has(id)) continue; hue.set(id, c); g.partners.get(id).forEach((x) => { if (!hue.has(x)) hue.set(x, c); }); q.push(...g.kids.get(id)); }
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
  const key = sectionKey(params, SECTIONS);
  const trees = await loadTrees();
  const page = (...body) => toolPage({ tool: "family", sections: SECTIONS, current: key, cls: "life-tool family" }, h("div.stack", ...body));
  const start = { me: true, name: store.me.display_name, gender: { female: "f", male: "m" }[store.me.profile?.gender] || null };
  if (!trees.length) {
    T = null;
    const ctx0 = { people: [], g: graph([]), rel: new Map(), draw, me: null };
    const begin = (then) => async () => { try { await newTree("My family"); then(); } catch (e) { fail(e); } };
    return page(empty({ icon: "tree", title: "Start your family tree", text: "Begin with yourself, then add your parents, partner, children and siblings. Add photos, birthdays and places.",
      action: { label: "Start with me", onclick: begin(() => editSheet(null, ctx0, start)) } }),
      h("div.row.wrap.center", button("Import from Word", begin(() => importWord(ctx0)), { icon: "doc" }), button("Restore a backup (JSON)", () => importJSON(draw), { icon: "download" })));
  }
  const want = Number(lsGet(TREE_KEY));
  const id = trees.some((t) => t.id === want) ? want : trees[0].id;
  let data;
  try { data = await loadTree(id); } catch (e) { if (e.status === 404) { dirty(true); lsSet(TREE_KEY, ""); } throw e; }
  T = data.tree;
  const people = data.people;
  const me = people.find((p) => p.me);
  const g = graph(people);
  const paths = me ? pathsFrom(g, me.id) : new Map();
  const rel = new Map(people.map((p) => [p.id, paths.has(p.id) ? kinship(paths.get(p.id), p) : ""]));
  const ctx = { people, g, rel, draw, me, trees };
  const bar = treeBar(ctx, state);
  const add = () => editSheet(null, ctx, {});
  if (!people.length) {
    colourOf = null;
    return page(bar, empty({ icon: "tree", title: canEdit() ? "No one in this tree yet" : "No one in this tree yet",
      text: canEdit() ? "Begin with yourself, then add your parents, partner, children and siblings." : "Whoever shared it hasn't added anyone yet.",
      action: canEdit() ? { label: "Start with me", onclick: () => editSheet(null, ctx, start) } : null }),
      canEdit() ? h("div.center", button("Import from Word", () => importWord(ctx), { icon: "doc" })) : null);
  }
  ctx.state = state;
  if (state.focus && !g.by.has(state.focus)) state.focus = null;
  const lay = layout(people, me?.id || people[0].id);
  ctx.colour = colourer(ctx, lay.gen, lay.keys);
  colourOf = ctx.colour.mode === "gender" ? null : ctx.colour.of;
  let body = key === "list" ? listView(ctx, state) : treeView(ctx, state);
  ctx.relist = () => { const nb = listView(ctx, state); body.replaceWith(nb); body = nb; };   // search filters in place, keeping the keyboard open
  return page(bar,
    h("div.row.between.wrap", h("small.muted", `${people.length} ${people.length === 1 ? "person" : "people"}${me ? "" : " · tap someone and choose “This is me” to see how everyone's related to you"}`),
      canEdit() ? h("div.row.wrap", button("Import from Word", () => importWord(ctx), { icon: "doc" }), button("Add someone", add, { icon: "add", kind: "" })) : null),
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
const reset = (state) => { state.focus = null; state.hl = null; state.view = null; state.q = ""; };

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
  const items = [
    { emoji: "📄", label: "Download as GEDCOM (.ged)", sub: "For other family tree apps", onclick: () => download("ged") },
    { emoji: "💾", label: "Download a backup (JSON)", sub: "Everyone, with phones and notes", onclick: () => download("json") },
    { emoji: "🌿", label: "Keep a copy", sub: "A tree of your own with everyone in this one", onclick: async () => {
      if (!(await confirmBox(`Make your own copy of “${T.name}”? Changes to either won't affect the other.`, { ok: "Make a copy" }))) return;
      try { const t = await post(`${base()}/fork`, {}); openTree(t.id); reset(state); toast("Copied: this is your own tree"); ctx.draw(); } catch (e) { fail(e); }
    } },
    { emoji: "🕘", label: "History", sub: "Who changed what", onclick: () => historySheet(ctx) },
    canEdit() ? { emoji: "🗑️", label: "Trash", sub: "Restore people who were removed", onclick: () => trashSheet(ctx) } : null,
    { emoji: "📥", label: "Restore a backup (JSON)", sub: "As a new tree", onclick: () => importJSON(ctx.draw) },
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
      const rows = r.members.map((m) => row({ title: h("span.no-i18n", m.name), sub: h("span.no-i18n", `@${m.username} · ${m.owner ? "owner" : m.partner ? "partner · can edit" : { admin: "admin", edit: "can edit", view: "view only" }[m.role]}`),
        trailing: isAdmin() && !m.owner && !m.partner && m.id !== store.me.id ? h("div.row", roleSel(m), h("button.icon-btn", { type: "button", "aria-label": `Remove ${m.name}`, onclick: async () => {
          if (!(await confirmBox(`Stop sharing with ${m.name}?`, { ok: "Remove" }))) return;
          try { paint(await del(`${base()}/members/${m.id}`)); } catch (e) { fail(e); }
        } }, plainIcon("delete"))) : null }));
      const partner = isAdmin() && T.owner.id === store.me.id ? h("label.row", h("input", { type: "checkbox", checked: T.partner, onchange: async (e) => {
        try { T = await patch(base(), { partner: e.target.checked }); dirty(true); toast(T.partner ? "Your partner can edit it" : "Not shared with your partner"); } catch (err) { fail(err); }
      } }), h("span", "Your partner can edit it")) : null;
      const amMember = !r.members.some((m) => m.id === store.me.id && (m.owner || m.partner));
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

function importJSON(draw) {
  const input = h("input", { type: "file", accept: ".json,application/json" });
  input.addEventListener("change", async () => {
    const f = input.files[0]; if (!f) return;
    try {
      let doc; try { doc = JSON.parse(await f.text()); } catch { return toast("That isn't a family tree backup"); }
      const t = await post("/api/family/trees/import", doc);
      openTree(t.id); toast(`Restored as “${t.name}”`); draw();
    } catch (e) { fail(e); }
  });
  input.click();
}

function treeView(ctx, state) {
  const { me } = ctx;
  const shown = state.focus ? branchOf(ctx.g, state.focus) : null;
  const people = shown ? ctx.people.filter((p) => shown.has(p.id)) : ctx.people;
  const centreOn = state.hl && people.some((p) => p.id === state.hl) ? state.hl : state.focus || me?.id || null;
  const { svg, box, x, y, gen, keys } = treeSVG(people, state.focus || me?.id || people[0].id, ctx.rel, state.hl, ctx.colour);
  const wrap = h("div.ft-wrap");
  const { theme } = colourPref();
  const el = trustedHTML("div", `<svg class="ft-svg ft-c-${ctx.colour.mode} ft-t-${theme}" xmlns="http://www.w3.org/2000/svg"><g class="ft-world">${svg}</g></svg>`).firstElementChild;
  wrap.append(el);
  const world = el.querySelector(".ft-world");
  const v = state.view || { k: 1, tx: 0, ty: 0 };
  const apply = () => { world.setAttribute("transform", `translate(${v.tx} ${v.ty}) scale(${v.k})`); state.view = v; };
  const fit = (on) => {
    const r = wrap.getBoundingClientRect(); const w = r.width || 360, hh = r.height || 480;
    if (on != null) { v.k = Math.min(1.1, Math.max(0.5, Math.min(w / (W * 3), 1))); v.tx = w / 2 - (x.get(on) + W / 2) * v.k; v.ty = hh / 2 - (y.get(on) + HGT / 2) * v.k; }
    else { v.k = Math.max(0.25, Math.min(1.1, w / box.w, hh / box.h)); v.tx = (w - box.w * v.k) / 2 - box.x * v.k; v.ty = (hh - box.h * v.k) / 2 - box.y * v.k; }
    apply();
  };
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
    // the pointer is captured by the tree, so find the person under the finger
    if (moved < 6) { const n = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".ft-node"); if (n) personSheet(ctx.g.by.get(Number(n.dataset.id)), ctx); }
  };
  el.addEventListener("pointerup", up); el.addEventListener("pointercancel", (e) => pts.delete(e.pointerId));
  el.addEventListener("keydown", (e) => { const n = e.target.closest?.(".ft-node"); if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); personSheet(ctx.g.by.get(Number(n.dataset.id)), ctx); } });
  const zoomAt = (cx, cy, f) => { const k = Math.max(0.2, Math.min(2.5, v.k * f)); v.tx = cx - ((cx - v.tx) * k) / v.k; v.ty = cy - ((cy - v.ty) * k) / v.k; v.k = k; apply(); };
  el.addEventListener("wheel", (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.12 : 1 / 1.12); }, { passive: false });
  const zoomBtn = (f) => () => { const r = el.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, f); };
  requestAnimationFrame(() => (state.view ? apply() : fit(centreOn ?? null)));
  // jump to a generation (whole tree): centre that row
  const toGen = (k) => {
    const ids = [...gen].filter(([, l]) => l === k).map(([id]) => id);
    const r = wrap.getBoundingClientRect(); const w = r.width || 360, hh = r.height || 480;
    const xs = ids.map((id) => x.get(id) + W / 2);
    v.k = Math.max(0.45, Math.min(1, v.k)); v.tx = w / 2 - ((Math.min(...xs) + Math.max(...xs)) / 2) * v.k; v.ty = hh / 2 - (y.get(ids[0]) + HGT / 2) * v.k; apply();
  };
  const head = shown
    ? h("div.ft-branch", h("span", "Branch of ", h("b.no-i18n", ctx.g.by.get(state.focus)?.name || "")),
      button("Whole tree", () => { state.focus = null; state.view = null; ctx.draw(); }, { icon: "tree", kind: "" }))
    : keys.length > 1 ? h("div.chips.ft-gens", keys.map((k, i) => h("button.chip", { type: "button", onclick: () => toGen(k) }, `Generation ${i + 1}`))) : null;
  const ctl = h("div.ft-ctl", h("button.icon-btn", { type: "button", "aria-label": "Zoom in", onclick: zoomBtn(1.25) }, "+"), h("button.icon-btn", { type: "button", "aria-label": "Zoom out", onclick: zoomBtn(0.8) }, "−"),
      h("button.icon-btn", { type: "button", "aria-label": "Show everyone", title: "Show everyone", onclick: () => fit(null) }, "⤢"),
      me ? h("button.icon-btn", { type: "button", "aria-label": "Centre on me", title: "Centre on me", onclick: () => fit(me.id) }, "◎") : null);
  wrap.append(ctl);   // inside the frame, so the buttons sit in its corner
  const legend = h("div.ft-legend", ctx.colour.legend.map(([c, l]) => h("span", h("i", { style: { background: c } }), h("span.no-i18n", l))));
  return h("div.ft", head, wrap, legend,
    h("small.muted", "Drag to move, pinch or scroll to zoom, tap someone to see or add family."));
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
    const canSibling = g.parents(p.id).length > 0;
    const claim = p.me || !canEdit() ? null : button("This is me", async () => {
      try {
        await savePerson(p.id, { me: true }); toast("Now everyone shows how they're related to you"); close(); ctx.draw();
      } catch (e) { fail(e); }
    }, { icon: "user" });
    const branchBtn = ctx.state ? button("Show their branch", () => { ctx.state.focus = p.id; ctx.state.hl = p.id; ctx.state.view = null; close(); ctx.draw(); }, { icon: "tree" }) : null;
    return h("div.stack.ft-person", h("div.row.wrap", claim, branchBtn),
      h("div.ft-head", avatarOf(p, "xl"), h("div", h("h2.no-i18n", p.name), h("p.muted", [rel.get(p.id), lifespan(p), age != null ? (p.died ? `lived ${age} years` : `${age} years old`) : null].filter(Boolean).join(" · ")),
        p.place ? h("small.muted.no-i18n", `📍 ${p.place}`) : null)),
      p.note ? h("p.no-i18n.ft-note", p.note) : null,
      phoneRow(p),
      link(g.parents(p.id), "Parents"), link([...g.partners.get(p.id)], "Partners"), link(g.siblings(p.id), "Siblings"), link(g.kids.get(p.id), "Children"),
      p.kids_total && g.kids.get(p.id).length < p.kids_total ? h("small.muted", `${g.kids.get(p.id).length} of ${p.kids_total} children are in the tree so far`) : null,
      extrasOf(p, () => close()),
      canEdit() ? h("b", "Add") : null,
      !canEdit() ? null : h("div.chips",
        g.parents(p.id).length < 2 ? h("button.chip", { type: "button", onclick: () => { close(); editSheet(null, ctx, { childOf: p }); } }, "+ Parent") : null,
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
    const st = { name: p?.name || how.name || "", gender: p?.gender ?? how.gender ?? null, born: p?.born ? `${p.born_approx || ""}${p.born}` : "", died: p?.died || "", place: p?.place || "", phone: p?.phone || "", note: p?.note || "", photo: p?.photo || "", me: p?.me ?? !!how.me };
    const name = h("input.no-i18n", { value: st.name, maxlength: 80, placeholder: "Name" });
    const gbox = h("div.chips");
    const paintG = () => gbox.replaceChildren(...[["f", "Female"], ["m", "Male"], ["x", "Other"]].map(([k, l]) => h("button.chip" + (st.gender === k ? ".on" : ""), { type: "button", onclick: () => { st.gender = st.gender === k ? null : k; paintG(); } }, l)));
    paintG();
    const dateIn = (k, ph) => { const i = h("input", { value: st[k], placeholder: ph, maxlength: k === "born" ? 18 : 10, inputmode: k === "born" ? "text" : "numeric", "aria-label": ph }); i.addEventListener("input", () => { st[k] = i.value.trim(); }); return i; };
    const place = h("input.no-i18n", { value: st.place, maxlength: 80, placeholder: "Place (born in, lives in)" });
    const phone = h("input.no-i18n", { value: st.phone, maxlength: 30, type: "tel", inputmode: "tel", autocomplete: "off", placeholder: "Phone (optional), e.g. +60 12 345 6789", "aria-label": "Phone" });
    const note = h("textarea.no-i18n", { rows: 3, maxlength: 1000, placeholder: "Notes: stories, job, what they're like" }); note.value = st.note;
    const me = h("input", { type: "checkbox", checked: st.me });
    const photoPrev = h("span.ft-photo-prev", st.photo ? h("img", { src: `/media/${st.photo}`, alt: "" }) : "📷");
    const fileIn = h("input.hidden", { type: "file", accept: "image/*" });
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files[0]; if (!f) return;
      try { toast("Uploading…", { ms: 1200 }); const small = await compressImage(f, 600).catch(() => f); const up = await uploadChatFile(small, "photo.jpg"); st.photo = up.file; photoPrev.replaceChildren(h("img", { src: `/media/${up.file}`, alt: "" })); } catch (e) { fail(e); }
    });
    const save = async () => {
      st.name = name.value.trim(); st.place = place.value.trim(); st.note = note.value.trim(); st.me = me.checked; st.phone = phone.value.trim();
      if (!st.name) return toast("Add a name");
      // "<1910", "before 1910", "c. 1950", "~1950": roughly, as old records often are
      const bm = st.born.match(/^(<|>|~|c\.?|ca\.?|about|before|after)?\s*(\d{4}(-\d{2}(-\d{2})?)?)$/i);
      const keptBorn = p && st.born === `${p.born_approx || ""}${p.born || ""}`;
      if (st.born && !bm && !keptBorn) return toast("Born: a year (1965), a date (1965-04-21) or roughly (<1910, c. 1950)");
      if (st.died && st.died !== (p?.died || "") && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(st.died)) return toast("Dates as a year (1965) or a date (1965-04-21)");
      if (st.phone && !/^\+?[\d\s\-().]{3,30}$/.test(st.phone)) return toast("Phone: digits, spaces and + only");
      const pre = (bm?.[1] || "").toLowerCase();
      st.born_approx = pre === "<" || pre === "before" ? "<" : pre === ">" || pre === "after" ? ">" : pre ? "~" : "";
      if (keptBorn && !bm) { st.born_approx = p.born_approx || ""; st.born = p.born || ""; } else st.born = bm ? bm[2] : "";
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
      h("div.grid2", h("label.field", h("span", "Born"), dateIn("born", "1965, 1965-04-21 or <1910")), h("label.field", h("span", "Died"), dateIn("died", "leave empty if alive"))),
      place, phone, note, h("label.row", me, h("span", "This is me")), fileIn,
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
  const link = canEdit() ? button("Link to a friend", () => pickFriend((f) => save({ friend: f.id })), { icon: "link" }) : "";
  if (!p.friend) { box.replaceChildren(link); return; }
  box.replaceChildren(h("small.muted", "Linked to a friend…"));
  let info = null;
  try { info = (await api(`${base()}/friends`)).friends[String(p.friend)] || null; } catch {}
  const unlink = !canEdit() ? null : button("Unlink", async () => { if (await confirmBox("Unlink this friend from them?", { ok: "Unlink" })) save({ friend: null }); }, { icon: "close" });
  if (!info) { box.replaceChildren(h("div.row.between.wrap", h("small.muted", "Linked to someone who isn't on the friends list any more."), unlink || "")); return; }
  const message = info.chat ? button("Message", async () => {
    try { const c = await socialPost(`/chats/dm/${info.id}`); closeSheet(); location.hash = chatHref(c.id); } catch (e) { fail(e); }
  }, { icon: "chat", kind: "" }) : null;
  box.replaceChildren(h("div.ft-friend", friendAvatar(info), h("div.grow", h("b.no-i18n", info.name), h("small.muted.no-i18n", ` @${info.username}`)), h("div.row", message, unlink)));
}

function pickFriend(onPick) {
  sheet("Link to a friend", (close) => {
    const body = h("div.stack", h("small.muted", "Loading your friends…"));
    sapi("/friends").then((fr) => {
      if (!fr.friends.length) {
        body.replaceChildren(h("p.muted", "No friends yet. Add them in Friends; once they accept, you can link them here."),
          button("Go to Friends", () => { close(); location.hash = "#/friends/add"; }, { icon: "users", kind: "" }));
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

// ── import from Word ────────────────────────────────────────────────────────
function importWord(ctx) {
  const input = h("input", { type: "file", accept: `.docx,${DOCX}` });
  input.addEventListener("change", async () => {
    const f = input.files[0]; if (!f) return;
    if (!/\.docx$/i.test(f.name) && f.type !== DOCX) return toast("Choose a Word file (.docx)");
    try { previewSheet(await api(`${base()}/import`, { method: "POST", raw: f, type: DOCX, label: "Reading your family tree" }), ctx); } catch (e) { fail(e); }
  });
  input.click();
}

function previewSheet(prev, ctx) {
  const by = new Map(prev.people.map((p) => [p.key, p]));
  const skip = new Set();
  const gens = [...new Set(prev.people.map((p) => p.gen))].sort((a, b) => a - b);
  const nameOf = (k) => by.get(k)?.name || "";
  sheet("Import from Word", (close) => {
    const go = h("button.btn.block", { type: "button" });
    const paintGo = () => {
      const n = prev.people.filter((p) => !p.exists && !skip.has(p.key)).length;
      go.textContent = n ? `Add ${n} ${n === 1 ? "person" : "people"} to the tree` : "Add the links to the tree";
      go.disabled = prev.people.every((p) => skip.has(p.key));
    };
    go.addEventListener("click", async () => {
      go.disabled = true;
      try {
        const r = await post(`${base()}/import/confirm`, { people: prev.people.map((p) => ({ ...p, skip: skip.has(p.key) })) });
        close();
        toast(r.created ? `Added ${r.created} ${r.created === 1 ? "person" : "people"}${r.matched ? ` (${r.matched} already there)` : ""}` : "Everyone was already in your tree; links updated");
        dirty(); ctx.draw();
      } catch (e) { fail(e); paintGo(); }
    });
    const personRow = (p) => {
      const cb = h("input", { type: "checkbox", checked: true, "aria-label": `Include ${p.name}` });
      cb.addEventListener("change", () => { if (cb.checked) skip.delete(p.key); else skip.add(p.key); paintGo(); });
      const sub = [
        bornYear(p) ? `born ${bornYear(p)}` : null, p.died ? `died ${year(p.died)}` : null,
        p.spouse_of ? `spouse of ${nameOf(p.spouse_of)}` : p.parents.length ? `child of ${p.parents.map(nameOf).join(" & ")}` : null,
        p.phone ? `☎ ${p.phone}` : null, p.place || null,
      ].filter(Boolean).join(" · ");
      return h("label.ft-imp-row", cb, h("span.grow", h("b.no-i18n", p.name), p.exists ? h("span.chip.small.ft-imp-have", "Already in your tree") : null, sub ? h("small.muted.no-i18n", sub) : null));
    };
    paintGo();
    return h("div.stack.ft-import",
      h("p", prev.title ? h("b.no-i18n", prev.title) : null, prev.title ? h("br") : null,
        `${prev.people.length} ${prev.people.length === 1 ? "person" : "people"} in ${prev.generations} ${prev.generations === 1 ? "generation" : "generations"}. Untick anyone you don't want to add. People already in your tree (same name and birth year) aren't added twice.`),
      prev.incomplete.length ? h("div.card.ft-imp-note", h("b", "Incomplete in the file"),
        h("ul", prev.incomplete.map((i) => h("li", h("span.no-i18n", i.name), `: ${i.listed} of ${i.total} children listed`))),
        h("small.muted", "Add the others later with “+ Child”.")) : null,
      prev.warnings.length ? h("details", h("summary", `${prev.warnings.length} line${prev.warnings.length === 1 ? "" : "s"} not read`), h("ul.no-i18n", prev.warnings.map((w) => h("li", w)))) : null,
      gens.map((g) => h("div.ft-imp-gen", h("b.muted", g === 0 ? "Eldest generation" : `Generation ${g + 1}`), prev.people.filter((p) => p.gen === g).map(personRow))),
      go);
  });
}
