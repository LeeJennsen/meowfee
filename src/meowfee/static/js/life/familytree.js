// life/familytree — the family tree's pure logic (no DOM): who's related to whom and how,
// and where everyone goes on the canvas. Tested in tests/js/familytree.test.mjs.
//
// Everything here is safe with cycles (distant relatives who married, mistakes in data):
// every walk keeps a visited set, and the layout places each person exactly once.

export const W = 150, HGT = 84, GAP = 26, PGAP = 18, VGAP = 70;

// ── relationships ───────────────────────────────────────────────────────────
export function graph(people) {
  const by = new Map(people.map((p) => [p.id, p]));
  const kids = new Map(people.map((p) => [p.id, []]));
  const partners = new Map(people.map((p) => [p.id, new Set()]));
  for (const p of people) {
    for (const q of p.parents || []) if (by.has(q) && q !== p.id) kids.get(q).push(p.id);
    for (const q of p.partners || []) if (by.has(q) && q !== p.id) { partners.get(p.id).add(q); partners.get(q).add(p.id); }
  }
  const parents = (id) => (by.get(id)?.parents || []).filter((q) => by.has(q) && q !== id);
  const siblings = (id) => { const ps = parents(id); return ps.length ? [...new Set(ps.flatMap((q) => kids.get(q)))].filter((x) => x !== id) : []; };
  // blood: a child of people here; spouse: married in. Stored on the person, else inferred.
  // (inferred: no parents here, but a partner who has them, married in)
  const lineage = (id) => { const p = by.get(id); return p?.lineage || (!parents(id).length && [...(partners.get(id) || [])].some((q) => parents(q).length) ? "spouse" : "blood"); };
  return { by, kids, partners, parents, siblings, lineage };
}

// The shortest path from `start` to everyone: U = to a parent, D = to a child, P = to a partner.
export function pathsFrom(g, start, max = 8) {
  const out = new Map([[start, ""]]), q = [start];
  for (let i = 0; i < q.length; i++) {
    const id = q[i], path = out.get(id);
    if (path.length >= max) continue;
    const step = (x, s) => { if (!out.has(x)) { out.set(x, path + s); q.push(x); } };
    g.parents(id).forEach((x) => step(x, "U"));
    g.kids.get(id).forEach((x) => step(x, "D"));
    g.partners.get(id).forEach((x) => step(x, "P"));
  }
  return out;
}

// Blood relatives only: up to a shared ancestor, then down (U…UD…D), shortest first.
export function bloodFrom(g, start, max = 12) {
  const out = new Map([[start, ""]]);
  const seen = new Set([`${start}:0`]), q = [[start, "", 0]];
  for (let i = 0; i < q.length; i++) {
    const [id, path, down] = q[i];
    if (path.length >= max) continue;
    const step = (x, s, d) => { const k = `${x}:${d}`; if (seen.has(k)) return; seen.add(k); if (!out.has(x)) out.set(x, path + s); q.push([x, path + s, d]); };
    if (!down) g.parents(id).forEach((x) => step(x, "U", 0));
    g.kids.get(id).forEach((x) => step(x, "D", 1));
  }
  return out;
}

const G = (p, f, m, x) => (p?.gender === "f" ? f : p?.gender === "m" ? m : x);
const ORD = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"];
const TIMES = ["", "once", "twice", "three times", "four times", "five times"];
const cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
export function kinship(path, p) {
  const great = (n) => "great-".repeat(Math.max(0, n));
  if (path === "") return "You";
  if (/^U+$/.test(path)) { const n = path.length; return n === 1 ? G(p, "Mother", "Father", "Parent") : cap(`${great(n - 2)}${G(p, "grandmother", "grandfather", "grandparent")}`); }
  if (/^D+$/.test(path)) { const n = path.length; return n === 1 ? G(p, "Daughter", "Son", "Child") : cap(`${great(n - 2)}${G(p, "granddaughter", "grandson", "grandchild")}`); }
  const T = {
    P: G(p, "Wife", "Husband", "Partner"), UD: G(p, "Sister", "Brother", "Sibling"), UP: G(p, "Stepmother", "Stepfather", "Step-parent"),
    UUD: G(p, "Aunt", "Uncle", "Aunt or uncle"), UUDP: G(p, "Aunt", "Uncle", "Aunt or uncle"), UDD: G(p, "Niece", "Nephew", "Niece or nephew"),
    PU: G(p, "Mother-in-law", "Father-in-law", "Parent-in-law"), PUU: G(p, "Grandmother-in-law", "Grandfather-in-law", "Grandparent-in-law"), PUD: G(p, "Sister-in-law", "Brother-in-law", "Sibling-in-law"), UDP: G(p, "Sister-in-law", "Brother-in-law", "Sibling-in-law"),
    DP: G(p, "Daughter-in-law", "Son-in-law", "Child-in-law"), PD: G(p, "Stepdaughter", "Stepson", "Stepchild"), UUUD: G(p, "Great-aunt", "Great-uncle", "Great-aunt or uncle"), UDDD: G(p, "Grandniece", "Grandnephew", "Grandniece or nephew"),
    PUDD: G(p, "Niece", "Nephew", "Niece or nephew"), PUUD: G(p, "Aunt", "Uncle", "Aunt or uncle"), DPU: "Co-parent-in-law", UDPU: "Relative by marriage",
  };
  if (T[path]) return T[path];
  const m = /^(U+)(D+)$/.exec(path);
  if (m && m[1].length >= 2 && m[2].length >= 2) {   // cousins: degree and removal
    const a = m[1].length, b = m[2].length, deg = Math.min(a, b) - 1, rem = Math.abs(a - b);
    const name = `${ORD[deg] || `${deg}th`} cousin${rem ? ` ${TIMES[rem] || `${rem} times`} removed` : ""}`;
    return cap(name);
  }
  if (m && m[1].length > 3 && m[2].length === 1) return cap(`${great(m[1].length - 3)}great-${G(p, "aunt", "uncle", "aunt or uncle")}`);
  if (m && m[1].length === 1 && m[2].length > 3) return cap(`${great(m[2].length - 3)}great-${G(p, "niece", "nephew", "niece or nephew")}`);
  if (/^[UD]+P$/.test(path)) return `${kinship(path.slice(0, -1), null)}'s ${G(p, "wife", "husband", "partner")}`.replace(/^You's /, "");
  return path.includes("P") ? "Relative by marriage" : "Relative";
}

// Every way each person is related to `me`: the closest first, then a blood relationship
// that's different (pedigree collapse: "Wife · also third cousin").
export function relationsTo(g, me) {
  const out = new Map();
  if (me == null || !g.by.has(me)) return out;
  const near = pathsFrom(g, me), blood = bloodFrom(g, me);
  for (const [id, path] of near) out.set(id, [kinship(path, g.by.get(id))]);
  for (const [id, path] of blood) {
    if (id === me) continue;
    const label = kinship(path, g.by.get(id)), have = out.get(id) || [];
    if (!have.length) out.set(id, [label]);
    else if (!have.includes(label) && path !== near.get(id)) have.push(label);
  }
  return out;
}
export const relText = (labels) => (labels || []).map((l, i) => (i ? `also ${l.toLowerCase()}` : l)).join(" · ");

// ── layout ──────────────────────────────────────────────────────────────────
// Generations from the focus outwards (parents a row up, children a row down, partners on
// the same row). Then "units": a person with the partners who married in, side by side.
// Each unit hangs under the unit of its parents (one row up), so children always sit under
// their own parents; a family's width is the sum of its children's. Marriages between two
// people who each have their own family (or are on different rows) are drawn as curved
// connectors instead. O(n log n) for sorting, linear otherwise; never recursive.
export function generations(g, people, focus) {
  const gen = new Map(), order = [];
  const visit = (start) => {
    gen.set(start, 0); const q = [start];
    for (let i = 0; i < q.length; i++) {
      const id = q[i]; order.push(id); const at = gen.get(id);
      // partners first, so someone married in sits on their partner's row
      for (const x of g.partners.get(id)) if (!gen.has(x)) { gen.set(x, at); q.push(x); }
      for (const x of g.parents(id)) if (!gen.has(x)) { gen.set(x, at - 1); q.push(x); }
      for (const x of g.kids.get(id)) if (!gen.has(x)) { gen.set(x, at + 1); q.push(x); }
    }
  };
  if (focus != null && g.by.has(focus)) visit(focus);
  for (const p of people) if (!gen.has(p.id)) visit(p.id);
  return { gen, order };
}

export function layout(people, focus, opts = {}) {
  const g = opts.g || graph(people);
  const { gen, order } = generations(g, people, focus);
  const rank = new Map(order.map((id, i) => [id, i]));
  const collapsed = opts.collapsed || new Set();
  const born = (id) => { const b = g.by.get(id)?.born; return b ? Number(String(b).slice(0, 4)) || 9999 : 9999; };
  // units
  const unitOf = new Map(), units = [];
  const mk = (ids) => { const u = { ids, kids: [], parent: null, w: 0, x: 0 }; ids.forEach((id) => unitOf.set(id, u)); units.push(u); return u; };
  for (const id of order) {
    if (unitOf.has(id)) continue;
    if (g.lineage(id) === "spouse" && [...g.partners.get(id)].some((q) => gen.get(q) === gen.get(id) && g.lineage(q) === "blood")) continue;
    const ids = [id];
    // beside them: partners who married in, or who have no parents here either (the eldest couple)
    if (g.lineage(id) !== "spouse") for (const q of g.partners.get(id)) if (!unitOf.has(q) && gen.get(q) === gen.get(id) && (g.lineage(q) === "spouse" || !g.parents(q).length)) ids.push(q);
    mk(ids);
  }
  for (const id of order) if (!unitOf.has(id)) {   // married in, but their partner's elsewhere
    const q = [...g.partners.get(id)].find((x) => gen.get(x) === gen.get(id) && unitOf.has(x));
    if (q) { unitOf.get(q).ids.push(id); unitOf.set(id, unitOf.get(q)); } else mk([id]);
  }
  // each unit under its parents' unit (strictly one row up, so this can't loop)
  for (const u of units) {
    const owner = u.ids[0], at = gen.get(owner);
    const pu = g.parents(owner).map((q) => unitOf.get(q)).find((v) => v && gen.get(v.ids[0]) === at - 1 && v !== u);
    if (pu) { u.parent = pu; pu.kids.push(u); }
  }
  // what's hidden: everything below a collapsed person (their children's units, and on down)
  const hidden = new Set(), hiddenBelow = new Map();
  const hideFrom = (u, who) => {
    const stack = u.kids.filter((k) => g.parents(k.ids[0]).includes(who));
    let n = 0;
    while (stack.length) { const k = stack.pop(); if (hidden.has(k)) continue; hidden.add(k); n += k.ids.length; stack.push(...k.kids); }
    return n;
  };
  for (const u of units) for (const id of u.ids) if (collapsed.has(id)) hiddenBelow.set(id, hideFrom(u, id));
  if (opts.maxGen != null) for (const u of units) if (gen.get(u.ids[0]) > opts.maxGen) hidden.add(u);
  for (const u of units) if (!hidden.has(u)) {   // "+N" on whoever has hidden children
    for (const id of u.ids) if (!hiddenBelow.has(id)) {
      const n = u.kids.filter((k) => hidden.has(k) && g.parents(k.ids[0]).includes(id)).length;
      if (n) hiddenBelow.set(id, n);
    }
  }
  const shown = units.filter((u) => !hidden.has(u));
  const sortKids = (u) => u.kids.sort((a, b) => born(a.ids[0]) - born(b.ids[0]) || rank.get(a.ids[0]) - rank.get(b.ids[0]));
  shown.forEach(sortKids);
  const selfW = (u) => u.ids.length * W + (u.ids.length - 1) * PGAP;
  // widths, children before parents (deepest rows first)
  const byDepth = [...shown].sort((a, b) => gen.get(b.ids[0]) - gen.get(a.ids[0]));
  for (const u of byDepth) {
    const ks = u.kids.filter((k) => !hidden.has(k));
    const kw = ks.reduce((s, k) => s + k.w, 0) + GAP * Math.max(0, ks.length - 1);
    u.w = Math.max(selfW(u), kw);
  }
  // place: roots side by side (in the order they were found from the focus), then down
  const roots = shown.filter((u) => !u.parent || hidden.has(u.parent)).sort((a, b) => rank.get(a.ids[0]) - rank.get(b.ids[0]));
  const x = new Map(), y = new Map();
  const top = Math.min(...shown.map((u) => gen.get(u.ids[0])));
  let cursor = 0;
  for (const r of roots) {
    r.x = cursor; cursor += r.w + GAP * 2;
    const stack = [r];
    while (stack.length) {
      const u = stack.pop();
      const sw = selfW(u), left = u.x + (u.w - sw) / 2, row = (gen.get(u.ids[0]) - top) * (HGT + VGAP);
      u.ids.forEach((id, i) => { x.set(id, left + i * (W + PGAP)); y.set(id, row); });
      const ks = u.kids.filter((k) => !hidden.has(k));
      const kw = ks.reduce((s, k) => s + k.w, 0) + GAP * Math.max(0, ks.length - 1);
      let at = u.x + (u.w - kw) / 2;
      for (const k of ks) { k.x = at; at += k.w + GAP; stack.push(k); }
    }
  }
  // links to draw
  const visible = (id) => x.has(id);
  const couples = [], families = [], extra = [];
  for (const u of shown) for (let i = 1; i < u.ids.length; i++) couples.push([u.ids[i - 1], u.ids[i]]);
  for (const p of people) for (const q of g.partners.get(p.id)) {
    if (p.id >= q || !visible(p.id) || !visible(q) || unitOf.get(p.id) === unitOf.get(q)) continue;
    extra.push({ kind: "marriage", a: p.id, b: q });
  }
  for (const u of shown) {
    const ks = u.kids.filter((k) => !hidden.has(k));
    // group the children by which of the unit's people are their parents
    const groups = new Map();
    for (const k of ks) {
      const owner = k.ids[0], ps = g.parents(owner).filter((q) => u.ids.includes(q));
      const key = ps.sort().join(",");
      if (!groups.has(key)) groups.set(key, { ps, kids: [] });
      groups.get(key).kids.push(owner);
      for (const q of g.parents(owner)) if (!u.ids.includes(q) && visible(q)) extra.push({ kind: "parent", a: q, b: owner });
    }
    families.push(...groups.values());
  }
  // children whose parents are shown but who don't hang under them (another row, a cycle)
  for (const p of people) {
    if (!visible(p.id)) continue;
    const u = unitOf.get(p.id);
    if (u.ids[0] !== p.id) { for (const q of g.parents(p.id)) if (visible(q)) extra.push({ kind: "parent", a: q, b: p.id }); continue; }
    if (u.parent && !hidden.has(u.parent)) continue;
    for (const q of g.parents(p.id)) if (visible(q)) extra.push({ kind: "parent", a: q, b: p.id });
  }
  const keys = [...new Set(shown.map((u) => gen.get(u.ids[0])))].sort((a, b) => a - b);
  return { g, x, y, gen, keys, couples, families, extra, hiddenBelow, shownCount: x.size };
}

// Who to show in a big tree: everyone within `span` generations of the focus (by the
// generations above), so thousands of people don't all render at once.
export function around(g, people, focus, span = 3) {
  const { gen } = generations(g, people, focus);
  const at = gen.get(focus) ?? 0;
  return people.filter((p) => Math.abs((gen.get(p.id) ?? 0) - at) <= span);
}
