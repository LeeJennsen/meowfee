// life/countdowns
import {
  h,
  fail,
  formSheet,
  loadItems,
  addItem,
  saveItem,
  removeItem,
  fromKey,
  daysBetween,
} from "../core.js";
import { empty, fab } from "./common.js";

// ── countdowns ─────────────────────────────────────────────────────────────
export async function countdowns() {
  const all = await loadItems("countdown");
  const sorted = [...all].sort((a, b) => a.date.localeCompare(b.date));
  return h("div",
    sorted.length ? sorted.map((c) => {
      const n = daysBetween(new Date(), fromKey(c.date));
      return h("div.card.row", { onclick: () => countdownForm(c), style: { cursor: "pointer" } },
        h("span", { style: { fontSize: "2rem" } }, c.emoji || "⏳"),
        h("div.grow", h("b", c.title), h("br"), h("small", fromKey(c.date).toLocaleDateString([], { dateStyle: "full" }))),
        h("div.center", h("b", { style: { fontSize: "1.6rem" } }, Math.abs(n)), h("br"), h("small", n > 0 ? "days to go" : n === 0 ? "TODAY 🎉" : "days ago")));
    }) : empty("⏳", "Count down to trips, dates, or seeing each other again."),
    fab(() => countdownForm()));
}
export function countdownForm(c = {}) {
  formSheet(c.id ? "Edit countdown" : "New countdown", [
    { name: "title", label: "What", value: c.title || "", required: true, placeholder: "Seeing each other again!" },
    { name: "date", label: "Date", type: "date", value: c.date || "", required: true },
    { name: "emoji", label: "Icon", type: "chips", value: c.emoji || "⏳", options: ["⏳", "✈️", "💕", "🎂", "🎄", "🏖️", "🎓", "💍", "🏠"] },
  ], async (d) => { c.id ? await saveItem("countdown", c.id, d) : await addItem("countdown", d); },
  { extra: c.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { await removeItem("countdown", c.id).catch(fail); close(); } }, "Delete") : null });
}
