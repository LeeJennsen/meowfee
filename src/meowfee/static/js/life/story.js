// life/story — your relationship on one timeline: the day you met, the moments
// you add, and the milestones Meowfee counts for you (day 100, 1 year, …).
// On your own it's "My story": your milestones and memories, no anniversary.
import {
  h,
  store,
  fail,
  toast,
  formSheet,
  confirmBox,
  loadItems,
  addItem,
  saveItem,
  removeItem,
  dayKey,
  fromKey,
  daysBetween,
  burst,
} from "../core.js";
import { uploadPhoto, viewPhoto } from "../chat.js";
import { coupleSheet } from "../app.js";
import { empty, fab, who } from "./common.js";
import { single, us } from "../app/solo.js";

const MOMENT_EMOJI = ["💞", "☕", "💋", "🏠", "✈️", "💍", "🐱", "🎂", "🎓", "🌸", "🎬", "🌙"];
const DAY_MARKS = [100, 200, 300, 500, 777, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000];

const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fmtDate = (d) => d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });

export function storyStart() {
  const c = store.couple || {};
  return c.anniversary ? fromKey(c.anniversary) : null;
}

// Years, months and days between two dates, the way people say it.
export function ymd(from, to = new Date()) {
  let y = to.getFullYear() - from.getFullYear(), m = to.getMonth() - from.getMonth(), d = to.getDate() - from.getDate();
  if (d < 0) { m--; d += new Date(to.getFullYear(), to.getMonth(), 0).getDate(); }
  if (m < 0) { y--; m += 12; }
  return { y, m, d };
}

// Every milestone from the start date: day counts and anniversaries.
export function milestones(start, horizonYears = 30) {
  const out = DAY_MARKS.map((n) => ({ key: `d${n}`, date: addDays(start, n), title: `Day ${n.toLocaleString()}`, emoji: n === 100 ? "💯" : n % 1000 === 0 ? "🏆" : "✨", auto: true }));
  for (let y = 1; y <= horizonYears; y++) {
    const date = new Date(start.getFullYear() + y, start.getMonth(), start.getDate());
    out.push({ key: `y${y}`, date, title: y === 1 ? "First anniversary" : `${y} years together`, emoji: y % 5 === 0 ? "👑" : "🎉", auto: true, year: y });
  }
  return out.sort((a, b) => a.date - b.date);
}

export async function story(_, state, draw) {
  const start = storyStart();
  const [moments, photos, events, workouts, letters] = await Promise.all([loadItems("moment"), loadItems("photo").catch(() => []), loadItems("event").catch(() => []),
    loadItems("exercise").catch(() => []), loadItems("letter").catch(() => [])]);
  const today = fromKey(dayKey());
  state.filter ||= "all";

  if (single()) return myStory(moments, photos, events, workouts, letters, state, draw);
  if (!start) {
    return h("div",
      h("div.card.story-hero.center",
        h("div.story-ring", "💞"),
        h("h2", "When did it all start?"),
        h("p.muted", "Add the day you got together. Meowfee will count your days, remind you of anniversaries and mark milestones like day 100."),
        h("button.btn", { onclick: coupleSheet }, "Set our anniversary")),
      momentsOnly(moments, state, draw),
      fab(() => momentForm()));
  }

  const { y, m, d } = ymd(start);
  const total = daysBetween(start, today);
  const all = milestones(start);
  const upcoming = all.filter((x) => x.date >= today).slice(0, 4);
  const reached = all.filter((x) => x.date < today || dayKey(x.date) === dayKey(today));
  const todayMark = all.find((x) => dayKey(x.date) === dayKey(today));
  if (todayMark && !state.celebrated) { state.celebrated = true; setTimeout(() => burst("🎉", 14), 300); }

  const firstPhoto = [...photos].sort((a, b) => a.created_at - b.created_at)[0];
  const entries = [
    ...moments.map((x) => ({ type: "moment", date: fromKey(x.date), item: x })),
    ...reached.map((x) => ({ type: "mark", date: x.date, mark: x })),
    { type: "start", date: start },
    ...(firstPhoto ? [{ type: "photo", date: new Date(firstPhoto.created_at * 1000), item: firstPhoto }] : []),
  ].filter((e) => state.filter === "all" || (state.filter === "moments" ? e.type === "moment" || e.type === "start" : e.type === "mark"))
    .sort((a, b) => b.date - a.date);

  return h("div",
    h("section.card.story-hero",
      h("small", `Together since ${fmtDate(start)}`),
      h("div.story-count", h("b", total.toLocaleString()), h("span", total === 1 ? "day" : "days")),
      h("div.story-ymd",
        [[y, "year"], [m, "month"], [d, "day"]].map(([n, l]) => h("div", h("b", n), h("small", n === 1 ? l : l + "s")))),
      todayMark ? h("p.story-today", `${todayMark.emoji} Today is ${todayMark.title.toLowerCase()}!`) : null),

    onThisDay(moments, today),
    h("h2.section-title", "Next milestones"),
    h("div.milestones", upcoming.map((x) => {
      const n = daysBetween(today, x.date);
      return h("button.milestone", { onclick: () => planMilestone(x) },
        h("span.e", x.emoji), h("b", x.title), h("small", fmtDate(x.date)),
        h("span.left", n === 0 ? "Today" : n === 1 ? "Tomorrow" : `in ${n} days`));
    })),

    h("div.row.between", { style: { marginTop: "18px" } },
      h("h2.section-title", { style: { margin: 0 } }, "Our timeline"),
      h("div.chips", [["all", "All"], ["moments", "Moments"], ["marks", "Milestones"]].map(([k, l]) =>
        h("button.chip" + (state.filter === k ? ".on" : ""), { onclick: () => { state.filter = k; draw(); } }, l)))),
    entries.length ? h("ol.timeline", entries.map((e) => timelineRow(e))) : empty("📖", "Add your first moment: the first date, first trip, the day you moved in…"),
    firsts(moments),
    yearInNumbers(state, draw, { moments, photos, events, workouts, letters, start }),
    fab(() => momentForm()));
}

// The firsts most couples remember; tap one you've had to add it.
const FIRSTS = [["☕", "Our first date"], ["💋", "Our first kiss"], ["💬", "First “I love you”"], ["✈️", "Our first trip"], ["👨‍👩‍👧", "Met the family"],
  ["🏠", "Moved in together"], ["🐱", "Our first pet"], ["💍", "Engaged"], ["💒", "Married"], ["🔑", "Our first home"], ["👶", "Our first baby"], ["🎄", "First holiday together"]];
function firsts(moments, list = FIRSTS, title = "🌟 Our firsts") {
  const have = (t) => moments.some((m) => m.title.toLowerCase().replace(/[^a-z]/g, "").includes(t.toLowerCase().replace(/^our |first |“|”/g, "").replace(/[^a-z]/g, "").slice(0, 8)));
  const done = list.filter(([, t]) => have(t)).length;
  return h("section.card", h("div.row.between", h("h3", title), h("small.muted", `${done} of ${list.length}`)),
    h("div.chips", list.map(([e, t]) => h("button.chip" + (have(t) ? ".on" : ""), { onclick: () => !have(t) && momentForm({ title: t, emoji: e }) }, `${have(t) ? "✓" : e} ${t}`))),
    h("small.muted", "Tap one you've had to add it with its date (and a photo)."));
}

// Moments from this day in earlier years.
function onThisDay(moments, today) {
  const md = dayKey(today).slice(5);
  const hits = moments.filter((m) => m.date.slice(5) === md && m.date.slice(0, 4) < dayKey(today).slice(0, 4));
  return hits.length ? h("section.card.story-otd", h("h3", "✨ On this day"), h("ul.list", hits.map((m) => h("li", { onclick: () => momentForm(m), style: { cursor: "pointer" } },
    h("span.tx-i", m.emoji || "💞"), h("div.grow", h("b", m.title), h("br"), h("small.muted", `${Number(dayKey(today).slice(0, 4)) - Number(m.date.slice(0, 4))} year(s) ago${m.place ? ` · ${m.place}` : ""}`)))))) : null;
}

// A year together in numbers.
function yearInNumbers(state, draw, { moments, photos, events, workouts, letters, start }) {
  const years = []; for (let y = new Date().getFullYear(); y >= Math.max(start.getFullYear(), new Date().getFullYear() - 9); y--) years.push(y);
  state.year ||= years[0];
  const Y = String(state.year), inY = (k) => (k || "").startsWith(Y);
  const tsY = (t) => t && new Date(t * 1000).getFullYear() === state.year;
  const stats = single() ? [
    ["🌱", "Moments", moments.filter((m) => inY(m.date)).length], ["📸", "Photos", photos.filter((p) => tsY(p.created_at)).length],
    ["✈️", "Trips", events.filter((e) => e.category === "travel" && inY(e.date)).length], ["🏃", "Workouts", workouts.filter((w) => inY(w.day)).length],
  ] : [
    ["💞", "Moments", moments.filter((m) => inY(m.date)).length], ["📸", "Photos", photos.filter((p) => tsY(p.created_at)).length],
    ["💕", "Date nights", events.filter((e) => e.category === "date" && inY(e.date)).length], ["✈️", "Trips", events.filter((e) => e.category === "travel" && inY(e.date)).length],
    ["🏃", "Workouts together", workouts.filter((w) => w.together && inY(w.day)).length], ["💌", "Letters", letters.filter((l) => tsY(l.created_at)).length],
  ];
  return h("section.card", h("div.row.between", h("h3", us("📊 Our year in numbers", "📊 My year in numbers")),
    h("select", { "aria-label": "Year", onchange: (e) => { state.year = Number(e.target.value); draw(); } }, years.map((y) => h("option", { value: y, selected: y === state.year }, y)))),
    h("div.story-stats", stats.map(([e, l, n]) => h("div", h("span", e), h("b", n), h("small", l)))));
}

// On your own: your timeline of moments, the firsts that matter to you and
// your year in numbers. Nothing about anniversaries or "together".
const MY_FIRSTS = [["🎓", "Graduated"], ["💼", "First job"], ["🏠", "Moved out"], ["🔑", "My own place"], ["✈️", "First solo trip"], ["🚗", "Got my licence"],
  ["🐱", "First pet"], ["🏃", "Ran a race"], ["🎤", "Tried something brave"], ["📚", "Learned a new skill"], ["💪", "Hit a big goal"], ["🎂", "A birthday to remember"]];
function myStory(moments, photos, events, workouts, letters, state, draw) {
  const today = fromKey(dayKey());
  state.filter = "moments";
  const sorted = [...moments].sort((a, b) => b.date.localeCompare(a.date));
  const since = sorted.length ? fromKey(sorted[sorted.length - 1].date) : null;
  return h("div",
    h("section.card.story-hero.center",
      h("div.story-ring", "🌱"),
      h("h2", sorted.length ? `${sorted.length} moment${sorted.length === 1 ? "" : "s"}` : "Your story starts here"),
      h("p.muted", sorted.length ? `Since ${fmtDate(since)}. Keep adding the days you want to remember.` : "Add the days you want to remember: a trip, a new job, a brave first. Add a photo if you like."),
      h("button.btn", { onclick: () => momentForm() }, "Add a moment")),
    onThisDay(moments, today),
    sorted.length ? [h("h2.section-title", "My timeline"), h("ol.timeline", sorted.map((x) => timelineRow({ type: "moment", date: fromKey(x.date), item: x })))] : null,
    firsts(moments, MY_FIRSTS, "🌟 Firsts"),
    sorted.length ? yearInNumbers(state, draw, { moments, photos, events, workouts, letters, start: since }) : null,
    fab(() => momentForm()));
}

function momentsOnly(moments, state, draw) {
  if (!moments.length) return null;
  return h("ol.timeline", [...moments].sort((a, b) => b.date.localeCompare(a.date)).map((x) => timelineRow({ type: "moment", date: fromKey(x.date), item: x })));
}

function timelineRow(e) {
  const when = h("time", { datetime: dayKey(e.date) }, fmtDate(e.date));
  if (e.type === "moment") {
    const x = e.item;
    return h("li.tl.moment", { tabindex: 0, onclick: () => momentForm(x), onkeydown: (ev) => { if (ev.key === "Enter") momentForm(x); } },
      h("span.dot", x.emoji || "💞"),
      h("div.body", when, h("b", x.title), x.place ? h("small.muted", ` · 📍 ${x.place}`) : null, x.note ? h("p", x.note) : null,
        x.file ? h("img.thumb", { src: `/media/${x.file}`, alt: "", loading: "lazy", onclick: (ev) => { ev.stopPropagation(); viewPhoto(`/media/${x.file}`, x.title); } }) : null,
        single() ? null : h("small.muted", `Added by ${who(x)}`)));
  }
  if (e.type === "mark") return h("li.tl.mark", h("span.dot", e.mark.emoji), h("div.body", when, h("b", e.mark.title)));
  if (e.type === "photo") return h("li.tl.mark", h("span.dot", "📸"), h("div.body", when, h("b", "Your first shared photo"),
    h("img.thumb", { src: `/media/${e.item.file}`, alt: "", loading: "lazy", onclick: () => viewPhoto(`/media/${e.item.file}`, e.item.caption) })));
  return h("li.tl.start", h("span.dot", "🌱"), h("div.body", when, h("b", "The day it all started")));
}

function planMilestone(x) {
  formSheet(`${x.emoji} ${x.title}`, [
    { name: "title", label: "Add it to your calendar as", value: x.title },
    { name: "time", label: "Time (optional)", type: "time", value: "" },
  ], async (d) => {
    await addItem("event", { title: d.title || x.title, date: dayKey(x.date), time: d.time || "", emoji: x.emoji, who: "both", color: "#f0679a" });
    toast("Added to your calendar");
  }, { submit: "Add to calendar" });
}

export function momentForm(x = {}) {
  let file = x.file || null;
  const fileIn = h("input", { type: "file", accept: "image/*", class: "hidden" });
  const preview = h("div.moment-photo", file ? h("img", { src: `/media/${file}`, alt: "" }) : h("span", "📷 Add a photo"));
  preview.addEventListener("click", () => fileIn.click());
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0];
    if (!f) return;
    preview.replaceChildren(h("span", "Uploading…"));
    try {
      const photo = await uploadPhoto(f, { caption: "", album: us("Our story", "My story") });
      file = photo.file;
      preview.replaceChildren(h("img", { src: `/media/${file}`, alt: "" }));
    } catch (e) { fail(e); preview.replaceChildren(h("span", "📷 Add a photo")); }
  });
  formSheet(x.id ? "Edit moment" : "New moment", [
    { name: "title", label: "What happened", value: x.title || "", required: true, placeholder: us("Our first date", "A day to remember") },
    { name: "date", label: "When", type: "date", value: x.date || dayKey(), required: true },
    { name: "emoji", label: "Icon", type: "chips", value: x.emoji || "💞", options: MOMENT_EMOJI },
    { name: "place", label: "Where (optional)", value: x.place || "", placeholder: us("Penang, our favourite café…", "Penang, my favourite café…") },
    { name: "note", label: "The story (optional)", type: "textarea", value: x.note || "", placeholder: "What do you remember?" },
  ], async (d) => {
    const data = { ...d, file };
    if (x.id) await saveItem("moment", x.id, data);
    else { await addItem("moment", data); burst(d.emoji || "💞", 10); }
  }, {
    submit: x.id ? "Save" : us("Add to our story", "Add to my story"),
    extra: (_, close) => h("div", fileIn, preview,
      x.id ? h("button.btn.line.block", { type: "button", style: { margin: "10px 0" }, onclick: async () => {
        if (await confirmBox("Remove this moment from your story?", { danger: true, ok: "Remove" })) { await removeItem("moment", x.id).catch(fail); close(); }
      } }, "Remove moment") : null),
  });
}
