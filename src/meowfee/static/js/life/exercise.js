// life/exercise — workouts: start a timer or log one, with how hard it felt,
// distance (and pace for runs, walks and rides) and whether you did it
// together. A weekly goal (WHO: 150 active minutes), both of your weeks,
// streaks, personal records, your mix of activities and a month heatmap.
import { h, store, toast, fail, formSheet, loadItems, addItem, saveItem, removeItem, dayKey, dateLabel, burst, pad, confirmBox, donut, PALETTE, patch } from "../core.js";
import { EXERCISES } from "../data.js";
import { setAutoActivity } from "../app.js";
import { forPerson, itemDay, mine, who } from "./common.js";
import { daysBack, streak, bestStreak, heatmap, round, addDays, monthOf } from "./kit.js";
import { toolPage, sectionKey, keep, card, list, row, stats, stat, empty, fab, segmented, monthSwitch, disclosure, button, glyph } from "../ui/kit.js";

// Workout (start or log, this week) · Progress (streak, mix, records, month) · History. See ui/kit.js.
const SECTIONS = [
  { key: "workout", label: "Workout", icon: "exercise", cat: "body" },
  { key: "progress", label: "Progress", icon: "report", cat: "body" },
  { key: "history", label: "History", icon: "calendar", cat: "body" },
];
import { burnIdeas, WEEKLY_ACTIVE_MIN } from "./suggest.js";

// Net of resting: the day's calorie goal already includes what you burn sitting still, so only the extra counts.
export const kcalFor = (met, minutes, kg) => Math.round((Math.max(met - 1, 0) * 3.5 * (kg || 65) * minutes) / 200);
export function workoutState() { try { return JSON.parse(localStorage.getItem("meowfee.workout") || "null"); } catch { return null; } }
const PACED = new Set(["Walking", "Running", "Cycling", "Hiking", "Swimming"]);
const paceOf = (x) => (x.distance > 0 && PACED.has(x.type) ? x.minutes / x.distance : null); // min per km
const paceText = (p) => (p ? `${Math.floor(p)}:${pad(Math.round((p % 1) * 60))} /km` : "");
// Monday of this week.
const weekStart = (k = dayKey()) => { const d = new Date(k); const off = (d.getDay() + 6) % 7; return addDays(k, -off); };

export async function exercise(params, state, draw) {
  keep("exercise", state, ["exMonth", "person"]);
  state.exMonth ||= monthOf();
  const all = (await loadItems("exercise")).map((x) => ({ ...x, day: itemDay(x) }));
  const wo = workoutState();
  const goal = Number(store.me.profile?.ex_goal || 150), pgoal = Number(store.partner?.profile?.ex_goal || 150);
  const ws = weekStart(), weekDays = daysBack(7, addDays(ws, 6)).filter((k) => k <= dayKey());
  const minsIn = (pred, days) => all.filter((x) => pred(x) && days.includes(x.day)).reduce((t, x) => t + (x.minutes || 0), 0);
  const myWeek = minsIn(mine, weekDays), theirWeek = minsIn((x) => !mine(x), weekDays);
  const myDays = new Set(all.filter(mine).map((x) => x.day));
  const together = all.filter((x) => x.together && x.day >= addDays(dayKey(), -29));
  // Personal records per activity.
  const records = [];
  for (const [e, t] of EXERCISES) {
    const xs = all.filter((x) => mine(x) && x.type === t);
    if (!xs.length) continue;
    const longest = xs.reduce((a, b) => (b.minutes > a.minutes ? b : a));
    const far = xs.filter((x) => x.distance).reduce((a, b) => (!a || b.distance > a.distance ? b : a), null);
    const fast = xs.filter(paceOf).reduce((a, b) => (!a || paceOf(b) < paceOf(a) ? b : a), null);
    records.push({ e, t, n: xs.length, longest, far, fast });
  }
  // Mix over 30 days.
  const mix = {};
  for (const x of all.filter((x) => mine(x) && x.day >= addDays(dayKey(), -29))) mix[x.type] = (mix[x.type] || 0) + x.minutes;
  const mixList = Object.entries(mix).sort((a, b) => b[1] - a[1]);
  const timer = h("div.ex-timer");
  if (wo) {
    const tick = () => { const s = Math.floor(Date.now() / 1000 - wo.start); timer.textContent = `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
    tick(); const iv = setInterval(tick, 1000); state.cleanup = () => clearInterval(iv);
  }
  state.person ||= "both";
  const shown = all.filter(forPerson(state)).sort((a, b) => b.day.localeCompare(a.day) || (b.created_at || 0) - (a.created_at || 0)).slice(0, 40);

  const kg = Number(store.me.profile?.weight) || 65;
  const key = sectionKey(params, SECTIONS);
  const workoutPage = () => [
    wo ? card({ cls: "center", title: `${wo.type} in progress`, emoji: wo.emoji }, timer,
      h("button.btn.line.block", { onclick: () => { localStorage.removeItem("meowfee.workout"); setAutoActivity(null); draw(); } }, "Cancel"))
      : card({ title: "Start a workout", icon: "exercise" }, h("small.muted", `${store.partner?.display_name || "Your partner"} sees you're working out (if you share activity).`),
        h("div.chips", { style: { flexWrap: "wrap", marginTop: "8px" } }, EXERCISES.map(([e, t]) => h("button.chip", { onclick: () => {
          try { localStorage.setItem("meowfee.workout", JSON.stringify({ type: t, emoji: e, start: Date.now() / 1000 })); } catch {}
          setAutoActivity({ emoji: e, text: t }); draw();
        } }, `${e} ${t}`)))),
    card({ title: "This week", icon: "target", action: { label: `Goal ${goal} min`, icon: "edit", onclick: () => goalSheet(goal) } },
      h("div.ex-week", [["You", myWeek, goal, "var(--me)"], ...(store.partner ? [[(store.partner?.display_name ?? "your partner"), theirWeek, pgoal, "var(--you)"]] : [])].map(([n, v, g, c]) =>
        h("div", h("div.row.between", h("b", n), h("small.muted", `${Math.round(v)} / ${g} min${v >= g ? " · goal reached" : ""}`)), h("div.progress", h("i", { style: { width: `${Math.min(100, (100 * v) / g)}%`, background: c } }))))),
      h("small.muted", "WHO recommends at least 150 minutes of moderate activity a week (or 75 vigorous), plus strength work twice a week.")),
    disclosure("Ideas: burn about 300 kcal today", { icon: "bulb" },
      list(burnIdeas(kg, 300).map((x) => row({ emoji: x.icon, title: x.name, value: `${x.minutes} min` }))),
      h("small.muted", `Worked out for ${kg} kg${store.me.profile?.weight ? "" : " (add your weight in your profile)"}. WHO suggests ${WEEKLY_ACTIVE_MIN}+ minutes of moderate activity a week, plus strength training twice.`)),
  ];
  const progressPage = () => [
    stats([
      stat("Streak", `${streak((k) => myDays.has(k))} days`, { icon: "habits", sub: `best ${bestStreak([...myDays])} days` }),
      stat("Last 30 days", `${Math.round(all.filter((x) => mine(x) && x.day >= addDays(dayKey(), -29)).reduce((t, x) => t + x.minutes, 0))} min`, { sub: `${daysBack(30).filter((k) => myDays.has(k)).length} active days` }),
      ...(store.partner ? [stat("Together", `${together.length}`, { icon: "heart", sub: "workouts in 30 days" })] : []),
      stat("Burned (30 days)", `${Math.round(all.filter((x) => mine(x) && x.day >= addDays(dayKey(), -29)).reduce((t, x) => t + (x.kcal || 0), 0)).toLocaleString()} kcal`, { sub: "estimate" })]),
    mixList.length ? card({ title: "Your mix (30 days)", icon: "report" },
      h("div.cat-chart", donut(mixList.map(([, v], i) => ({ value: v, color: PALETTE[i % PALETTE.length] })), `${mixList.length}`),
        h("ul.legend-list", mixList.slice(0, 8).map(([t, v], i) => h("li", h("i", { style: { background: PALETTE[i % PALETTE.length] } }), h("span.lg-name", `${EXERCISES.find((e) => e[1] === t)?.[0] || ""} ${t}`.trim()), h("b", `${Math.round(v)} min`)))))) : null,
    records.length ? card({ title: "Personal records", icon: "star" },
      list(records.map((r) => row({ emoji: r.e, title: r.t, sub: [`${r.n} workouts`, `longest ${Math.round(r.longest.minutes)} min`, r.far ? `farthest ${r.far.distance} km` : null, r.fast ? `fastest ${paceText(paceOf(r.fast))}` : null].filter(Boolean).join(" · ") })))) : null,
    card({ title: "Month", icon: "calendar" }, monthSwitch(state.exMonth, (k) => { state.exMonth = k; draw(); }),
      heatmap(state.exMonth, (k) => { const v = minsIn(mine, [k]); return v ? Math.min(4, Math.floor(v / 15)) : null; }, { title: (k) => { const v = minsIn(mine, [k]); return v ? `${Math.round(v)} min` : ""; } })),
  ];
  const historyPage = () => [
    store.partner ? segmented([["me", "You"], ["partner", store.partner.display_name], ["both", "Both"]], state.person, (v) => { state.person = v; draw(); }, { label: "Whose workouts" }) : null,
    shown.length ? card({ title: "Workouts", icon: "exercise" }, list(shown.map((x) => row({ emoji: x.emoji || "🏃", title: `${x.type} · ${Math.round(x.minutes)} min`, badge: x.together ? glyph("heart") : null,
      onclick: mine(x) ? () => logSheet(x) : null,
      sub: [who(x), dateLabel(x.day), x.distance ? `${x.distance} km` : null, paceOf(x) ? paceText(paceOf(x)) : null, x.effort ? `effort ${x.effort}/10` : null, x.kcal ? `${x.kcal} kcal` : null, x.note].filter(Boolean).join(" · ") }))))
      : empty({ icon: "exercise", title: "No workouts yet", text: "Start a timer or log one you did.", action: { label: "Log a workout", onclick: () => logSheet() } }),
  ];
  const action = key === "workout" && wo ? fab({ label: "Finish & save", icon: "check", onclick: () => finish(wo, draw) }) : fab({ label: "Log a workout", onclick: () => logSheet() });
  return toolPage({ tool: "exercise", sections: SECTIONS, current: key, cls: "life-tool exercise", action }, { workout: workoutPage, progress: progressPage, history: historyPage }[key]());
}

async function finish(wo, draw) {
  const minutes = Math.max(1, Math.round((Date.now() / 1000 - wo.start) / 60));
  localStorage.removeItem("meowfee.workout"); setAutoActivity(null);
  logSheet({ type: wo.type, emoji: wo.emoji, minutes, day: dayKey() }, draw);
}

function logSheet(x = {}, draw = null) {
  formSheet(x.id ? "Edit workout" : x.minutes ? `Save ${x.type}` : "Log a workout", [
    { name: "type", label: "Type", type: "chips", value: x.type || "Walking", options: EXERCISES.map(([e, t]) => [t, `${e} ${t}`]) },
    { name: "minutes", label: "Minutes", type: "number", required: true, value: x.minutes ?? "" },
    { name: "distance", label: "Distance (km, optional)", type: "number", step: "0.01", value: x.distance ?? "" },
    { name: "effort", label: "How hard did it feel?", type: "chips", value: String(x.effort || ""), options: [["", "—"], ["3", "Easy"], ["5", "Moderate"], ["7", "Hard"], ["9", "Max"]] },
    { name: "together", label: `Together with ${store.partner?.display_name || "your partner"}`, type: "checkbox", value: !!x.together },
    { name: "day", label: "Date", type: "date", value: x.day || dayKey() },
    { name: "note", label: "Note", value: x.note || "" },
  ], async (d) => {
    const ex = EXERCISES.find((e) => e[1] === d.type);
    if (!(d.minutes > 0)) { toast("Enter the minutes"); return false; }
    // Harder efforts burn more than the activity's average.
    const met = (ex?.[2] || 5) * (d.effort ? 0.7 + Number(d.effort) * 0.06 : 1);
    const out = { type: d.type, emoji: ex?.[0], minutes: d.minutes, distance: d.distance || null, effort: d.effort ? Number(d.effort) : null, together: !!d.together, day: d.day || dayKey(), note: d.note || "",
      kcal: kcalFor(met, d.minutes, store.me.profile?.weight) };
    x.id ? await saveItem("exercise", x.id, out) : await addItem("exercise", out);
    if (!x.id) { burst("💪", 8); toast(`Logged ${Math.round(d.minutes)} min ${d.type}`); }
    draw?.();
  }, { submit: x.id ? "Save" : "Save workout", extra: x.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { if (await confirmBox("Delete this workout?", { danger: true, ok: "Delete" })) { await removeItem("exercise", x.id).catch(fail); close(); } } }, "Delete") : null });
}

function goalSheet(goal) {
  formSheet("Weekly activity goal", [{ name: "g", label: "Active minutes a week", type: "number", value: goal, hint: "WHO: at least 150 moderate or 75 vigorous minutes." }], async (d) => {
    const v = Math.max(10, Math.min(2000, Number(d.g) || 150));
    const r = await patch("/api/me", { profile: { ex_goal: v } }); store.me = r.user || store.me; toast("Goal saved");
  });
}


