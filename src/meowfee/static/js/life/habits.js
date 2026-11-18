// life/habits — habits on your schedule: every day, chosen weekdays, or a
// number of times a week; together or just you. Streaks that respect the
// schedule, best streak, 30-day completion, a month heatmap you can tap to
// fix a missed day, a daily reminder, and pause.
import { h, store, fail, formSheet, confirmBox, loadItems, addItem, saveItem, removeItem, dayKey, fromKey, burst, toast } from "../core.js";
import { empty, fab, mine } from "./common.js";
import { addDays, daysBack, heatmap, monthNav, tile } from "./kit.js";
import { GOOD_HABITS, BAD_HABITS } from "./suggest.js";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const wd = (k) => (fromKey(k).getDay() + 6) % 7; // 0 = Monday
const monday = (k) => addDays(k, -wd(k));
const due = (hb, k) => (hb.schedule === "days" ? (hb.days || []).includes(wd(k)) : true);

// Streak in the habit's own unit: days (daily / weekdays) or weeks (N a week).
export function habitStreak(hb, done) {
  const set = new Set(done), today = dayKey();
  if (hb.schedule === "weekly") {
    const need = hb.times || 3, count = (wk) => daysBack(7, addDays(wk, 6)).filter((k) => set.has(k)).length;
    let n = 0, wk = monday(today);
    if (count(wk) >= need) n++;
    wk = addDays(wk, -7);
    while (count(wk) >= need && n < 520) { n++; wk = addDays(wk, -7); }
    return { n, unit: "week" };
  }
  let n = 0, k = today, guard = 0;
  if (due(hb, k) && !set.has(k)) k = addDays(k, -1); // today not done yet doesn't break it
  while (guard++ < 1000) {
    if (!due(hb, k)) { k = addDays(k, -1); continue; }
    if (!set.has(k)) break;
    n++; k = addDays(k, -1);
  }
  return { n, unit: "day" };
}
function bestRun(hb, done) {
  const set = new Set(done);
  if (!done.length) return 0;
  let best = 0, run = 0;
  const first = [...done].sort()[0];
  for (let k = hb.schedule === "weekly" ? monday(first) : first; k <= dayKey(); k = addDays(k, hb.schedule === "weekly" ? 7 : 1)) {
    if (hb.schedule === "weekly") { const c = daysBack(7, addDays(k, 6)).filter((d) => set.has(d)).length; run = c >= (hb.times || 3) ? run + 1 : 0; }
    else if (due(hb, k)) run = set.has(k) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}
function completion(hb, done) {
  const set = new Set(done), days = daysBack(30);
  if (hb.schedule === "weekly") { const weeks = [0, 1, 2, 3].map((i) => addDays(monday(dayKey()), -7 * (i + 1))); const met = weeks.filter((w) => daysBack(7, addDays(w, 6)).filter((k) => set.has(k)).length >= (hb.times || 3)).length; return met / weeks.length; }
  const sched = days.filter((k) => due(hb, k) && k < dayKey());
  return sched.length ? sched.filter((k) => set.has(k)).length / sched.length : 0;
}
const plan = (hb) => (hb.schedule === "days" ? (hb.days || []).map((d) => WEEKDAYS[d]).join(", ") : hb.schedule === "weekly" ? `${hb.times || 3}× a week` : "every day");

export async function habits(_, state, draw) {
  const all = await loadItems("habit");
  const today = dayKey(), p = store.partner?.display_name || "Partner";
  const live = all.filter((x) => !x.paused), paused = all.filter((x) => x.paused);
  const doneOf = (hb, uid) => hb.done?.[uid] || [];
  const toggle = async (hb, k = today) => {
    const set = new Set(doneOf(hb, store.me.id)), on = !set.has(k);
    on ? set.add(k) : set.delete(k);
    await saveItem("habit", hb.id, { done: { ...(hb.done || {}), [store.me.id]: [...set].sort().slice(-800) } }).catch(fail);
    if (on && k === today) burst(hb.emoji || "🔥", 6);
  };
  const dueToday = live.filter((hb) => due(hb, today) && (hb.together !== false || mine(hb)));
  const doneToday = dueToday.filter((hb) => doneOf(hb, store.me.id).includes(today)).length;
  const open = all.find((x) => String(x.id) === state.openHabit);
  if (open) return detail(open, state, draw, toggle, doneOf);

  return h("div.life-tool.habits",
    live.length ? h("div.kpis",
      tile("Today", `${doneToday} / ${dueToday.length}`, doneToday === dueToday.length && dueToday.length ? "all done 🎉" : "habits due"),
      tile("Best current streak", `🔥 ${Math.max(0, ...live.map((hb) => habitStreak(hb, doneOf(hb, store.me.id)).n))}`),
      tile("30-day completion", `${Math.round(100 * (live.reduce((t, hb) => t + completion(hb, doneOf(hb, store.me.id)), 0) / live.length))}%`, "on scheduled days")) : null,
    live.length ? live.map((hb) => {
      const shared = hb.together !== false, mineDone = doneOf(hb, store.me.id), theirs = doneOf(hb, store.partner?.id);
      const s1 = habitStreak(hb, mineDone), s2 = habitStreak(hb, theirs), isDue = due(hb, today), doneNow = mineDone.includes(today);
      const thisWeek = hb.schedule === "weekly" ? daysBack(7, addDays(monday(today), 6)).filter((k) => mineDone.includes(k)).length : null;
      return h("section.card.habit",
        h("div.row", h("span.habit-e", hb.emoji || "🔥"),
          h("div.grow", { onclick: () => { state.openHabit = String(hb.id); draw(); }, style: { cursor: "pointer" } },
            h("b", hb.name), h("br"),
            h("small.muted", [plan(hb), `you ${s1.n}🔥`, shared && store.partner ? `${p} ${s2.n}🔥` : null, thisWeek != null ? `${thisWeek}/${hb.times || 3} this week` : null, hb.remind ? `🔔 ${hb.remind}` : null].filter(Boolean).join(" · "))),
          isDue ? h("button.btn.small" + (doneNow ? "" : ".ghost"), { onclick: () => toggle(hb) }, doneNow ? "Done ✓" : "Mark done") : h("small.muted", "rest day")),
        h("div.habit-week", h("span"), daysBack(7).map((k) => h("small", fromKey(k).toLocaleDateString([], { weekday: "narrow" }))),
          h("small", "You"), daysBack(7).map((k) => h("button.hb-dot" + (mineDone.includes(k) ? ".on" : due(hb, k) ? "" : ".rest"), { onclick: () => toggle(hb, k), "aria-label": `${k} ${mineDone.includes(k) ? "done" : "not done"}` })),
          shared && store.partner ? [h("small", p.slice(0, 6)), daysBack(7).map((k) => h("span.hb-dot.them" + (theirs.includes(k) ? ".on" : due(hb, k) ? "" : ".rest")))] : null));
    }) : empty("🔥", store.partner ? "Build a habit together: read, walk, drink water, no phones at dinner…" : "Build a habit: read, walk, drink water, sleep earlier…"),
    paused.length ? h("details.card", h("summary", `Paused (${paused.length})`), h("ul.list", paused.map((hb) => h("li", h("div.grow", `${hb.emoji || "🔥"} ${hb.name}`), h("button.btn.small.ghost", { onclick: () => saveItem("habit", hb.id, { paused: false }).catch(fail) }, "Resume"))))) : null,
    habitIdeas(all),
    fab(() => habitForm()));
}

// One tap to start a suggested habit (good ones to build, bad ones to break).
function habitIdeas(all) {
  const have = new Set(all.map((x) => x.name.toLowerCase()));
  const add = (emoji, name) => addItem("habit", { name, emoji, schedule: "daily", together: false }).then(() => toast(`Started: ${name}`)).catch(fail);
  const chips = (list) => h("div.chips", list.filter(([, n]) => !have.has(n.toLowerCase())).map(([e, n]) => h("button.chip", { onclick: () => add(e, n) }, `+ ${e} ${n}`)));
  return h("details.card.suggest", h("summary", h("b", "💡 Habit ideas")),
    h("small.muted", "Good habits to build:"), chips(GOOD_HABITS),
    h("small.muted", "Bad habits to break (tick the days you managed it):"), chips(BAD_HABITS));
}

function detail(hb, state, draw, toggle, doneOf) {
  const mineDone = doneOf(hb, store.me.id), theirs = doneOf(hb, store.partner?.id), set = new Set(mineDone);
  const s = habitStreak(hb, mineDone);
  return h("div.life-tool.habits",
    h("button.btn.small.ghost", { onclick: () => { state.openHabit = null; draw(); } }, "‹ All habits"),
    h("section.card.center", h("div", { style: { fontSize: "2.4rem" } }, hb.emoji || "🔥"), h("h2", hb.name), h("small.muted", `${plan(hb)}${hb.together !== false ? " · together" : " · just you"}${hb.remind ? ` · 🔔 ${hb.remind}` : ""}`), hb.note ? h("p", hb.note) : null),
    h("div.kpis",
      tile("Streak", `🔥 ${s.n} ${s.unit}${s.n === 1 ? "" : "s"}`),
      tile("Best", `${bestRun(hb, mineDone)} ${s.unit}s`),
      tile("Last 30 days", `${Math.round(completion(hb, mineDone) * 100)}%`, "on scheduled days"),
      tile("All time", `${mineDone.length}`, "times done")),
    h("section.card", monthNav(state, "hbMonth", draw),
      heatmap(state.hbMonth, (k) => (set.has(k) ? 4 : due(hb, k) && k < dayKey() ? 0 : null), { onPick: (k) => k <= dayKey() && toggle(hb, k), title: (k) => (set.has(k) ? "done" : "") }),
      h("small.muted", "Tap a day to mark it done or undo it (for days you forgot to tick).")),
    hb.together !== false && store.partner ? h("p.muted.center", `${(store.partner?.display_name ?? "your partner")}: ${habitStreak(hb, theirs).n} ${habitStreak(hb, theirs).unit}s · ${Math.round(completion(hb, theirs) * 100)}% in 30 days`) : null,
    h("div.row", { style: { gap: "6px" } },
      h("button.btn.ghost.grow", { onclick: () => habitForm(hb) }, "Edit"),
      h("button.btn.ghost.grow", { onclick: async () => { await saveItem("habit", hb.id, { paused: true }).catch(fail); state.openHabit = null; toast("Paused"); } }, "Pause"),
      h("button.btn.line.grow", { onclick: async () => { if (await confirmBox(`Delete “${hb.name}” and its history?`, { danger: true, ok: "Delete" })) { await removeItem("habit", hb.id).catch(fail); state.openHabit = null; } } }, "Delete")));
}

function habitForm(hb = {}) {
  formSheet(hb.id ? "Edit habit" : "New habit", [
    { name: "name", label: "Habit", value: hb.name || "", required: true, placeholder: "Read 10 pages" },
    { name: "emoji", label: "Icon", type: "chips", value: hb.emoji || "🔥", options: ["🔥", "📚", "🚶", "🧘", "💧", "🥗", "📵", "🛏️", "💪", "🙏", "🦷", "💊", "🎸", "✍️"] },
    { name: "schedule", label: "How often", type: "chips", value: hb.schedule || "daily", options: [["daily", "Every day"], ["days", "Some weekdays"], ["weekly", "Times a week"]] },
    ...WEEKDAYS.map((d, i) => ({ name: `d${i}`, label: `On ${d} (for “some weekdays”)`, type: "checkbox", value: (hb.days || [0, 1, 2, 3, 4]).includes(i) })),
    { name: "times", label: "Times a week (for “times a week”)", type: "number", value: hb.times || 3, min: 1, max: 7 },
    ...(store.partner ? [{ name: "together", label: `Together with ${store.partner.display_name}`, type: "checkbox", value: hb.together !== false }] : []),
    { name: "remind", label: "Remind me at (if not done yet)", type: "time", value: hb.remind || "" },
    { name: "note", label: "Why it matters (optional)", value: hb.note || "" },
  ], async (d) => {
    const days = WEEKDAYS.map((_, i) => i).filter((i) => d[`d${i}`]);
    if (d.schedule === "days" && !days.length) { toast("Pick at least one weekday"); return false; }
    const out = { name: d.name, emoji: d.emoji, schedule: d.schedule, days, times: Math.max(1, Math.min(7, Number(d.times) || 3)), together: !!d.together, remind: d.remind || null, note: d.note || "" };
    hb.id ? await saveItem("habit", hb.id, out) : await addItem("habit", { ...out, done: {} });
  });
}
