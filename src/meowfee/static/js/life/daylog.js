// life/daylog — the Daily Log: one screen per day with quick inputs for every check-in
// (mood, water, sleep, food, exercise, weight, medicines, symptoms, period, habits, a
// note). It reads the day from GET /api/day/<date> and saves through
// POST /api/day/<date>/batch; each card links to its full tool for more.
import { h, store, bus, fail, toast, dayKey, fromKey, upsertItem } from "../core.js";
import { MOODS } from "../data.js";
import { FACTORS } from "./moods.js";
import { GLASS, mlOf, waterGoal } from "./water.js";
import { trackState } from "./period.js";
import { toolPath } from "../ui/shell/sections.js";
import { loadItems } from "../ui/items.js";
import { api, post } from "../application/remote.js";

import { kicon, hasIcon, icon } from "../ui/primitives/icons.js";
const SYMPTOMS = ["Headache", "Tiredness", "Cough", "Sore throat", "Runny nose", "Fever", "Stomach ache", "Nausea", "Body aches", "Dizziness"];
const FLOWS = [["spotting", "Spotting"], ["light", "Light"], ["medium", "Medium"], ["heavy", "Heavy"]];
export const LOG_KINDS = ["mood", "sleep", "water", "food", "exercise", "weight", "dose", "symptom", "cycle", "diary", "memo", "recording", "habit", "medicine"];

export const getDay = (day) => api(`/api/day/${day}`);
// The history on Wellbeing: the last answer at once, then the fresh one if it changed.
const getDaySwr = (day, onFresh) => api(`/api/day/${day}`, { swr: true, onFresh });
/** Save several check-ins for a day at once; the local lists and everyone listening update. */
export async function saveDay(day, entries) {
  const r = await post(`/api/day/${day}/batch`, { entries });
  const kinds = new Set();
  for (const it of r.saved || []) { if (store.items[it.kind]) upsertItem(it.kind, it); kinds.add(it.kind); }
  for (const kind of kinds) bus.emit("items", { kind });
  return r;
}

const mine = (xs) => (xs || []).filter((x) => x.user_id === store.me?.id);
const niceDay = (k) => {
  const t = dayKey(), y = dayKey(new Date(Date.now() - 864e5));
  return k === t ? "Today" : k === y ? "Yesterday" : fromKey(k).toLocaleDateString([], { weekday: "long", day: "numeric", month: "short" });
};

/** What a day's log adds up to, as a few emoji (for the history list). */
export function daySummary(d) {
  const it = d.items || {}, me = (k) => mine(it[k]);
  const out = [];
  const mood = me("mood")[0]; if (mood) out.push(mood.emoji);
  const ml = me("water").reduce((a, x) => a + mlOf(x), 0); if (ml) out.push(`💧${(ml / 1000).toFixed(1)}L`);
  const sl = me("sleep")[0]; if (sl) out.push(`😴${sl.hours}h`);
  const kcal = me("food").reduce((a, x) => a + (x.kcal || 0), 0); if (kcal) out.push(`🍱${Math.round(kcal)}`);
  const ex = me("exercise").reduce((a, x) => a + (x.minutes || 0), 0); if (ex) out.push(`🏃${Math.round(ex)}m`);
  const w = me("weight")[0]; if (w) out.push(`⚖️${w.kg}`);
  if (me("dose").length) out.push("💊");
  if (me("symptom").length) out.push("🤒");
  if (me("cycle").length) out.push("🌸");
  const habits = (d.habits || []).filter((x) => x.done).length; if (habits) out.push(`🔥${habits}`);
  if (me("memo").length || me("diary").length || me("recording").length) out.push("📝");
  return out;
}

/**
 * The Daily Log for one day. compact: the Today version (fewer words, same inputs).
 * Returns an element that draws itself and redraws when any check-in changes.
 */
export function dailyLog(day = dayKey(), { compact = false } = {}) {
  const box = h("section.daylog" + (compact ? ".compact" : ""), { "aria-label": `Daily Log, ${niceDay(day)}` }, h("p.muted", h("small", "Loading your day…")));
  let d = null, meds = [], busy = false;
  const load = async () => {
    try { [d, meds] = await Promise.all([getDay(day), loadItems("medicine").catch(() => [])]); draw(); } catch (e) { box.replaceChildren(h("p.muted", "Couldn't load this day.")); console.error(e); }
  };
  const save = async (entries, msg) => {
    if (busy) return;
    busy = true;
    try { await saveDay(day, entries); if (msg) toast(msg); await load(); } catch (e) { fail(e); } finally { busy = false; }
  };
  const card = (key, icon, title, tool, ...body) => h("div.card.dl-card", { "data-k": key },
    h("div.dl-head", h("span.dl-i", { "aria-hidden": "true" }, hasIcon(tool || key) ? kicon(tool || key) : icon), h("b", title), tool ? h("a.dl-more", { href: toolPath(tool), title: `Open ${title}` }, "More ›") : null),
    ...body);
  const num = (value, { step = 0.5, min = 0, max = 24, unit = "", label }) => {
    const el = h("input.dl-num", { type: "number", inputmode: "decimal", step, min, max, value: value ?? "", "aria-label": label, placeholder: unit });
    return el;
  };

  function draw() {
    const it = d.items || {}, me = (k) => mine(it[k]);
    const mood = me("mood")[0];
    const water = me("water")[0], ml = mlOf(water), goal = waterGoal(store.me);
    const sleep = me("sleep")[0];
    const foods = me("food"), exs = me("exercise"), weight = me("weight")[0];
    const doses = me("dose"), symptom = me("symptom")[0], cycle = me("cycle")[0];
    const notes = [...me("memo"), ...me("diary")];
    // Period chips only once you track and have agreed to it: the server refuses a cycle entry before that (403).
    const tracking = trackState() === "on" && !!store.me?.profile?.cycle_consent;
    const dow = (fromKey(day).getDay() + 6) % 7;
    const dueMeds = (meds || []).filter((m) => m.user_id === store.me?.id && !m.paused && (!m.end || m.end >= day) && (!m.start || m.start <= day) && (!m.days?.length || m.days.includes(dow)));

    // mood + what affected it
    let factors = new Set(mood?.factors || []);
    const moodCard = card("mood", "🌈", "Mood", "moods",
      h("div.chips.dl-moods", { role: "group", "aria-label": "Your mood" }, MOODS.map(([e, l, score]) => h("button.chip" + (mood?.emoji === e ? ".on" : ""), {
        type: "button", title: l, "aria-pressed": String(mood?.emoji === e),
        onclick: () => save([{ kind: "mood", id: mood?.id, data: { emoji: e, label: l, score, factors: [...factors] } }], mood ? null : "Mood saved"),
      }, compact ? e : `${e} ${l}`))),
      mood ? h("details.dl-fold", h("summary", factors.size ? `Because of: ${[...factors].join(", ")}` : "What affected it?"),
        h("div.chips", FACTORS.map((f) => h("button.chip.small" + (factors.has(f) ? ".on" : ""), { type: "button", onclick: (e) => {
          factors.has(f) ? factors.delete(f) : factors.add(f); e.currentTarget.classList.toggle("on");
          save([{ kind: "mood", id: mood.id, data: { emoji: mood.emoji, score: mood.score, factors: [...factors] } }]);
        } }, f)))) : null);

    // water taps
    const addWater = (n) => {
      const next = Math.max(0, ml + n);
      const drinks = [...(water?.drinks || []), ...(n > 0 ? [{ t: Math.floor(Date.now() / 1000), ml: n, kind: "water" }] : [])];
      save([{ kind: "water", id: water?.id, data: { ml: next, glasses: Math.round(next / GLASS), drinks: drinks.slice(-80) } }]);
    };
    const waterCard = card("water", "💧", "Water", "water",
      h("div.dl-row", h("div.dl-bar", h("i", { style: { width: `${Math.min(100, (ml / goal) * 100)}%` } })), h("small", `${(ml / 1000).toFixed(2)} / ${(goal / 1000).toFixed(1)} L`)),
      h("div.row.wrap.dl-acts", h("button.btn.small", { type: "button", onclick: () => addWater(GLASS) }, "+ Glass"), h("button.btn.small.ghost", { type: "button", onclick: () => addWater(500) }, "+ 500 ml"),
        ml ? h("button.btn.small.ghost", { type: "button", onclick: () => addWater(-GLASS), "aria-label": "Take one glass off" }, "−") : null));

    // sleep last night
    const hours = num(sleep?.hours, { label: "Hours slept", unit: "hours" });
    const sleepCard = card("sleep", "😴", "Sleep last night", "sleep",
      h("div.dl-row", hours, h("small", "hours"), h("button.btn.small" + (sleep ? ".ghost" : ""), { type: "button", onclick: () => {
        const v = Number(hours.value); if (!(v >= 0 && v <= 24) || hours.value === "") { toast("How many hours?"); return; }
        save([{ kind: "sleep", id: sleep?.id, data: { hours: v } }], "Sleep saved");
      } }, sleep ? "Update" : "Save")));

    // food: a quick line, or snap a meal in Food
    const fName = h("input.dl-text", { placeholder: "What did you eat?", "aria-label": "Food", maxlength: 200 });
    const fKcal = num("", { label: "Calories", unit: "kcal", step: 10, max: 50000 });
    const kcal = foods.reduce((a, x) => a + (x.kcal || 0), 0);
    const foodCard = card("food", "🍱", "Food", "food",
      foods.length ? h("small.muted", `${foods.length} logged · ${Math.round(kcal)} kcal: ${foods.slice(-3).map((x) => x.name).join(", ")}`) : null,
      h("div.dl-row", fName, fKcal, h("button.btn.small", { type: "button", onclick: () => {
        if (!fName.value.trim()) { fName.focus(); return; }
        save([{ kind: "food", data: { name: fName.value.trim(), kcal: Number(fKcal.value) || 0 } }], "Meal logged");
      } }, "Add")),
      h("a.btn.small.ghost.dl-snap", { href: `${toolPath("food")}` }, "📷 Snap a meal"));

    // quick exercise
    const eType = h("input.dl-text", { placeholder: "Walk, yoga, gym…", "aria-label": "Exercise", maxlength: 200 });
    const eMin = num("", { label: "Minutes", unit: "min", step: 5, max: 1440 });
    const exMin = exs.reduce((a, x) => a + (x.minutes || 0), 0);
    const exCard = card("exercise", "🏃", "Exercise", "exercise",
      exs.length ? h("small.muted", `${Math.round(exMin)} min: ${exs.slice(-3).map((x) => x.type).join(", ")}`) : null,
      h("div.dl-row", eType, eMin, h("button.btn.small", { type: "button", onclick: () => {
        const m = Number(eMin.value); if (!eType.value.trim() || !(m > 0)) { toast("What and for how long?"); return; }
        save([{ kind: "exercise", data: { type: eType.value.trim(), minutes: m } }], "Nice work!");
      } }, "Add")));

    // weight
    const kg = num(weight?.kg, { label: "Weight in kg", unit: "kg", step: 0.1, max: 700 });
    const weightCard = card("weight", "⚖️", "Weight", "weight",
      h("div.dl-row", kg, h("small", "kg"), h("button.btn.small" + (weight ? ".ghost" : ""), { type: "button", onclick: () => {
        const v = Number(kg.value); if (!(v > 0)) { kg.focus(); return; }
        save([{ kind: "weight", id: weight?.id, data: { kg: v } }], "Weight saved");
      } }, weight ? "Update" : "Save")));

    // medicines taken
    const takenFor = (m, slot) => doses.find((x) => x.medicine === m.id && (x.slot || "") === slot);
    const medCard = dueMeds.length ? card("meds", "💊", "Medicines", "health",
      h("ul.dl-list", dueMeds.flatMap((m) => (m.times?.length ? m.times : [""]).map((slot) => {
        const t = takenFor(m, slot);
        return h("li", h("span.grow", `${m.name}${slot ? ` · ${slot}` : ""}`), t ? h("small.dl-ok", t.status === "skipped" ? "Skipped" : "Taken ✓")
          : h("button.btn.small", { type: "button", onclick: () => save([{ kind: "dose", data: { medicine: m.id, name: m.name, slot, at: Math.floor(Date.now() / 1000), status: "taken" } }], `${m.name}: taken`) }, "Taken"));
      })))) : null;

    // symptoms
    let sym = new Set(symptom?.symptoms || []);
    const symCard = card("symptom", "🤒", "Symptoms", "health",
      h("div.chips", SYMPTOMS.map((s) => h("button.chip.small" + (sym.has(s) ? ".on" : ""), { type: "button", "aria-pressed": String(sym.has(s)), onclick: () => {
        sym.has(s) ? sym.delete(s) : sym.add(s);
        save([{ kind: "symptom", id: symptom?.id, data: { symptoms: [...sym], at: symptom?.at ?? Math.floor(Date.now() / 1000) } }]);
      } }, s))));

    // period (only when you track it)
    const cycleCard = tracking ? card("cycle", "🌸", "Period", "period",
      h("div.chips", FLOWS.map(([k, l]) => h("button.chip.small" + (cycle?.flow === k ? ".on" : ""), { type: "button", "aria-pressed": String(cycle?.flow === k), onclick: () => {
        save([{ kind: "cycle", id: cycle?.id, data: { flow: cycle?.flow === k ? "" : k } }]);
      } }, l)))) : null;

    // habits checklist
    const habits = (d.habits || []).filter((x) => !x.paused);
    const habitCard = card("habits", "🔥", "Habits", "habits",
      habits.length ? h("ul.dl-list", habits.map((x) => h("li", h("label.dl-check", h("input", { type: "checkbox", checked: x.done, onchange: (e) => save([{ kind: "habit", id: x.id, done: e.target.checked }]) }),
        h("span", `${x.emoji} ${x.name}`)))))
        : h("small.muted", "No habits yet. ", h("a", { href: toolPath("habits") }, "Start one")));

    // a one-line note, or a voice note
    const note = h("input.dl-text", { placeholder: "One line about today…", "aria-label": "A note about today", maxlength: 500 });
    const noteCard = card("note", "📝", "Note", "memos",
      notes.length ? h("ul.dl-list", notes.slice(-3).map((x) => h("li", h("small", x.title || (x.text || "").slice(0, 120))))) : null,
      h("div.dl-row", note, h("button.btn.small", { type: "button", onclick: () => {
        if (!note.value.trim()) { note.focus(); return; }
        save([{ kind: "memo", data: { text: note.value.trim(), private: true } }], "Noted");
      } }, "Save")),
      h("a.btn.small.ghost", { href: toolPath("voice") }, "Voice note"));

    const count = daySummary(d).length;
    box.replaceChildren(
      compact ? null : h("p.muted.dl-sum", count ? `${count} check-in${count === 1 ? "" : "s"} so far` : "Nothing logged yet. Tap anything below."),
      h("div.dl-grid", moodCard, waterCard, sleepCard, foodCard, exCard, weightCard, medCard, symCard, cycleCard, habitCard, noteCard));
  }
  load();
  // someone (you on another device, or a tool) changed a check-in: draw the day again
  let t = 0;
  const off = bus.on("items", ({ kind } = {}) => {
    if (!box.isConnected) { if (d) off(); return; }
    if (busy || !LOG_KINDS.includes(kind)) return;
    clearTimeout(t); t = setTimeout(load, 400);
  });
  return box;
}

/** The Daily Log page: one day, with the days before and after a tap away. */
export function logPage(view, params = []) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(params[0] || "") ? params[0] : dayKey();
  const shift = (n) => dayKey(new Date(fromKey(day).getTime() + n * 864e5 + 3 * 36e5));
  const isToday = day >= dayKey();
  view.append(
    h("div.row.between.dl-nav",
      h("a.btn.small.ghost", { href: `#/life/log/${shift(-1)}`, "aria-label": "The day before" }, icon("back")),
      h("h2.section-title", niceDay(day)),
      isToday ? h("span.btn.small.ghost", { "aria-hidden": "true", style: { visibility: "hidden" } }, icon("chevron")) : h("a.btn.small.ghost", { href: `#/life/log/${shift(1)}`, "aria-label": "The day after" }, icon("chevron"))),
    dailyLog(day));
}

/** The last days at a glance, for Wellbeing: tap one to open it. */
export function logHistory(days = 7) {
  const list = h("ul.list.card.dl-history");
  const box = h("section", h("div.row.between", h("h2.section-title", "Daily Log"), h("a.btn.small", { href: "#/life/log" }, "Log today")), list);
  const keys = Array.from({ length: days }, (_, i) => dayKey(new Date(Date.now() - i * 864e5)));
  list.append(...keys.map((k) => {
    const sum = h("small.muted", "…");
    const paint = (d) => { const s = daySummary(d); sum.textContent = s.length ? s.join("  ") : "Nothing logged"; };
    getDaySwr(k, paint).then(paint).catch(() => { sum.textContent = ""; });
    return h("li", h("a.dl-day", { href: `#/life/log/${k}` }, h("b", niceDay(k)), sum));
  }));
  return box;
}
