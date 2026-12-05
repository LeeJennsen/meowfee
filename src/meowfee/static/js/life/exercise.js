// life/exercise — workouts with fields that fit the activity: strength (exercises
// from a library, sets × reps × weight, rest, RPE → volume, estimated 1RM, records,
// muscles trained), cardio (distance, time, pace/speed, climb, laps, heart rate),
// sports & classes (duration + intensity) and yoga/stretching (duration + holds).
// Calories from Compendium METs net of resting. A weekly plan from your body and
// goal (WHO: 150–300 min + strength twice), progress charts per type and history.
// Old entries (type + minutes) still show and count as plain duration workouts.
// The maths lives in domain/life/exercise.js (tested in tests/js).
import { h, store, toast, fail, sheet, formSheet, dayKey, dateLabel, burst, pad, confirmBox, donut, PALETTE } from "../core.js";
import { setAutoActivity } from "../app.js";
import { forPerson, itemDay, mine, who } from "./common.js";
import { daysBack, streak, bestStreak, heatmap, round, addDays, monthOf, lineChart } from "./kit.js";
import {
  toolPage,
  sectionKey,
  keep,
  card,
  list,
  row,
  stats,
  stat,
  empty,
  fab,
  segmented,
  monthSwitch,
  disclosure,
  button,
  glyph,
} from "../ui/kit.js";
import { burnIdeas } from "./suggest.js";
import * as X from "../application/life/exercise.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";
import { patch } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";
import { navigate } from "../ui/shell/history.js";

export { kcalFor } from "../application/life/exercise.js";

// Workout (start, log, this week) · Plan (your week) · Progress (charts, records) · History. See ui/kit.js.
const SECTIONS = [
  { key: "workout", label: "Workout", icon: "exercise", cat: "body" },
  { key: "plan", label: "Plan", icon: "target", cat: "body" },
  { key: "progress", label: "Progress", icon: "report", cat: "body" },
  { key: "history", label: "History", icon: "calendar", cat: "body" },
];

export function workoutState() { try { return JSON.parse(devicePrefs.getItem("meowfee.workout") || "null"); } catch { return null; } }
// Monday of this week.
const weekStart = (k = dayKey()) => { const d = new Date(k); const off = (d.getDay() + 6) % 7; return addDays(k, -off); };
const prof = () => store.me.profile || {};
const unitOf = () => (prof().ex_unit === "lb" ? "lb" : "kg");
const bodyKg = () => Number(prof().weight) || 65;
const wText = (kg, unit = unitOf()) => `${round(X.fromKg(kg, unit), 1)} ${unit}`;
const exName = (id) => X.exById(id)?.name || id;
const emojiOf = (x) => x.emoji || X.activityOf(x.type)?.emoji || "🏃";
let MINE = []; // my entries, for records and last-session prefills in the sheets

// Your training profile: what you set here, else what the Body plan knows.
function fitPrefs() {
  const p = prof(), plan = p.plan || {};
  const w = Number(p.weight), gw = Number(p.goal_weight);
  const goal = p.ex_fit_goal || (w && gw ? (gw < w - 0.5 ? "lose" : gw > w + 0.5 ? "muscle" : "healthy") : "healthy");
  const age = Number(p.age) || (p.birthday ? new Date().getFullYear() - Number(String(p.birthday).slice(0, 4)) : null);
  return { goal, level: p.ex_level || "beginner", days: Number(p.ex_days || plan.sessions || 3) || 3, minutes: Number(plan.minutes) || 45,
    equipment: p.ex_equip || (plan.equipment === "none" ? "none" : "gym"), likes: plan.likes || [], kg: bodyKg(), sex: p.sex || "", age, set: !!p.ex_fit_goal };
}

export async function exercise(params, state, draw) {
  keep("exercise", state, ["exMonth", "person", "exLift", "exCardio"]);
  state.exMonth ||= monthOf();
  const all = (await loadItems("exercise")).map((x) => ({ ...x, day: itemDay(x) }));
  const my = all.filter(mine);
  MINE = my;
  const wo = workoutState();
  const goal = Number(prof().ex_goal || 150), pgoal = Number(store.partner?.profile?.ex_goal || 150);
  const ws = weekStart(), weekDays = daysBack(7, addDays(ws, 6)).filter((k) => k <= dayKey());
  const thisWeek = (pred) => all.filter((x) => pred(x) && weekDays.includes(x.day));
  const myWho = X.whoWeek(thisWeek(mine)), theirWho = X.whoWeek(thisWeek((x) => !mine(x)));
  const myDays = new Set(my.map((x) => x.day));
  const minsOn = (k) => my.filter((x) => x.day === k).reduce((t, x) => t + (Number(x.minutes) || 0), 0);
  const last30 = my.filter((x) => x.day >= addDays(dayKey(), -29));
  const timer = h("div.ex-timer");
  if (wo) {
    const tick = () => { const s = Math.floor(Date.now() / 1000 - wo.start); timer.textContent = `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
    tick(); const iv = setInterval(tick, 1000); state.cleanup = () => clearInterval(iv);
  }
  state.person ||= "both";
  const shown = all.filter(forPerson(state)).sort((a, b) => b.day.localeCompare(a.day) || (b.created_at || 0) - (a.created_at || 0)).slice(0, 60);
  const prefs = fitPrefs();
  const best = Object.fromEntries(Object.entries(X.records(my)).map(([k, r]) => [k, r.e1rm]));
  const plan = X.weeklyPlan({ ...prefs, best });
  const today = plan.days[(new Date().getDay() + 6) % 7];
  const redraw = () => draw();
  const key = sectionKey(params, SECTIONS);

  const whoBar = (n, w, g, c) => h("div", h("div.row.between", h("b", n), h("small.muted", `${Math.round(w.equivalent)} / ${g} min · strength ${w.strengthDays}/2 days${w.equivalent >= g && w.strengthDays >= 2 ? " · goal reached" : ""}`)),
    h("div.progress", h("i", { style: { width: `${Math.min(100, (100 * w.equivalent) / g)}%`, background: c } })));
  const workoutPage = () => [
    wo ? card({ cls: "center", title: `${wo.type} in progress`, emoji: wo.emoji }, timer,
      h("button.btn.line.block", { onclick: () => { devicePrefs.removeItem("meowfee.workout"); setAutoActivity(null); redraw(); } }, "Cancel"))
      : card({ title: "Start a workout", icon: "exercise" }, h("small.muted", `${store.partner?.display_name || "Your partner"} sees you're working out (if you share activity).`),
        ...Object.entries(X.CATS).filter(([c]) => c !== "other").map(([c, label]) => h("div", h("small.muted", label),
          h("div.chips", { style: { flexWrap: "wrap", margin: "4px 0 8px" } }, X.ACTIVITIES.filter((a) => a.cat === c).map((a) => h("button.chip", { onclick: () => {
            try { devicePrefs.setItem("meowfee.workout", JSON.stringify({ type: a.type, emoji: a.emoji, start: Date.now() / 1000 })); } catch {}
            setAutoActivity({ emoji: a.emoji, text: a.type }); redraw();
          } }, `${a.emoji} ${a.type}`)))))),
    card({ title: "This week", icon: "target", action: { label: `Goal ${goal} min`, icon: "edit", onclick: () => goalSheet(goal) } },
      h("div.ex-week", whoBar("You", myWho, goal, "var(--me)"), store.partner ? whoBar(store.partner.display_name ?? "Your partner", theirWho, pgoal, "var(--you)") : null),
      h("small.muted", `${Math.round(myWho.moderate)} moderate + ${Math.round(myWho.vigorous)} vigorous min (vigorous counts double). WHO: 150–300 moderate or 75–150 vigorous minutes a week, plus strength on 2+ days.`)),
    today && today.kind !== "rest" ? card({ title: `Today's plan: ${today.title}`, icon: "bulb", action: { label: "Plan", icon: "target", onclick: () => { navigate("#/life/exercise/plan"); } } },
      planDayBody(today, redraw)) : null,
    disclosure("Ideas: burn about 300 kcal today", { icon: "bulb" },
      list(burnIdeas(bodyKg(), 300).map((x) => row({ emoji: x.icon, title: x.name, value: `${x.minutes} min` }))),
      h("small.muted", `Worked out for ${bodyKg()} kg${prof().weight ? "" : " (add your weight in your profile)"}.`)),
  ];

  const planPage = () => [
    card({ title: `Your week: ${X.GOALS.find((g) => g[0] === plan.goal)?.[1]}`, icon: "target", action: { label: prefs.set ? "Change" : "Set up", icon: "edit", onclick: () => prefsSheet(prefs, redraw) } },
      h("p", `${prefs.days} sessions a week, ${X.LEVELS.find((l) => l[0] === prefs.level)?.[1].toLowerCase()}, ${prefs.equipment === "none" ? "at home without gear" : "gym or outdoors"}, ${prefs.kg} kg${prefs.age ? `, ${prefs.age}` : ""}.`),
      !prefs.set ? h("p.muted", "Based on your Body plan (or defaults). Tap Set up to tell me your goal and experience.") : null,
      h("small.muted", `${plan.targets.who} This plan: ~${plan.targets.planned} cardio min (vigorous ×2) + ${plan.targets.strengthDays} strength days.`)),
    ...plan.days.map((d) => card({ title: `${d.label} · ${d.kind === "rest" ? "Rest" : d.title}`, icon: d.kind === "rest" ? "sleep" : d.kind === "strength" ? "exercise" : "heart" },
      d.kind === "rest" ? h("small.muted", d.tip) : planDayBody(d, redraw))),
    card({ title: "Build up over the weeks", icon: "report" }, h("ul", plan.progression.map((t) => h("li", t)))),
    card({ title: "Stay safe", icon: "heart" }, h("ul", plan.notes.map((t) => h("li", t))), h("small.muted", "General fitness guidance, not medical advice.")),
  ];

  // ── progress ──
  const weeks = Array.from({ length: 10 }, (_, i) => addDays(ws, -7 * (9 - i)));
  const weekSeries = weeks.map((w) => { const days = daysBack(7, addDays(w, 6)); return [w, round(X.whoWeek(my.filter((x) => days.includes(x.day))).equivalent, 0)]; });
  const strengthDaysSeries = weeks.map((w) => { const days = daysBack(7, addDays(w, 6)); return X.whoWeek(my.filter((x) => days.includes(x.day))).strengthDays; });
  const lifts = [...new Set(my.flatMap((x) => (x.sets || []).map((s) => s.ex)))];
  const lift = lifts.includes(state.exLift) ? state.exLift : lifts[0];
  const liftHist = lift ? X.exerciseHistory(my, lift) : [];
  const recs = X.records(my);
  const cardioTypes = [...new Set(my.filter((x) => X.catOf(x) === "cardio" && x.distance > 0).map((x) => x.type))];
  const ctype = cardioTypes.includes(state.exCardio) ? state.exCardio : cardioTypes[0];
  const cHist = my.filter((x) => x.type === ctype && x.distance > 0).sort((a, b) => a.day.localeCompare(b.day));
  const swim = X.activityOf(ctype)?.swim, bike = ctype === "Cycling";
  const muscles = (days) => X.muscleLoad(my.filter((x) => x.day >= addDays(dayKey(), -(days - 1))));
  const m7 = muscles(7), m28 = muscles(28);
  const mtop = Math.max(10, ...X.MUSCLES.map((m) => m7[m].sets));
  const mix = {};
  for (const x of last30) mix[x.type] = (mix[x.type] || 0) + (Number(x.minutes) || 0);
  const mixList = Object.entries(mix).sort((a, b) => b[1] - a[1]);

  const progressPage = () => [
    stats([
      stat("Streak", `${streak((k) => myDays.has(k))} days`, { icon: "habits", sub: `best ${bestStreak([...myDays])} days` }),
      stat("Last 30 days", `${Math.round(last30.reduce((t, x) => t + (Number(x.minutes) || 0), 0))} min`, { sub: `${daysBack(30).filter((k) => myDays.has(k)).length} active days` }),
      ...(store.partner ? [stat("Together", `${all.filter((x) => x.together && x.day >= addDays(dayKey(), -29)).length}`, { icon: "heart", sub: "workouts in 30 days" })] : []),
      stat("Burned (30 days)", `${Math.round(last30.reduce((t, x) => t + (x.kcal || 0), 0)).toLocaleString()} kcal`, { sub: "estimate" })]),
    card({ title: "Weekly minutes vs WHO", icon: "target" }, lineChart([weekSeries], { goal: 150, min: 0, fmt: (v) => Math.round(v) }),
      h("small.muted", `Moderate-equivalent minutes per week (vigorous ×2). Strength days, oldest → newest: ${strengthDaysSeries.join(" · ")}`)),
    lifts.length ? card({ title: "Strength progress", icon: "exercise" },
      h("div.chips", { style: { flexWrap: "wrap", marginBottom: "8px" } }, lifts.map((id) => h("button.chip" + (id === lift ? ".on" : ""), { onclick: () => { state.exLift = id; redraw(); } }, exName(id)))),
      liftHist.some((p) => p.e1rm > 0)
        ? lineChart([liftHist.map((p) => [p.day, round(X.fromKg(p.e1rm, unitOf()), 1)]), liftHist.map((p) => [p.day, round(X.fromKg(p.best?.kg || 0, unitOf()), 1)])], { labels: ["Est. 1RM", "Best set weight"], min: 0 })
        : lineChart([liftHist.map((p) => [p.day, p.secs || p.reps])], { labels: [X.exById(lift)?.hold ? "Longest hold (s)" : "Total reps"], min: 0 }),
      recs[lift] ? h("small.muted", [recs[lift].kg ? `Heaviest ${wText(recs[lift].kg)}` : null, recs[lift].e1rm ? `est. 1RM ${wText(recs[lift].e1rm)}` : null,
        recs[lift].reps ? `most reps ${recs[lift].reps}` : null, recs[lift].secs ? `longest hold ${recs[lift].secs} s` : null, `${liftHist.length} sessions`].filter(Boolean).join(" · ")) : null) : null,
    lifts.length ? card({ title: "Muscle balance", icon: "report" },
      h("div.stack", X.MUSCLES.map((m) => h("div", h("div.row.between", h("b", X.MUSCLE_LABEL[m]), h("small.muted", `${round(m7[m].sets, 1)} sets this week · ${round(m28[m].sets / 4, 1)}/wk avg`)),
        h("div.progress", h("i", { style: { width: `${Math.min(100, (100 * m7[m].sets) / mtop)}%`, background: m7[m].sets >= 10 ? "var(--good, #22c55e)" : m7[m].sets ? "var(--me)" : "transparent" } }))))),
      h("small.muted", "Last 7 days; helper muscles count half a set. About 10–20 sets per muscle a week builds muscle; keep front and back (chest/back, quads/hamstrings) roughly even.")) : null,
    cardioTypes.length ? card({ title: "Cardio trends", icon: "heart" },
      h("div.chips", { style: { flexWrap: "wrap", marginBottom: "8px" } }, cardioTypes.map((t) => h("button.chip" + (t === ctype ? ".on" : ""), { onclick: () => { state.exCardio = t; redraw(); } }, `${X.activityOf(t)?.emoji || ""} ${t}`))),
      lineChart([cHist.map((x) => [x.day, round(x.distance, 2)])], { labels: ["Distance (km)"], min: 0 }),
      lineChart([cHist.map((x) => [x.day, round(bike ? X.speedKmh(x.minutes, x.distance) : swim ? X.pacePer100m(x.minutes, x.distance) : X.paceMinKm(x.minutes, x.distance), 2)])],
        { labels: [bike ? "Speed (km/h)" : swim ? "Pace (min/100 m, lower is faster)" : "Pace (min/km, lower is faster)"], colors: ["var(--you)"], fmt: (v) => (bike ? round(v, 1) : X.fmtPace(v)) }),
      cHist.length ? h("small.muted", `Farthest ${Math.max(...cHist.map((x) => x.distance))} km · next week try up to ${X.nextDistance(cHist[cHist.length - 1].distance)} km (≤ +10%).`) : null) : null,
    mixList.length ? card({ title: "Your mix (30 days)", icon: "report" },
      h("div.cat-chart", donut(mixList.map(([, v], i) => ({ value: v, color: PALETTE[i % PALETTE.length] })), `${mixList.length}`),
        h("ul.legend-list", mixList.slice(0, 8).map(([t, v], i) => h("li", h("i", { style: { background: PALETTE[i % PALETTE.length] } }), h("span.lg-name", `${X.activityOf(t)?.emoji || ""} ${t}`.trim()), h("b", `${Math.round(v)} min`)))))) : null,
    card({ title: "Month", icon: "calendar" }, monthSwitch(state.exMonth, (k) => { state.exMonth = k; redraw(); }),
      heatmap(state.exMonth, (k) => { const v = minsOn(k); return v ? Math.min(4, Math.floor(v / 15)) : null; }, { title: (k) => { const v = minsOn(k); return v ? `${Math.round(v)} min` : ""; } })),
  ];

  const historyPage = () => [
    store.partner ? segmented([["me", "You"], ["partner", store.partner.display_name], ["both", "Both"]], state.person, (v) => { state.person = v; redraw(); }, { label: "Whose workouts" }) : null,
    shown.length ? card({ title: "Workouts", icon: "exercise" }, list(shown.map((x) => row({ emoji: emojiOf(x), title: `${x.type} · ${Math.round(x.minutes)} min`, badge: x.together ? glyph("heart") : null,
      onclick: mine(x) ? () => logSheet(x, redraw) : null,
      sub: [who(x), dateLabel(x.day), ...summary(x), x.kcal ? `${x.kcal} kcal` : null, x.note].filter(Boolean).join(" · ") }))))
      : empty({ icon: "exercise", title: "No workouts yet", text: "Start a timer or log one you did.", action: { label: "Log a workout", onclick: () => logSheet({}, redraw) } }),
  ];
  const action = key === "workout" && wo ? fab({ label: "Finish & save", icon: "check", onclick: () => finish(wo, redraw) }) : fab({ label: "Log a workout", onclick: () => logSheet({}, redraw) });
  return toolPage({ tool: "exercise", sections: SECTIONS, current: key, cls: "life-tool exercise", action }, { workout: workoutPage, plan: planPage, progress: progressPage, history: historyPage }[key]());
}

// The type-specific bits of a history line. Old entries only have minutes (and maybe distance/effort).
function summary(x) {
  const c = X.catOf(x);
  if (c === "strength" && x.sets?.length) {
    const g = X.groupSets(x.sets), vol = X.volume(x.sets);
    return [g.slice(0, 3).map((e) => { const b = X.bestSet(e.sets); return `${exName(e.ex)} ${e.sets.length}×${b?.secs ? `${b.secs}s` : b?.reps}${b?.kg ? ` @ ${wText(b.kg)}` : ""}`; }).join(", ") + (g.length > 3 ? ` +${g.length - 3}` : ""),
      vol ? `${Math.round(X.fromKg(vol, unitOf())).toLocaleString()} ${unitOf()} volume` : null];
  }
  const swim = X.activityOf(x.type)?.swim;
  return [
    x.distance ? `${round(x.distance, 2)} km` : null,
    x.distance && x.minutes ? (x.type === "Cycling" ? `${round(X.speedKmh(x.minutes, x.distance), 1)} km/h` : swim ? `${X.fmtPace(X.pacePer100m(x.minutes, x.distance))} /100 m` : `${X.fmtPace(X.paceMinKm(x.minutes, x.distance))} /km`) : null,
    x.laps ? `${x.laps} laps` : null, x.climb ? `↑${x.climb} m` : null,
    x.intensity && !x.distance ? x.intensity : null, x.holds ? `${x.holds} holds` : null,
    x.hr ? `♥ ${x.hr}${x.hr_max ? `/${x.hr_max}` : ""} bpm` : null, x.effort ? `effort ${x.effort}/10` : null,
  ];
}

// A plan day: what to do, with a button to log it.
function planDayBody(d, redraw) {
  if (d.kind === "strength") {
    const unit = unitOf();
    return h("div", list(d.strength.map((it) => {
      const last = X.exerciseHistory(MINE, it.ex).pop();
      const next = last ? X.nextTarget(MINE.find((x) => x.day === last.day && x.sets?.some((s) => s.ex === it.ex))?.sets.filter((s) => s.ex === it.ex) || [], { lo: it.lo, hi: it.hi, lower: X.exById(it.ex)?.lower, unit }) : null;
      return row({ title: it.name, value: it.secs ? `${it.sets} × ${it.secs} s` : `${it.sets} × ${it.reps}`,
        sub: [next ? `Next: ${next.kg ? `${wText(next.kg, unit)} × ${next.reps}` : `${next.text}`} (${next.kg ? next.text : "bodyweight"})` : it.guide, `rest ${it.rest} s`, X.exById(it.ex)?.m.slice(0, 2).map((m) => X.MUSCLE_LABEL[m]).join(", ")].filter(Boolean).join(" · ") });
    })), button("Log this workout", () => strengthSheet({ type: "Weights", sets: d.strength.flatMap((it) => {
      const last = X.exerciseHistory(MINE, it.ex).pop();
      return Array.from({ length: it.sets }, () => ({ ex: it.ex, reps: it.secs ? null : it.lo, secs: it.secs, kg: last?.best?.kg || it.kg || null, rest: it.rest }));
    }) }, redraw), { icon: "add", kind: "", block: true }));
  }
  if (d.kind === "cardio") return h("div", h("p", d.cardio.tip), button("Log this", () => logSheet({ type: d.cardio.type, minutes: d.cardio.minutes, distance: d.cardio.km, intensity: d.cardio.intensity }, redraw), { icon: "add", kind: "", block: true }));
  if (d.kind === "sport") return h("div", h("p", d.sport.tip), button("Log this", () => logSheet({ type: d.sport.type, minutes: d.sport.minutes, intensity: "moderate" }, redraw), { icon: "add", kind: "", block: true }));
  return null;
}

async function finish(wo, redraw) {
  const minutes = Math.max(1, Math.round((Date.now() / 1000 - wo.start) / 60));
  devicePrefs.removeItem("meowfee.workout"); setAutoActivity(null);
  logSheet({ type: wo.type, emoji: wo.emoji, minutes, day: dayKey() }, redraw);
}

// Log or edit: pick the activity, then the form that fits it.
function logSheet(x = {}, redraw = null) {
  if (!x.type) {
    sheet("Log a workout", (close) => h("div.stack", Object.entries(X.CATS).filter(([c]) => c !== "other").map(([c, label]) => h("div", h("h3", label),
      h("div.chips", { style: { flexWrap: "wrap" } }, X.ACTIVITIES.filter((a) => a.cat === c).map((a) => h("button.chip", { type: "button", onclick: () => { close(); logSheet({ ...x, type: a.type }, redraw); } }, `${a.emoji} ${a.type}`)))))));
    return;
  }
  if (X.catOf(x) === "strength") return strengthSheet(x, redraw);
  const a = X.activityOf(x.type), cat = X.catOf(x);
  const fields = [{ name: "minutes", label: "Minutes", type: "number", required: true, value: x.minutes ?? "" }];
  if (cat === "cardio") {
    if (a?.swim) fields.push({ name: "laps", label: "Lengths (laps)", type: "number", value: x.laps ?? "" }, { name: "pool", label: "Pool length (m)", type: "number", value: x.pool ?? 25 });
    else fields.push({ name: "distance", label: "Distance (km)", type: "number", step: "0.01", value: x.distance ?? "" });
    if (x.type !== "Rowing") fields.push({ name: "climb", label: "Elevation gain (m, optional)", type: "number", value: x.climb ?? "" });
  }
  fields.push({ name: "intensity", label: cat === "cardio" ? "How hard (used when there's no distance)" : "Intensity", type: "chips", value: x.intensity || (x.effort ? (x.effort >= 7 ? "vigorous" : x.effort <= 3 ? "light" : "moderate") : "moderate"), options: X.INTENSITY });
  if (cat === "flex") fields.push({ name: "holds", label: "Poses / holds (optional)", type: "number", value: x.holds ?? "" }, { name: "hold_secs", label: "Longest hold (s, optional)", type: "number", value: x.hold_secs ?? "" });
  fields.push({ name: "hr", label: "Average heart rate (bpm, optional)", type: "number", value: x.hr ?? "" },
    { name: "together", label: `Together with ${store.partner?.display_name || "your partner"}`, type: "checkbox", value: !!x.together },
    { name: "day", label: "Date", type: "date", value: x.day || dayKey() },
    { name: "note", label: "Note", value: x.note || "" });
  formSheet(x.id ? `Edit ${x.type}` : `${a?.emoji || ""} ${x.type}`.trim(), fields, async (d) => {
    if (!(d.minutes > 0)) { toast("Enter the minutes"); return false; }
    const km = a?.swim ? (d.laps > 0 ? (d.laps * (d.pool || 25)) / 1000 : null) : d.distance > 0 ? d.distance : null;
    const met = X.metFor(x.type, { intensity: d.intensity || "moderate", km, minutes: d.minutes, climb: d.climb });
    const out = { ...strip(x), type: x.type, cat: a ? cat : "other", emoji: a?.emoji || x.emoji, minutes: d.minutes, distance: km ? round(km, 3) : null, intensity: d.intensity || "moderate", met,
      kcal: X.kcalFor(met, d.minutes, prof().weight), hr: d.hr >= 20 ? Math.round(d.hr) : null, together: !!d.together, day: d.day || dayKey(), note: d.note || "" };
    if (a?.swim) Object.assign(out, { laps: d.laps ? Math.round(d.laps) : null, pool: d.pool || 25 });
    if ("climb" in d) out.climb = d.climb || null;
    if (cat === "flex") Object.assign(out, { holds: d.holds ? Math.round(d.holds) : null, hold_secs: d.hold_secs || null });
    await save(x, out, redraw);
  }, { submit: x.id ? "Save" : "Save workout", extra: delButton(x) });
}

// Keep fields a form doesn't show (heart-rate max from a device, etc.); drop UI-only ones.
const strip = (x) => (x.hr_max ? { hr_max: x.hr_max } : {});
const delButton = (x) => (x.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { if (await confirmBox("Delete this workout?", { danger: true, ok: "Delete" })) { await removeItem("exercise", x.id).catch(fail); close(); } } }, "Delete") : null);

async function save(x, out, redraw) {
  for (const k of Object.keys(out)) if (out[k] == null) delete out[k];
  x.id ? await saveItem("exercise", x.id, out) : await addItem("exercise", out);
  if (!x.id) {
    const prs = out.sets ? X.newRecords(out, MINE) : [];
    if (prs.length) { burst("🏆", 12); toast(`New record: ${prs.map((p) => `${exName(p.ex)} (${p.what})`).join(", ")}`); }
    else { burst("💪", 8); toast(`Logged ${Math.round(out.minutes)} min ${out.type}`); }
  }
  redraw?.();
}

// ── strength: exercises from the library, sets × reps × weight ──
function strengthSheet(x = {}, redraw = null) {
  let unit = unitOf();
  const blocks = X.groupSets(x.sets || []).map((b) => ({ ex: b.ex, rest: b.sets[0]?.rest ?? 90, sets: b.sets.map((s) => ({ reps: s.reps ?? null, w: s.kg != null ? round(X.fromKg(s.kg, unit), 1) : null, secs: s.secs ?? null, rpe: s.rpe ?? null })) }));
  let type = X.activityOf(x.type)?.cat === "strength" ? x.type : "Weights";
  let intensity = x.intensity || "moderate";
  const num = (v) => (v === "" || v == null ? null : Number(v));
  const lastSets = (ex) => { const l = X.exerciseHistory(MINE, ex).pop(); return l ? MINE.find((e) => e.day === l.day && e.sets?.some((s) => s.ex === ex)).sets.filter((s) => s.ex === ex) : null; };
  sheet(x.id ? "Edit strength workout" : `${X.activityOf(type)?.emoji} Strength workout`, (close) => {
    const body = h("div.stack");
    const sum = h("small.muted");
    const minutes = h("input", { type: "number", step: "any", inputmode: "numeric", value: x.minutes ? String(x.minutes) : "" });
    const together = h("input", { type: "checkbox", checked: !!x.together });
    const day = h("input", { type: "date", value: x.day || dayKey() });
    const note = h("input", { type: "text", value: x.note || "" });
    const chipRow = (opts, cur, pick) => { const box = h("div.chips", { style: { flexWrap: "wrap" } }); const draw = (v) => { box.replaceChildren(...opts.map(([k, l]) => h("button.chip" + (k === v ? ".on" : ""), { type: "button", onclick: () => { pick(k); draw(k); } }, l))); }; draw(cur); return box; };
    const flat = () => blocks.flatMap((b) => b.sets.filter((s) => s.reps > 0 || s.secs > 0).map((s) => ({ ex: b.ex, reps: s.reps ? Math.round(s.reps) : null, kg: s.w > 0 ? round(X.toKg(s.w, unit), 2) : null, secs: s.secs || null, rpe: s.rpe >= 1 && s.rpe <= 10 ? s.rpe : null, rest: b.rest })));
    const update = () => {
      const s = flat(), vol = X.volume(s), rest = blocks.length ? blocks.reduce((t, b) => t + (b.rest || 0), 0) / blocks.length : 90;
      minutes.placeholder = `about ${X.strengthMinutes(s, rest)}`;
      const ms = new Set(s.flatMap((z) => X.exById(z.ex)?.m.slice(0, 1) || []));
      sum.textContent = `${s.length} sets · ${Math.round(X.fromKg(vol, unit)).toLocaleString()} ${unit} volume${ms.size ? ` · ${[...ms].map((m) => X.MUSCLE_LABEL[m]).join(", ")}` : ""}`;
    };
    const inp = (v, ph, set, w = "4.2em") => h("input", { type: "number", step: "any", inputmode: "decimal", placeholder: ph, value: v == null ? "" : String(v), style: { width: w }, oninput: (e) => { set(num(e.target.value)); update(); } });
    const render = () => {
      body.replaceChildren(...blocks.map((b, bi) => {
        const e = X.exById(b.ex), hold = e?.hold, bw = e?.bw;
        const last = lastSets(b.ex), best = X.records(MINE)[b.ex];
        return h("div.card", { style: { padding: "10px" } },
          h("div.row.between", h("select", { onchange: (ev) => { b.ex = ev.target.value; const l = lastSets(b.ex); if (l && !b.sets.some((s) => s.reps || s.secs)) b.sets = l.map((s) => ({ reps: s.reps, w: s.kg ? round(X.fromKg(s.kg, unit), 1) : null, secs: s.secs })); render(); } },
            X.LIBRARY.map((o) => h("option", { value: o.id, selected: o.id === b.ex }, o.name))),
          h("button.btn.ghost", { type: "button", "aria-label": "Remove exercise", onclick: () => { blocks.splice(bi, 1); render(); } }, "✕")),
          h("small.muted", [e?.m.map((m) => X.MUSCLE_LABEL[m]).join(" · "), last ? `last: ${last.map((s) => (s.secs ? `${s.secs}s` : `${s.reps}${s.kg ? `×${round(X.fromKg(s.kg, unit), 1)}` : ""}`)).join(", ")}` : null, best?.e1rm ? `est. 1RM ${wText(best.e1rm, unit)}` : null].filter(Boolean).join(" · ")),
          h("div.stack", { style: { gap: "4px", marginTop: "6px" } }, b.sets.map((s, si) => h("div.row", { style: { gap: "6px", alignItems: "center" } },
            h("small", { style: { width: "2.4em" } }, `Set ${si + 1}`),
            hold ? inp(s.secs, "sec", (v) => { s.secs = v; }) : inp(s.reps, "reps", (v) => { s.reps = v; }),
            hold && !bw ? null : h("span.muted", hold ? "" : "×"),
            hold ? null : inp(s.w, bw ? `+${unit}` : unit, (v) => { s.w = v; }, "4.8em"),
            inp(s.rpe, "RPE", (v) => { s.rpe = v; }, "3.6em"),
            h("button.btn.ghost", { type: "button", "aria-label": "Remove set", onclick: () => { b.sets.splice(si, 1); render(); } }, "−")))),
          h("div.row.between", { style: { marginTop: "6px" } },
            button("Add set", () => { const l = b.sets[b.sets.length - 1]; b.sets.push(l ? { ...l, rpe: null } : { reps: null, w: null }); render(); }, { icon: "add" }),
            h("label.row", { style: { gap: "4px" } }, h("small.muted", "Rest"), inp(b.rest, "s", (v) => { b.rest = v || 0; }, "3.6em"), h("small.muted", "s"))));
      }));
      update();
    };
    const addEx = h("select", { onchange: (ev) => { const id = ev.target.value; if (!id) return; const l = lastSets(id); blocks.push({ ex: id, rest: 90, sets: l ? l.map((s) => ({ reps: s.reps, w: s.kg ? round(X.fromKg(s.kg, unit), 1) : null, secs: s.secs })) : [{}, {}, {}].map(() => ({ reps: null, w: null })) }); ev.target.value = ""; render(); } },
      h("option", { value: "" }, "+ Add an exercise"),
      ...X.MUSCLES.filter((m) => X.LIBRARY.some((e) => e.m[0] === m)).map((m) => h("optgroup", { label: X.MUSCLE_LABEL[m] }, X.LIBRARY.filter((e) => e.m[0] === m).map((e) => h("option", { value: e.id }, e.name)))));
    render();
    const submit = h("button.btn.block", { type: "button", onclick: async () => {
      const sets = flat();
      const mins = num(minutes.value) || X.strengthMinutes(sets, blocks.length ? blocks.reduce((t, b) => t + (b.rest || 0), 0) / blocks.length : 90);
      if (!sets.length && !num(minutes.value)) { toast("Add an exercise with reps, or the minutes"); return; }
      const met = X.metFor(type, { intensity });
      const out = { ...strip(x), type, cat: "strength", emoji: X.activityOf(type)?.emoji, minutes: mins, sets, volume: Math.round(X.volume(sets)), unit, intensity, met,
        kcal: X.kcalFor(met, mins, prof().weight), together: together.checked, day: day.value || dayKey(), note: note.value.trim() };
      submit.disabled = true;
      try { await save(x, out, redraw); close(); } catch (e) { fail(e); } finally { submit.disabled = false; }
    } }, x.id ? "Save" : "Save workout");
    const del = delButton(x);
    return h("div.stack",
      chipRow(X.ACTIVITIES.filter((a) => a.cat === "strength").map((a) => [a.type, `${a.emoji} ${a.type}`]), type, (v) => { type = v; }),
      h("div.row.between", sum, chipRow([["kg", "kg"], ["lb", "lb"]], unit, (v) => {
        if (v === unit) return;
        for (const b of blocks) for (const s of b.sets) if (s.w != null) s.w = round(X.fromKg(X.toKg(s.w, unit), v), 1);
        unit = v; patch("/api/me", { profile: { ex_unit: v } }).then((r) => { store.me = r.user || store.me; }).catch(() => {}); render();
      })),
      body, addEx,
      h("small.muted", "Pick a weight you can lift for the target reps with 2–3 reps left (RPE 7–8). RPE is optional: 10 = nothing left."),
      h("div.field", h("span", "Intensity"), chipRow(X.INTENSITY, intensity, (v) => { intensity = v; })),
      h("label.field", h("span", "Minutes (blank = estimate from sets and rest)"), minutes),
      h("label.row", { style: { margin: "6px 0" } }, together, h("span", `Together with ${store.partner?.display_name || "your partner"}`)),
      h("label.field", h("span", "Date"), day), h("label.field", h("span", "Note"), note),
      del ? del(null, close) : null, submit);
  });
}

function prefsSheet(p, redraw) {
  const pr = prof();
  formSheet("Your training", [
    { name: "goal", label: "Goal", type: "chips", value: p.goal, options: X.GOALS },
    { name: "level", label: "Experience", type: "chips", value: p.level, options: X.LEVELS },
    { name: "days", label: "Days a week you can train (2–6)", type: "number", value: p.days },
    { name: "equipment", label: "Where", type: "chips", value: p.equipment, options: [["gym", "Gym or weights"], ["none", "At home, no gear"]] },
    ...(!pr.weight ? [{ name: "weight", label: "Weight (kg)", type: "number", step: "0.1", value: "" }] : []),
    ...(!pr.height ? [{ name: "height", label: "Height (cm)", type: "number", value: "" }] : []),
    ...(!pr.age && !pr.birthday ? [{ name: "age", label: "Age (optional)", type: "number", value: "" }] : []),
    ...(!pr.sex ? [{ name: "sex", label: "Body (optional, for starting weights)", type: "chips", value: "", options: [["", "Skip"], ["f", "Female"], ["m", "Male"]] }] : []),
  ], async (d) => {
    const profile = { ex_fit_goal: d.goal || "healthy", ex_level: d.level || "beginner", ex_days: Math.max(2, Math.min(6, Number(d.days) || 3)), ex_equip: d.equipment || "gym" };
    for (const k of ["weight", "height", "age"]) if (d[k] > 0) profile[k] = d[k];
    if (d.sex) profile.sex = d.sex;
    const r = await patch("/api/me", { profile }); store.me = r.user || store.me; toast("Plan updated"); redraw();
  }, { submit: "Build my week" });
}

function goalSheet(goal) {
  formSheet("Weekly activity goal", [{ name: "g", label: "Active minutes a week", type: "number", value: goal, hint: "WHO: at least 150 moderate or 75 vigorous minutes (vigorous counts double)." }], async (d) => {
    const v = Math.max(10, Math.min(2000, Number(d.g) || 150));
    const r = await patch("/api/me", { profile: { ex_goal: v } }); store.me = r.user || store.me; toast("Goal saved");
  });
}
