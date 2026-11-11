// life/water
import {
  h,
  store,
  fail,
  loadItems,
  addItem,
  saveItem,
  dayKey,
  fromKey,
  bars,
  lastNDays,
  burst,
} from "../core.js";
import { sendNudge } from "../app.js";
import { mine } from "./common.js";

// ── water ──────────────────────────────────────────────────────────────────
export async function water(_, state, draw) {
  const all = await loadItems("water");
  const today = dayKey();
  const goal = Number(store.me.profile?.water || 8), pgoal = Number(store.partner.profile?.water || 8);
  const rec = (pred) => all.find((x) => pred(x) && x.day === today);
  const mineToday = rec(mine), theirs = rec((x) => !mine(x));
  const set = async (n) => {
    n = Math.max(0, n);
    if (mineToday) await saveItem("water", mineToday.id, { glasses: n }); else await addItem("water", { day: today, glasses: n });
    if (n === goal) burst("💧", 10);
  };
  const g = mineToday?.glasses || 0;
  const week = lastNDays(7).map((k) => ({ label: fromKey(k).toLocaleDateString([], { weekday: "narrow" }), a: all.find((x) => mine(x) && x.day === k)?.glasses || 0, b: all.find((x) => !mine(x) && x.day === k)?.glasses || 0 }));
  return h("div",
    h("div.card.center",
      h("div", { style: { fontSize: "1.8rem", letterSpacing: "2px" } }, Array.from({ length: Math.max(goal, g) }, (_, i) => i < g ? "💧" : "◌").join("")),
      h("h2", `${g} / ${goal} glasses`),
      h("div.progress", h("i", { style: { width: `${Math.min(100, (100 * g) / goal)}%` } })),
      h("div.spacer"),
      h("div.row", { style: { justifyContent: "center" } }, h("button.btn.round.ghost", { onclick: () => set(g - 1).catch(fail) }, "−"), h("button.btn.round", { onclick: () => set(g + 1).catch(fail) }, "+"))),
    h("div.card", h("h3", `${store.partner.display_name} today`), h("p", `${theirs?.glasses || 0} / ${pgoal} glasses`), h("div.progress", h("i", { style: { width: `${Math.min(100, (100 * (theirs?.glasses || 0)) / pgoal)}%` } })),
      h("div.spacer"), h("button.btn.small.ghost", { onclick: () => sendNudge("💧", "Drink some water!") }, "Remind them 💧")),
    h("div.card", h("h3", "This week"), bars(week)));
}
