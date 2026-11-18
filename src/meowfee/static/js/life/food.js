// life/food
import {
  h,
  api,
  clear,
  store,
  toast,
  fail,
  sheet,
  formSheet,
  loadItems,
  addItem,
  removeItem,
  saveItem,
  dayKey,
  fromKey,
  bars,
  donut,
  lastNDays,
} from "../core.js";
import { FOODS } from "../data.js";
import { dayNav, itemDay, mine } from "./common.js";
import { daysBack, streak, bestStreak, avg, lineChart, addDays } from "./kit.js";
import { toolPage, sectionKey, keep, card, list as klist, row, stats, stat, empty, fab, segmented, disclosure, button, glyph } from "../ui/kit.js";
import { planDay } from "./suggest.js";

// Today (the day's meals) · Plan (healthier picks) · Trends (week, streak, 14 days). See ui/kit.js.
const SECTIONS = [
  { key: "today", label: "Today", icon: "food", cat: "body" },
  { key: "plan", label: "Plan", icon: "bulb", cat: "body" },
  { key: "trends", label: "Trends", icon: "report", cat: "body" },
];
const mealNow = () => { const hr = new Date().getHours(); return hr < 11 ? "Breakfast" : hr < 15 ? "Lunch" : hr < 18 ? "Snack" : "Dinner"; };

// ── food & calories ────────────────────────────────────────────────────────
export function calorieGoal(user = store.me) {
  const p = user?.profile || {};
  if (p.kcal) return Number(p.kcal);
  const sex = p.sex || { male: "m", female: "f" }[p.gender];
  const age = p.age || (p.birthday ? Math.floor((Date.now() - new Date(p.birthday + "T00:00")) / 31557600000) : null);
  if (p.weight && p.height && age && sex) {
    const bmr = 10 * p.weight + 6.25 * p.height - 5 * age + (sex === "m" ? 5 : -161);
    const tdee = bmr * Number(p.activity || 1.375);
    return Math.round(tdee + (p.goal === "lose" ? -500 : p.goal === "gain" ? 300 : 0));
  }
  return 2000;
}
// Daily macro targets: protein from body weight (more when losing or gaining),
// about 28% of calories from fat, the rest carbs.
export function macroTargets(user = store.me) {
  const p = user?.profile || {}, kcal = calorieGoal(user), kg = Number(p.weight) || 65;
  const protein = Math.round(kg * (p.goal === "lose" || p.goal === "gain" ? 1.6 : 1.2));
  const fat = Math.round((kcal * 0.28) / 9);
  return { protein, fat, carbs: Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4)) };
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
export async function food(params, state, draw) {
  keep("food", state, ["person", "day"]);
  state.person ||= "me";
  const uid = state.person === "me" ? store.me.id : store.partner?.id;
  const user = state.person === "me" ? store.me : store.partner;
  const d = await todayCalories(state.day || dayKey(), uid);
  const goal = calorieGoal(user);
  const left = goal - d.eaten + d.burned;
  const meals = ["Breakfast", "Lunch", "Dinner", "Snack"];
  const allFood = await loadItems("food");
  const week = lastNDays(7).map((k) => ({ label: fromKey(k).toLocaleDateString([], { weekday: "narrow" }), a: allFood.filter((x) => x.user_id === store.me.id && itemDay(x) === k).reduce((s, x) => s + (x.kcal || 0), 0), b: allFood.filter((x) => x.user_id !== store.me.id && itemDay(x) === k).reduce((s, x) => s + (x.kcal || 0), 0) }));
  const mt = macroTargets(user);
  const loggedDays = new Set(allFood.filter((x) => x.user_id === uid).map(itemDay));
  const week7 = daysBack(7).map((k) => ({ k, v: allFood.filter((x) => x.user_id === uid && itemDay(x) === k).reduce((s, x) => s + (x.kcal || 0), 0) }));
  const yesterday = addDays(state.day || dayKey(), -1);
  if (state.person === "me" && !state.plan) state.plan = planDay(goal);
  const key = sectionKey(params, SECTIONS);
  const day = state.day || dayKey();
  const who = () => (store.partner ? segmented([["me", "You"], ["partner", store.partner.display_name]], state.person, (v) => { state.person = v; draw(); }, { label: "Whose food" }) : null);
  const todayPage = () => [
    who(), dayNav(state, draw),
    card({},
      h("div.row",
        donut([{ value: Math.min(d.eaten, goal + d.burned), color: left < 0 ? "var(--bad)" : "var(--me)" }, { value: Math.max(0, left), color: "transparent" }], `${Math.round(Math.abs(left))}`),
        h("div.grow.stack",
          h("div", h("b", left >= 0 ? `${Math.round(left)} kcal left` : `${Math.round(-left)} kcal over`)),
          h("small", `Goal ${goal} − eaten ${Math.round(d.eaten)} + exercise ${Math.round(d.burned)}`),
          h("div.macros", [["Protein", d.p, mt.protein, "#3b82f6"], ["Carbs", d.c, mt.carbs, "#f59e0b"], ["Fat", d.fat, mt.fat, "#ec4899"]].map(([n, v, t, c]) =>
            h("div", h("div.row.between", h("small", n), h("small.muted", `${Math.round(v)} / ${t} g`)), h("div.progress.thin", h("i", { style: { width: `${Math.min(100, (100 * v) / (t || 1))}%`, background: c } }))))))),
    ),
    meals.map((meal) => {
      const es = d.entries.filter((x) => (x.meal || "Snack") === meal);
      const y = allFood.filter((x) => x.user_id === uid && itemDay(x) === yesterday && (x.meal || "Snack") === meal);
      return card({ title: meal, icon: "food", note: `${Math.round(es.reduce((s, x) => s + (x.kcal || 0), 0))} kcal`, action: state.person === "me" ? { label: "Add food", icon: "add", onclick: () => addFood(meal, day) } : null },
        es.length ? klist(es.map((x) => row({ title: x.name, sub: `${x.servings || 1} × ${x.serving || "serving"}${x.protein ? ` · P ${Math.round(x.protein)}g` : ""}`, value: `${Math.round(x.kcal)} kcal`,
          onclick: state.person === "me" ? () => editFood(x) : null }))) : h("small.muted", "Nothing yet."),
        state.person === "me" && y.length && !es.length
          ? button("Copy yesterday's", async () => { for (const x of y) await addItem("food", { name: x.name, serving: x.serving, servings: x.servings, meal, day, kcal: x.kcal, protein: x.protein, carbs: x.carbs, fat: x.fat }).catch(fail); toast("Copied from yesterday"); draw(); }, { icon: "repeat" }) : null);
    }),
    h("p.center", h("small", "Goals use your profile (Settings → Edit). Calories are estimates; Malaysian dishes vary a lot by stall and portion.")),
  ];
  const planPage = () => state.person === "me" ? [
    card({ title: `Plan my day: healthier picks for about ${goal} kcal`, icon: "bulb", action: { label: "Shuffle", icon: "repeat", onclick: () => { state.plan = planDay(goal); draw(); } } },
      state.plan.map((m) => h("div.sg-meal", h("div.row.between", h("b", m.meal), h("small", `${m.kcal} kcal`)), h("small.muted", m.items.map((x) => x[0]).join(" · ")))),
      h("small.muted", "Half your plate vegetables, a quarter protein, a quarter rice (suku-suku-separuh)."),
      h("div.row", { style: { marginTop: "8px" } }, button("Add all to this day", async () => {
        try {
          for (const m of state.plan) for (const x of m.items) await addItem("food", { name: x[0], serving: x[1], servings: 1, meal: m.meal, day, kcal: x[2], protein: x[3], carbs: x[4], fat: x[5] });
          toast("Added your plan to the day"); draw();
        } catch (e) { fail(e); }
      }, { icon: "add", kind: "" }))),
  ] : [who(), empty({ icon: "bulb", title: "Plans are for your own day", text: "Switch back to you to plan meals." })];
  const trendsPage = () => [
    who(),
    stats([
      stat("This week", `${Math.round(avg(week7.filter((x) => x.v > 0).map((x) => x.v)) || 0).toLocaleString()} kcal`, { sub: "a day, on days you logged" }),
      stat("Logging streak", `${streak((k) => loggedDays.has(k))} days`, { icon: "habits", sub: `best ${bestStreak([...loggedDays])} days` }),
      stat("Goal", `${goal.toLocaleString()} kcal`, { sub: user.profile?.kcal ? "you set it" : user.profile?.weight ? "from your profile" : "2,000 until you add your profile" })]),
    card({ title: "Last 14 days", icon: "report" }, lineChart([daysBack(14).map((k) => [k, allFood.filter((x) => x.user_id === uid && itemDay(x) === k).reduce((s, x) => s + (x.kcal || 0), 0) || null])],
      { goal, fmt: (v) => Math.round(v).toLocaleString(), min: 0 })),
  ];
  return toolPage({ tool: "food", sections: SECTIONS, current: key, cls: "life-tool food",
    action: state.person === "me" ? fab({ label: "Add food", onclick: () => addFood(mealNow(), day) }) : null }, { today: todayPage, plan: planPage, trends: trendsPage }[key]());
}
export function addFood(meal, day) {
  sheet(`Add to ${meal}`, (close) => {
    const q = h("input", { type: "search", placeholder: "Search dishes or products… (e.g. nasi lemak, Milo)" });
    const out = h("ul.list");
    // Your most-eaten foods first, then the most recent.
    const counts = {};
    for (const x of (store.items.food || []).filter(mine)) counts[x.name] = (counts[x.name] || 0) + 1;
    const recent = [...new Map((store.items.food || []).filter(mine).map((x) => [x.name, x])).values()].sort((a, b) => (counts[b.name] || 0) - (counts[a.name] || 0)).slice(0, 10);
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
      if (!term && recent.length) out.append(h("li", h("small", "Your usual")));
      for (const r of term ? [] : recent) out.append(h("li", { onclick: () => pick(r.name, r.serving, Math.round(r.kcal / (r.servings || 1)), (r.protein || 0) / (r.servings || 1), (r.carbs || 0) / (r.servings || 1), (r.fat || 0) / (r.servings || 1)), style: { cursor: "pointer" } }, h("div.grow", r.name), h("small", `${Math.round(r.kcal / (r.servings || 1))} kcal`)));
      for (const f of list.slice(0, 30)) out.append(h("li", { onclick: () => pick(...f), style: { cursor: "pointer" } }, h("div.grow", h("b", f[0]), h("br"), h("small", f[1])), h("small", `${f[2]} kcal`)));
      if (term && !list.length) out.append(h("li.muted", "Not in the list. Looking up packaged foods…"));
      liveSearch(term);
    };
    // Packaged foods (Open Food Facts via this server), Malaysian products first.
    let timer = 0, seq = 0;
    const live = h("div");
    function liveSearch(term) {
      clearTimeout(timer); const mine = ++seq; clear(live);
      if (term.length < 3) return;
      timer = setTimeout(async () => {
        const r = await api(`/api/food/search?q=${encodeURIComponent(term)}`).catch(() => ({ items: [] }));
        if (mine !== seq) return;
        if (!r.items.length) { live.append(h("p.muted", h("small", r.unavailable ? "Packaged-food search is unavailable right now; use “Custom food”." : "No packaged foods found; use “Custom food” below."))); return; }
        live.append(h("ul.list", h("li", h("small", "Packaged foods (Open Food Facts)")),
          r.items.slice(0, 15).map((x) => {
            const perServing = x.kcal_serving != null;
            const serving = perServing ? (x.serving || "1 serving") : "100 g";
            const kcal = Math.round(perServing ? x.kcal_serving : x.kcal100);
            const k = perServing && x.kcal100 ? x.kcal_serving / x.kcal100 : 1;   // scale macros from per-100 g
            const name = x.brand && !x.name.toLowerCase().includes(x.brand.toLowerCase()) ? `${x.name} (${x.brand})` : x.name;
            return h("li", { onclick: () => pick(name, serving, kcal, x.protein100 * k, x.carbs100 * k, x.fat100 * k), style: { cursor: "pointer" } },
              h("div.grow", h("b", name), h("br"), h("small", x.my ? `${serving} · Malaysia` : serving)), h("small", `${kcal} kcal`));
          })));
      }, 450);
    }
    q.addEventListener("input", render);
    render();
    return h("div", q, out, live, h("div.spacer"), h("button.btn.ghost.block", { onclick: () => formSheet("Custom food", [
      { name: "name", label: "Name", required: true, value: q.value }, { name: "kcal", label: "Calories (kcal)", type: "number", required: true },
      { name: "protein", label: "Protein (g)", type: "number" }, { name: "carbs", label: "Carbs (g)", type: "number" }, { name: "fat", label: "Fat (g)", type: "number" },
    ], async (d) => { await addItem("food", { ...d, serving: "serving", servings: 1, meal, day }); close(); }) }, glyph("edit"), "Custom food"));
  });
}

function editFood(x) {
  const per = (v) => (v || 0) / (x.servings || 1);
  formSheet(x.name, [
    { name: "servings", label: `Servings (${x.serving || "serving"})`, type: "number", step: "0.25", value: x.servings || 1 },
    { name: "meal", label: "Meal", type: "chips", value: x.meal || "Snack", options: ["Breakfast", "Lunch", "Dinner", "Snack"] },
  ], async (d) => {
    const s = d.servings || 1;
    await saveItem("food", x.id, { servings: s, meal: d.meal, kcal: per(x.kcal) * s, protein: per(x.protein) * s, carbs: per(x.carbs) * s, fat: per(x.fat) * s });
  }, { extra: (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { await removeItem("food", x.id).catch(fail); close(); } }, "Delete") });
}
