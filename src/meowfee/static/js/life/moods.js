// life/moods — how you've both been feeling: check in here (or from Home)
// with feelings, what affected it and a note; month calendars for each of
// you; a 30-day trend; which factors come with better or worse days; how
// mood relates to your sleep and exercise; and a gentle "check on them"
// when your partner has had a couple of low days.
import { h, store, dayKey, dateLabel, sheet, toast, fail } from "../core.js";
import { MOODS } from "../data.js";
import { sendNudge } from "../app.js";
import { mine, itemDay } from "./common.js";
import { daysBack, avg, round, lineChart, heatmap, correlation, addDays, trend, multiChips, monthOf } from "./kit.js";
import { toolPage, sectionKey, keep, card, list, row, stats, stat, empty, fab, monthSwitch, banner } from "../ui/kit.js";
import { addItem, loadItems, saveItem } from "../ui/items.js";

// Today (check in, trend) · Patterns (what goes with better days) · Calendar (months, notes). See ui/kit.js.
const SECTIONS = [
  { key: "today", label: "Today", icon: "moods", cat: "words" },
  { key: "patterns", label: "Patterns", icon: "report", cat: "words" },
  { key: "calendar", label: "Calendar", icon: "calendar", cat: "words" },
];

export const FEELINGS = ["Grateful", "Happy", "Calm", "Excited", "Proud", "Loved", "Tired", "Stressed", "Anxious", "Lonely", "Frustrated", "Sad", "Bored", "Overwhelmed"];
export const FACTORS = ["Work", "Sleep", "Health", "Us", "Family", "Friends", "Money", "Exercise", "Food", "Weather", "Hobbies", "Faith", "Studies", "News"];
const scoreOf = (x) => x.score || MOODS.find((m) => m[0] === x.emoji)?.[2] || 3;
// One mood per person per day (the latest check-in that day).
const dayMoods = (all, pred) => { const out = {}; for (const x of all.filter(pred)) { const k = x.day; if (!out[k] || (x.updated_at || 0) > (out[k].updated_at || 0)) out[k] = x; } return out; };

export async function moods(params, state, draw) {
  keep("moods", state, ["moodMonth"]);
  state.moodMonth ||= monthOf();
  const [all, sleeps, workouts] = await Promise.all([loadItems("mood"), loadItems("sleep"), loadItems("exercise")]);
  const me = dayMoods(all, mine), them = dayMoods(all, (x) => !mine(x));
  const today = dayKey(), p = store.partner?.display_name || "Partner";
  const two = daysBack(14), prevTwo = daysBack(14, addDays(today, -14));
  const myAvg = avg(two.map((k) => me[k] && scoreOf(me[k])).filter(Boolean)), myPrev = avg(prevTwo.map((k) => me[k] && scoreOf(me[k])).filter(Boolean));
  const theirAvg = avg(two.map((k) => them[k] && scoreOf(them[k])).filter(Boolean));
  const theirLow = [today, addDays(today, -1)].every((k) => them[k] && scoreOf(them[k]) <= 2);
  // Factors: average mood on days a factor was mentioned vs your overall average.
  const allMine = Object.values(me), overall = avg(allMine.map(scoreOf));
  const factorStats = FACTORS.map((f) => { const xs = allMine.filter((x) => (x.factors || []).includes(f)); return xs.length >= 3 ? { f, n: xs.length, diff: avg(xs.map(scoreOf)) - overall } : null; }).filter(Boolean).sort((a, b) => b.diff - a.diff);
  // Mood vs sleep the night before, and vs exercise that day.
  const sleepBy = Object.fromEntries(sleeps.filter(mine).map((x) => [x.day, x.hours]));
  const exBy = {}; for (const x of workouts.filter(mine)) exBy[itemDay(x)] = (exBy[itemDay(x)] || 0) + (x.minutes || 0);
  const days90 = daysBack(90).filter((k) => me[k]);
  const rSleep = correlation(days90.map((k) => [sleepBy[k] ?? null, scoreOf(me[k])]));
  const exDays = days90.filter((k) => exBy[k] > 0), restDays = days90.filter((k) => !exBy[k]);
  const exDiff = exDays.length >= 4 && restDays.length >= 4 ? avg(exDays.map((k) => scoreOf(me[k]))) - avg(restDays.map((k) => scoreOf(me[k]))) : null;
  const level = (x) => (x ? scoreOf(x) - 1 : null);

  const key = sectionKey(params, SECTIONS);
  const todayPage = () => [
    theirLow ? banner({ icon: "heart", tone: "warn", text: `${p} has felt low two days running.`, action: { label: "Check on them", onclick: () => sendNudge("🫂", "Thinking of you. Want to talk?") } }) : null,
    card({ title: me[today] ? `Today: ${me[today].emoji} ${me[today].label || ""}` : "How are you feeling?", cls: "center" },
      h("div.chips", { style: { justifyContent: "center" } }, MOODS.map(([e, l]) => h("button.chip" + (me[today]?.emoji === e ? ".on" : ""), { onclick: () => checkIn(me[today], e, l) }, `${e} ${l}`)))),
    stats([
      stat("Your 2 weeks", myAvg ? `${round(myAvg, 1)} / 5` : "—", { sub: trend(myAvg, myPrev, { d: 1 }) }),
      ...(store.partner ? [stat(`${p}'s 2 weeks`, theirAvg ? `${round(theirAvg, 1)} / 5` : "—", { sub: them[today] ? `today ${them[today].emoji}` : "no check-in today" })] : []),
      stat("Check-ins (30 days)", `${daysBack(30).filter((k) => me[k]).length}`)]),
    card({ title: "Last 30 days", icon: "report" },
      lineChart([daysBack(30).map((k) => [k, me[k] ? scoreOf(me[k]) : null]), ...(store.partner ? [daysBack(30).map((k) => [k, them[k] ? scoreOf(them[k]) : null])] : [])],
        { min: 1, max: 5, fmt: (v) => String(round(v, 0)), labels: ["You", store.partner?.display_name].filter(Boolean) })),
  ];
  const patternsPage = () => [
    stats([stat("Sleep and mood", rSleep == null ? "—" : rSleep > 0.3 ? "Linked" : rSleep < -0.3 ? "Opposite" : "Not much", { icon: "sleep", sub: rSleep == null ? "needs more nights + check-ins" : `correlation ${round(rSleep, 2)}` })]),
    factorStats.length || exDiff != null ? card({ title: "What goes with better days", icon: "sparkle" },
      list([...factorStats.slice(0, 3), ...factorStats.slice(-3).filter((x) => !factorStats.slice(0, 3).includes(x))].map((s) => row({ title: s.f, sub: `${s.n} days`, value: `${s.diff >= 0 ? "+" : ""}${round(s.diff, 1)}`, tone: s.diff >= 0 ? "in" : "out" })).concat(
        exDiff != null ? [row({ icon: "exercise", cat: "body", title: "Days you exercised", sub: `${exDays.length} days`, value: `${exDiff >= 0 ? "+" : ""}${round(exDiff, 1)}`, tone: exDiff >= 0 ? "in" : "out" })] : [])),
      h("small.muted", "Your average mood on those days compared with your usual. A pattern, not proof."))
      : empty({ icon: "moods", title: "No patterns yet", text: "Check in daily and add what affected your day. Patterns show up after a few days." }),
  ];
  const calendarPage = () => [
    card({ title: "Month", icon: "calendar" }, monthSwitch(state.moodMonth, (k) => { state.moodMonth = k; draw(); }),
      h("small.muted", "You"), heatmap(state.moodMonth, (k) => level(me[k]), { emoji: (k) => me[k]?.emoji, title: (k) => (me[k] ? [me[k].label, ...(me[k].feelings || [])].filter(Boolean).join(", ") : ""), onPick: (k) => me[k] && detail(me[k]) }),
      store.partner ? [h("small.muted", { style: { display: "block", marginTop: "10px" } }, p), heatmap(state.moodMonth, (k) => level(them[k]), { emoji: (k) => them[k]?.emoji, onPick: (k) => them[k] && detail(them[k]) })] : null),
    allMine.some((x) => x.note) ? card({ title: "Notes", icon: "memos" }, list(allMine.filter((x) => x.note).sort((a, b) => b.day.localeCompare(a.day)).slice(0, 8).map((x) =>
      row({ emoji: x.emoji, title: x.note, sub: dateLabel(x.day) })))) : null,
  ];
  return toolPage({ tool: "moods", sections: SECTIONS, current: key, cls: "life-tool moods",
    action: key === "today" && me[today] ? fab({ label: "Add details", icon: "edit", onclick: () => checkIn(me[today], me[today].emoji, me[today].label) }) : null },
    { today: todayPage, patterns: patternsPage, calendar: calendarPage }[key]());
}

function checkIn(existing, emoji, label) {
  const score = MOODS.find((m) => m[0] === emoji)?.[2] || 3;
  sheet(`${emoji} ${label}`, (close) => {
    const feelings = multiChips(FEELINGS, existing?.feelings || []), factors = multiChips(FACTORS, existing?.factors || []);
    const note = h("textarea", { rows: 3, placeholder: "Anything you want to remember about today (optional)" });
    note.value = existing?.note || "";
    return h("div.stack",
      h("small.muted", "Feelings"), feelings,
      h("small.muted", "What affected it"), factors,
      note,
      h("button.btn.block", { onclick: async () => {
        const out = { day: dayKey(), emoji, label, score, feelings: feelings.value, factors: factors.value, note: note.value.trim() };
        try { existing ? await saveItem("mood", existing.id, out) : await addItem("mood", out); toast("Thanks for checking in"); close(); } catch (e) { fail(e); }
      } }, "Save"));
  });
}

function detail(x) {
  sheet(`${x.emoji} ${dateLabel(x.day)}`, () => h("div.stack",
    h("p", h("b", x.label || ""), (x.feelings || []).length ? ` · ${x.feelings.join(", ")}` : ""),
    (x.factors || []).length ? h("p.muted", `Affected by: ${x.factors.join(", ")}`) : null,
    x.note ? h("p", x.note) : h("small.muted", "No note.")));
}
