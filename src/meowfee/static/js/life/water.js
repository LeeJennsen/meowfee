// life/water — drinks through the day in ml: quick cups, drink types, undo,
// a goal from your weight (about 35 ml per kg) unless you set one, a pace
// line for the day, your streak, a month heatmap and the two of you this week.
import { h, store, fail, loadItems, addItem, saveItem, dayKey, burst, toast, sheet, patch } from "../core.js";
import { sendNudge } from "../app.js";
import { mine } from "./common.js";
import { daysBack, streak, bestStreak, avg, round, tile, lineChart, heatmap, monthNav, trend } from "./kit.js";

const KINDS = [["water", "💧", "Water"], ["tea", "🍵", "Tea"], ["coffee", "☕", "Coffee"], ["milk", "🥛", "Milk"], ["juice", "🧃", "Juice"], ["other", "🥤", "Other"]];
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

export async function water(_, state, draw) {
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
  const mk = state.waterMonth;

  return h("div.life-tool.water",
    h("section.card.center",
      h("div.water-ring", { style: { "--p": p } }, h("div", h("b", L(ml)), h("small", `of ${L(goal)}`))),
      h("p", ml >= goal ? "✅ Goal reached. Nicely done." : ml >= pace ? `On pace. ${L(goal - ml)} to go.` : `By now you'd usually have had ${L(pace)}. A glass now?`),
      h("div.chips.cups", CUPS.map((c) => h("button.chip" + (state.cup === c ? ".on" : ""), { onclick: () => { state.cup = c; draw(); } }, `${c} ml`))),
      h("div.chips.kinds", KINDS.map(([k, e, l]) => h("button.chip" + ((state.kind || "water") === k ? ".on" : ""), { onclick: () => { state.kind = k; draw(); } }, `${e} ${l}`))),
      h("div.row", { style: { justifyContent: "center", marginTop: "8px" } },
        h("button.btn.ghost", { onclick: undo, disabled: !rec?.drinks?.length }, "↩ Undo"),
        h("button.btn", { onclick: () => log(state.cup) }, `+ ${state.cup} ml`)),
      rec?.drinks?.length ? h("small.muted", rec.drinks.slice(-6).map((d) => `${KINDS.find((x) => x[0] === d.kind)?.[1] || "💧"} ${d.ml} ml ${new Date(d.t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`).join(" · ")) : null),
    // Today first; drink goals only once you've set some (setting them is under "More").
    drinkGoals(store.me).length ? goalsCard(rec, state, (amount, kind) => log(amount, kind), draw) : null,
    h("div.kpis",
      tile("Streak", `🔥 ${streak(met(myDays))}`, `best ${bestStreak(goalDays)} days`),
      tile("7-day average", L(weekAvg || 0), trend(weekAvg, prevAvg, { unit: " ml", d: 0 }))),
    store.partner ? h("section.card",
      h("div.row.between", h("h3", `💧 ${(store.partner?.display_name ?? "your partner")} today`), h("small.muted", `${L(tml)} of ${L(pgoal)}`)),
      h("div.progress", h("i", { style: { width: `${Math.min(100, (100 * tml) / pgoal)}%` } })),
      h("button.btn.small.ghost", { style: { marginTop: "8px" }, onclick: () => sendNudge("💧", "Drink some water!") }, "Remind them 💧")) : null,
    h("details.more-card", { open: !!state.more, ontoggle: (e) => { state.more = e.target.open; } }, h("summary", "History & goals"),
    h("div.kpis",
      tile("Goal", L(goal), store.me.profile?.water_ml ? "you set it" : store.me.profile?.weight ? "35 ml × your weight" : "set it in your profile"),
      tile("Goal days (30)", `${daysBack(30).filter(met(myDays)).length} / 30`)),
    h("section.card", h("h3", "Last 14 days"),
      lineChart([daysBack(14).map((k) => [k, mlOf(myDays[k]) || 0]), ...(store.partner ? [daysBack(14).map((k) => [k, mlOf(theirDays[k]) || 0])] : [])],
        { goal, fmt: (v) => L(v), labels: ["You", store.partner?.display_name].filter(Boolean), min: 0 })),
    h("section.card", monthNav(state, "waterMonth", draw),
      heatmap(state.waterMonth, (k) => { const v = mlOf(myDays[k]); return myDays[k] ? Math.min(4, Math.floor((v / goal) * 4)) : null; }, { title: (k) => (myDays[k] ? L(mlOf(myDays[k])) : "") })),
    drinkGoals(store.me).length ? null : goalsCard(rec, state, (amount, kind) => log(amount, kind), draw),
    h("button.btn.small.ghost.block", { onclick: () => goalSheet(goal) }, "Change my daily goal")));
}

function goalsCard(rec, state, log, draw) {
  const gs = drinkGoals(store.me), t = kindTotals(rec);
  if (!gs.length) return h("section.card.drink-goals",
    h("div.row.between", h("h3", "🎯 Goals per drink"), h("button.btn.small.ghost", { onclick: () => drinkGoalsSheet(draw) }, "Set goals")),
    h("small.muted", "e.g. at least 2 L of water, at most 2 coffees, a cup of milk. Each drink gets its own bar."));
  const done = gs.filter(([k, g]) => goalMet(t[k] || 0, g)).length;
  return h("section.card.drink-goals",
    h("div.row.between", h("h3", done === gs.length ? "🎯 All drink goals reached 🎉" : `🎯 Drink goals: ${done} of ${gs.length}`),
      h("button.btn.small.ghost", { onclick: () => drinkGoalsSheet(draw) }, "Edit")),
    h("ul.list", gs.map(([k, g]) => {
      const [, e, label] = KINDS.find((x) => x[0] === k), v = t[k] || 0, ok = goalMet(v, g);
      const pct = Math.min(100, (100 * v) / g.ml);
      return h("li.dg" + (ok ? ".ok" : "") + (g.mode === "max" && v > g.ml ? ".over" : ""),
        h("span.dg-e", e),
        h("div.grow",
          h("div.row.between", h("b", label), h("small", g.mode === "max" ? `${L(v)} · at most ${L(g.ml)}` : `${L(v)} of ${L(g.ml)}`)),
          h("div.progress" + (g.mode === "max" ? ".limit" : ""), h("i", { style: { width: `${pct}%` } }))),
        h("button.icon-btn", { "aria-label": `Add ${state.cup} ml of ${label}`, title: `+ ${state.cup} ml`, onclick: () => log(state.cup, k) }, ok && g.mode !== "max" ? "✓" : "+"));
    })));
}

function drinkGoalsSheet(draw) {
  const cur = Object.fromEntries(drinkGoals(store.me));
  sheet("Goals per drink", (close) => {
    const rows = KINDS.map(([k, e, label]) => {
      const mode = h("select", { "aria-label": `${label} goal type` },
        [["", "No goal"], ["min", "At least"], ["max", "At most"]].map(([v, l]) => h("option", { value: v, selected: (cur[k]?.mode || "") === v || (!cur[k] && v === "") }, l)));
      const ml = h("input", { type: "number", min: 50, max: 6000, step: 50, value: cur[k]?.ml || "", placeholder: "ml", "aria-label": `${label} ml a day` });
      return { k, mode, ml, el: h("div.dg-row", h("span.dg-e", e), h("b", label), mode, ml, h("small", "ml")) };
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

function goalSheet(current) {
  sheet("Daily water goal", (close) => {
    const inp = h("input", { type: "number", min: 500, max: 6000, step: 50, value: current });
    return h("div.stack",
      h("p.muted", "A common guide is about 35 ml for each kg you weigh, more on hot days or when you exercise. Tea, coffee and milk count too."),
      h("label.field", h("span", "ml a day"), inp),
      h("button.btn.block", { onclick: async () => { const v = Number(inp.value); if (!(v >= 500)) return toast("At least 500 ml"); try { await patch("/api/me", { profile: { water_ml: v } }); store.me.profile = { ...(store.me.profile || {}), water_ml: v }; toast("Goal saved"); close(); } catch (e) { fail(e); } } }, "Save"),
      h("button.btn.ghost.block", { onclick: async () => { await patch("/api/me", { profile: { water_ml: null } }).catch(fail); store.me.profile = { ...(store.me.profile || {}), water_ml: null }; close(); } }, "Work it out from my weight"));
  });
}
