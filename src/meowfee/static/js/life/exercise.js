// life/exercise — workouts: start a timer or log one, with how hard it felt,
// distance (and pace for runs, walks and rides) and whether you did it
// together. A weekly goal (WHO: 150 active minutes), both of your weeks,
// streaks, personal records, your mix of activities and a month heatmap.
import { h, store, toast, fail, formSheet, loadItems, addItem, saveItem, removeItem, dayKey, dateLabel, burst, pad, confirmBox, donut, PALETTE, patch } from "../core.js";
import { EXERCISES } from "../data.js";
import { setAutoActivity } from "../app.js";
import { empty, fab, forPerson, itemDay, mine, personChips, who } from "./common.js";
import { daysBack, streak, bestStreak, tile, heatmap, monthNav, round, addDays } from "./kit.js";
import { burnIdeas, WEEKLY_ACTIVE_MIN } from "./suggest.js";

export const kcalFor = (met, minutes, kg) => Math.round((met * 3.5 * (kg || 65) * minutes) / 200);
export function workoutState() { try { return JSON.parse(localStorage.getItem("meowfee.workout") || "null"); } catch { return null; } }
const PACED = new Set(["Walking", "Running", "Cycling", "Hiking", "Swimming"]);
const paceOf = (x) => (x.distance > 0 && PACED.has(x.type) ? x.minutes / x.distance : null); // min per km
const paceText = (p) => (p ? `${Math.floor(p)}:${pad(Math.round((p % 1) * 60))} /km` : "");
// Monday of this week.
const weekStart = (k = dayKey()) => { const d = new Date(k); const off = (d.getDay() + 6) % 7; return addDays(k, -off); };

export async function exercise(_, state, draw) {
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
  return h("div.life-tool.exercise",
    h("details.card.suggest", h("summary", h("b", "💡 Ideas: burn about 300 kcal today")),
      h("ul.list", burnIdeas(kg, 300).map((x) => h("li", h("span.sg-e", x.icon), h("div.grow", x.name), h("b", `${x.minutes} min`)))),
      h("small.muted", `Worked out for ${kg} kg${store.me.profile?.weight ? "" : " (add your weight in your profile)"}. WHO suggests ${WEEKLY_ACTIVE_MIN}+ minutes of moderate activity a week, plus strength training twice.`)),
    h("section.card", wo
      ? h("div.stack.center", h("h3", `${wo.emoji} ${wo.type} in progress`), timer,
        h("button.btn.block", { onclick: () => finish(wo, draw) }, "Finish & save"),
        h("button.btn.line.block", { onclick: () => { localStorage.removeItem("meowfee.workout"); setAutoActivity(null); draw(); } }, "Cancel"))
      : h("div", h("h3", "Start a workout"), h("small.muted", `${store.partner?.display_name || "Your partner"} sees you're working out (if you share activity).`),
        h("div.chips", { style: { flexWrap: "wrap", marginTop: "8px" } }, EXERCISES.map(([e, t]) => h("button.chip", { onclick: () => {
          try { localStorage.setItem("meowfee.workout", JSON.stringify({ type: t, emoji: e, start: Date.now() / 1000 })); } catch {}
          setAutoActivity({ emoji: e, text: t }); draw();
        } }, `${e} ${t}`))))),
    h("section.card",
      h("div.row.between", h("h3", "This week"), h("button.btn.small.ghost", { onclick: () => goalSheet(goal) }, `Goal ${goal} min`)),
      h("div.ex-week", [["You", myWeek, goal, "var(--me)"], ...(store.partner ? [[(store.partner?.display_name ?? "your partner"), theirWeek, pgoal, "var(--you)"]] : [])].map(([n, v, g, c]) =>
        h("div", h("div.row.between", h("b", n), h("small.muted", `${Math.round(v)} / ${g} min${v >= g ? " ✅" : ""}`)), h("div.progress", h("i", { style: { width: `${Math.min(100, (100 * v) / g)}%`, background: c } }))))),
      h("small.muted", "WHO recommends at least 150 minutes of moderate activity a week (or 75 vigorous), plus strength work twice a week.")),
    h("div.kpis",
      tile("Streak", `🔥 ${streak((k) => myDays.has(k))}`, `best ${bestStreak([...myDays])} days`),
      tile("Last 30 days", `${Math.round(all.filter((x) => mine(x) && x.day >= addDays(dayKey(), -29)).reduce((t, x) => t + x.minutes, 0))} min`, `${daysBack(30).filter((k) => myDays.has(k)).length} active days`),
      tile("Together", `💞 ${together.length}`, "workouts in 30 days"),
      tile("Burned (30 days)", `${Math.round(all.filter((x) => mine(x) && x.day >= addDays(dayKey(), -29)).reduce((t, x) => t + (x.kcal || 0), 0)).toLocaleString()} kcal`, "estimate")),
    mixList.length ? h("section.card", h("h3", "Your mix (30 days)"),
      h("div.cat-chart", donut(mixList.map(([, v], i) => ({ value: v, color: PALETTE[i % PALETTE.length] })), `${mixList.length}`),
        h("ul.legend-list", mixList.slice(0, 8).map(([t, v], i) => h("li", h("i", { style: { background: PALETTE[i % PALETTE.length] } }), h("span.lg-name", `${EXERCISES.find((e) => e[1] === t)?.[0] || "🤾"} ${t}`), h("b", `${Math.round(v)} min`)))))) : null,
    records.length ? h("section.card", h("h3", "🏆 Personal records"),
      h("ul.list", records.map((r) => h("li", h("span.tx-i", r.e), h("div.grow", h("b", r.t), h("small.muted", ` · ${r.n} workouts`), h("br"),
        h("small.muted", [`longest ${Math.round(r.longest.minutes)} min`, r.far ? `farthest ${r.far.distance} km` : null, r.fast ? `fastest ${paceText(paceOf(r.fast))}` : null].filter(Boolean).join(" · ")))))) ) : null,
    h("section.card", monthNav(state, "exMonth", draw),
      heatmap(state.exMonth, (k) => { const v = minsIn(mine, [k]); return v ? Math.min(4, Math.floor(v / 15)) : null; }, { title: (k) => { const v = minsIn(mine, [k]); return v ? `${Math.round(v)} min` : ""; } })),
    h("section.card", h("div.row.between", h("h3", "Workouts"), personChips(state, draw)),
      shown.length ? h("ul.list", shown.map((x) => h("li", { onclick: () => mine(x) && logSheet(x), style: { cursor: mine(x) ? "pointer" : "default" } },
        h("span", { style: { fontSize: "1.4rem" } }, x.emoji || "🏃"),
        h("div.grow", h("b", `${x.type} · ${Math.round(x.minutes)} min`), x.together ? h("small", " 💞") : null, h("br"),
          h("small.muted", [who(x), dateLabel(x.day), x.distance ? `${x.distance} km` : null, paceOf(x) ? paceText(paceOf(x)) : null, x.effort ? `effort ${x.effort}/10` : null, x.kcal ? `${x.kcal} kcal` : null, x.note].filter(Boolean).join(" · ")))))) : empty("🏃", "No workouts yet.")),
    fab(() => logSheet()));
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


