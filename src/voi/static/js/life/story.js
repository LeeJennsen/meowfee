// life/story — your relationship on one timeline: the day you met, the moments
// you add, and the milestones voi counts for you (day 100, 1 year, …).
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
  const [moments, photos] = await Promise.all([loadItems("moment"), loadItems("photo").catch(() => [])]);
  const today = fromKey(dayKey());
  state.filter ||= "all";

  if (!start) {
    return h("div",
      h("div.card.story-hero.center",
        h("div.story-ring", "💞"),
        h("h2", "When did it all start?"),
        h("p.muted", "Add the day you got together. voi will count your days, remind you of anniversaries and mark milestones like day 100."),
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
      h("div.body", when, h("b", x.title), x.note ? h("p", x.note) : null,
        x.file ? h("img.thumb", { src: `/media/${x.file}`, alt: "", loading: "lazy", onclick: (ev) => { ev.stopPropagation(); viewPhoto(`/media/${x.file}`, x.title); } }) : null,
        h("small.muted", `Added by ${who(x)}`)));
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
      const photo = await uploadPhoto(f, { caption: "", album: "Our story" });
      file = photo.file;
      preview.replaceChildren(h("img", { src: `/media/${file}`, alt: "" }));
    } catch (e) { fail(e); preview.replaceChildren(h("span", "📷 Add a photo")); }
  });
  formSheet(x.id ? "Edit moment" : "New moment", [
    { name: "title", label: "What happened", value: x.title || "", required: true, placeholder: "Our first date" },
    { name: "date", label: "When", type: "date", value: x.date || dayKey(), required: true },
    { name: "emoji", label: "Icon", type: "chips", value: x.emoji || "💞", options: MOMENT_EMOJI },
    { name: "note", label: "The story (optional)", type: "textarea", value: x.note || "", placeholder: "Where were you? What do you remember?" },
  ], async (d) => {
    const data = { ...d, file };
    if (x.id) await saveItem("moment", x.id, data);
    else { await addItem("moment", data); burst(d.emoji || "💞", 10); }
  }, {
    submit: x.id ? "Save" : "Add to our story",
    extra: (_, close) => h("div", fileIn, preview,
      x.id ? h("button.btn.line.block", { type: "button", style: { margin: "10px 0" }, onclick: async () => {
        if (await confirmBox("Remove this moment from your story?", { danger: true, ok: "Remove" })) { await removeItem("moment", x.id).catch(fail); close(); }
      } }, "Remove moment") : null),
  });
}
