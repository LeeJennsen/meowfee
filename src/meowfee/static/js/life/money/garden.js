// life/money/garden — a garden the two of you grow together. Nothing here
// changes a number: it's worked out from what you already do. Log money
// (streak = water), have months where you save (flowers), reach goal
// milestones (trees), and earn badges along the way.
import { h, store, money, moneyShort, dayKey } from "../../core.js";
import { mine } from "../common.js";
import { monthKey, shiftMonth, lastMonths, monthStats, goalSaved, netWorth, isLiability, debtOwed, txDay, kpi } from "./shared.js";
import { card, stats, stat } from "../../ui/kit.js";

// Consecutive days (to today, or yesterday if nothing yet today) with something logged by either of you.
function streak(m) {
  const days = new Set([...m.expense.map(txDay), ...(m.itx || []).map((t) => t.date)].filter(Boolean));
  let n = 0;
  const d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d)) && n < 3650) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

const NW_MILESTONES = [1_000, 10_000, 50_000, 100_000, 250_000, 500_000, 1_000_000];

export function progress(m) {
  const months = lastMonths(12, shiftMonth(monthKey(), -1)).map((k) => monthStats(m, k, "all")).filter((s) => s.income > 0 || s.spendOnly > 0);
  const savedMonths = months.filter((s) => s.income > s.spendOnly).length;
  const greatMonths = months.filter((s) => s.rate != null && s.rate >= 0.2).length;
  const goals = m.goal.filter((g) => mine(g) || !g.private);
  const goalSteps = goals.reduce((t, g) => t + Math.floor(Math.min(1, goalSaved(m, g) / (g.target || 1)) * 4), 0); // 25% steps
  const nw = netWorth(m, "all").net;
  const debts = m.account.filter((a) => isLiability(a) && (mine(a) || !a.private));
  const cleared = debts.filter((a) => debtOwed(m, a) <= 0.005 && m.expense.some((x) => x.to_account === a.id)).length;
  const dates = (m.moneydate || []).filter((d) => Object.keys(d.finished || {}).length >= 2).length;
  const days = streak(m);
  const xp = days + savedMonths * 10 + greatMonths * 10 + goalSteps * 15 + cleared * 40 + dates * 20 + NW_MILESTONES.filter((v) => nw >= v).length * 25;
  const level = Math.floor(Math.sqrt(xp / 10)) + 1, nextAt = level * level * 10;
  const badges = [
    ["🌱", "First step", "Log your first transaction", m.expense.length > 0],
    ["🔥", "Week streak", "Log something 7 days in a row", days >= 7],
    ["🌻", "Month streak", "Log something 30 days in a row", days >= 30],
    ["💧", "Saver", "A month where more came in than went out", savedMonths >= 1],
    ["🌷", "Super saver", "Save 20% or more in a month", greatMonths >= 1],
    ["🌳", "Steady", "Save in 6 different months", savedMonths >= 6],
    ["🎯", "Halfway", "A goal reaches 50%", goals.some((g) => goalSaved(m, g) >= (g.target || Infinity) / 2)],
    ["🏆", "Goal reached", "Finish a goal", goals.some((g) => g.done || goalSaved(m, g) >= (g.target || Infinity))],
    ["⛓️‍💥", "Debt cleared", "Pay off a loan or card", cleared >= 1],
    ["💞", "Money date", "Finish a money date together", dates >= 1],
    ["✉️", "Every ringgit", "Give every envelope money this month", (m.envelope || []).length > 0 && (m.envelope || []).every((e) => (e.assigned || {})[monthKey()] > 0)],
    ...NW_MILESTONES.map((v) => ["💎", `${moneyShort(v)} net worth`, `Reach a net worth of ${money(v)}`, nw >= v]),
  ];
  return { xp, level, nextAt, prevAt: (level - 1) * (level - 1) * 10, days, savedMonths, greatMonths, goalSteps, cleared, dates, nw, badges };
}

// The garden picture: one plant per milestone, growing with your progress.
function scene(p) {
  const NS = "http://www.w3.org/2000/svg", el = (t, a, ...kids) => { const e = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); kids.forEach((k) => e.append(k)); return e; };
  const W = 340, H = 170, ground = 128;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "garden-svg", role: "img", "aria-label": `Your garden, level ${p.level}` });
  svg.append(el("rect", { x: 0, y: 0, width: W, height: ground, class: "sky" }), el("circle", { cx: 300, cy: 34, r: 16, class: "sun" }),
    el("rect", { x: 0, y: ground, width: W, height: H - ground, class: "soil" }));
  const plants = [
    ...Array.from({ length: Math.min(8, Math.ceil(p.days / 4)) }, () => "sprout"),
    ...Array.from({ length: Math.min(8, p.savedMonths) }, (_, i) => (i < p.greatMonths ? "flower" : "bud")),
    ...Array.from({ length: Math.min(5, Math.floor(p.goalSteps / 2)) }, () => "tree"),
    ...Array.from({ length: Math.min(3, p.dates) }, () => "heart"),
  ].slice(0, 18);
  if (!plants.length) svg.append(el("text", { x: W / 2, y: ground - 40, "text-anchor": "middle", class: "garden-hint" }, "Log a transaction to plant your first seed 🌱"));
  plants.forEach((kind, i) => {
    const x = 16 + ((i * 53) % (W - 32)), y = ground - 2 - ((i * 7) % 10);
    const g = el("g", { transform: `translate(${x},${y})`, class: `plant ${kind}` });
    if (kind === "tree") g.append(el("rect", { x: -3, y: -34, width: 6, height: 34, class: "trunk" }), el("circle", { cx: 0, cy: -44, r: 18, class: "crown" }));
    else {
      g.append(el("path", { d: "M0,0 C0,-10 0,-18 0,-26", class: "stem" }), el("path", { d: "M0,-12 C-9,-16 -10,-22 -2,-20 Z", class: "leaf" }), el("path", { d: "M0,-16 C9,-20 10,-26 2,-24 Z", class: "leaf" }));
      if (kind === "flower") g.append(el("circle", { cx: 0, cy: -30, r: 7, class: "petals" }), el("circle", { cx: 0, cy: -30, r: 3, class: "centre" }));
      if (kind === "bud") g.append(el("ellipse", { cx: 0, cy: -29, rx: 4, ry: 6, class: "bud" }));
      if (kind === "heart") g.append(el("path", { d: "M0,-24 C-8,-34 -14,-26 0,-16 C14,-26 8,-34 0,-24 Z", class: "heart" }));
    }
    svg.append(g);
  });
  return svg;
}

export function garden(m) {
  const p = progress(m), into = (p.xp - p.prevAt) / Math.max(1, p.nextAt - p.prevAt);
  const earned = p.badges.filter((b) => b[3]);
  return h("div.garden",
    card({ cls: "center" },
      h("small.muted", store.partner ? `${store.me.display_name} & ${(store.partner?.display_name ?? "your partner")}'s garden` : "Your garden"),
      scene(p),
      h("b.garden-level", `Level ${p.level}`),
      h("div.progress.good", h("i", { style: { width: `${Math.round(into * 100)}%` } })),
      h("small.muted", `${p.nextAt - p.xp} more to level ${p.level + 1}`)),
    stats([
      stat("Streak", `${p.days} day${p.days === 1 ? "" : "s"}`, { icon: "habits", sub: p.days ? "keep logging daily" : "log today to start" }),
      stat("Saving months", p.savedMonths, { icon: "sprout", sub: `${p.greatMonths} at 20%+` }),
      stat("Goal milestones", p.goalSteps, { icon: "target", sub: "every 25% of a goal" }),
      stat("Badges", `${earned.length} / ${p.badges.length}`, { icon: "star" })]),
    card({ title: "Badges", icon: "star" },
      h("div.gbadges", p.badges.map(([icon, name, how, got]) => h("div.gbadge" + (got ? ".got" : ""), { title: how }, h("span", got ? icon : "🔒"), h("b", name), h("small.muted", how))))),
    h("p.muted.center", h("small", "The garden grows from what you already do. It never changes your numbers.")));
}

// One line for Overview.
export const gardenLine = (m) => { const p = progress(m); return `🌱 Level ${p.level} · 🔥 ${p.days}-day streak`; };

