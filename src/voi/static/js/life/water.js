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
    h("div.kpis",
      tile("Streak", `🔥 ${streak(met(myDays))}`, `best ${bestStreak(goalDays)} days`),
      tile("7-day average", L(weekAvg || 0), trend(weekAvg, prevAvg, { unit: " ml", d: 0 })),
      tile("Goal", L(goal), store.me.profile?.water_ml ? "you set it" : store.me.profile?.weight ? "35 ml × your weight" : "set it in your profile"),
      tile("Goal days (30)", `${daysBack(30).filter(met(myDays)).length} / 30`)),
    store.partner ? h("section.card",
      h("div.row.between", h("h3", `💧 ${store.partner.display_name} today`), h("small.muted", `${L(tml)} of ${L(pgoal)}`)),
      h("div.progress", h("i", { style: { width: `${Math.min(100, (100 * tml) / pgoal)}%` } })),
      h("button.btn.small.ghost", { style: { marginTop: "8px" }, onclick: () => sendNudge("💧", "Drink some water!") }, "Remind them 💧")) : null,
    h("section.card", h("h3", "Last 14 days"),
      lineChart([daysBack(14).map((k) => [k, mlOf(myDays[k]) || 0]), ...(store.partner ? [daysBack(14).map((k) => [k, mlOf(theirDays[k]) || 0])] : [])],
        { goal, fmt: (v) => L(v), labels: ["You", store.partner?.display_name].filter(Boolean), min: 0 })),
    h("section.card", monthNav(state, "waterMonth", draw),
      heatmap(state.waterMonth, (k) => { const v = mlOf(myDays[k]); return myDays[k] ? Math.min(4, Math.floor((v / goal) * 4)) : null; }, { title: (k) => (myDays[k] ? L(mlOf(myDays[k])) : "") })),
    h("button.btn.small.ghost.block", { onclick: () => goalSheet(goal) }, "Change my daily goal"));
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
