// life/moods — how you've both been feeling: check in here (or from Home)
// with feelings, what affected it and a note; month calendars for each of
// you; a 30-day trend; which factors come with better or worse days; how
// mood relates to your sleep and exercise; and a gentle "check on them"
// when your partner has had a couple of low days.
import { h, store, loadItems, addItem, saveItem, dayKey, dateLabel, sheet, toast, fail } from "../core.js";
import { MOODS } from "../data.js";
import { sendNudge } from "../app.js";
import { mine, itemDay } from "./common.js";
import { daysBack, avg, round, tile, lineChart, heatmap, monthNav, correlation, addDays, trend, multiChips } from "./kit.js";

export const FEELINGS = ["Grateful", "Happy", "Calm", "Excited", "Proud", "Loved", "Tired", "Stressed", "Anxious", "Lonely", "Frustrated", "Sad", "Bored", "Overwhelmed"];
export const FACTORS = ["Work", "Sleep", "Health", "Us", "Family", "Friends", "Money", "Exercise", "Food", "Weather", "Hobbies", "Faith", "Studies", "News"];
const scoreOf = (x) => x.score || MOODS.find((m) => m[0] === x.emoji)?.[2] || 3;
// One mood per person per day (the latest check-in that day).
const dayMoods = (all, pred) => { const out = {}; for (const x of all.filter(pred)) { const k = x.day; if (!out[k] || (x.updated_at || 0) > (out[k].updated_at || 0)) out[k] = x; } return out; };

export async function moods(_, state, draw) {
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

  return h("div.life-tool.moods",
    h("section.card.center",
      h("h3", me[today] ? `Today: ${me[today].emoji} ${me[today].label || ""}` : "How are you feeling?"),
      h("div.chips", { style: { justifyContent: "center" } }, MOODS.map(([e, l]) => h("button.chip" + (me[today]?.emoji === e ? ".on" : ""), { onclick: () => checkIn(me[today], e, l) }, `${e} ${l}`))),
      me[today] ? h("button.btn.small.ghost", { onclick: () => checkIn(me[today], me[today].emoji, me[today].label) }, "Add feelings, what affected it, a note") : null),
    theirLow ? h("div.rate-alert", h("span", `💛 ${p} has felt low two days running.`), h("button.btn.small", { onclick: () => sendNudge("🫂", "Thinking of you. Want to talk?") }, "Check on them")) : null,
    h("div.kpis",
      tile("Your 2 weeks", myAvg ? `${round(myAvg, 1)} / 5` : "—", trend(myAvg, myPrev, { d: 1 })),
      tile(`${p}'s 2 weeks`, theirAvg ? `${round(theirAvg, 1)} / 5` : "—", them[today] ? `today ${them[today].emoji}` : "no check-in today"),
      tile("Check-ins (30 days)", `${daysBack(30).filter((k) => me[k]).length}`, "keep going daily for better patterns"),
      tile("Sleep and mood", rSleep == null ? "—" : rSleep > 0.3 ? "Linked 😴" : rSleep < -0.3 ? "Opposite" : "Not much", rSleep == null ? "needs more nights + check-ins" : `correlation ${round(rSleep, 2)}`)),
    h("section.card", h("h3", "Last 30 days"),
      lineChart([daysBack(30).map((k) => [k, me[k] ? scoreOf(me[k]) : null]), ...(store.partner ? [daysBack(30).map((k) => [k, them[k] ? scoreOf(them[k]) : null])] : [])],
        { min: 1, max: 5, fmt: (v) => String(round(v, 0)), labels: ["You", store.partner?.display_name].filter(Boolean) })),
    factorStats.length || exDiff != null ? h("section.card", h("h3", "What goes with better days"),
      h("ul.list", [...factorStats.slice(0, 3), ...factorStats.slice(-3).filter((x) => !factorStats.slice(0, 3).includes(x))].map((s) => h("li", h("div.grow", h("b", s.f), h("small.muted", ` · ${s.n} days`)),
        h("b." + (s.diff >= 0 ? "up" : "down"), `${s.diff >= 0 ? "+" : ""}${round(s.diff, 1)}`))),
        exDiff != null ? h("li", h("div.grow", h("b", "Days you exercised"), h("small.muted", ` · ${exDays.length} days`)), h("b." + (exDiff >= 0 ? "up" : "down"), `${exDiff >= 0 ? "+" : ""}${round(exDiff, 1)}`)) : null),
      h("small.muted", "Your average mood on those days compared with your usual. A pattern, not proof.")) : null,
    h("section.card", monthNav(state, "moodMonth", draw),
      h("small.muted", "You"), heatmap(state.moodMonth, (k) => level(me[k]), { emoji: (k) => me[k]?.emoji, title: (k) => (me[k] ? [me[k].label, ...(me[k].feelings || [])].filter(Boolean).join(", ") : ""), onPick: (k) => me[k] && detail(me[k]) }),
      store.partner ? [h("small.muted", { style: { display: "block", marginTop: "10px" } }, p), heatmap(state.moodMonth, (k) => level(them[k]), { emoji: (k) => them[k]?.emoji, onPick: (k) => them[k] && detail(them[k]) })] : null),
    allMine.some((x) => x.note) ? h("section.card", h("h3", "Notes"), h("ul.list", allMine.filter((x) => x.note).sort((a, b) => b.day.localeCompare(a.day)).slice(0, 8).map((x) =>
      h("li", h("span.tx-i", x.emoji), h("div.grow", h("small.muted", dateLabel(x.day)), h("br"), x.note))))) : null);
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
