// life/sleep — nights in bed: "going to bed / I'm awake" or entered by hand,
// with quality, tags (late coffee, screens, alcohol, workout…) and a note.
// Sleep debt against your goal, how regular your bedtime is, average bed and
// wake times, a bedtime suggestion for when you need to be up, what your
// tags do to your sleep, both of you over 30 nights and a month heatmap.
import { h, store, toast, fail, formSheet, dayKey, dateLabel, confirmBox } from "../core.js";
import { setAutoActivity } from "../app.js";
import { sleepGuess, saveGuess, dismissGuess } from "./sleepdetect.js";
import { mine, who } from "./common.js";
import { daysBack, avg, round, lineChart, heatmap, nightMinutes, fromNightMinutes, sd, streak, monthOf } from "./kit.js";
import { toolPage, sectionKey, keep, card, list, row, stats, stat, empty, fab, monthSwitch, button } from "../ui/kit.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";
import { devicePrefs } from "../application/prefs.js";

// Tonight (go to bed, last 7 nights) · Trends (30 nights, what affects it, month) · Nights (the list). See ui/kit.js.
const SECTIONS = [
  { key: "tonight", label: "Tonight", icon: "sleep", cat: "body" },
  { key: "trends", label: "Trends", icon: "report", cat: "body" },
  { key: "nights", label: "Nights", icon: "calendar", cat: "body" },
];

const FACES = ["", "😫", "😕", "😐", "🙂", "😄"];
const TAGS = ["☕ Late coffee", "📱 Screens in bed", "🍷 Alcohol", "🏃 Workout", "🍽️ Late meal", "😰 Stress", "🤒 Unwell", "👶 Woken up", "🌡️ Too hot", "💤 Nap"];
const hm = (ts) => new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const hrs = (v) => (v == null ? "—" : `${Math.floor(v)}h ${String(Math.round((v % 1) * 60)).padStart(2, "0")}m`);
export function bedtime() { try { return JSON.parse(devicePrefs.getItem("meowfee.bed") || "null"); } catch { return null; } }

export async function sleep(params, state, draw) {
  keep("sleep", state, ["sleepMonth"]);
  state.sleepMonth ||= monthOf();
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
  const key = sectionKey(params, SECTIONS);
  const goToBed = () => { try { devicePrefs.setItem("meowfee.bed", JSON.stringify({ start: Date.now() / 1000 })); } catch {} setAutoActivity({ emoji: "😴", text: "Sleeping" }); draw(); };
  const tonight = () => [
    guess ? card({ cls: "sleep-guess", title: "Last night, detected", icon: "sleep" },
      h("p", `${hm(guess.start)} → ${hm(guess.end)} · ${hrs(guess.hours)}`),
      h("small.muted", "From when you left Meowfee and came back. How did you sleep?"),
      h("div.chips", { style: { marginTop: "6px" } }, [1, 2, 3, 4, 5].map((q) => h("button.chip", { onclick: async () => { await saveGuess(q).catch(fail); draw(); } }, FACES[q]))),
      h("div.row", button("Save", async () => { await saveGuess().catch(fail); draw(); }, { icon: "check", kind: "" }),
        button("Adjust times", () => { const g = guess; dismissGuess(); nightSheet({ bed: g.start, wake: g.end, hours: g.hours, day: g.day, _new: true }); }, { icon: "edit" }),
        button("Not a night", () => { dismissGuess(); draw(); }, { icon: "close", kind: "line" }))) : null,
    card({ cls: "center", title: bed ? `In bed since ${hm(bed.start)}` : "Tonight", icon: "sleep" },
      bed ? h("button.btn.line.block", { onclick: () => { devicePrefs.removeItem("meowfee.bed"); setAutoActivity(null); draw(); } }, "Cancel")
        : h("p.muted", `For ${hrs(goal)} and up at ${wakeAt}, aim to be in bed by ${suggest.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`)),
    stats([
      stat("Last 7 nights", hrs(avg(last7.map((x) => x.hours))), { sub: `goal ${hrs(goal)}` }),
      stat("Sleep debt", hrs(debt), { sub: debt > 3 ? "catch up with earlier nights, not one long lie-in" : "over the last 7 nights", tone: debt > 3 ? "out" : "" }),
      stat("Regular bedtime", consistency != null ? `${consistency}/100` : "—", { sub: bedMins.length >= 4 ? `±${Math.round(sd(bedMins))} min around ${avgBed}` : "needs 4 tracked nights", tone: consistency >= 70 ? "in" : "" }),
      stat("Usually", avgBed ? `${avgBed} → ${avgWake}` : "—", { sub: `${streak((k) => (minesByDay[k]?.hours || 0) >= goal)} nights in a row at goal` })]),
  ];
  const trends = () => [
    card({ title: "Last 30 nights", icon: "report" },
      lineChart([daysBack(30).map((k) => [k, minesByDay[k]?.hours ?? null]), ...(store.partner ? [daysBack(30).map((k) => [k, theirsByDay[k]?.hours ?? null])] : [])],
        { goal, fmt: (v) => `${round(v, 1)}h`, labels: ["You", store.partner?.display_name].filter(Boolean) })),
    tagStats.length ? card({ title: "What affects your sleep", icon: "bulb" },
      list(tagStats.map((s) => row({ title: s.t, sub: `${s.n} nights · ${s.hours >= 0 ? "+" : "−"}${hrs(Math.abs(s.hours))} sleep`, value: `${s.diff >= 0 ? "+" : ""}${round(s.diff, 1)} quality`, tone: s.diff < 0 ? "out" : "in" }))),
      h("small.muted", "Compared with nights without it (needs 3+ of each). A pattern, not proof.")) : null,
    card({ title: "Month", icon: "calendar" }, monthSwitch(state.sleepMonth, (k) => { state.sleepMonth = k; draw(); }),
      heatmap(state.sleepMonth, (k) => (minesByDay[k] ? Math.max(0, Math.min(4, Math.round((minesByDay[k].hours / goal) * 4) - 1)) : null),
        { emoji: (k) => (minesByDay[k]?.quality ? FACES[minesByDay[k].quality] : null), title: (k) => (minesByDay[k] ? `${hrs(minesByDay[k].hours)}` : ""), onPick: (k) => minesByDay[k] && nightSheet(minesByDay[k]) })),
  ];
  const nights = () => [
    all.length ? card({ title: "Nights", icon: "sleep" }, list(all.slice(0, 30).map((x) => row({ emoji: FACES[x.quality] || null, icon: FACES[x.quality] ? null : "sleep", cat: "body",
      title: `${hrs(x.hours)} · ${who(x)}`, onclick: mine(x) ? () => nightSheet(x) : null,
      sub: [dateLabel(x.day), x.bed ? `${hm(x.bed)} → ${hm(x.wake)}` : null, ...(x.tags || []), x.note].filter(Boolean).join(" · ") }))))
      : empty({ icon: "sleep", title: "No nights logged yet", text: "Tap Going to bed tonight, or add a night by hand.", action: { label: "Add a night", onclick: () => nightSheet() } }),
  ];
  const action = key === "nights" ? fab({ label: "Add a night", onclick: () => nightSheet() })
    : bed ? fab({ label: "I'm awake", icon: "sun", onclick: () => morning(bed, saveNight, draw) }) : fab({ label: "Going to bed", icon: "sleep", onclick: goToBed });
  return toolPage({ tool: "sleep", sections: SECTIONS, current: key, cls: "life-tool sleep", action }, { tonight, trends, nights }[key]());
}

function morning(bed, saveNight, draw) {
  const tags = new Set();
  formSheet("Good morning", [
    { name: "quality", label: "How did you sleep?", type: "chips", value: "4", options: [1, 2, 3, 4, 5].map((n) => [String(n), FACES[n]]) },
    { type: "section", label: "Anything that might have affected it?" },
    ...TAGS.map((t) => ({ name: `t:${t}`, label: t, type: "checkbox", value: false })),
    { name: "note", label: "Dreams / notes", value: "" },
  ], async (d) => {
    for (const t of TAGS) if (d[`t:${t}`]) tags.add(t);
    await saveNight(bed.start, Date.now() / 1000, Number(d.quality), { tags: [...tags], note: d.note || "" });
    devicePrefs.removeItem("meowfee.bed"); setAutoActivity(null); draw();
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

