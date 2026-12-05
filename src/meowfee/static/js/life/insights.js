// life/insights — the two of you in numbers, side by side, over a chosen period.
// On your own: your numbers, plainly, with no empty partner column.
import { h, store, money, fromKey, bars, dayKey } from "../core.js";
import { daysBack, avg, round, correlation } from "./kit.js";
import { waterGoal, mlOf } from "./water.js";
import { MOODS } from "../data.js";
import { single } from "../app/solo.js";
import { toolPage, sectionKey, keep, card, list, row, stats, stat, segmented, disclosure } from "../ui/kit.js";
import { avatarFill } from "../app/layout.js";
import { tapProfile } from "../app/profile.js";
import { spendBetween } from "./money/shared.js";
import { loadItems } from "../ui/items.js";
import { api } from "../application/remote.js";

// Overview (wellbeing, you and your partner) · Trends (moods, messages) · Data (all time, export). See ui/kit.js.
const SECTIONS = [
  { key: "overview", label: "Overview", icon: "insights", cat: "us" },
  { key: "trends", label: "Trends", icon: "report", cat: "us" },
  { key: "data", label: "Data", icon: "download", cat: "us" },
];

const RANGES = [[7, "Week"], [30, "Month"], [90, "3 months"], [365, "Year"]];
const MOOD_COLOR = ["", "#9aa7c7", "#b8b0d8", "#f5c6d6", "#f39ab9", "#f0679a"];

// [key, label, format, higher-is-better-ish hint for the bar scale]
const ROWS = [
  ["mood_avg", "Average mood", (v) => (v == null ? "—" : `${v.toFixed(1)} / 5`), 5],
  ["checkins", "Mood check-ins", (v) => v ?? 0],
  ["sleep_avg", "Sleep per night", (v) => (v == null ? "—" : `${v.toFixed(1)} h`), 10],
  ["exercise_min", "Active minutes", (v) => (v ?? 0).toLocaleString()],
  ["workouts", "Workouts", (v) => v ?? 0],
  ["water_avg", "Water per day", (v) => (v == null ? "—" : `${v.toFixed(1)} L`), 3],
  ["kcal_avg", "Calories per day", (v) => (v == null ? "—" : v.toLocaleString())],
  ["spent", "Spent (your share)", (v) => money(v || 0)],
  ["messages", "Messages sent", (v) => (v ?? 0).toLocaleString()],
  ["nudges", "Nudges sent", (v) => v ?? 0],
  ["photos", "Photos added", (v) => v ?? 0],
  ["entries", "Diary & letters", (v) => v ?? 0],
];

export async function insights(params, state, draw) {
  keep("insights", state, ["days"]);
  state.days ||= 30;
  const range = daysBack(state.days);
  const [data, spend] = await Promise.all([api(`/api/insights?days=${state.days}`), spendBetween(range[0], range[range.length - 1]).catch(() => null)]);
  // Spending the way Money counts it (your currency, your share), not a raw sum of amounts.
  const me = { ...(data.people[String(store.me.id)] || {}), ...(spend ? { spent: spend.me } : {}) };
  const them = { ...(data.people[String(store.partner?.id)] || {}), ...(spend ? { spent: spend.partner } : {}) };
  const name = (store.partner?.display_name ?? "your partner");
  const t = data.totals;
  const msgs = data.series.reduce((s, x) => s + x.messages, 0);
  const period = RANGES.find((r) => r[0] === state.days)[1].toLowerCase();
  const ranges = segmented(RANGES.map(([d, l]) => [d, l]), state.days, (d) => { state.days = d; draw(); }, { label: "Period", small: true });
  const key = sectionKey(params, SECTIONS);
  const solo = single();
  const kv = (rows) => list(rows.map(([k, label, fmt]) => row({ title: label, value: fmt(me[k]) })));
  const totals = solo ? [[t.photos, "Photos", "photos"], [t.moments, "Moments", "story"], [t.events, "Plans", "calendar"], [t.diary, "Diary entries", "diary"]]
    : [[t.messages, "Messages", "chat"], [t.photos, "Photos", "photos"], [t.moments, "Moments", "story"], [t.events, "Plans", "calendar"], [t.letters, "Letters", "letters"], [t.diary, "Diary entries", "diary"]];

  const overview = async () => {
    if (solo) {
      // Fewer, clearer numbers: wellbeing first, then your period at a glance; the rest folded away.
      const mine = ROWS.filter(([k]) => !["messages", "nudges"].includes(k));
      return [ranges, await wellbeing(state.days),
        card({ title: `Your ${period}`, icon: "report" }, kv(mine.slice(0, 6))),
        disclosure("More numbers", { icon: "more" }, kv(mine.slice(6)))];
    }
    return [ranges,
      stats([stat("Check-in streak", `${data.together_streak} days`, { icon: "heart", sub: "both of you checked in" }), stat("Messages", msgs.toLocaleString(), { icon: "chat", sub: `this ${period}` })]),
      await wellbeing(state.days),
      card({ title: "You and " + name, icon: "users", cls: "compare" },
        h("div.compare-head", tapProfile(h("span.avatar.sm", avatarFill(store.me)), "me"), h("span.grow"), tapProfile(h("span.avatar.sm.you", avatarFill(store.partner)), "partner")),
        ROWS.map(([k, label, fmt, cap]) => {
          const a = me[k] ?? 0, b = them[k] ?? 0;
          const top = cap || Math.max(1, a, b);
          return h("div.compare-row",
            h("b.a", fmt(me[k])),
            h("div.mid", h("small", label),
              h("div.duo", h("i.a", { style: { width: `${Math.min(100, (100 * a) / top)}%` } }), h("i.b", { style: { width: `${Math.min(100, (100 * b) / top)}%` } }))),
            h("b.b", fmt(them[k])));
        }),
        h("small.muted", `Only what ${name} shares is counted for them.`))];
  };
  const trends = () => [ranges,
    card({ title: "Moods", icon: "moods" }, moodGrid(data)),
    solo ? null : card({ title: "Messages", icon: "chat" }, bars(bucket(data.series, state.days), { fmt: (v) => v }))];
  const dataPage = () => [
    card({ title: "All time", icon: "sparkle" }, stats(totals.map(([n, l, ic]) => stat(l, (n || 0).toLocaleString(), { icon: ic })))),
    card({ title: "Take your data with you", icon: "download" }, h("p.muted", "Download any tracker as a spreadsheet (CSV). Opens in Excel, Numbers or Google Sheets."),
      list([["expense", "Budget", "budget"], ["food", "Food", "food"], ["exercise", "Exercise", "exercise"], ["sleep", "Sleep", "sleep"], ["weight", "Weight", "weight"], ["mood", "Moods", "moods"], ["event", "Calendar", "calendar"], ["moment", "Story", "story"]]
        .map(([k, l, ic]) => row({ icon: ic, title: l, sub: `meowfee-${k}.csv`, chevron: true, onclick: () => { const a = h("a", { href: `/api/export/${k}.csv`, download: `meowfee-${k}.csv` }); document.body.append(a); a.click(); a.remove(); } })))),
  ];
  return toolPage({ tool: "insights", sections: SECTIONS, current: key, cls: "life-tool insights" }, await { overview, trends, data: dataPage }[key]());
}

// One square per day per person, coloured by mood score.
function moodGrid(data) {
  const days = data.series.slice(-Math.min(data.series.length, 35));
  const row = (uid, label) => h("div.mood-row", h("small", label), h("div.mood-cells", days.map((d) => {
    const s = d.moods[String(uid)];
    return h("i", { title: `${fromKey(d.day).toLocaleDateString()}: ${s ? `${s}/5` : "no check-in"}`, style: { background: s ? MOOD_COLOR[s] : "var(--paper-2)" } });
  })));
  return h("div", row(store.me.id, "You"), store.partner ? row(store.partner.id, store.partner.display_name) : null,
    h("div.mood-legend", h("small", "low"), MOOD_COLOR.slice(1).map((c) => h("i", { style: { background: c } })), h("small", "great")));
}

// Daily counts grouped so the chart always has a readable number of bars.
function bucket(series, days) {
  const size = days <= 7 ? 1 : days <= 30 ? 3 : days <= 90 ? 7 : 30;
  const out = [];
  for (let i = 0; i < series.length; i += size) {
    const chunk = series.slice(i, i + size);
    const d = fromKey(chunk[0].day);
    const label = size === 1 ? d.toLocaleDateString([], { weekday: "narrow" })
      : size === 30 ? d.toLocaleDateString([], { month: "short" }) : `${d.getDate()}/${d.getMonth() + 1}`;
    out.push({ label, a: chunk.reduce((s, x) => s + x.messages, 0) });
  }
  return out.slice(-14);
}

// A wellbeing score for each of you (sleep, water, activity and mood against
// your own goals) and plain-language highlights against the previous period.
async function wellbeing(days) {
  const [moods, sleeps, workouts, waters] = await Promise.all(["mood", "sleep", "exercise", "water"].map((k) => loadItems(k).catch(() => [])));
  const range = daysBack(days), prev = daysBack(days, daysBack(days + 1)[0]);
  const person = (uid, user, keys) => {
    const set = new Set(keys), mine = (x) => x.user_id === uid;
    const sleepGoal = Number(user?.profile?.sleep || 8), exGoal = Number(user?.profile?.ex_goal || 150) / 7, wGoal = waterGoal(user);
    const sl = sleeps.filter((x) => mine(x) && set.has(x.day)).map((x) => x.hours);
    const wa = waters.filter((x) => mine(x) && set.has(x.day)).map(mlOf);
    const ex = workouts.filter((x) => mine(x) && set.has(x.day || dayKey(new Date(x.created_at * 1000)))).reduce((t, x) => t + (x.minutes || 0), 0) / keys.length;
    const mo = moods.filter((x) => mine(x) && set.has(x.day)).map((x) => x.score || MOODS.find((m) => m[0] === x.emoji)?.[2] || 3);
    const parts = [sl.length ? Math.min(1, avg(sl) / sleepGoal) : null, wa.length ? Math.min(1, avg(wa) / wGoal) : null, Math.min(1, ex / exGoal), mo.length ? (avg(mo) - 1) / 4 : null].filter((v) => v != null);
    return { score: parts.length >= 2 ? Math.round(avg(parts) * 100) : null, sleep: sl.length ? avg(sl) : null, water: wa.length ? avg(wa) : null, ex, mood: mo.length ? avg(mo) : null };
  };
  const me = person(store.me.id, store.me, range), mePrev = person(store.me.id, store.me, prev);
  const them = store.partner ? person(store.partner?.id, store.partner, range) : null;
  const notes = [];
  const say = (cond, text) => cond && notes.push(text);
  if (me.sleep != null && mePrev.sleep != null) say(Math.abs(me.sleep - mePrev.sleep) >= 0.25, `You slept ${Math.round(Math.abs(me.sleep - mePrev.sleep) * 60)} min ${me.sleep > mePrev.sleep ? "more" : "less"} a night than the period before.`);
  if (me.water != null && mePrev.water != null) say(Math.abs(me.water - mePrev.water) >= 150, `You drank ${round(Math.abs(me.water - mePrev.water) / 1000, 1)} L a day ${me.water > mePrev.water ? "more" : "less"}.`);
  say(Math.abs(me.ex - mePrev.ex) >= 5, `You were active ${Math.round(Math.abs(me.ex - mePrev.ex) * 7)} min a week ${me.ex > mePrev.ex ? "more" : "less"}.`);
  if (me.mood != null && mePrev.mood != null) say(Math.abs(me.mood - mePrev.mood) >= 0.3, `Your mood is ${me.mood > mePrev.mood ? "up" : "down"} ${round(Math.abs(me.mood - mePrev.mood), 1)} on average.`);
  const sleepBy = Object.fromEntries(sleeps.filter((x) => x.user_id === store.me.id).map((x) => [x.day, x.hours]));
  const r = correlation(moods.filter((x) => x.user_id === store.me.id && range.includes(x.day)).map((x) => [sleepBy[x.day] ?? null, x.score || 3]));
  say(r != null && r > 0.35, "On nights you sleep longer, your mood the next day tends to be better.");
  const together = workouts.filter((x) => x.together && range.includes(x.day)).length;
  say(together > 0, `You worked out together ${together} time${together > 1 ? "s" : ""}.`);
  const tile = (n, w) => h("div.wb", h("small", n), h("b", w.score != null ? `${w.score}` : "—"), h("div.progress.thin.good", h("i", { style: { width: `${w.score || 0}%` } })),
    h("small.muted", [w.sleep != null ? `sleep ${round(w.sleep, 1)}h` : null, w.water != null ? `water ${round(w.water / 1000, 1)}L` : null, `active ${Math.round(w.ex * 7)} min/wk`, w.mood != null ? `mood ${round(w.mood, 1)}` : null].filter(Boolean).join(" · ")));
  return card({ title: "Wellbeing", icon: "sparkle" },
    h("div.wb-row", tile("You", me), them ? tile((store.partner?.display_name ?? "your partner"), them) : null),
    h("small.muted", "Out of 100: sleep, water and activity against your own goals, plus mood. Needs at least two of them logged."),
    notes.length ? h("ul.wb-notes", notes.map((t) => h("li", t))) : h("p.muted", "Keep logging and Meowfee will point out what's changing."));
}
