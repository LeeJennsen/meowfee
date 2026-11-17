// life/sleep — nights in bed: "going to bed / I'm awake" or entered by hand,
// with quality, tags (late coffee, screens, alcohol, workout…) and a note.
// Sleep debt against your goal, how regular your bedtime is, average bed and
// wake times, a bedtime suggestion for when you need to be up, what your
// tags do to your sleep, both of you over 30 nights and a month heatmap.
import { h, store, toast, fail, formSheet, loadItems, addItem, saveItem, removeItem, dayKey, dateLabel, confirmBox } from "../core.js";
import { setAutoActivity } from "../app.js";
import { sleepGuess, saveGuess, dismissGuess } from "./sleepdetect.js";
import { empty, fab, mine, who } from "./common.js";
import { daysBack, avg, round, tile, lineChart, heatmap, monthNav, nightMinutes, fromNightMinutes, sd, streak } from "./kit.js";

const FACES = ["", "😫", "😕", "😐", "🙂", "😄"];
const TAGS = ["☕ Late coffee", "📱 Screens in bed", "🍷 Alcohol", "🏃 Workout", "🍽️ Late meal", "😰 Stress", "🤒 Unwell", "👶 Woken up", "🌡️ Too hot", "💤 Nap"];
const hm = (ts) => new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const hrs = (v) => (v == null ? "—" : `${Math.floor(v)}h ${String(Math.round((v % 1) * 60)).padStart(2, "0")}m`);
export function bedtime() { try { return JSON.parse(localStorage.getItem("meowfee.bed") || "null"); } catch { return null; } }

export async function sleep(_, state, draw) {
  const all = await loadItems("sleep");
  const bed = bedtime();
  const goal = Number(store.me.profile?.sleep || 8);
  const minesByDay = Object.fromEntries(all.filter(mine).map((x) => [x.day, x]));
  const theirsByDay = Object.fromEntries(all.filter((x) => !mine(x)).map((x) => [x.day, x]));
  const last7 = daysBack(7).map((k) => minesByDay[k]).filter(Boolean);
  const debt = last7.reduce((t, x) => t + Math.max(0, goal - x.hours), 0);
  const recent = all.filter(mine).filter((x) => x.bed && x.wake).slice(0, 14);
  const bedMins = recent.map((x) => nightMinutes(x.bed)), wakeMins = recent.map((x) => nightMinutes(x.wake));
  const consistency = bedMins.length >= 4 ? Math.max(0, Math.round(100 - sd(bedMins) * 1.1)) : null; // ±0 min = 100, ±90 min ≈ 0
  const avgBed = bedMins.length ? fromNightMinutes(avg(bedMins)) : null, avgWake = wakeMins.length ? fromNightMinutes(avg(wakeMins)) : null;
  const wakeAt = store.me.profile?.wake_time || avgWake || "07:00";
  const [wh, wm] = wakeAt.split(":").map(Number);
  const suggest = new Date(2000, 0, 1, wh, wm - goal * 60 - 15); // + about 15 min to fall asleep
  const tagStats = TAGS.map((t) => {
    const withT = all.filter(mine).filter((x) => (x.tags || []).includes(t) && x.quality), without = all.filter(mine).filter((x) => !(x.tags || []).includes(t) && x.quality);
    return withT.length >= 3 && without.length >= 3 ? { t, n: withT.length, diff: avg(withT.map((x) => x.quality)) - avg(without.map((x) => x.quality)), hours: avg(withT.map((x) => x.hours)) - avg(without.map((x) => x.hours)) } : null;
  }).filter(Boolean).sort((a, b) => a.diff - b.diff);
  const saveNight = async (start, end, quality, extra = {}) => {
    const hours = Math.max(0, (end - start) / 3600);
    await addItem("sleep", { day: dayKey(new Date(end * 1000)), bed: start, wake: end, hours: round(hours, 2), quality, ...extra });
  };

  const guess = sleepGuess();
  return h("div.life-tool.sleep",
    guess ? h("section.card.sleep-guess",
      h("h3", "😴 Last night, detected"),
      h("p", `${hm(guess.start)} → ${hm(guess.end)} · ${hrs(guess.hours)}`),
      h("small.muted", "From when you left Meowfee and came back. How did you sleep?"),
      h("div.chips", { style: { marginTop: "6px" } }, [1, 2, 3, 4, 5].map((q) => h("button.chip", { onclick: async () => { await saveGuess(q).catch(fail); draw(); } }, FACES[q]))),
      h("div.row", h("button.btn.small", { onclick: async () => { await saveGuess().catch(fail); draw(); } }, "Save"),
        h("button.btn.small.ghost", { onclick: () => { const g = guess; dismissGuess(); nightSheet({ bed: g.start, wake: g.end, hours: g.hours, day: g.day, _new: true }); } }, "Adjust times"),
        h("button.btn.small.line", { onclick: () => { dismissGuess(); draw(); } }, "Not a night"))) : null,
    h("section.card.center", bed
      ? h("div.stack", h("div", { style: { fontSize: "3rem" } }, "🌙"), h("h3", `In bed since ${hm(bed.start)}`),
        h("button.btn.block", { onclick: () => morning(bed, saveNight, draw) }, "I'm awake"),
        h("button.btn.line.block", { onclick: () => { localStorage.removeItem("meowfee.bed"); setAutoActivity(null); draw(); } }, "Cancel"))
      : h("div.stack", h("div", { style: { fontSize: "3rem" } }, "😴"),
        h("p.muted", `For ${hrs(goal)} and up at ${wakeAt}, aim to be in bed by ${suggest.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`),
        h("button.btn.block", { onclick: () => { try { localStorage.setItem("meowfee.bed", JSON.stringify({ start: Date.now() / 1000 })); } catch {} setAutoActivity({ emoji: "😴", text: "Sleeping" }); draw(); } }, "Going to bed"))),
    h("div.kpis",
      tile("Last 7 nights", hrs(avg(last7.map((x) => x.hours))), `goal ${hrs(goal)}`),
      tile("Sleep debt", hrs(debt), debt > 3 ? "catch up with earlier nights, not one long lie-in" : "over the last 7 nights", debt > 3 ? "out" : ""),
      tile("Regular bedtime", consistency != null ? `${consistency}/100` : "—", bedMins.length >= 4 ? `±${Math.round(sd(bedMins))} min around ${avgBed}` : "needs 4 tracked nights", consistency >= 70 ? "in" : ""),
      tile("Usually", avgBed ? `${avgBed} → ${avgWake}` : "—", `${streak((k) => (minesByDay[k]?.hours || 0) >= goal)} nights in a row at goal`)),
    h("section.card", h("h3", "Last 30 nights"),
      lineChart([daysBack(30).map((k) => [k, minesByDay[k]?.hours ?? null]), ...(store.partner ? [daysBack(30).map((k) => [k, theirsByDay[k]?.hours ?? null])] : [])],
        { goal, fmt: (v) => `${round(v, 1)}h`, labels: ["You", store.partner?.display_name].filter(Boolean) })),
    tagStats.length ? h("section.card", h("h3", "What affects your sleep"),
      h("ul.list", tagStats.map((s) => h("li", h("div.grow", h("b", s.t), h("br"), h("small.muted", `${s.n} nights · ${s.hours >= 0 ? "+" : "−"}${hrs(Math.abs(s.hours))} sleep`)),
        h("b." + (s.diff < 0 ? "down" : "up"), `${s.diff >= 0 ? "+" : ""}${round(s.diff, 1)} quality`)))),
      h("small.muted", "Compared with nights without it (needs 3+ of each). A pattern, not proof.")) : null,
    h("section.card", monthNav(state, "sleepMonth", draw),
      heatmap(state.sleepMonth, (k) => (minesByDay[k] ? Math.max(0, Math.min(4, Math.round((minesByDay[k].hours / goal) * 4) - 1)) : null),
        { emoji: (k) => (minesByDay[k]?.quality ? FACES[minesByDay[k].quality] : null), title: (k) => (minesByDay[k] ? `${hrs(minesByDay[k].hours)}` : ""), onPick: (k) => minesByDay[k] && nightSheet(minesByDay[k]) })),
    h("section.card", h("h3", "Nights"), all.length ? h("ul.list", all.slice(0, 30).map((x) => h("li", { onclick: () => mine(x) && nightSheet(x), style: { cursor: mine(x) ? "pointer" : "default" } },
      h("span", { style: { fontSize: "1.3rem" } }, FACES[x.quality] || "😴"),
      h("div.grow", h("b", `${hrs(x.hours)} · ${who(x)}`), h("br"),
        h("small.muted", [dateLabel(x.day), x.bed ? `${hm(x.bed)} → ${hm(x.wake)}` : null, ...(x.tags || []), x.note].filter(Boolean).join(" · ")))))) : empty("🛌", "No nights logged yet.")),
    fab(() => nightSheet()));
}

function morning(bed, saveNight, draw) {
  const tags = new Set();
  formSheet("Good morning! ☀️", [
    { name: "quality", label: "How did you sleep?", type: "chips", value: "4", options: [1, 2, 3, 4, 5].map((n) => [String(n), FACES[n]]) },
    { type: "section", label: "Anything that might have affected it?" },
    ...TAGS.map((t) => ({ name: `t:${t}`, label: t, type: "checkbox", value: false })),
    { name: "note", label: "Dreams / notes", value: "" },
  ], async (d) => {
    for (const t of TAGS) if (d[`t:${t}`]) tags.add(t);
    await saveNight(bed.start, Date.now() / 1000, Number(d.quality), { tags: [...tags], note: d.note || "" });
    localStorage.removeItem("meowfee.bed"); setAutoActivity(null); draw();
  }, { submit: "Save night" });
}

function nightSheet(x = {}) {
  const local = (ts, fallback) => { const d = ts ? new Date(ts * 1000) : fallback; return `${dayKey(d)}T${d.toTimeString().slice(0, 5)}`; };
  formSheet(x.id ? "Edit night" : "Add a night", [
    { name: "bed", label: "Went to bed", type: "datetime-local", value: local(x.bed, new Date(new Date().setHours(23, 0, 0, 0) - 864e5)), required: true },
    { name: "wake", label: "Woke up", type: "datetime-local", value: local(x.wake, new Date(new Date().setHours(7, 0, 0, 0))), required: true },
    { name: "quality", label: "Quality", type: "chips", value: String(x.quality || 4), options: [1, 2, 3, 4, 5].map((n) => [String(n), FACES[n]]) },
    { type: "section", label: "Tags" },
    ...TAGS.map((t) => ({ name: `t:${t}`, label: t, type: "checkbox", value: (x.tags || []).includes(t) })),
    { name: "note", label: "Note", value: x.note || "" },
  ], async (d) => {
    const s = new Date(d.bed).getTime() / 1000, e = new Date(d.wake).getTime() / 1000;
    if (e <= s) { toast("Wake time must be after bed time"); return false; }
    if (e - s > 20 * 3600) { toast("That's over 20 hours: check the dates"); return false; }
    const out = { day: dayKey(new Date(e * 1000)), bed: s, wake: e, hours: round((e - s) / 3600, 2), quality: Number(d.quality), tags: TAGS.filter((t) => d[`t:${t}`]), note: d.note || "" };
    x.id ? await saveItem("sleep", x.id, out) : await addItem("sleep", out);
  }, { submit: x.id ? "Save" : "Add", extra: x.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { if (await confirmBox("Delete this night?", { danger: true, ok: "Delete" })) { await removeItem("sleep", x.id).catch(fail); close(); } } }, "Delete") : null });
}


