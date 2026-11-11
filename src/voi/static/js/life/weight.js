// life/weight
import {
  h,
  store,
  fail,
  formSheet,
  loadItems,
  addItem,
  removeItem,
  dayKey,
  dateLabel,
  bars,
} from "../core.js";
import { empty, fab, mine } from "./common.js";

// ── weight ─────────────────────────────────────────────────────────────────
export async function weight(_, state, draw) {
  const all = (await loadItems("weight")).filter(mine);
  const hgt = store.me.profile?.height;
  const last = all[0];
  const bmi = last && hgt ? last.kg / (hgt / 100) ** 2 : null;
  const pts = all.slice(0, 12).reverse();
  return h("div",
    h("div.grid3", h("div.stat", h("b", last ? `${last.kg}` : "—"), h("small", "kg now")), h("div.stat", h("b", bmi ? bmi.toFixed(1) : "—"), h("small", "BMI")),
      h("div.stat", h("b", all.length > 1 ? `${(all[0].kg - all[all.length - 1].kg > 0 ? "+" : "")}${(all[0].kg - all[all.length - 1].kg).toFixed(1)}` : "—"), h("small", "kg change"))),
    h("div.spacer"),
    pts.length > 1 ? h("div.card", h("h3", "Trend"), bars(pts.map((x) => ({ label: dateLabel(x.day).slice(0, 6), a: x.kg })), { max: Math.max(...pts.map((x) => x.kg)) * 1.05, fmt: (v) => v.toFixed(1) })) : null,
    h("div.card", h("h3", "History"), all.length ? h("ul.list", all.map((x) => h("li", h("div.grow", h("b", `${x.kg} kg`), h("br"), h("small", dateLabel(x.day))), h("button.icon-btn", { onclick: () => removeItem("weight", x.id).catch(fail) }, "✕")))) : empty("⚖️", "Weight entries are private to you.")),
    fab(() => formSheet("Log weight", [{ name: "kg", label: "Weight (kg)", type: "number", required: true, value: last?.kg ?? "" }, { name: "day", label: "Date", type: "date", value: dayKey() }],
      async (d) => { await addItem("weight", { ...d, private: true }); })));
}
