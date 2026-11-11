// life/calendar
import {
  h,
  store,
  fail,
  formSheet,
  confirmBox,
  loadItems,
  addItem,
  saveItem,
  removeItem,
  dayKey,
  fromKey,
  dateLabel,
  nameOf,
  pad,
} from "../core.js";
import { EVENT_COLORS } from "../data.js";
import { fab } from "./common.js";

// ── calendar ───────────────────────────────────────────────────────────────
export function occursOn(e, key) {
  if (e.date === key) return true;
  if (!e.date || key < e.date) return false;
  const a = fromKey(e.date), b = fromKey(key);
  if (e.repeat === "yearly") return a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (e.repeat === "monthly") return a.getDate() === b.getDate();
  if (e.repeat === "weekly") return a.getDay() === b.getDay();
  if (e.repeat === "daily") return true;
  return false;
}
export function builtInEvents() {
  const out = [];
  const c = store.couple;
  if (c?.anniversary) out.push({ title: "Our anniversary", date: c.anniversary, repeat: "yearly", emoji: "💞", color: "#e8577a", builtin: true });
  for (const u of [store.me, store.partner]) if (u?.profile?.birthday) out.push({ title: `${u.display_name}'s birthday`, date: u.profile.birthday, repeat: "yearly", emoji: "🎂", color: "#f59e0b", builtin: true });
  return out;
}
export async function calendar(_, state, draw) {
  const events = [...(await loadItems("event")), ...builtInEvents()];
  const today = dayKey();
  state.month ||= today.slice(0, 7);
  state.sel ||= today;
  const [y, m] = state.month.split("-").map(Number);
  const first = new Date(y, m - 1, 1), start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const k = dayKey(d);
    const evs = events.filter((e) => occursOn(e, k));
    cells.push(h("button.d" + (d.getMonth() !== m - 1 ? ".other" : "") + (k === today ? ".today" : "") + (k === state.sel ? ".sel" : ""),
      { onclick: () => { state.sel = k; draw(); } }, d.getDate(),
      evs.length ? h("span.dots", evs.slice(0, 3).map((e) => h("i", { style: { background: e.color || "var(--me)" } }))) : null));
  }
  const shift = (n) => { const d = new Date(y, m - 1 + n, 1); state.month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; draw(); };
  const dayEvents = events.filter((e) => occursOn(e, state.sel)).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  const upcoming = [];
  for (let i = 0; i < 60 && upcoming.length < 8; i++) {
    const k = dayKey(new Date(Date.now() + i * 864e5));
    for (const e of events) if (occursOn(e, k)) upcoming.push({ e, k });
  }
  return h("div",
    h("div.card",
      h("div.row.between", h("button.icon-btn", { onclick: () => shift(-1) }, "‹"), h("h2", first.toLocaleDateString([], { month: "long", year: "numeric" })), h("button.icon-btn", { onclick: () => shift(1) }, "›")),
      h("div.cal", ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => h("div.dow", d)), cells),
      h("div.spacer"),
      h("button.btn.small.ghost", { onclick: () => { state.month = today.slice(0, 7); state.sel = today; draw(); } }, "Today")),
    h("div.card", h("h3", dateLabel(state.sel)),
      dayEvents.length ? h("ul.list", dayEvents.map((e) => eventRow(e))) : h("small", "Nothing planned."),
      h("div.spacer"), h("button.btn.small", { onclick: () => eventForm({ date: state.sel }) }, "+ Add on this day")),
    h("div.card", h("h3", "Next 60 days"), upcoming.length ? h("ul.list", upcoming.map(({ e, k }) => eventRow(e, k))) : h("small", "Nothing coming up.")),
    fab(() => eventForm({ date: state.sel })));
}
export function eventRow(e, k) {
  return h("li", { onclick: () => !e.builtin && eventForm(e), style: { cursor: e.builtin ? "default" : "pointer" } },
    h("span", { style: { fontSize: "1.4rem" } }, e.emoji || "📅"),
    h("div.grow", h("b", e.title), h("br"), h("small", [k ? dateLabel(k) : null, e.time, e.end ? `– ${e.end}` : null, e.who && e.who !== "both" ? (e.who === "me" ? nameOf(e.user_id) : "") : "Both of us", e.location].filter(Boolean).join(" · "))),
    h("i", { style: { width: "10px", height: "10px", borderRadius: "50%", background: e.color || "var(--me)" } }));
}
export function eventForm(e = {}) {
  formSheet(e.id ? "Edit plan" : "New plan", [
    { name: "title", label: "What", value: e.title, required: true, placeholder: "Dinner date, Dentist, Movie…" },
    { name: "emoji", label: "Icon", type: "chips", value: e.emoji || "📅", options: ["📅", "💕", "🍽️", "🎬", "✈️", "🎂", "🏥", "💼", "🎉", "🏋️", "🛒", "🎵"] },
    { name: "date", label: "Date", type: "date", value: e.date || dayKey(), required: true },
    { name: "time", label: "Start time", type: "time", value: e.time || "" },
    { name: "end", label: "End time", type: "time", value: e.end || "" },
    { name: "location", label: "Where", value: e.location || "" },
    { name: "who", label: "Who's going", type: "select", value: e.who || "both", options: [["both", "Both of us"], ["me", "Just me"]] },
    { name: "repeat", label: "Repeats", type: "select", value: e.repeat || "", options: [["", "Doesn't repeat"], ["daily", "Every day"], ["weekly", "Every week"], ["monthly", "Every month"], ["yearly", "Every year"]] },
    { name: "color", label: "Colour", type: "chips", value: e.color || EVENT_COLORS[0], options: EVENT_COLORS.map((c) => [c, "●"]) },
    { name: "note", label: "Notes", type: "textarea", value: e.note || "", rows: 2 },
  ], async (d) => { e.id ? await saveItem("event", e.id, d) : await addItem("event", d); },
  { extra: e.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { if (await confirmBox("Delete this plan?", { danger: true, ok: "Delete" })) { await removeItem("event", e.id).catch(fail); close(); } } }, "Delete") : null });
}
