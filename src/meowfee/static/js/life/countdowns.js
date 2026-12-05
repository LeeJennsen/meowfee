// life/countdowns — days until the things you're looking forward to: trips,
// birthdays, seeing each other again. Yearly ones (birthdays, anniversaries)
// roll over by themselves; with a time, the last two days count down in hours
// and minutes; a bar shows how far you've come since you started counting;
// pin the important ones to Home; past ones become "days since".
import { h, fail, formSheet, fromKey, dayKey, dateLabel, pad, confirmBox, store } from "../core.js";
import { toolPage, card, list, row, empty, fab, glyph } from "../ui/kit.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";

const SECTIONS = [{ key: "all", label: "Countdowns", icon: "countdowns", cat: "us" }];
const EMOJI = ["⏳", "✈️", "💕", "🎂", "🎄", "🏖️", "🎓", "💍", "🏠", "🎉", "👶", "🕌", "🧧", "🪔", "🎟️"];
// The next date it happens on (yearly ones move to next year once passed).
export function nextCountdownDate(c, today = dayKey()) {
  if (!c.yearly || c.date >= today) return c.date;
  const d = fromKey(c.date), t = fromKey(today);
  let y = t.getFullYear();
  const at = (yy) => { const last = new Date(yy, d.getMonth() + 1, 0).getDate(); return dayKey(new Date(yy, d.getMonth(), Math.min(d.getDate(), last))); };
  if (at(y) < today) y++;
  return at(y);
}
const target = (c) => { const k = nextCountdownDate(c); const [hh, mm] = (c.time || "00:00").split(":").map(Number); const d = fromKey(k); d.setHours(hh, mm, 0, 0); return d; };

export async function countdowns(_, state, draw) {
  const all = await loadItems("countdown");
  const today = dayKey();
  const upcoming = all.filter((c) => nextCountdownDate(c) >= today).sort((a, b) => b.pinned - a.pinned || nextCountdownDate(a).localeCompare(nextCountdownDate(b)));
  const past = all.filter((c) => nextCountdownDate(c) < today).sort((a, b) => b.date.localeCompare(a.date));
  // Live hours and minutes for anything within 2 days.
  const ticks = [];
  clearInterval(state.cdTimer);
  state.cdTimer = setInterval(() => { if (!document.querySelector(".countdowns")) return clearInterval(state.cdTimer); for (const [el, c] of ticks) el.textContent = clock(c); }, 1000);
  state.cleanup = () => clearInterval(state.cdTimer);

  const item = (c) => {
    const k = nextCountdownDate(c), t = target(c), ms = t - Date.now(), days = Math.ceil((fromKey(k) - fromKey(today)) / 864e5);
    const start = new Date((c.created_at || Date.now() / 1000) * 1000);
    const yearlyStart = c.yearly ? (() => { const s = new Date(t); s.setFullYear(s.getFullYear() - 1); return s; })() : start;
    const from = c.yearly ? yearlyStart : start, p = Math.max(0, Math.min(1, (Date.now() - from) / (t - from || 1)));
    const live = ms > 0 && ms < 2 * 864e5 && c.time;
    const big = h("span", live ? clock(c) : days === 0 ? "Today" : String(days));
    if (live) ticks.push([big, c]);
    return row({
      cls: "cd" + (c.pinned ? " pinned" : "") + (days === 0 ? " today" : ""), emoji: c.emoji || "⏳", title: c.title,
      badge: c.pinned ? glyph("pin") : null, onclick: () => countdownForm(c),
      sub: [fromKey(k).toLocaleDateString([], { weekday: "short", day: "numeric", month: "long", year: "numeric" }), c.time, c.yearly ? "every year" : null, c.note].filter(Boolean).join(" · "),
      extra: h("div.progress.thin", { title: `${Math.round(p * 100)}% of the wait` }, h("i", { style: { width: `${p * 100}%` } })),
      value: big, valueSub: live ? "to go" : days === 0 ? "" : days === 1 ? "day to go" : "days to go",
    });
  };
  const add = () => countdownForm();
  return toolPage({ tool: "countdowns", sections: SECTIONS, current: "all", cls: "life-tool countdowns", action: fab({ label: "New countdown", onclick: add }) },
    upcoming.length ? card({}, list(upcoming.map(item)))
      : empty({ icon: "countdowns", title: "Nothing to count down to", text: store.partner ? "Count down to trips, dates, birthdays, or seeing each other again." : "Count down to trips, birthdays, holidays and big days.", action: { label: "New countdown", onclick: add } }),
    past.length ? card({ title: "Days since", icon: "clock", note: String(past.length) }, list(past.map((c) => row({
      emoji: c.emoji || "⏳", title: c.title, sub: dateLabel(c.date), value: `${Math.floor((fromKey(today) - fromKey(c.date)) / 864e5)} days ago`, onclick: () => countdownForm(c) })))) : null);
}

function clock(c) {
  const ms = Math.max(0, target(c) - Date.now()), s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

export function countdownForm(c = {}) {
  formSheet(c.id ? "Edit countdown" : "New countdown", [
    { name: "title", label: "What", value: c.title || "", required: true, placeholder: "Seeing each other again!" },
    { name: "date", label: "Date", type: "date", value: c.date || "", required: true },
    { name: "time", label: "Time (optional, for an hours-and-minutes countdown)", type: "time", value: c.time || "" },
    { name: "yearly", label: "Every year (birthday, anniversary…)", type: "checkbox", value: !!c.yearly },
    { name: "pinned", label: "Pin to the top and Home", type: "checkbox", value: !!c.pinned },
    { name: "emoji", label: "Icon", type: "chips", value: c.emoji || "⏳", options: EMOJI },
    { name: "note", label: "Note", value: c.note || "" },
  ], async (d) => { const out = { ...d, time: d.time || null }; c.id ? await saveItem("countdown", c.id, out) : await addItem("countdown", out); },
  { submit: c.id ? "Save" : "Start counting", extra: c.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { if (await confirmBox(`Delete “${c.title}”?`, { danger: true, ok: "Delete" })) { await removeItem("countdown", c.id).catch(fail); close(); } } }, "Delete") : null });
}
