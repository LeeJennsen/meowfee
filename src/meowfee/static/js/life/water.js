// life/water — drinks through the day in ml: quick cups, drink types, undo,
// a goal from your weight (about 35 ml per kg) unless you set one, a pace
// line for the day, your streak, a month heatmap and the two of you this week.
import { h, store, fail, dayKey, burst, toast, sheet } from "../core.js";
import { sendNudge } from "../app.js";
import { mine } from "./common.js";
import { daysBack, streak, bestStreak, avg, round, lineChart, heatmap, trend, monthOf } from "./kit.js";
import { toolPage, sectionKey, keep, card, list, row, stats, stat, fab, segmented, monthSwitch, button, kicon, glyph } from "../ui/kit.js";
import { partnerName } from "../app/solo.js";
import { addItem, loadItems, saveItem } from "../ui/items.js";
import { patch } from "../application/remote.js";

// [key, emoji (Classic emoji icons), label, line icon]
const KINDS = [["water", "💧", "Water", "water"], ["tea", "🍵", "Tea", "cup"], ["coffee", "☕", "Coffee", "cup"], ["milk", "🥛", "Milk", "glass"], ["juice", "🧃", "Juice", "glass"], ["other", "🥤", "Other", "glass"]];
// Today (log a drink) · History (streak, charts) · Goals. See ui/kit.js.
const SECTIONS = [
  { key: "today", label: "Today", icon: "water", cat: "body" },
  { key: "history", label: "History", icon: "report", cat: "body" },
  { key: "goals", label: "Goals", icon: "target", cat: "body" },
];
const CUPS = [150, 250, 350, 500, 750];
export const GLASS = 250;
// A day's total in ml (older entries only counted glasses).
export const mlOf = (x) => (x ? x.ml ?? (x.glasses || 0) * GLASS : 0);
export function waterGoal(user) {
  const p = user?.profile || {};
  if (p.water_ml) return Number(p.water_ml);
  if (p.water && !p.weight) return Number(p.water) * GLASS;
  if (p.weight) return Math.round((Number(p.weight) * 35) / 50) * 50; // ~35 ml per kg, rounded to 50 ml
  return 2000;
}
const L = (ml) => (ml >= 1000 ? `${round(ml / 1000, 2)} L` : `${Math.round(ml)} ml`);

// Goals per drink: {kind: {ml, mode: "min" (at least) | "max" (at most)}}.
// Without any, there is one goal: water (all drinks) at least your daily goal.
export function drinkGoals(user) {
  const g = user?.profile?.drink_goals;
  return g && typeof g === "object" ? Object.entries(g).filter(([k, v]) => KINDS.some((x) => x[0] === k) && v?.ml > 0) : [];
}
const kindTotals = (rec) => {
  const t = {};
  for (const d of rec?.drinks || []) t[d.kind || "water"] = (t[d.kind || "water"] || 0) + (d.ml || 0);
  return t;
};
const goalMet = (total, g) => (g.mode === "max" ? total <= g.ml : total >= g.ml);
// Where you'd usually be by now, drinking evenly from 7 am to 10 pm.
function paceNow(goal) {
  const d = new Date(), mins = d.getHours() * 60 + d.getMinutes();
  const share = Math.max(0, Math.min(1, (mins - 7 * 60) / (15 * 60)));
  return goal * share;
}

export async function water(params, state, draw) {
  keep("water", state, ["cup", "kind", "waterMonth"]);
  state.waterMonth ||= monthOf();
  const all = await loadItems("water");
  const today = dayKey();
  const goal = waterGoal(store.me), pgoal = waterGoal(store.partner);
  const byDay = (pred) => Object.fromEntries(all.filter(pred).map((x) => [x.day, x]));
  const myDays = byDay(mine), theirDays = byDay((x) => !mine(x));
  const rec = myDays[today], theirs = theirDays[today];
  const ml = mlOf(rec), tml = mlOf(theirs);
  state.cup ||= 250;

  const log = async (amount, kind = state.kind || "water") => {
    const drinks = [...(rec?.drinks || []), { t: Math.floor(Date.now() / 1000), ml: amount, kind }].slice(-80);
    const total = Math.max(0, ml + amount);
    const data = { day: today, ml: total, glasses: Math.round(total / GLASS), drinks };
    try {
      rec ? await saveItem("water", rec.id, data) : await addItem("water", data);
      if (ml < goal && total >= goal) { burst("💧", 14); toast("Goal reached 💧"); }
      const gs = drinkGoals(store.me);
      if (gs.length) {
        const before = kindTotals(rec), after = kindTotals({ drinks });
        const was = gs.every(([k, g]) => goalMet(before[k] || 0, g)), now = gs.every(([k, g]) => goalMet(after[k] || 0, g));
        const hit = gs.find(([k, g]) => g.mode !== "max" && (before[k] || 0) < g.ml && (after[k] || 0) >= g.ml);
        const over = gs.find(([k, g]) => g.mode === "max" && (before[k] || 0) <= g.ml && (after[k] || 0) > g.ml);
        if (now && !was) { burst("🎉", 16); toast("Every drink goal reached today 🎉"); }
        else if (hit) toast(`${KINDS.find((x) => x[0] === hit[0])?.[1]} ${KINDS.find((x) => x[0] === hit[0])?.[2]} goal reached`);
        if (over) toast(`Over your ${KINDS.find((x) => x[0] === over[0])?.[2].toLowerCase()} limit for today`);
      }
    } catch (e) { fail(e); }
  };
  const undo = async () => {
    if (!rec?.drinks?.length) return toast("Nothing to undo");
    const last = rec.drinks[rec.drinks.length - 1], total = Math.max(0, ml - last.ml);
    await saveItem("water", rec.id, { ml: total, glasses: Math.round(total / GLASS), drinks: rec.drinks.slice(0, -1) }).catch(fail);
  };
  const met = (days) => (k) => mlOf(days[k]) >= goal;
  const goalDays = Object.keys(myDays).filter((k) => mlOf(myDays[k]) >= goal);
  const week = daysBack(7), prevWeek = daysBack(7, daysBack(8)[0]);
  const weekAvg = avg(week.map((k) => mlOf(myDays[k]))), prevAvg = avg(prevWeek.map((k) => mlOf(myDays[k])));
  const pace = paceNow(goal), p = Math.min(1, ml / goal);
  const key = sectionKey(params, SECTIONS);
  const kindIcon = (k) => KINDS.find((x) => x[0] === k) || KINDS[0];
  const goalsBlock = goalsCard(rec, state, (amount, kind) => log(amount, kind), draw);

  const todayPage = () => [
    card({ cls: "center" },
      h("div.water-ring", { style: { "--p": p } }, h("div", h("b", L(ml)), h("small", `of ${L(goal)}`))),
      h("p", ml >= goal ? "Goal reached. Nicely done." : ml >= pace ? `On pace. ${L(goal - ml)} to go.` : `By now you'd usually have had ${L(pace)}. A glass now?`),
      segmented(CUPS.map((c) => [c, `${c} ml`]), state.cup, (c) => { state.cup = c; draw(); }, { label: "Cup size", small: true }),
      segmented(KINDS.map(([k, , l, ic]) => [k, l, ic]), state.kind || "water", (k) => { state.kind = k; draw(); }, { label: "Drink", small: true }),
      h("div.row", { style: { justifyContent: "center" } },
        button("Undo", undo, { icon: "undo", aria: "Undo the last drink" })),
      rec?.drinks?.length ? h("small.muted", rec.drinks.slice(-6).map((d) => `${kindIcon(d.kind)[2]} ${d.ml} ml ${new Date(d.t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`).join(" · ")) : null),
    drinkGoals(store.me).length ? goalsBlock : null,
    store.partner ? card({ title: `${partnerName()} today`, icon: "water", note: `${L(tml)} of ${L(pgoal)}`, action: { label: "Remind", icon: "bell", onclick: () => sendNudge("💧", "Drink some water!") } },
      h("div.progress", h("i", { style: { width: `${Math.min(100, (100 * tml) / pgoal)}%` } }))) : null,
  ];
  const historyPage = () => [
    stats([
      stat("Streak", `${streak(met(myDays))} days`, { icon: "habits", sub: `best ${bestStreak(goalDays)} days` }),
      stat("7-day average", L(weekAvg || 0), { sub: trend(weekAvg, prevAvg, { unit: " ml", d: 0 }) }),
    ]),
    card({ title: "Last 14 days", icon: "report" },
      lineChart([daysBack(14).map((k) => [k, mlOf(myDays[k]) || 0]), ...(store.partner ? [daysBack(14).map((k) => [k, mlOf(theirDays[k]) || 0])] : [])],
        { goal, fmt: (v) => L(v), labels: ["You", store.partner?.display_name].filter(Boolean), min: 0 })),
    card({ title: "By month", icon: "calendar" },
      monthSwitch(state.waterMonth, (k) => { state.waterMonth = k; draw(); }, { future: false }),
      heatmap(state.waterMonth, (k) => { const v = mlOf(myDays[k]); return myDays[k] ? Math.min(4, Math.floor((v / goal) * 4)) : null; }, { title: (k) => (myDays[k] ? L(mlOf(myDays[k])) : "") })),
  ];
  const goalsPage = () => [
    card({ title: "Daily goal", icon: "target", action: { label: "Change", onclick: () => goalSheet(goal, draw) } },
      h("p.k-big", L(goal)),
      h("small.muted", store.me.profile?.water_ml ? "You set it." : store.me.profile?.weight ? "35 ml for each kg you weigh." : "Set your weight in your profile, or choose a goal."),
      stats([stat("Goal days (30)", `${daysBack(30).filter(met(myDays)).length} / 30`, { icon: "target" }), stat("Best streak", `${bestStreak(goalDays)} days`, { icon: "habits" })])),
    goalsBlock,
  ];
  const body = { today: todayPage, history: historyPage, goals: goalsPage }[key]();
  return toolPage({ tool: "water", sections: SECTIONS, current: key, cls: "life-tool water",
    action: key === "today" ? fab({ label: `Add ${state.cup} ml`, icon: "add", onclick: () => log(state.cup) }) : null }, body);
}

function goalsCard(rec, state, log, draw) {
  const gs = drinkGoals(store.me), t = kindTotals(rec);
  if (!gs.length) return card({ title: "Goals per drink", icon: "glass", cls: "drink-goals", action: { label: "Set goals", onclick: () => drinkGoalsSheet(draw) } },
    h("small.muted", "e.g. at least 2 L of water, at most 2 coffees, a cup of milk. Each drink gets its own bar."));
  const done = gs.filter(([k, g]) => goalMet(t[k] || 0, g)).length;
  return card({ title: done === gs.length ? "All drink goals reached" : `Drink goals: ${done} of ${gs.length}`, icon: "glass", cls: "drink-goals", action: { label: "Edit", onclick: () => drinkGoalsSheet(draw) } },
    list(gs.map(([k, g]) => {
      const [, e, label, ic] = KINDS.find((x) => x[0] === k), v = t[k] || 0, ok = goalMet(v, g);
      const pct = Math.min(100, (100 * v) / g.ml);
      return row({ cls: "dg" + (ok ? " ok" : "") + (g.mode === "max" && v > g.ml ? " over" : ""), lead: kicon(ic, { emoji: e, cat: "body" }), title: label,
        sub: g.mode === "max" ? `${L(v)} · at most ${L(g.ml)}` : `${L(v)} of ${L(g.ml)}`,
        extra: h("div.progress" + (g.mode === "max" ? ".limit" : ""), h("i", { style: { width: `${pct}%` } })),
        trailing: h("button.icon-btn", { "aria-label": `Add ${state.cup} ml of ${label}`, title: `+ ${state.cup} ml`, onclick: () => log(state.cup, k) }, glyph(ok && g.mode !== "max" ? "check" : "add")) });
    })));
}

function drinkGoalsSheet(draw) {
  const cur = Object.fromEntries(drinkGoals(store.me));
  sheet("Goals per drink", (close) => {
    const rows = KINDS.map(([k, e, label]) => {
      const mode = h("select", { "aria-label": `${label} goal type` },
        [["", "No goal"], ["min", "At least"], ["max", "At most"]].map(([v, l]) => h("option", { value: v, selected: (cur[k]?.mode || "") === v || (!cur[k] && v === "") }, l)));
      const ml = h("input", { type: "number", min: 50, max: 6000, step: 50, value: cur[k]?.ml || "", placeholder: "ml", "aria-label": `${label} ml a day` });
      return { k, mode, ml, el: h("div.dg-row", h("span.dg-e", kicon(KINDS.find((x) => x[0] === k)[3], { emoji: e, cat: "body" })), h("b", label), mode, ml, h("small", "ml")) };
    });
    return h("div.stack",
      h("p.muted", "Set what you want to hit each day. “At most” is for things like coffee. A cup is about 250 ml."),
      ...rows.map((r) => r.el),
      h("button.btn.block", { onclick: async () => {
        const goals = {};
        for (const r of rows) if (r.mode.value && Number(r.ml.value) > 0) goals[r.k] = { ml: Number(r.ml.value), mode: r.mode.value };
        try {
          const res = await patch("/api/me", { profile: { drink_goals: goals } });
          store.me = res.user; close(); toast("Drink goals saved"); draw?.();
        } catch (e) { fail(e); }
      } }, "Save goals"));
  });
}

function goalSheet(current, draw) {
  sheet("Daily water goal", (close) => {
    const inp = h("input", { type: "number", min: 500, max: 6000, step: 50, value: current });
    return h("div.stack",
      h("p.muted", "A common guide is about 35 ml for each kg you weigh, more on hot days or when you exercise. Tea, coffee and milk count too."),
      h("label.field", h("span", "ml a day"), inp),
      h("button.btn.block", { onclick: async () => { const v = Number(inp.value); if (!(v >= 500)) return toast("At least 500 ml"); try { await patch("/api/me", { profile: { water_ml: v } }); store.me.profile = { ...(store.me.profile || {}), water_ml: v }; toast("Goal saved"); close(); draw?.(); } catch (e) { fail(e); } } }, "Save"),
      h("button.btn.ghost.block", { onclick: async () => { await patch("/api/me", { profile: { water_ml: null } }).catch(fail); store.me.profile = { ...(store.me.profile || {}), water_ml: null }; close(); draw?.(); } }, "Work it out from my weight"));
  });
}
