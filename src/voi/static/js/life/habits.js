// life/habits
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
  lastNDays,
  burst,
} from "../core.js";
import { empty, fab } from "./common.js";

// ── habits ─────────────────────────────────────────────────────────────────
export async function habits() {
  const all = await loadItems("habit");
  const today = dayKey();
  const days = lastNDays(7);
  const streak = (list) => { let n = 0; for (let i = 0; i < 400; i++) { const k = dayKey(new Date(Date.now() - i * 864e5)); if (list.includes(k)) n++; else if (i > 0) break; } return n; };
  return h("div",
    all.length ? all.map((hb) => {
      const myDays = hb.done?.[store.me.id] || [], theirDays = hb.done?.[store.partner.id] || [];
      const toggle = async () => {
        const set = new Set(myDays); set.has(today) ? set.delete(today) : set.add(today);
        await saveItem("habit", hb.id, { done: { ...(hb.done || {}), [store.me.id]: [...set].sort().slice(-400) } }).catch(fail);
        if (!myDays.includes(today)) burst(hb.emoji || "🔥", 6);
      };
      return h("div.card",
        h("div.row", h("span", { style: { fontSize: "1.8rem" } }, hb.emoji || "🔥"), h("div.grow", h("b", hb.name), h("br"), h("small", `You ${streak(myDays)}🔥 · ${store.partner.display_name} ${streak(theirDays)}🔥`)),
          h("button.btn.small" + (myDays.includes(today) ? "" : ".ghost"), { onclick: toggle }, myDays.includes(today) ? "Done ✓" : "Mark done")),
        h("div", { style: { display: "grid", gridTemplateColumns: "auto repeat(7, 1fr)", gap: "4px", marginTop: "10px", fontSize: ".75rem", alignItems: "center", textAlign: "center" } },
          h("span"), days.map((k) => h("small", fromKey(k).toLocaleDateString([], { weekday: "narrow" }))),
          h("small", "You"), days.map((k) => h("span", myDays.includes(k) ? "🟢" : "⚪")),
          h("small", store.partner.display_name.slice(0, 6)), days.map((k) => h("span", theirDays.includes(k) ? "🟣" : "⚪"))),
        h("button.btn.small.line", { style: { marginTop: "8px" }, onclick: async () => { if (await confirmBox(`Delete habit “${hb.name}”?`, { danger: true, ok: "Delete" })) removeItem("habit", hb.id).catch(fail); } }, "Remove"));
    }) : empty("🔥", "Pick a habit to build together — drink water, read, walk, no phones at dinner…"),
    fab(() => formSheet("New habit", [
      { name: "name", label: "Habit", required: true, placeholder: "Read 10 pages" },
      { name: "emoji", label: "Icon", type: "chips", value: "🔥", options: ["🔥", "📚", "🚶", "🧘", "💧", "🥗", "📵", "🛏️", "💪", "🙏"] },
    ], async (d) => { await addItem("habit", { ...d, done: {} }); })));
}
