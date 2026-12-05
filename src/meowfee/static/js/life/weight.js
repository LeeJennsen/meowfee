// life/weight — your weight over time (private to you): a 7-day average so
// daily water swings don't mislead, BMI with the Asian cut-offs used in
// Malaysia's clinical guidelines, a goal weight and date with the weekly pace
// it needs (and a warning if that's too fast), body fat and waist if you
// track them, and kg or lb.
import { h, store, fail, formSheet, dayKey, dateLabel, toast, confirmBox } from "../core.js";
import { mine, itemDay } from "./common.js";
import { avg, round, lineChart, daysBack, addDays, trend } from "./kit.js";
import { toolPage, sectionKey, keep, card, list, row, stats, stat, empty, fab, segmented, disclosure } from "../ui/kit.js";

// Overview (now, BMI, trend) · History (weigh-ins) · Goal (target, pace, units). See ui/kit.js.
const SECTIONS = [
  { key: "overview", label: "Overview", icon: "weight", cat: "body" },
  { key: "history", label: "History", icon: "report", cat: "body" },
  { key: "goal", label: "Goal", icon: "target", cat: "body" },
];
import { weightTips } from "./suggest.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";
import { patch } from "../application/remote.js";

const LB = 2.20462;
const unit = () => (store.me.profile?.weight_unit === "lb" ? "lb" : "kg");
const show = (kg, d = 1) => (kg == null ? "—" : `${round(unit() === "lb" ? kg * LB : kg, d)} ${unit()}`);
const toKg = (v) => (unit() === "lb" ? v / LB : v);
// Asian BMI cut-offs (WHO expert consultation 2004; Malaysian CPG on obesity).
export function bmiBand(b) {
  if (b == null) return ["—", ""];
  return b < 18.5 ? ["Underweight", "warn"] : b < 23 ? ["Healthy", "good"] : b < 27.5 ? ["Overweight", "warn"] : ["Obese", "bad"];
}
// Average of entries within the 7 days up to `day`.
function smooth(list, day) {
  const from = addDays(day, -6), xs = list.filter((x) => x.day >= from && x.day <= day).map((x) => x.kg);
  return xs.length ? avg(xs) : null;
}

export async function weight(params, state, draw) {
  keep("weight", state, ["wSpan"]);
  const all = (await loadItems("weight")).filter(mine).map((x) => ({ ...x, day: itemDay(x) })).sort((a, b) => b.day.localeCompare(a.day));
  const p = store.me.profile || {};
  const height = Number(p.height) || null;
  const last = all[0], first = all[all.length - 1];
  const now7 = last ? smooth(all, last.day) : null;
  const bmi = now7 && height ? now7 / (height / 100) ** 2 : null;
  const [band, tone] = bmiBand(bmi);
  const healthy = height ? [18.5 * (height / 100) ** 2, 22.9 * (height / 100) ** 2] : null;
  // Pace over the last 4 weeks (from the 7-day averages).
  const fourAgo = last ? smooth(all, addDays(last.day, -28)) : null;
  const perWeek = now7 != null && fourAgo != null ? (now7 - fourAgo) / 4 : null;
  const goal = Number(p.goal_weight) || null, goalDate = p.goal_date || null;
  const toGo = goal && now7 ? goal - now7 : null;
  const weeksLeft = goalDate ? Math.max(0.5, (new Date(goalDate) - new Date()) / (7 * 864e5)) : null;
  const needed = toGo != null && weeksLeft ? toGo / weeksLeft : null;
  const tooFast = needed != null && now7 && Math.abs(needed) > now7 * 0.01;
  const eta = toGo && perWeek && Math.sign(toGo) === Math.sign(perWeek) ? Math.ceil(Math.abs(toGo / perWeek)) : null;
  const span = state.wSpan || 90;
  const days = daysBack(span);
  const series = days.map((k) => [k, all.some((x) => x.day <= k) && all.some((x) => x.day >= addDays(k, -6) && x.day <= k) ? round((unit() === "lb" ? LB : 1) * smooth(all, k), 2) : null]);
  const raw = days.map((k) => [k, (() => { const e = all.find((x) => x.day === k); return e ? round((unit() === "lb" ? LB : 1) * e.kg, 2) : null; })()]);

  const key = sectionKey(params, SECTIONS);
  const overview = () => [
    stats([
      stat("Now (7-day avg)", show(now7), { sub: last ? `last weigh-in ${show(last.kg)} · ${dateLabel(last.day)}` : "log your first weigh-in" }),
      stat("BMI", bmi ? `${round(bmi, 1)}` : "—", { sub: height ? band : "add your height in your profile" }),
      stat("Last 4 weeks", perWeek != null ? `${perWeek > 0 ? "+" : ""}${show(perWeek, 2)}/wk` : "—", { sub: fourAgo != null ? "from the 7-day averages" : "needs 4 weeks of data" }),
      stat("Since start", last && first && last !== first ? `${last.kg - first.kg > 0 ? "+" : ""}${show(last.kg - first.kg)}` : "—", { sub: first ? `since ${dateLabel(first.day)}` : "" })]),
    card({ title: "Trend", icon: "report", action: null },
      segmented([[30, "1M"], [90, "3M"], [365, "1Y"]], span, (n) => { state.wSpan = n; draw(); }, { label: "Time span", small: true }),
      lineChart([series, raw], { goal: goal ? round(goal * (unit() === "lb" ? LB : 1), 1) : null, fmt: (v) => `${round(v, 1)}`, labels: ["7-day average", "Weigh-ins"], colors: ["var(--me)", "color-mix(in srgb, var(--muted) 60%, transparent)"] }),
      h("small.muted", "Weight moves up and down by a kilo or so day to day with water and food. Watch the 7-day line.")),
    disclosure("What helps", { icon: "bulb" },
      h("ul.sg-tips", weightTips(bmi).map((t) => h("li", t))),
      healthy ? h("small.muted", `Healthy weight for your height: ${round(healthy[0], 1)}–${round(healthy[1], 1)} kg (BMI 18.5–22.9, Asian cut-offs). General guidance, not medical advice.`) : null),
  ];
  const historyPage = () => [
    all.length ? card({ title: "Weigh-ins", icon: "weight" }, list(all.slice(0, 60).map((x, i) => row({
      icon: "weight", cat: "body", title: show(x.kg), badge: trend(x.kg, all[i + 1]?.kg, { upGood: (goal || x.kg) > x.kg, unit: "" }), onclick: () => entrySheet(x),
      sub: [dateLabel(x.day), x.fat ? `${x.fat}% body fat` : null, x.waist ? `waist ${x.waist} cm` : null, x.note].filter(Boolean).join(" · ") }))))
      : empty({ icon: "weight", title: "No weigh-ins yet", text: "Your weigh-ins are private to you. Weigh at the same time of day, ideally in the morning.", action: { label: "Log weight", onclick: () => entrySheet({ kg: last?.kg }) } }),
  ];
  const goalPage = () => [
    card({ title: "Goal", icon: "target", action: { label: goal ? "Change" : "Set a goal", onclick: () => goalSheet(goal, goalDate, healthy) } },
      goal ? [
        h("p", `${show(goal)}${goalDate ? ` by ${dateLabel(goalDate)}` : ""}: ${toGo != null ? (Math.abs(toGo) < 0.2 ? "you're there" : `${show(Math.abs(toGo))} to ${toGo < 0 ? "lose" : "gain"}`) : ""}.`),
        needed != null && Math.abs(toGo) >= 0.2 ? h("p.muted", `That needs about ${show(Math.abs(needed), 2)} a week.${tooFast ? "" : " A steady, realistic pace."}`) : null,
        tooFast ? h("p.warn-text", `That's faster than about 1% of your weight a week (${show(now7 * 0.01, 2)}), which is hard to keep up and can cost muscle. A later date would be gentler.`) : null,
        eta ? h("p.muted", `At your current pace you'd reach it in about ${eta} week${eta > 1 ? "s" : ""}${goalDate ? ` (${new Date(Date.now() + eta * 7 * 864e5) <= new Date(goalDate) ? "before" : "after"} your date)` : ""}.`) : null,
      ] : h("p.muted", healthy ? `A healthy range for your height is about ${show(healthy[0])} to ${show(healthy[1])} (BMI 18.5–22.9).` : "Set a goal weight (and a date if you like) to see the pace it needs.")),
    card({ title: "Units", icon: "scale" },
      segmented([["kg", "Kilograms"], ["lb", "Pounds"]], unit(), async (u) => { await patch("/api/me", { profile: { weight_unit: u } }).catch(fail); store.me.profile = { ...p, weight_unit: u }; draw(); }, { label: "Units" })),
  ];
  return toolPage({ tool: "weight", sections: SECTIONS, current: key, cls: "life-tool weight", action: fab({ label: "Log weight", onclick: () => entrySheet({ kg: last?.kg }) }) },
    { overview, history: historyPage, goal: goalPage }[key]());
}

function entrySheet(x = {}) {
  formSheet(x.id ? "Edit weigh-in" : "Log weight", [
    { name: "w", label: `Weight (${unit()})`, type: "number", step: "0.1", required: true, value: x.kg ? round(unit() === "lb" ? x.kg * LB : x.kg, 1) : "" },
    { name: "day", label: "Date", type: "date", value: x.day || dayKey() },
    { name: "fat", label: "Body fat % (optional)", type: "number", step: "0.1", value: x.fat ?? "" },
    { name: "waist", label: "Waist, cm (optional)", type: "number", step: "0.5", value: x.waist ?? "", hint: "Asian guidance: above 90 cm (men) or 80 cm (women) raises health risk." },
    { name: "note", label: "Note", value: x.note || "" },
  ], async (d) => {
    const kg = round(toKg(d.w), 2);
    if (!(kg > 20 && kg < 400)) { toast("That weight doesn't look right"); return false; }
    const out = { kg, day: d.day || dayKey(), fat: d.fat || null, waist: d.waist || null, note: d.note || "", private: true };
    x.id ? await saveItem("weight", x.id, out) : await addItem("weight", out);
    if (!x.id || x.day === dayKey()) await patch("/api/me", { profile: { weight: kg } }).then((r) => { store.me = r.user || store.me; }).catch(() => {}); // keeps calorie and water goals current
  }, { submit: x.id ? "Save" : "Add", extra: x.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { if (await confirmBox("Delete this weigh-in?", { danger: true, ok: "Delete" })) { await removeItem("weight", x.id).catch(fail); close(); } } }, "Delete") : null });
}

function goalSheet(goal, date, healthy) {
  formSheet("Weight goal", [
    { name: "w", label: `Goal weight (${unit()})`, type: "number", step: "0.1", value: goal ? round(unit() === "lb" ? goal * LB : goal, 1) : "",
      hint: healthy ? `Healthy range for your height: ${show(healthy[0])} – ${show(healthy[1])}.` : "" },
    { name: "date", label: "By (optional)", type: "date", value: date || "" },
  ], async (d) => {
    const g = d.w ? round(toKg(d.w), 2) : null;
    const r = await patch("/api/me", { profile: { goal_weight: g, goal_date: d.date || null } });
    store.me = r.user || { ...store.me, profile: { ...store.me.profile, goal_weight: g, goal_date: d.date || null } };
    toast(g ? "Goal saved" : "Goal cleared");
  }, { submit: "Save" });
}
