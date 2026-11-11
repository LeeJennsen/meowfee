// life/moods
import { h, store, loadItems, lastNDays } from "../core.js";
import { mine } from "./common.js";

// ── moods ──────────────────────────────────────────────────────────────────
export async function moods() {
  const all = await loadItems("mood");
  const days = lastNDays(28);
  const cell = (pred, k) => all.find((x) => pred(x) && x.day === k)?.emoji || "·";
  const avg = (pred) => { const xs = all.filter(pred).slice(0, 14); return xs.length ? (xs.reduce((s, x) => s + (x.score || 3), 0) / xs.length).toFixed(1) : "—"; };
  return h("div",
    h("div.grid2", h("div.stat", h("b", avg(mine)), h("small", "your 2-week mood (1–5)")), h("div.stat", h("b", avg((x) => !mine(x))), h("small", `${store.partner.display_name}'s`))),
    h("div.spacer"),
    [["You", mine], [store.partner.display_name, (x) => !mine(x)]].map(([label, pred]) => h("div.card", h("h3", label),
      h("div", { style: { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "6px", textAlign: "center", fontSize: "1.4rem" } },
        days.map((k) => h("div", { title: k }, cell(pred, k)))))),
    h("p.center", h("small", "Check in from the Home screen each day.")));
}
