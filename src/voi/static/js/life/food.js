// life/food
import {
  h,
  clear,
  store,
  toast,
  fail,
  sheet,
  formSheet,
  loadItems,
  addItem,
  removeItem,
  dayKey,
  fromKey,
  bars,
  donut,
  lastNDays,
} from "../core.js";
import { FOODS } from "../data.js";
import { dayNav, itemDay, mine, personChips } from "./common.js";
import { exercise } from "./exercise.js";

// ── food & calories ────────────────────────────────────────────────────────
export function calorieGoal(user = store.me) {
  const p = user?.profile || {};
  if (p.kcal) return Number(p.kcal);
  if (p.weight && p.height && p.age && p.sex) {
    const bmr = 10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === "m" ? 5 : -161);
    const tdee = bmr * Number(p.activity || 1.375);
    return Math.round(tdee + (p.goal === "lose" ? -500 : p.goal === "gain" ? 300 : 0));
  }
  return 2000;
}
export async function todayCalories(day = dayKey(), uid = store.me.id) {
  const [foods, ex] = await Promise.all([loadItems("food"), loadItems("exercise")]);
  const f = foods.filter((x) => x.user_id === uid && itemDay(x) === day);
  return {
    entries: f,
    eaten: f.reduce((s, x) => s + (x.kcal || 0), 0),
    burned: ex.filter((x) => x.user_id === uid && itemDay(x) === day).reduce((s, x) => s + (x.kcal || 0), 0),
    p: f.reduce((s, x) => s + (x.protein || 0), 0), c: f.reduce((s, x) => s + (x.carbs || 0), 0), fat: f.reduce((s, x) => s + (x.fat || 0), 0),
  };
}
export async function food(_, state, draw) {
  state.person ||= "me";
  const uid = state.person === "me" ? store.me.id : store.partner.id;
  const user = state.person === "me" ? store.me : store.partner;
  const d = await todayCalories(state.day || dayKey(), uid);
  const goal = calorieGoal(user);
  const left = goal - d.eaten + d.burned;
  const meals = ["Breakfast", "Lunch", "Dinner", "Snack"];
  const allFood = await loadItems("food");
  const week = lastNDays(7).map((k) => ({ label: fromKey(k).toLocaleDateString([], { weekday: "narrow" }), a: allFood.filter((x) => x.user_id === store.me.id && itemDay(x) === k).reduce((s, x) => s + (x.kcal || 0), 0), b: allFood.filter((x) => x.user_id !== store.me.id && itemDay(x) === k).reduce((s, x) => s + (x.kcal || 0), 0) }));
  const macroTotal = d.p * 4 + d.c * 4 + d.fat * 9 || 1;
  return h("div",
    personChips(state, draw, { both: false }), h("div.spacer"), dayNav(state, draw),
    h("div.card", h("div.row",
      donut([{ value: Math.min(d.eaten, goal + d.burned), color: left < 0 ? "var(--bad)" : "var(--me)" }, { value: Math.max(0, left), color: "transparent" }], `${Math.round(Math.abs(left))}`),
      h("div.grow.stack",
        h("div", h("b", left >= 0 ? `${Math.round(left)} kcal left` : `${Math.round(-left)} kcal over`)),
        h("small", `Goal ${goal} − eaten ${Math.round(d.eaten)} + exercise ${Math.round(d.burned)}`),
        h("div.legend", h("span", h("i", { style: { background: "#3b82f6" } }), `Protein ${Math.round(d.p)}g`), h("span", h("i", { style: { background: "#f59e0b" } }), `Carbs ${Math.round(d.c)}g`), h("span", h("i", { style: { background: "#ec4899" } }), `Fat ${Math.round(d.fat)}g`)),
        h("div.progress", { style: { display: "flex" } }, h("i", { style: { width: `${(d.p * 400) / macroTotal}%`, background: "#3b82f6", borderRadius: 0 } }), h("i", { style: { width: `${(d.c * 400) / macroTotal}%`, background: "#f59e0b", borderRadius: 0 } }), h("i", { style: { width: `${(d.fat * 900) / macroTotal}%`, background: "#ec4899", borderRadius: 0 } }))))),
    meals.map((meal) => {
      const es = d.entries.filter((x) => (x.meal || "Snack") === meal);
      return h("div.card",
        h("div.row.between", h("h3", `${{ Breakfast: "🍳", Lunch: "🥗", Dinner: "🍝", Snack: "🍪" }[meal]} ${meal}`), h("small", `${Math.round(es.reduce((s, x) => s + (x.kcal || 0), 0))} kcal`)),
        es.length ? h("ul.list", es.map((x) => h("li", h("div.grow", h("b", x.name), h("br"), h("small", `${x.servings || 1} × ${x.serving || "serving"}`)), h("b", Math.round(x.kcal)),
          state.person === "me" ? h("button.icon-btn", { onclick: () => removeItem("food", x.id).catch(fail) }, "✕") : null))) : null,
        state.person === "me" ? h("button.btn.small.ghost", { onclick: () => addFood(meal, state.day || dayKey()) }, "+ Add food") : null);
    }),
    h("div.card", h("h3", "This week"), h("div.legend", h("span", h("i", { style: { background: "var(--me)" } }), "You"), h("span", h("i", { style: { background: "var(--you)" } }), store.partner.display_name)), bars(week, { fmt: (v) => Math.round(v) })),
    h("p.center", h("small", "Goals use your profile (Settings → Edit). Values are estimates.")));
}
export function addFood(meal, day) {
  sheet(`Add to ${meal}`, (close) => {
    const q = h("input", { type: "search", placeholder: "Search foods… (e.g. rice, latte)" });
    const out = h("ul.list");
    const recent = [...new Map((store.items.food || []).filter(mine).map((x) => [x.name, x])).values()].slice(0, 8);
    const pick = (name, serving, kcal, p = 0, c = 0, f = 0) => {
      formSheet(name, [
        { name: "servings", label: `Servings (${serving})`, type: "number", value: 1, step: "0.25" },
        { name: "kcal", label: "kcal per serving", type: "number", value: kcal },
      ], async (d) => {
        const s = d.servings || 1;
        await addItem("food", { name, serving, servings: s, meal, day, kcal: (d.kcal || 0) * s, protein: p * s, carbs: c * s, fat: f * s });
        close(); toast(`Added ${name}`);
      }, { submit: "Add" });
    };
    const render = () => {
      clear(out);
      const term = q.value.trim().toLowerCase();
      const list = term ? FOODS.filter((f) => f[0].toLowerCase().includes(term)) : [];
      if (!term && recent.length) out.append(h("li", h("small", "Recent")));
      for (const r of term ? [] : recent) out.append(h("li", { onclick: () => pick(r.name, r.serving, Math.round(r.kcal / (r.servings || 1)), (r.protein || 0) / (r.servings || 1), (r.carbs || 0) / (r.servings || 1), (r.fat || 0) / (r.servings || 1)), style: { cursor: "pointer" } }, h("div.grow", r.name), h("small", `${Math.round(r.kcal / (r.servings || 1))} kcal`)));
      for (const f of list.slice(0, 30)) out.append(h("li", { onclick: () => pick(...f), style: { cursor: "pointer" } }, h("div.grow", h("b", f[0]), h("br"), h("small", f[1])), h("small", `${f[2]} kcal`)));
      if (term && !list.length) out.append(h("li.muted", "Not in the list — use “Custom food” below."));
    };
    q.addEventListener("input", render);
    render();
    return h("div", q, out, h("div.spacer"), h("button.btn.ghost.block", { onclick: () => formSheet("Custom food", [
      { name: "name", label: "Name", required: true, value: q.value }, { name: "kcal", label: "Calories (kcal)", type: "number", required: true },
      { name: "protein", label: "Protein (g)", type: "number" }, { name: "carbs", label: "Carbs (g)", type: "number" }, { name: "fat", label: "Fat (g)", type: "number" },
    ], async (d) => { await addItem("food", { ...d, serving: "serving", servings: 1, meal, day }); close(); }) }, "✏️ Custom food"));
  });
}
