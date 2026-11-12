// life/insights — the two of you in numbers, side by side, over a chosen period.
import { h, api, store, money, fromKey, bars, initial } from "../core.js";

const RANGES = [[7, "Week"], [30, "Month"], [90, "3 months"], [365, "Year"]];
const MOOD_COLOR = ["", "#9aa7c7", "#b8b0d8", "#f5c6d6", "#f39ab9", "#f0679a"];

// [key, label, format, higher-is-better-ish hint for the bar scale]
const ROWS = [
  ["mood_avg", "Average mood", (v) => (v == null ? "—" : `${v.toFixed(1)} / 5`), 5],
  ["checkins", "Mood check-ins", (v) => v ?? 0],
  ["sleep_avg", "Sleep per night", (v) => (v == null ? "—" : `${v.toFixed(1)} h`), 10],
  ["exercise_min", "Active minutes", (v) => (v ?? 0).toLocaleString()],
  ["workouts", "Workouts", (v) => v ?? 0],
  ["water_avg", "Water per day", (v) => (v == null ? "—" : `${v.toFixed(1)} 💧`)],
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
  const them = data.people[String(store.partner.id)] || {};
  const name = store.partner.display_name;
  const t = data.totals;
  const msgs = data.series.reduce((s, x) => s + x.messages, 0);

  return h("div",
    h("div.chips.range", RANGES.map(([d, l]) => h("button.chip" + (state.days === d ? ".on" : ""), { onclick: () => { state.days = d; draw(); } }, l))),

    h("section.card.insight-hero",
      h("div", h("b", data.together_streak), h("small", data.together_streak === 1 ? "day you've both checked in" : "days in a row you've both checked in")),
      h("div", h("b", msgs.toLocaleString()), h("small", `messages this ${RANGES.find((r) => r[0] === state.days)[1].toLowerCase()}`))),

    h("h2.section-title", "You and " + name),
    h("div.card.compare",
      h("div.compare-head", h("span.avatar.sm", store.me.profile?.emoji || initial(store.me)), h("span.grow"), h("span.avatar.sm.you", store.partner.profile?.emoji || initial(store.partner))),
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

    h("h2.section-title", "Take your data with you"),
    h("div.card",
      h("p.muted", "Download any tracker as a spreadsheet (CSV). Opens in Excel, Numbers or Google Sheets."),
      h("div.chips", { style: { flexWrap: "wrap" } },
        [["expense", "💰 Budget"], ["food", "🍱 Food"], ["exercise", "🏃 Exercise"], ["sleep", "😴 Sleep"], ["weight", "⚖️ Weight"], ["mood", "🌈 Moods"], ["event", "📅 Calendar"], ["moment", "💞 Story"]]
          .map(([k, l]) => h("a.chip", { href: `/api/export/${k}.csv`, download: `voi-${k}.csv` }, l)))));
}

// One square per day per person, coloured by mood score.
function moodGrid(data) {
  const days = data.series.slice(-Math.min(data.series.length, 35));
  const row = (uid, label) => h("div.mood-row", h("small", label), h("div.mood-cells", days.map((d) => {
    const s = d.moods[String(uid)];
    return h("i", { title: `${fromKey(d.day).toLocaleDateString()}: ${s ? `${s}/5` : "no check-in"}`, style: { background: s ? MOOD_COLOR[s] : "var(--paper-2)" } });
  })));
  return h("div", row(store.me.id, "You"), row(store.partner.id, store.partner.display_name),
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
