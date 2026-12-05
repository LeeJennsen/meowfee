// life/kit — shared building blocks for the Life tools: line charts with a
// goal line, a month heatmap, streaks, averages and small stat tiles. Plain
// SVG, readable in light and dark themes.
import { h, dayKey, fromKey } from "../core.js";
import { icon } from "../ui/primitives/icons.js";

const NS = "http://www.w3.org/2000/svg";
export const svg = (t, a = {}, ...kids) => { const e = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) if (v != null) e.setAttribute(k, v); kids.forEach((k) => k && e.append(k)); return e; };

// Days as keys, from `n - 1` days ago to today.
export const daysBack = (n, end = dayKey()) => { const out = [], d = fromKey(end); for (let i = n - 1; i >= 0; i--) { const x = new Date(d); x.setDate(d.getDate() - i); out.push(dayKey(x)); } return out; };
export const addDays = (key, n) => { const d = fromKey(key); d.setDate(d.getDate() + n); return dayKey(d); };

// Streak of consecutive days (ending today, or yesterday if today isn't done yet) where ok(day) is true.
export function streak(ok, today = dayKey()) {
  let n = 0, k = ok(today) ? today : addDays(today, -1);
  while (ok(k) && n < 3650) { n++; k = addDays(k, -1); }
  return n;
}
export function bestStreak(days) {
  const sorted = [...new Set(days)].sort();
  let best = 0, run = 0, prev = null;
  for (const k of sorted) { run = prev && addDays(prev, 1) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; }
  return best;
}
export const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const round = (v, d = 1) => (v == null || !isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
// "▲ 0.4" / "▼ 1.2" against an earlier value, coloured by whether up is good.
export function trend(now, before, { upGood = true, unit = "", d = 1 } = {}) {
  if (now == null || before == null) return null;
  const diff = now - before;
  if (Math.abs(diff) < 10 ** -d / 2) return h("small.muted", "same as before");
  const good = diff > 0 === upGood;
  return h("small." + (good ? "up" : "down"), `${diff > 0 ? "▲" : "▼"} ${Math.abs(round(diff, d))}${unit}`);
}
export const tile = (label, value, sub = null, tone = "") => h("div.kpi" + (tone ? "." + tone : ""), h("small", label), h("b", value), sub ? (typeof sub === "string" ? h("span", sub) : sub) : null);

// A line chart: one or two series of [dayKey, value|null], optional goal line.
export function lineChart(series, { goal = null, height = 120, fmt = (v) => round(v, 1), min = null, max = null, colors = ["var(--me)", "var(--you)"], labels = [] } = {}) {
  const W = 320, H = height, pad = 18;
  // Start where the data starts (a 3-month chart with 3 weeks of data shows those 3 weeks).
  const firstIdx = Math.min(...series.map((s) => { const i = s.findIndex((p) => p[1] != null); return i < 0 ? Infinity : i; }));
  if (isFinite(firstIdx) && firstIdx > 0) series = series.map((s) => s.slice(Math.min(firstIdx, Math.max(0, s.length - 2))));
  const all = series.flatMap((s) => s.map((p) => p[1])).filter((v) => v != null);
  if (!all.length) return h("p.muted", "Nothing to chart yet.");
  let lo = min ?? Math.min(...all, goal ?? Infinity), hi = max ?? Math.max(...all, goal ?? -Infinity);
  if (lo === hi) { lo -= 1; hi += 1; }
  const span = hi - lo, n = Math.max(...series.map((s) => s.length));
  const X = (i) => pad + (i / Math.max(1, n - 1)) * (W - pad * 2), Y = (v) => H - 14 - ((v - lo) / span) * (H - 26);
  const g = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "kit-line", role: "img", "aria-label": labels.join(", ") || "Chart" });
  if (goal != null) g.append(svg("line", { x1: pad, x2: W - pad, y1: Y(goal), y2: Y(goal), class: "goal" }), svg("text", { x: W - pad, y: Y(goal) - 3, "text-anchor": "end", class: "lbl" }, document.createTextNode(`goal ${fmt(goal)}`)));
  series.forEach((s, si) => {
    let d = "", pen = false;
    s.forEach(([, v], i) => { if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)} `; pen = true; });
    if (d) g.append(svg("path", { d, class: "ln", stroke: colors[si] }));
    s.forEach(([, v], i) => { if (v != null && (s.length <= 31 || i === s.length - 1)) g.append(svg("circle", { cx: X(i), cy: Y(v), r: i === s.length - 1 ? 3.2 : 1.8, fill: colors[si] })); });
  });
  const first = series[0]?.[0]?.[0], last = series[0]?.[series[0].length - 1]?.[0];
  const lab = (k) => (k ? fromKey(k).toLocaleDateString([], { day: "numeric", month: "short" }) : "");
  g.append(svg("text", { x: pad, y: H - 2, class: "lbl" }, document.createTextNode(lab(first))), svg("text", { x: W - pad, y: H - 2, "text-anchor": "end", class: "lbl" }, document.createTextNode(lab(last))));
  g.append(svg("text", { x: 2, y: Y(hi) + 4, class: "lbl" }, document.createTextNode(fmt(hi))), svg("text", { x: 2, y: Y(lo), class: "lbl" }, document.createTextNode(fmt(lo))));
  return h("div.kit-chart", g, labels.length > 1 ? h("div.legend", labels.map((l, i) => h("span", h("i", { style: { background: colors[i] } }), l))) : null);
}

// A month heatmap (Mon-first weeks). level(day) -> 0..4 (null = no data); title(day) for the tooltip.
export function heatmap(monthKey, level, { title = () => "", onPick = null, emoji = null } = {}) {
  const [y, m] = monthKey.split("-").map(Number);
  const first = new Date(y, m - 1, 1), days = new Date(y, m, 0).getDate(), offset = (first.getDay() + 6) % 7;
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push(h("span.hm.blank"));
  for (let d = 1; d <= days; d++) {
    const k = `${monthKey}-${String(d).padStart(2, "0")}`, lv = level(k), em = emoji?.(k);
    cells.push(h("button.hm" + (lv == null ? ".none" : `.l${lv}`) + (k === dayKey() ? ".today" : "") + (k > dayKey() ? ".future" : ""), { type: "button", title: `${k} ${title(k)}`.trim(), onclick: onPick ? () => onPick(k) : null, disabled: !onPick }, em || String(d)));
  }
  return h("div.heatmap", ["M", "T", "W", "T", "F", "S", "S"].map((d) => h("small.hm-h", d)), cells);
}
export const monthOf = (k = dayKey()) => k.slice(0, 7);
export const shiftMonthKey = (mk, n) => { const [y, m] = mk.split("-").map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
export const monthName = (mk) => { const [y, m] = mk.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString([], { month: "long", year: "numeric" }); };
export function monthNav(state, key, draw) {
  state[key] ||= monthOf();
  return h("div.row.between.kit-month", h("button.icon-btn", { onclick: () => { state[key] = shiftMonthKey(state[key], -1); draw(); }, "aria-label": "Previous month" }, icon("back")),
    h("b", monthName(state[key])), h("button.icon-btn", { onclick: () => { state[key] = shiftMonthKey(state[key], 1); draw(); }, disabled: state[key] >= monthOf(), "aria-label": "Next month" }, icon("chevron")));
}
// Pearson correlation between paired numbers (null when too few pairs).
export function correlation(pairs) {
  const p = pairs.filter(([a, b]) => a != null && b != null);
  if (p.length < 5) return null;
  const ma = avg(p.map((x) => x[0])), mb = avg(p.map((x) => x[1]));
  let num = 0, da = 0, db = 0;
  for (const [a, b] of p) { num += (a - ma) * (b - mb); da += (a - ma) ** 2; db += (b - mb) ** 2; }
  return da && db ? num / Math.sqrt(da * db) : null;
}
// Time of day in minutes after 18:00, so bedtimes around midnight average properly.
export const nightMinutes = (ts) => { const d = new Date(ts * 1000); return ((d.getHours() + 6) % 24) * 60 + d.getMinutes(); };
export const fromNightMinutes = (mins) => { const m = Math.round(mins); const hh = (Math.floor(m / 60) + 18) % 24, mm = ((m % 60) + 60) % 60; return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`; };
export const sd = (xs) => { const m = avg(xs); return xs.length > 1 ? Math.sqrt(avg(xs.map((x) => (x - m) ** 2))) : 0; };

// Chips you can tick several of; .value gives the picked ones.
export function multiChips(options, picked = []) {
  const on = new Set(picked);
  const box = h("div.chips.multi", options.map((o) => {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    const c = h("button.chip" + (on.has(v) ? ".on" : ""), { type: "button", "aria-pressed": String(on.has(v)), onclick: () => { on.has(v) ? on.delete(v) : on.add(v); c.classList.toggle("on", on.has(v)); c.setAttribute("aria-pressed", String(on.has(v))); } }, l);
    return c;
  }));
  Object.defineProperty(box, "value", { get: () => options.map((o) => (Array.isArray(o) ? o[0] : o)).filter((v) => on.has(v)) });
  return box;
}
