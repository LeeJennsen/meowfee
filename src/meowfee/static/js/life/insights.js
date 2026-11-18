// life/insights — the two of you in numbers, side by side, over a chosen period.
// On your own: your numbers, plainly, with no empty partner column.
import { h, api, store, money, fromKey, bars, initial, loadItems, dayKey } from "../core.js";
import { daysBack, avg, round, correlation } from "./kit.js";
import { waterGoal, mlOf } from "./water.js";
import { MOODS } from "../data.js";
import { single } from "../app/solo.js";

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
  ["spent", "Spent", (v) => money(v || 0)],
  ["messages", "Messages sent", (v) => (v ?? 0).toLocaleString()],
  ["nudges", "Nudges sent", (v) => v ?? 0],
  ["photos", "Photos added", (v) => v ?? 0],
  ["entries", "Diary & letters", (v) => v ?? 0],
];

export async function insights(_, state, draw) {
  state.days ||= 30;
  const data = await api(`/api/insights?days=${state.days}`);
  const me = data.people[String(store.me.id)] || {};
  const them = data.people[String(store.partner?.id)] || {};
  const name = (store.partner?.display_name ?? "your partner");
  const t = data.totals;
  const msgs = data.series.reduce((s, x) => s + x.messages, 0);
  const period = RANGES.find((r) => r[0] === state.days)[1].toLowerCase();
  const ranges = h("div.chips.range", RANGES.map(([d, l]) => h("button.chip" + (state.days === d ? ".on" : ""), { onclick: () => { state.days = d; draw(); } }, l)));

  if (single()) {
    // Fewer, clearer numbers: wellbeing first, then your period at a glance; the rest folded away.
    const mine = ROWS.filter(([k]) => !["messages", "nudges"].includes(k));
    return h("div", ranges,
      await wellbeing(state.days),
      h("h2.section-title", `Your ${period}`),
      h("div.card", h("ul.list.kv-list", mine.slice(0, 6).map(([key, label, fmt]) => h("li", h("span.grow", label), h("b", fmt(me[key])))))),
      h("details.more-card", h("summary", "More numbers"),
        h("div.card", h("ul.list.kv-list", mine.slice(6).map(([key, label, fmt]) => h("li", h("span.grow", label), h("b", fmt(me[key])))))),
        h("h2.section-title", "Moods"), h("div.card", moodGrid(data)),
        h("h2.section-title", "All time"),
        h("div.totals", [[t.photos, "photos", "📸"], [t.moments, "moments", "🌱"], [t.events, "plans", "📅"], [t.diary, "diary entries", "📔"]]
          .map(([n, l, e]) => h("div", h("span", e), h("b", (n || 0).toLocaleString()), h("small", l))))),
      exportCard());
  }

  return h("div",
    ranges,

    h("section.card.insight-hero",
      h("div", h("b", data.together_streak), h("small", data.together_streak === 1 ? "day you've both checked in" : "days in a row you've both checked in")),
      h("div", h("b", msgs.toLocaleString()), h("small", `messages this ${period}`))),

    await wellbeing(state.days),
    h("h2.section-title", "You and " + name),
    h("div.card.compare",
      h("div.compare-head", h("span.avatar.sm", store.me.profile?.emoji || initial(store.me)), h("span.grow"), h("span.avatar.sm.you", store.partner?.profile?.emoji || initial(store.partner))),
      ROWS.map(([key, label, fmt, cap]) => {
        const a = me[key] ?? 0, b = them[key] ?? 0;
        const top = cap || Math.max(1, a, b);
        return h("div.compare-row",
          h("b.a", fmt(me[key])),
          h("div.mid", h("small", label),
            h("div.duo", h("i.a", { style: { width: `${Math.min(100, (100 * a) / top)}%` } }), h("i.b", { style: { width: `${Math.min(100, (100 * b) / top)}%` } }))),
          h("b.b", fmt(them[key])));
      }),
      h("small.muted", `Only what ${name} shares is counted for them.`)),

    h("h2.section-title", "Moods"),
    h("div.card", moodGrid(data)),

    h("h2.section-title", "Messages"),
    h("div.card", bars(bucket(data.series, state.days), { fmt: (v) => v })),

    h("h2.section-title", "All time"),
    h("div.totals",
      [[t.messages, "messages", "💬"], [t.photos, "photos", "📸"], [t.moments, "moments", "💞"], [t.events, "plans", "📅"], [t.letters, "letters", "💌"], [t.diary, "diary entries", "📔"]]
        .map(([n, l, e]) => h("div", h("span", e), h("b", (n || 0).toLocaleString()), h("small", l)))),

    exportCard());
}

function exportCard() {
  return [h("h2.section-title", "Take your data with you"),
    h("div.card",
      h("p.muted", "Download any tracker as a spreadsheet (CSV). Opens in Excel, Numbers or Google Sheets."),
      h("div.chips", { style: { flexWrap: "wrap" } },
        [["expense", "💰 Budget"], ["food", "🍱 Food"], ["exercise", "🏃 Exercise"], ["sleep", "😴 Sleep"], ["weight", "⚖️ Weight"], ["mood", "🌈 Moods"], ["event", "📅 Calendar"], ["moment", "💞 Story"]]
          .map(([k, l]) => h("a.chip", { href: `/api/export/${k}.csv`, download: `meowfee-${k}.csv` }, l))))];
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
  say(together > 0, `You worked out together ${together} time${together > 1 ? "s" : ""}. 💞`);
  const tile = (n, w) => h("div.wb", h("small", n), h("b", w.score != null ? `${w.score}` : "—"), h("div.progress.thin.good", h("i", { style: { width: `${w.score || 0}%` } })),
    h("small.muted", [w.sleep != null ? `😴 ${round(w.sleep, 1)}h` : null, w.water != null ? `💧 ${round(w.water / 1000, 1)}L` : null, `🏃 ${Math.round(w.ex * 7)} min/wk`, w.mood != null ? `🙂 ${round(w.mood, 1)}` : null].filter(Boolean).join(" · ")));
  return h("section.card",
    h("h3", "🌿 Wellbeing"),
    h("div.wb-row", tile("You", me), them ? tile((store.partner?.display_name ?? "your partner"), them) : null),
    h("small.muted", "Out of 100: sleep, water and activity against your own goals, plus mood. Needs at least two of them logged."),
    notes.length ? h("ul.wb-notes", notes.map((t) => h("li", t))) : h("p.muted", "Keep logging and Meowfee will point out what's changing."));
}
