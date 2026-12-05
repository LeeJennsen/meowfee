// life/plan — the body plan: one goal that food, exercise, water, weight and
// sleep all serve. You say who you are, what you want and what your days look
// like (work hours, sleep, what you like to do and eat); the plan sets your
// calorie, protein, water and sleep targets, fits workouts into your free
// time, suggests meals, and each week checks what you logged against it.
// Calculated on the server (services/bodyplan.py). General guidance only.
import { h, store, toast, fail, formSheet, dayKey, dateLabel } from "../core.js";
import { EXERCISES } from "../data.js";
import { itemDay, mine } from "./common.js";
import { multiChips, round } from "./kit.js";
import { todayCalories } from "./food.js";
import { mlOf } from "./water.js";
import { planDay } from "./suggest.js";
import { toolPage, sectionKey, card, list, row, stats, stat, empty, fab, banner } from "../ui/kit.js";
import { loadItems } from "../ui/items.js";
import { api, patch } from "../application/remote.js";
import { navigate } from "../ui/shell/history.js";

const SECTIONS = [
  { key: "today", label: "Today", icon: "target", cat: "body" },
  { key: "week", label: "Week", icon: "calendar", cat: "body" },
  { key: "meals", label: "Meals", icon: "food", cat: "body" },
];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const emojiOf = (t) => EXERCISES.find((e) => e[1] === t)?.[0] || "🏃";
const TARGET_KEYS = (p) => ({ kcal: p.kcal, water_ml: p.water_ml, sleep: p.sleep, goal: p.direction, activity: "1.2" });
// Foods that don't fit a diet or a dislike, matched by words in the name.
const DAIRY_EGG = /egg|yogurt|milk|cheese|teh tarik/i;
export function fits(name, plan) {
  const diet = plan.diet || "";
  if ((diet === "vegetarian" || diet === "vegan") && /chicken|beef|lamb|mutton|pork|fish|ikan|salmon|prawn|squid|soto|bubur ayam|rendang|satay|tuna|sardine/i.test(name)) return false;
  if (diet === "vegan" && DAIRY_EGG.test(name)) return false;
  if (diet === "halal" && /pork|bacon|ham|lard|wine|beer/i.test(name)) return false;
  const bad = String(plan.dislikes || "").toLowerCase().split(/[,;\n]/).map((s) => s.trim()).filter((s) => s.length > 1);
  return !bad.some((w) => name.toLowerCase().includes(w));
}

export async function plan(params, state, draw) {
  const { plan: p, review: rv } = await api(`/api/bodyplan?day=${dayKey()}`);
  const prefs = store.me.profile?.plan || {};
  const key = sectionKey(params, SECTIONS);
  if (!p.ready) {
    return toolPage({ tool: "plan", sections: SECTIONS, current: "today", cls: "life-tool plan", action: fab({ label: "Set up", icon: "edit", onclick: () => setup(draw, p.missing) }) },
      empty({ icon: "target", title: "Your body plan", text: `One plan for food, exercise, water, weight and sleep, built around your goal and your day. First I need: ${p.missing.join(", ")}.`, action: { label: "Set up my plan", onclick: () => setup(draw, p.missing) } }));
  }
  const today = dayKey();
  const wd = (new Date().getDay() + 6) % 7;
  const tw = p.week[wd];
  const applied = Number(store.me.profile?.kcal) === p.kcal && Number(store.me.profile?.water_ml) === p.water_ml;
  const [d, water] = await Promise.all([todayCalories(today), loadItems("water")]);
  const ml = mlOf(water.find((x) => mine(x) && itemDay(x) === today));
  const left = p.kcal - d.eaten + d.burned;
  const goalText = p.direction === "keep" ? "Stay at your weight" : `${p.direction === "lose" ? "Lose" : "Gain"} ${round(Math.abs((p.goal_weight || store.me.profile.weight) - store.me.profile.weight), 1)} kg`;
  const bar = (label, v, t, unit, c) => h("div", h("div.row.between", h("b", label), h("small.muted", `${Math.round(v)} / ${Math.round(t)} ${unit}`)), h("div.progress", h("i", { style: { width: `${Math.min(100, (100 * v) / (t || 1))}%`, background: c } })));

  const todayPage = () => [
    card({ title: goalText, icon: "target", action: { label: "Edit", icon: "edit", onclick: () => setup(draw) } },
      h("p", p.direction === "keep" || !(p.kg_per_week > 0) ? `Eat about ${p.kcal} kcal a day to hold your weight.` : `Eat about ${p.kcal} kcal a day (${p.delta > 0 ? "+" : ""}${p.delta} from what you burn) for about ${p.kg_per_week} kg a week${p.finish ? `, reaching it around ${dateLabel(p.finish)}` : ""}.`),
      ...p.warnings.map((w) => h("p.warn-text", w))),
    !applied ? banner({ icon: "sparkle", text: "Use this plan's calorie, water and sleep targets in Food, Water and Sleep?", action: { label: "Apply", onclick: () => apply(p, draw) } }) : null,
    card({ title: "Today", icon: "calendar" },
      h("div.stack", bar("Calories", d.eaten, p.kcal + d.burned, "kcal", left < 0 ? "var(--bad)" : "var(--me)"),
        bar("Protein", d.p, p.protein, "g", "#3b82f6"), bar("Water", ml, tw.water_ml, "ml", "#38bdf8")),
      h("small.muted", `${Math.round(Math.max(0, left))} kcal left (${Math.round(d.burned)} earned back from exercise).`)),
    card({ title: "Workout", icon: "exercise" }, tw.workout
      ? row({ emoji: emojiOf(tw.workout.activity), title: `${tw.workout.activity} · ${tw.workout.minutes} min`, sub: `${tw.workout.start}–${tw.workout.end} · about ${tw.workout.kcal} kcal`, value: "Log", onclick: () => { navigate("#/life/exercise"); } })
      : h("p.muted", "A rest day. Rest is when your body adapts; a short walk is still a good idea.")),
    reviewCard(rv),
    stats([stat("Sleep goal", `${p.sleep} h`, { sub: `bed ${prefs.bed || "23:00"} · wake ${prefs.wake || "07:00"}` }),
      stat("Weekly activity", `${p.planned_minutes} min`, { sub: "planned (WHO: 150)" }),
      stat("BMI", `${p.bmi}`, { sub: `BMR ${p.bmr} kcal` })]),
  ];
  const weekPage = () => [
    card({ title: "Your week", icon: "calendar" }, list(p.week.map((x) => row({
      emoji: x.workout ? emojiOf(x.workout.activity) : "😌", title: `${x.name}${x.day === wd ? " · today" : ""}`,
      sub: x.workout ? `${x.workout.activity} ${x.workout.start}–${x.workout.end} · ${x.workout.kcal} kcal` : x.windows.length ? `Rest · free ${x.windows.map((w) => w.join("–")).join(", ")}` : "Rest · no free slot",
      value: `${round(x.water_ml / 1000, 1)} L`, tone: x.day === wd ? "good" : undefined }))),
      h("small.muted", "Workouts are placed in your free time, away from work and the hour before bed, with rest days between. Water is higher on workout days.")),
    reviewCard(rv),
  ];
  const mealsPage = () => {
    state.meals ||= planDay(p.kcal, (n) => fits(n, prefs));
    return [
      card({ title: "Eating rhythm", icon: "food" }, list(p.meals.map((m) => row({ emoji: { Breakfast: "🌅", Lunch: "🍱", Dinner: "🌙", Snack: "🍎" }[m.meal], title: m.meal, sub: m.time, value: `${m.kcal} kcal` }))),
        h("small.muted", `Protein ${p.protein} g · carbs ${p.carbs} g · fat ${p.fat} g a day. Dinner is at least 3 hours before bed.`)),
      card({ title: "Ideas that fit you", icon: "bulb", action: { label: "Shuffle", icon: "refresh", onclick: () => { state.meals = null; draw(); } } },
        state.meals.map((m) => h("div", h("b", m.meal), h("small.muted", ` ${m.kcal} kcal`), h("p", m.items.map((f) => f[0]).join(" · ") || "—")))),
    ];
  };
  return toolPage({ tool: "plan", sections: SECTIONS, current: key, cls: "life-tool plan", action: fab({ label: "Edit plan", icon: "edit", onclick: () => setup(draw) }) },
    { today: todayPage, week: weekPage, meals: mealsPage }[key]());
}

function reviewCard(rv) {
  if (!rv?.advice?.length) return null;
  const kv = [rv.kcal_avg != null ? `${rv.kcal_avg} kcal/day` : null, rv.minutes ? `${rv.minutes} min active` : null, rv.water_avg != null ? `${round(rv.water_avg / 1000, 1)} L water` : null,
    rv.sleep_avg != null ? `${rv.sleep_avg} h sleep` : null, rv.weight_change != null ? `weight ${rv.weight_change > 0 ? "+" : ""}${rv.weight_change} kg vs last week` : null].filter(Boolean);
  return card({ title: "This week so far", icon: "report" }, kv.length ? h("small.muted", kv.join(" · ")) : null, h("ul.sg-tips", rv.advice.map((t) => h("li", t))));
}

async function apply(p, draw) {
  try {
    const t = TARGET_KEYS(p);
    const r = await patch("/api/me", { profile: { kcal: t.kcal, water_ml: t.water_ml, sleep: t.sleep, goal: t.goal, activity: t.activity } });
    store.me = r.user || store.me; toast("Targets updated in Food, Water and Sleep"); draw();
  } catch (e) { fail(e); }
}

const hhmm = (name, label, value) => ({ name, label, type: "time", value });
function setup(draw, missing = []) {
  const prof = store.me.profile || {}, pr = prof.plan || {};
  const picks = (opts, vals) => ({ type: "custom", render: () => { const box = multiChips(opts, vals); box.get = () => box.value; return box; } });
  formSheet("Your plan", [
    { type: "section", label: "About you" },
    { name: "sex", label: "Body (for calorie maths)", type: "select", value: prof.sex || "", options: [["", "Choose"], ["f", "Female"], ["m", "Male"]] },
    { name: "age", label: "Age", type: "number", value: prof.age ?? "" },
    { name: "height", label: "Height (cm)", type: "number", value: prof.height ?? "" },
    { name: "weight", label: "Weight (kg)", type: "number", step: "0.1", value: prof.weight ?? "" },
    { name: "goal_weight", label: "Goal weight (kg, blank = keep)", type: "number", step: "0.1", value: prof.goal_weight ?? "" },
    { name: "goal_date", label: "By when (optional)", type: "date", value: prof.goal_date || "" },
    { type: "section", label: "Your days" },
    { name: "job", label: "On a work day you mostly…", type: "select", value: pr.job || "light", options: [["sitting", "Sit"], ["light", "Move around a bit"], ["standing", "Are on your feet"]] },
    { name: "work_days", label: "Work days", ...picks(DAYS.map((n, i) => [i, n]), Array.isArray(pr.work_days) ? pr.work_days : [0, 1, 2, 3, 4]) },
    hhmm("work_start", "Work starts", pr.work_start || "09:00"), hhmm("work_end", "Work ends", pr.work_end || "18:00"),
    { name: "commute", label: "Commute each way (minutes)", type: "number", value: pr.commute ?? 20 },
    hhmm("wake", "You wake up", pr.wake || "07:00"), hhmm("bed", "You go to bed", pr.bed || "23:00"),
    { type: "section", label: "Exercise" },
    { name: "likes", label: "What you enjoy", ...picks(EXERCISES.map(([e, t]) => [t, `${e} ${t}`]), pr.likes || []) },
    { name: "sessions", label: "Workouts a week (0 = none)", type: "number", value: pr.sessions ?? 3 },
    { name: "minutes", label: "Minutes each", type: "number", value: pr.minutes ?? 50 },
    { name: "when", label: "Best time", type: "chips", value: pr.when || "evening", options: [["morning", "Morning"], ["evening", "Evening"]] },
    { name: "equipment", label: "Where", type: "chips", value: pr.equipment || "gym", options: [["none", "At home, no gear"], ["gym", "Gym or outdoors"]] },
    { type: "section", label: "Food" },
    { name: "diet", label: "Diet", type: "chips", value: pr.diet || "", options: [["", "Anything"], ["halal", "Halal"], ["vegetarian", "Vegetarian"], ["vegan", "Vegan"]] },
    { name: "dislikes", label: "Foods to skip (comma separated)", value: pr.dislikes || "" },
  ], async (d) => {
    const body = { sex: d.sex || null, age: d.age, height: d.height, weight: d.weight, goal_weight: d.goal_weight, goal_date: d.goal_date || null };
    if (!d.sex || !d.age || !d.height || !d.weight) { toast("Add sex, age, height and weight"); return false; }
    if (d.sessions != null && (d.sessions < 0 || d.sessions > 6)) { toast("Workouts a week: 0 to 6"); return false; }
    const planPrefs = { job: d.job, work_days: d.work_days, work_start: d.work_start, work_end: d.work_end, commute: d.commute ?? 0, wake: d.wake, bed: d.bed,
      likes: d.likes, sessions: d.sessions ?? 3, minutes: d.minutes ?? 50, when: d.when, equipment: d.equipment, diet: d.diet, dislikes: d.dislikes.slice(0, 200) };
    const r = await patch("/api/me", { profile: { ...body, plan: planPrefs } });
    store.me = r.user || store.me; toast("Plan updated"); draw();
  }, { submit: "Build my plan" });
}
