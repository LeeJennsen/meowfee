// life/exercise
import {
  h,
  store,
  toast,
  fail,
  formSheet,
  loadItems,
  addItem,
  removeItem,
  dayKey,
  fromKey,
  dateLabel,
  bars,
  lastNDays,
  burst,
  pad,
} from "../core.js";
import { EXERCISES } from "../data.js";
import { setAutoActivity } from "../app.js";
import { empty, fab, forPerson, itemDay, mine, personChips, who } from "./common.js";

// ── exercise ───────────────────────────────────────────────────────────────
export const kcalFor = (met, minutes, kg) => Math.round((met * 3.5 * (kg || 65) * minutes) / 200);
export function workoutState() { try { return JSON.parse(localStorage.getItem("voi.workout") || "null"); } catch { return null; } }
export async function exercise(_, state, draw) {
  const all = await loadItems("exercise");
  const wo = workoutState();
  const week = lastNDays(7).map((k) => ({ label: fromKey(k).toLocaleDateString([], { weekday: "narrow" }),
    a: all.filter((x) => mine(x) && itemDay(x) === k).reduce((s, x) => s + (x.minutes || 0), 0),
    b: all.filter((x) => !mine(x) && itemDay(x) === k).reduce((s, x) => s + (x.minutes || 0), 0) }));
  const streak = (pred) => { let n = 0; for (let i = 0; ; i++) { const k = dayKey(new Date(Date.now() - i * 864e5)); if (all.some((x) => pred(x) && itemDay(x) === k)) n++; else if (i > 0) break; if (i > 365) break; } return n; };
  const timer = h("div", { style: { fontSize: "2.4rem", fontWeight: 900, textAlign: "center" } });
  if (wo) {
    const tick = () => { const s = Math.floor(Date.now() / 1000 - wo.start); timer.textContent = `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
    tick(); const iv = setInterval(tick, 1000); state.cleanup = () => clearInterval(iv);
  }
  state.person ||= "both";
  const shown = all.filter(forPerson(state)).slice(0, 40);
  return h("div",
    h("div.card", wo
      ? h("div.stack.center", h("h3", `${wo.emoji} ${wo.type} in progress`), timer,
        h("button.btn.block", { onclick: async () => {
          const minutes = Math.max(1, Math.round((Date.now() / 1000 - wo.start) / 60));
          const met = EXERCISES.find((e) => e[1] === wo.type)?.[2] || 5;
          await addItem("exercise", { type: wo.type, emoji: wo.emoji, minutes, kcal: kcalFor(met, minutes, store.me.profile?.weight), day: dayKey() }).catch(fail);
          localStorage.removeItem("voi.workout"); setAutoActivity(null); burst("💪", 8); toast(`Logged ${minutes} min ${wo.type}`); draw();
        } }, "Finish & save"),
        h("button.btn.line.block", { onclick: () => { localStorage.removeItem("voi.workout"); setAutoActivity(null); draw(); } }, "Cancel"))
      : h("div", h("h3", "Start a workout"), h("small", `${store.partner.display_name} will see you're working out (if you share activity).`),
        h("div.chips", { style: { flexWrap: "wrap", marginTop: "8px" } }, EXERCISES.map(([e, t]) => h("button.chip", { onclick: () => {
          try { localStorage.setItem("voi.workout", JSON.stringify({ type: t, emoji: e, start: Date.now() / 1000 })); } catch {}
          setAutoActivity({ emoji: e, text: `${t}` }); draw();
        } }, `${e} ${t}`))))),
    h("div.grid3", h("div.stat", h("b", week.reduce((s, x) => s + x.a, 0)), h("small", "your min this week")), h("div.stat", h("b", `${streak(mine)}🔥`), h("small", "your streak")), h("div.stat", h("b", `${streak((x) => !mine(x))}🔥`), h("small", `${store.partner.display_name}'s streak`))),
    h("div.spacer"),
    h("div.card", h("h3", "Minutes this week"), h("div.legend", h("span", h("i", { style: { background: "var(--me)" } }), "You"), h("span", h("i", { style: { background: "var(--you)" } }), store.partner.display_name)), bars(week)),
    h("div.card", h("div.row.between", h("h3", "Log"), personChips(state, draw)),
      shown.length ? h("ul.list", shown.map((x) => h("li", h("span", { style: { fontSize: "1.4rem" } }, x.emoji || "🏃"),
        h("div.grow", h("b", `${x.type} · ${x.minutes} min`), h("br"), h("small", `${who(x)} · ${dateLabel(itemDay(x))}${x.kcal ? ` · ${x.kcal} kcal` : ""}${x.distance ? ` · ${x.distance} km` : ""}`)),
        mine(x) ? h("button.icon-btn", { onclick: () => removeItem("exercise", x.id).catch(fail) }, "✕") : null))) : empty("🏃", "No workouts yet.")),
    fab(() => formSheet("Log a workout", [
      { name: "type", label: "Type", type: "chips", value: "Walking", options: EXERCISES.map(([e, t]) => [t, `${e} ${t}`]) },
      { name: "minutes", label: "Minutes", type: "number", required: true },
      { name: "distance", label: "Distance (km, optional)", type: "number" },
      { name: "day", label: "Date", type: "date", value: dayKey() },
      { name: "note", label: "Note", value: "" },
    ], async (d) => {
      const ex = EXERCISES.find((e) => e[1] === d.type);
      await addItem("exercise", { ...d, emoji: ex?.[0], kcal: kcalFor(ex?.[2] || 5, d.minutes, store.me.profile?.weight) });
      burst("💪", 6);
    })));
}
