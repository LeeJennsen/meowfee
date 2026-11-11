// life/sleep
import {
  h,
  store,
  toast,
  fail,
  formSheet,
  loadItems,
  addItem,
  removeItem,
  dayKey,
  fromKey,
  dateLabel,
  bars,
  lastNDays,
} from "../core.js";
import { setAutoActivity } from "../app.js";
import { empty, fab, mine, who } from "./common.js";

// ── sleep ──────────────────────────────────────────────────────────────────
export function bedtime() { try { return JSON.parse(localStorage.getItem("voi.bed") || "null"); } catch { return null; } }
export async function sleep(_, state, draw) {
  const all = await loadItems("sleep");
  const bed = bedtime();
  const goal = Number(store.me.profile?.sleep || 8);
  const nights = lastNDays(7).map((k) => ({ label: fromKey(k).toLocaleDateString([], { weekday: "narrow" }),
    a: all.find((x) => mine(x) && x.day === k)?.hours || 0, b: all.find((x) => !mine(x) && x.day === k)?.hours || 0 }));
  const avg = (pred) => { const xs = all.filter(pred).slice(0, 7); return xs.length ? xs.reduce((s, x) => s + (x.hours || 0), 0) / xs.length : 0; };
  const saveNight = async (start, end, quality, note) => {
    const hours = Math.max(0, (end - start) / 3600);
    await addItem("sleep", { day: dayKey(new Date(end * 1000)), bed: start, wake: end, hours: Math.round(hours * 10) / 10, quality, note });
  };
  return h("div",
    h("div.card.center", bed
      ? h("div.stack", h("div", { style: { fontSize: "3rem" } }, "🌙"), h("h3", `In bed since ${new Date(bed.start * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`),
        h("button.btn.block", { onclick: () => formSheet("Good morning! ☀️", [
          { name: "quality", label: "How did you sleep?", type: "chips", value: "4", options: [["1", "😫"], ["2", "😕"], ["3", "😐"], ["4", "🙂"], ["5", "😄"]] },
          { name: "note", label: "Dreams / notes", value: "" },
        ], async (d) => { await saveNight(bed.start, Date.now() / 1000, Number(d.quality), d.note); localStorage.removeItem("voi.bed"); setAutoActivity(null); draw(); }, { submit: "Save night" }) }, "I'm awake"),
        h("button.btn.line.block", { onclick: () => { localStorage.removeItem("voi.bed"); setAutoActivity(null); draw(); } }, "Cancel"))
      : h("div.stack", h("div", { style: { fontSize: "3rem" } }, "😴"), h("p.muted", `Tap when you go to bed — ${store.partner.display_name} sees you're asleep, and you'll log the night when you wake.`),
        h("button.btn.block", { onclick: () => { try { localStorage.setItem("voi.bed", JSON.stringify({ start: Date.now() / 1000 })); } catch {} setAutoActivity({ emoji: "😴", text: "Sleeping" }); draw(); } }, "Going to bed"))),
    h("div.grid3", h("div.stat", h("b", `${avg(mine).toFixed(1)}h`), h("small", "your average")), h("div.stat", h("b", `${avg((x) => !mine(x)).toFixed(1)}h`), h("small", `${store.partner.display_name}'s`)), h("div.stat", h("b", `${goal}h`), h("small", "your goal"))),
    h("div.spacer"),
    h("div.card", h("h3", "Last 7 nights"), h("div.legend", h("span", h("i", { style: { background: "var(--me)" } }), "You"), h("span", h("i", { style: { background: "var(--you)" } }), store.partner.display_name)), bars(nights, { max: Math.max(10, goal + 1), fmt: (v) => v.toFixed(1) })),
    h("div.card", h("h3", "Nights"), all.length ? h("ul.list", all.slice(0, 20).map((x) => h("li",
      h("span", { style: { fontSize: "1.3rem" } }, ["", "😫", "😕", "😐", "🙂", "😄"][x.quality] || "😴"),
      h("div.grow", h("b", `${x.hours}h · ${who(x)}`), h("br"), h("small", `${dateLabel(x.day)} · ${x.bed ? new Date(x.bed * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""} → ${x.wake ? new Date(x.wake * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}${x.note ? " · " + x.note : ""}`)),
      mine(x) ? h("button.icon-btn", { onclick: () => removeItem("sleep", x.id).catch(fail) }, "✕") : null))) : empty("🛌", "No nights logged yet.")),
    fab(() => formSheet("Add a night", [
      { name: "bed", label: "Went to bed", type: "datetime-local", value: `${dayKey(new Date(Date.now() - 864e5))}T23:00`, required: true },
      { name: "wake", label: "Woke up", type: "datetime-local", value: `${dayKey()}T07:00`, required: true },
      { name: "quality", label: "Quality", type: "chips", value: "4", options: [["1", "😫"], ["2", "😕"], ["3", "😐"], ["4", "🙂"], ["5", "😄"]] },
    ], async (d) => {
      const s = new Date(d.bed).getTime() / 1000, e = new Date(d.wake).getTime() / 1000;
      if (e <= s) { toast("Wake time must be after bed time"); return false; }
      await saveNight(s, e, Number(d.quality));
    })));
}
