// life/health — medicines with reminders, today's doses, a fever & symptom log,
// and a plain-language self-care guide. General information only: it never
// replaces a doctor or pharmacist, and the screen says so. In the Android app the week's
// medicine times are also scheduled on the phone (exact local notifications with Taken /
// In 10 min, adapters/native/localnotify), so they come on time with the app closed and no network.
import { h, store, toast, fail, sheet, formSheet, confirmBox, upsertItem, bus, dayKey, fromKey, dateLabel } from "../core.js";
import { lineChart } from "./kit.js";
import { toolPage, sectionKey, card, list as klist, row, empty, fab, banner, button, glyph, kicon } from "../ui/kit.js";
import { isNative } from "../core/native.js";
import { noteId, MED_BASE, MED_SPAN } from "../application/life/model.js";
import { debounce } from "../core/events.js";
import { services } from "../application/services.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";
import { post } from "../application/remote.js";

// Today (doses due) · Medicines (your list, common ones) · Fever (temperature and symptoms) · Guide (self-care). See ui/kit.js.
const SECTIONS = [
  { key: "today", label: "Today", icon: "clock", cat: "body" },
  { key: "meds", label: "Medicines", icon: "health", cat: "body" },
  { key: "fever", label: "Fever", icon: "thermo", cat: "body" },
  { key: "guide", label: "Guide", icon: "doc", cat: "body" },
];

const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const FORMS = [["tablet", "💊 Tablet"], ["capsule", "💊 Capsule"], ["syrup", "🥄 Syrup"], ["drops", "💧 Drops"], ["inhaler", "🌬️ Inhaler"], ["cream", "🧴 Cream"], ["injection", "💉 Injection"], ["other", "Other"]];
const FOOD = [["", "Any time"], ["before", "Before food"], ["with", "With food"], ["after", "After food"]];
const PLANS = { once: ["08:00"], twice: ["08:00", "20:00"], thrice: ["08:00", "14:00", "20:00"], four: ["08:00", "12:00", "16:00", "20:00"], night: ["22:00"] };
const SYMPTOMS = ["Fever", "Chills", "Headache", "Cough", "Sore throat", "Runny nose", "Blocked nose", "Sneezing", "Body aches", "Tiredness",
  "Nausea", "Vomiting", "Diarrhoea", "Stomach ache", "Heartburn", "Dizziness", "Rash", "Itchy eyes", "Short of breath", "Chest pain", "Loss of smell/taste", "Poor appetite"];

// Common over-the-counter medicines: usual ADULT label doses. Always follow the
// pack or your pharmacist; children's doses differ (by weight).
export const COMMON_MEDS = [
  { name: "Paracetamol", aka: "Panadol, Uphamol, Tylenol", for: "Fever, headache, mild pain", dose: "500–1000 mg", gap: 4, max: "4 g (8 × 500 mg) a day",
    note: "Gentle on the stomach. Many cold & flu remedies already contain paracetamol, so don't double up." },
  { name: "Ibuprofen", aka: "Nurofen, Brufen", for: "Pain, swelling, period pain, fever", dose: "200–400 mg with food", gap: 6, max: "1200 mg a day without a doctor",
    note: "Not if dengue is possible, or with stomach ulcers, kidney problems, late pregnancy or some asthma. Take with food." },
  { name: "Cetirizine", aka: "Zyrtec, Cetrine", for: "Hay fever, itchy rash, allergies", dose: "10 mg once a day", gap: 24, max: "10 mg a day", note: "Can make some people drowsy." },
  { name: "Loratadine", aka: "Clarityne", for: "Allergies (less drowsy)", dose: "10 mg once a day", gap: 24, max: "10 mg a day", note: "" },
  { name: "Oral rehydration salts", aka: "ORS, Hydrolyte", for: "Diarrhoea, vomiting, heat: replaces water and salts", dose: "1 sachet in the stated water, sip often", gap: 0, max: "As the pack says",
    note: "The most useful thing for diarrhoea. Mix exactly as the pack says." },
  { name: "Antacid", aka: "Gaviscon, Eno, Maalox", for: "Heartburn, indigestion", dose: "As the pack says, after meals and at bedtime", gap: 0, max: "As the pack says",
    note: "Keep 2 h apart from other medicines (it can stop them absorbing)." },
  { name: "Loperamide", aka: "Imodium", for: "Short-term diarrhoea (adults)", dose: "4 mg first, then 2 mg after each loose stool", gap: 0, max: "8 mg a day without a doctor",
    note: "Not with fever or blood in the stool. Not for children." },
  { name: "Dextromethorphan", aka: "cough syrups (dry cough)", for: "Dry, tickly cough", dose: "As the pack says", gap: 6, max: "As the pack says", note: "For dry cough only. Check it isn't combined with paracetamol you're already taking." },
  { name: "Lozenges", aka: "Strepsils, Difflam", for: "Sore throat", dose: "1 every 2–3 h", gap: 2, max: "As the pack says", note: "" },
  { name: "Saline nasal spray", aka: "", for: "Blocked nose (safe for most people)", dose: "1–2 sprays each nostril as needed", gap: 0, max: "", note: "Decongestant sprays (oxymetazoline) only 3 days at most." },
];

// Plain self-care for common, mild illness, with when to get help.
const GUIDE = [
  { k: "fever", icon: "🌡️", t: "Fever", help: ["Rest and drink plenty: water, soup, ORS.", "Paracetamol eases fever and aches.", "Wear light clothes; a lukewarm (not cold) sponge can help.", "Check your temperature every 4–6 hours and log it here."],
    see: ["38.5 °C or more for over 3 days, or 40 °C at any time", "Fever with a stiff neck, a rash, confusion or trouble breathing", "In Malaysia: fever 2–7 days with body/eye pain, rash or bleeding gums: get a dengue test, and avoid ibuprofen/aspirin"] },
  { k: "cold", icon: "🤧", t: "Cold & flu", help: ["Rest, fluids, warm drinks with honey and lemon.", "Saline spray or steam for a blocked nose.", "Paracetamol for aches; most colds clear in 7–10 days.", "Antibiotics don't work on colds or flu (they're viruses)."],
    see: ["Short of breath, chest pain, or lips turning blue", "Getting better then suddenly worse", "Over 65, pregnant, or a long-term illness and flu symptoms"] },
  { k: "cough", icon: "😮‍💨", t: "Cough", help: ["Warm drinks and honey (not for babies under 1).", "Sleep slightly propped up.", "Most coughs ease within 3 weeks."],
    see: ["Over 3 weeks", "Coughing blood", "Short of breath or wheezing", "Chest pain"] },
  { k: "throat", icon: "🗣️", t: "Sore throat", help: ["Gargle warm salt water.", "Lozenges, cold or warm drinks.", "Paracetamol or ibuprofen for pain."],
    see: ["Can't swallow saliva or open your mouth", "Very swollen neck or muffled voice", "Over a week without improving"] },
  { k: "headache", icon: "🤕", t: "Headache", help: ["Drink water, eat something, rest in a dark quiet room.", "Paracetamol or ibuprofen.", "Less screen time; check your posture."],
    see: ["Sudden, severe 'worst ever' headache", "With fever and a stiff neck, or after a head injury", "With weakness, confusion, or trouble speaking or seeing"] },
  { k: "tummy", icon: "🤢", t: "Diarrhoea & vomiting", help: ["Small sips of ORS or water, often.", "Bland food when you feel ready: rice, bread, bananas, porridge.", "Wash hands well; it spreads easily.", "Usually settles in 2–3 days."],
    see: ["Signs of dehydration: very little pee, dizzy, dry mouth", "Blood in vomit or stool", "Can't keep fluids down for 24 h", "Severe belly pain"] },
  { k: "heartburn", icon: "🔥", t: "Heartburn", help: ["Smaller meals; don't lie down for 3 h after eating.", "Less spicy, fatty food, coffee and alcohol.", "Antacids after meals."],
    see: ["Trouble swallowing or losing weight", "Vomiting blood or black stools", "Chest pain that spreads to the arm or jaw: call 999"] },
  { k: "allergy", icon: "🌼", t: "Allergies", help: ["Antihistamines (cetirizine, loratadine).", "Rinse eyes and nose; shower after being outdoors."],
    see: ["Swelling of lips, tongue or throat, or trouble breathing: call 999 (anaphylaxis)"] },
  { k: "aches", icon: "💪", t: "Sprains & aches", help: ["Rest, ice wrapped in a cloth for 15–20 min, compression, raise it.", "Ibuprofen or paracetamol.", "Gentle movement after 2 days."],
    see: ["Can't put weight on it, or it looks deformed", "Numbness or it's cold and pale"] },
];
const EMERGENCY = ["Trouble breathing, or blue lips", "Chest pain or pressure", "Fainting, a seizure, or confusion", "Face drooping, arm weakness, slurred speech (stroke)",
  "Severe bleeding, or vomiting/coughing blood", "A rash that doesn't fade when you press a glass on it", "Swollen lips or throat after a food, sting or medicine"];

// ── helpers ─────────────────────────────────────────────────────────────────
const isMine = (x) => x.user_id === store.me.id;
const today = () => dayKey();
const hm = (d = new Date()) => d.toTimeString().slice(0, 5);
const activeOn = (m, day) => m.on !== false && (!m.start || day >= m.start) && (!m.end || day <= m.end)
  && (!m.days?.length || m.days.includes((fromKey(day).getDay() + 6) % 7));
export function feverLevel(t) {
  if (t == null) return null;
  if (t < 35) return ["Low temperature", "bad", "Below 35 °C can be dangerous. Warm up and get help if it doesn't rise."];
  if (t < 37.5) return ["Normal", "ok", "No fever."];
  if (t < 38) return ["Slightly raised", "meh", "Low-grade: rest and drink plenty."];
  if (t < 39) return ["Fever", "warn", "Rest, fluids, paracetamol. Recheck in 4–6 h."];
  if (t < 40) return ["High fever", "warn", "Keep cool and hydrated. See a doctor if it lasts over 3 days or you feel very unwell."];
  return ["Very high fever", "bad", "40 °C or more: see a doctor today, or call 999 if you're confused, very drowsy or short of breath."];
}

async function logDose(m, slot, status = "taken") {
  try {
    const r = await post(`/api/medicines/${m.id}/dose`, { slot, status, day: today() });
    upsertItem("medicine", r.medicine); upsertItem("dose", r.dose);
    bus.emit("items", { kind: "dose" });
    toast(status === "taken" ? `${m.name} taken` : `${m.name} skipped`);
    const left = r.medicine.stock;
    if (status === "taken" && left != null && r.medicine.refill_at != null && left <= r.medicine.refill_at) toast(`Only ${left} left of ${m.name}: time to refill`);
  } catch (e) { fail(e); }
}

// ── on the phone (Android app) ─────────────────────────────────────────────
const LOCAL_DAYS = 7, SLOTS = 8;   // ids: day * 8 + slot (0…55), the snooze 56; MED_SPAN is 64

/** The local notifications for your medicines: each reminder time of the coming week (not ones
 * already taken or skipped), and a pending snooze. */
export function medicineNotes(meds, doses, from = new Date()) {
  const out = [];
  const logged = new Set(doses.map((d) => `${d.medicine}|${d.day}|${d.slot}`));
  for (const m of meds) {
    if (m.on === false) continue;
    const how = { before: "before food", with: "with food", after: "after food" }[m.with_food] || "";
    const body = [m.dose || "", how, m.reason ? `for ${m.reason}` : ""].filter(Boolean).join(" · ") || "Time for your medicine";
    const note = (id, at, slot) => ({ id, at, channelId: "reminders", actionTypeId: "med", body,
      title: `${m.emoji || "💊"} ${m.name || "Medicine"} · ${slot}`, extra: { medicine: m.id, slot, url: "/#/life/health" } });
    if (m.snooze && m.snooze * 1000 > from.getTime()) out.push(note(noteId(MED_BASE, MED_SPAN, m.id, LOCAL_DAYS * SLOTS), new Date(m.snooze * 1000), m.snooze_slot || ""));
    if (m.prn || !m.times?.length) continue;
    for (let d = 0; d < LOCAL_DAYS; d++) {
      const date = new Date(from); date.setDate(date.getDate() + d);
      const day = dayKey(date);
      if (!activeOn(m, day)) continue;
      m.times.slice(0, SLOTS).forEach((t, i) => {
        const [hh, mm] = t.split(":").map(Number);
        const at = new Date(date); at.setHours(hh, mm, 0, 0);
        if (at > from && !logged.has(`${m.id}|${day}|${t}`)) out.push(note(noteId(MED_BASE, MED_SPAN, m.id, d * SLOTS + i), at, t));
      });
    }
  }
  return out;
}

const syncMeds = debounce(async (ask) => {
  if (!store.me || !store.items.medicine) return;
  try { await services.device.notifications.syncLocal(MED_BASE, medicineNotes(store.items.medicine.filter(isMine), (store.items.dose || []).filter(isMine)), { ask }); }
  catch (e) { console.warn("couldn't schedule medicines on the phone", e); }
});

let watching = false;
/** In the app: keep the phone's medicine reminders in step (started by life/alarms watchAlarms). */
export function watchMedicines() {
  if (!isNative || watching) return;
  watching = true;
  // A medicine (or a dose) changed here (may ask for permission) or elsewhere (just follow)
  bus.on("items", (e) => { if (e?.kind === "medicine" || e?.kind === "dose") syncMeds(e.kind === "medicine" && !e.remote); });
  const replan = () => store.me && Promise.all([loadItems("medicine"), loadItems("dose")]).then(() => syncMeds(false)).catch(() => {});
  replan();
  services.device.native.onResume(replan);   // a week ahead from now, every time it's opened
}

// ── the screen ──────────────────────────────────────────────────────────────
export async function health(params, state, draw) {
  const key = sectionKey(params, SECTIONS);
  const [meds, doses, symptoms] = await Promise.all([loadItems("medicine"), loadItems("dose"), loadItems("symptom")]);
  const mine = { meds: meds.filter(isMine), doses: doses.filter(isMine), symptoms: symptoms.filter(isMine) };
  const body = { today: todayTab, meds: medsTab, fever: feverTab, guide: guideTab }[key](mine, state, draw);
  return toolPage({ tool: "health", sections: SECTIONS, current: key, cls: "life-tool health",
    banners: banner({ icon: "info", text: "Meowfee helps you remember and keep track. It isn't medical advice and doesn't replace a doctor or pharmacist. In an emergency call 999 (or 112 from a mobile)." }),
    action: key === "fever" ? fab({ label: "Log how you feel", onclick: () => symptomSheet(null) }) : key === "guide" ? null : fab({ label: "Add a medicine", onclick: () => medSheet(null) }) }, body);
}

function todayTab(mine, state, draw) {
  const day = today(), now = hm();
  const scheduled = mine.meds.filter((m) => !m.prn && m.times?.length && activeOn(m, day));
  const slots = scheduled.flatMap((m) => m.times.map((t) => ({ m, t }))).sort((a, b) => a.t.localeCompare(b.t));
  const doseFor = (m, t) => mine.doses.find((d) => d.medicine === m.id && d.day === day && d.slot === t);
  const prn = mine.meds.filter((m) => (m.prn || !m.times?.length) && m.on !== false);
  const low = mine.meds.filter((m) => m.stock != null && m.refill_at != null && m.stock <= m.refill_at);
  // adherence, last 7 days
  let due = 0, took = 0;
  for (let i = 1; i <= 7; i++) {
    const d = dayKey(new Date(Date.now() - i * 864e5));
    for (const m of mine.meds.filter((x) => !x.prn && x.times?.length && activeOn(x, d) && (!x.created_at || x.created_at * 1000 < fromKey(d).getTime() + 864e5))) {
      for (const t of m.times) { due++; if (mine.doses.some((x) => x.medicine === m.id && x.day === d && x.slot === t && x.status === "taken")) took++; }
    }
  }
  const lastTemp = mine.symptoms.filter((s) => s.temp != null).sort((a, b) => (b.at || b.created_at) - (a.at || a.created_at))[0];
  const lvl = lastTemp && Date.now() / 1000 - (lastTemp.at || lastTemp.created_at) < 86400 ? feverLevel(lastTemp.temp) : null;
  const when = (d) => new Date(d * 1000).toTimeString().slice(0, 5);
  return [
    lvl ? card({ cls: "fever-" + lvl[1], title: `${lastTemp.temp.toFixed(1)} °C · ${lvl[0]}`, icon: "thermo" }, h("small", lvl[2])) : null,
    low.length ? card({ cls: "fever-warn", title: "Time to refill", icon: "receipt" }, h("small", low.map((m) => `${m.name} (${m.stock} left)`).join(", "))) : null,
    slots.length ? card({ title: "Today's medicines", icon: "clock" }, klist(slots.map(({ m, t }) => {
      const d = doseFor(m, t);
      const late = !d && t < now;
      return row({ cls: "med-row" + (d ? " done" : late ? " late" : ""), emoji: m.emoji || "💊", title: `${t} · ${m.name}`,
        sub: [m.dose, FOOD.find((f) => f[0] === m.with_food && f[0])?.[1], m.reason && `for ${m.reason}`].filter(Boolean).join(" · "),
        trailing: d ? h("span.k-val", h("b", d.status === "taken" ? `Taken ${when(d.at)}` : "Skipped"))
          : [button("Skip", () => logDose(m, t, "skipped"), { kind: "line" }), button("Taken", () => logDose(m, t), { icon: "check", kind: "" })] });
    })))
      : empty({ icon: "health", title: "Nothing scheduled today", text: "Add a medicine or supplement with reminder times.", action: { label: "Add a medicine", onclick: () => medSheet(null) } }),
    prn.length ? card({ title: "When needed", icon: "health" }, klist(prn.map((m) => {
      const recent = mine.doses.filter((d) => d.medicine === m.id && d.status === "taken").sort((a, b) => b.at - a.at);
      const last = recent[0];
      const todayCount = recent.filter((d) => d.day === day).length;
      const waitH = m.min_gap_h && last ? m.min_gap_h - (Date.now() / 1000 - last.at) / 3600 : 0;
      const capped = m.max_per_day && todayCount >= m.max_per_day;
      return row({ emoji: m.emoji || "💊", title: m.name,
        sub: [m.dose, m.reason && `for ${m.reason}`, last ? `last ${new Date(last.at * 1000).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : null,
          m.max_per_day ? `${todayCount}/${m.max_per_day} today` : null].filter(Boolean).join(" · "),
        extra: waitH > 0 || capped ? h("small.warn-text", capped ? "That's today's maximum." : `Wait about ${Math.ceil(waitH * 60 / 30) * 30 / 60} h more before the next dose`) : null,
        trailing: button("Take now", async () => {
          if ((waitH > 0 || capped) && !(await confirmBox(capped ? `You've reached the daily maximum for ${m.name}. Take another anyway?` : `It's been less than ${m.min_gap_h} h since your last ${m.name}. Take it anyway?`, { ok: "Take anyway", danger: true }))) return;
          logDose(m, "");
        }, { icon: "add", kind: "" }) });
    }))) : null,
    due ? h("p.center.muted", h("small", `Last 7 days: ${took} of ${due} doses taken (${Math.round((took / due) * 100)}%).`)) : null,
  ];
}

function medsTab(mine) {
  const meds = [...mine.meds].sort((a, b) => (a.on === false) - (b.on === false) || a.name.localeCompare(b.name));
  return [
    meds.length ? card({ title: "My medicines", icon: "health" }, klist(meds.map((m) => {
      const sw = h("input", { type: "checkbox", checked: m.on !== false, "aria-label": `Reminders for ${m.name}` });
      sw.addEventListener("change", () => saveItem("medicine", m.id, { on: sw.checked }).catch(fail));
      const ended = m.end && m.end < today();
      return row({ emoji: m.emoji || "💊", title: m.name, badge: m.dose ? h("small", m.dose) : null, onclick: () => medSheet(m),
        sub: [m.reason && `For ${m.reason}`, m.prn || !m.times?.length ? "When needed" : `${m.times.join(", ")}${m.days?.length && m.days.length < 7 ? ` · ${m.days.map((d) => DAY[d]).join(" ")}` : ""}`,
          m.end ? (ended ? "course finished" : `until ${dateLabel(m.end)}`) : null, m.stock != null ? `${m.stock} left` : null].filter(Boolean).join(" · "),
        trailing: h("label.switch", sw, h("span")) });
    })))
      : empty({ icon: "health", title: "No medicines yet", text: "Add what you take, what it's for and when. Meowfee reminds you on your phone, with Taken and Snooze buttons.", action: { label: "Add a medicine", onclick: () => medSheet(null) } }),
    card({ title: "Common medicines", icon: "info" },
      h("p.muted", h("small", "Usual adult doses from the pack. Children's doses differ. Always read the label or ask a pharmacist, especially if pregnant, breastfeeding, or taking other medicines.")),
      klist(COMMON_MEDS.map((c) => row({ title: c.name, sub: c.for, chevron: true, onclick: () => commonSheet(c) })))),
  ];
}

function commonSheet(c) {
  sheet(c.name, (close) => h("div.stack",
    c.aka ? h("small.muted", `Also sold as: ${c.aka}`) : null,
    h("dl.kv", h("dt", "For"), h("dd", c.for), h("dt", "Usual adult dose"), h("dd", c.dose),
      c.gap ? [h("dt", "Gap between doses"), h("dd", `At least ${c.gap} h`)] : null, c.max ? [h("dt", "Maximum"), h("dd", c.max)] : null),
    c.note ? h("p", h("small", c.note)) : null,
    h("button.btn.block", { onclick: () => { close(); medSheet({ name: c.name, reason: c.for.split(",")[0].toLowerCase(), prn: true, min_gap_h: c.gap || null, _new: true }); } }, "Add to my medicines")));
}

function medSheet(m) {
  const isNew = !m?.id;
  m = m || {};
  const plan = m.prn ? "prn" : Object.entries(PLANS).find(([, v]) => v.join() === (m.times || []).join())?.[0] || (m.times?.length ? "custom" : "once");
  formSheet(isNew ? "Add a medicine" : m.name, [
    { name: "name", label: "Medicine", value: m.name || "", required: true, placeholder: "e.g. Paracetamol, Vitamin D, Amlodipine", datalist: COMMON_MEDS.map((c) => c.name) },
    { name: "reason", label: "What it's for", value: m.reason || "", placeholder: "e.g. fever, blood pressure, allergies" },
    { name: "dose", label: "Dose", value: m.dose || "", placeholder: "e.g. 500 mg, 1 tablet, 5 ml" },
    { name: "form", label: "Type", type: "chips", value: m.form || "tablet", options: FORMS },
    { type: "section", label: "When" },
    { name: "plan", label: "How often", type: "chips", value: plan, options: [["once", "Once a day"], ["twice", "Twice"], ["thrice", "3 times"], ["four", "4 times"], ["night", "At night"], ["custom", "My times"], ["prn", "When needed"]] },
    { name: "times", label: "Reminder times (for “My times”)", value: (m.times || []).join(", "), placeholder: "e.g. 07:30, 13:00, 19:30" },
    { name: "days", label: "Days (blank = every day)", value: (m.days || []).map((d) => DAY[d]).join(" "), placeholder: "e.g. Mon Wed Fri" },
    { name: "with_food", label: "Food", type: "chips", value: m.with_food || "", options: FOOD },
    { name: "start", label: "Start", type: "date", value: m.start || today() },
    { name: "end", label: "End (for a course, e.g. antibiotics: finish it)", type: "date", value: m.end || "" },
    { name: "min_gap_h", label: "Hours between doses (when needed)", type: "number", value: m.min_gap_h ?? "" },
    { name: "max_per_day", label: "Most doses a day (when needed)", type: "number", value: m.max_per_day ?? "" },
    { type: "section", label: "Supply" },
    { name: "stock", label: "Doses left (blank = don't track)", type: "number", value: m.stock ?? "" },
    { name: "refill_at", label: "Remind me to refill at", type: "number", value: m.refill_at ?? "" },
    { name: "notes", label: "Notes", type: "textarea", value: m.notes || "", placeholder: "Prescribed by, side effects to watch…" },
    { name: "share", label: "Let my partner see this", type: "checkbox", value: m.id ? !m.private : false },
  ], async (d) => {
    const times = d.plan === "prn" ? [] : d.plan === "custom"
      ? [...new Set((d.times.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/g) || []).map((t) => t.replace(".", ":").padStart(5, "0")))].sort()
      : PLANS[d.plan];
    if (d.plan === "custom" && !times.length) { toast("Add at least one time, like 08:00"); return false; }
    const days = [...new Set(DAY.map((n, i) => (new RegExp(n, "i").test(d.days) ? i : -1)).filter((i) => i >= 0))];
    const data = { name: d.name, reason: d.reason, dose: d.dose, form: d.form, times, days: days.length === 7 ? [] : days, prn: d.plan === "prn",
      with_food: d.with_food, start: d.start || null, end: d.end || null, min_gap_h: d.min_gap_h, max_per_day: d.max_per_day,
      stock: d.stock, refill_at: d.refill_at, notes: d.notes, emoji: { syrup: "🥄", drops: "💧", inhaler: "🌬️", cream: "🧴", injection: "💉" }[d.form] || "💊", fired: "" };
    if (isNew) await addItem("medicine", { ...data, private: !d.share });
    else await saveItem("medicine", m.id, { ...data, private: !d.share });
    if (times.length && !isNative && "Notification" in window && Notification.permission !== "granted") toast("Turn on notifications in Settings so reminders reach your phone");
    else toast(isNew ? "Added" : "Saved");
  }, { submit: isNew ? "Add" : "Save", extra: isNew ? null : (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "8px" }, onclick: async () => { if (await confirmBox(`Remove ${m.name}?`, { ok: "Remove", danger: true })) { close(); removeItem("medicine", m.id).catch(fail); } } }, "Remove") });
}

function feverTab(mine, state, draw) {
  const list = [...mine.symptoms].sort((a, b) => (b.at || b.created_at) - (a.at || a.created_at));
  const temps = list.filter((s) => s.temp != null && (s.at || s.created_at) > Date.now() / 1000 - 14 * 86400).reverse();
  const recent = list.filter((s) => (s.at || s.created_at) > Date.now() / 1000 - 3 * 86400);
  const seen = new Set(recent.flatMap((s) => s.symptoms || []));
  const tips = GUIDE.filter((g) => ({ fever: ["Fever", "Chills"], cold: ["Runny nose", "Blocked nose", "Sneezing", "Body aches"], cough: ["Cough"], throat: ["Sore throat"], headache: ["Headache"],
    tummy: ["Nausea", "Vomiting", "Diarrhoea", "Stomach ache"], heartburn: ["Heartburn"], allergy: ["Itchy eyes", "Rash"] }[g.k] || []).some((x) => seen.has(x)));
  const red = [...seen].filter((x) => ["Short of breath", "Chest pain"].includes(x));
  const feverDays = new Set(list.filter((s) => s.temp >= 38).map((s) => s.day));
  return [
    red.length ? card({ tone: "bad", title: red.join(" and "), icon: "alert" }, h("small", "These need a doctor soon. If it's severe or sudden, call 999 now.")) : null,
    feverDays.size >= 3 && recent.some((s) => s.temp >= 38) ? card({ tone: "warn", title: `Fever on ${feverDays.size} days`, icon: "thermo" },
      h("small", "A fever lasting more than 3 days should be checked by a doctor. In Malaysia, ask about a dengue test.")) : null,
    temps.length >= 2 ? card({ title: "Temperature, last 2 weeks", icon: "report" },
      lineChart([temps.map((s) => [new Date((s.at || s.created_at) * 1000).toLocaleString([], { day: "numeric", hour: "2-digit" }), s.temp])], { min: 35.5, max: 41, fmt: (v) => `${v.toFixed(1)}°`, labels: ["Temperature in °C"] })) : null,
    ...(tips.length ? [card({ title: "What may help", icon: "bulb" }, tips.map(guideCard))] : []),
    list.length ? card({ title: "Log", icon: "thermo" }, klist(list.slice(0, 60).map((s) => {
      const lvl = feverLevel(s.temp);
      return row({ icon: "thermo", cat: "body", onclick: () => symptomSheet(s),
        title: [s.temp != null ? `${s.temp.toFixed(1)} °C` : null, s.severity != null ? `${["Fine", "A bit off", "Unwell", "Quite unwell", "Very unwell", "Awful"][s.severity]} (${s.severity}/5)` : null].filter(Boolean).join(" · ") || "Note", badge: lvl ? h("small.muted", lvl[0]) : null,
        sub: [new Date((s.at || s.created_at) * 1000).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), s.episode, (s.symptoms || []).join(", ")].filter(Boolean).join(" · ") });
    })))
      : empty({ icon: "thermo", title: "Feeling unwell?", text: "Log your temperature and symptoms. Tracking them over a few days helps you (and your doctor) see the pattern.", action: { label: "Log how you feel", onclick: () => symptomSheet(null) } }),
  ];
}

function symptomSheet(s) {
  const isNew = !s?.id;
  s = s || {};
  const picked = new Set(s.symptoms || []);
  const last = (store.items.symptom || []).filter(isMine).find((x) => x.episode);
  sheet(isNew ? "How are you feeling?" : "Edit entry", (close) => {
    const temp = h("input", { type: "number", step: "0.1", min: "34", max: "43", inputmode: "decimal", placeholder: "e.g. 37.8", value: s.temp ?? "" });
    const sev = h("input", { type: "range", min: 0, max: 5, step: 1, value: s.severity ?? 2, "aria-label": "How unwell" });
    const sevLabel = h("small", "");
    const setSev = () => (sevLabel.textContent = ["Fine", "A bit off", "Unwell", "Quite unwell", "Very unwell", "Awful"][sev.value]);
    sev.addEventListener("input", setSev); setSev();
    const lvl = h("small.muted");
    const showLvl = () => { const v = parseFloat(temp.value); const l = feverLevel(Number.isFinite(v) ? v : null); lvl.textContent = l ? `${l[0]}: ${l[2]}` : ""; };
    temp.addEventListener("input", showLvl); showLvl();
    const ep = h("input", { type: "text", maxlength: 60, placeholder: "e.g. Flu, Nov 2026 (groups entries)", value: s.episode ?? (isNew && last && Date.now() / 1000 - last.created_at < 7 * 86400 ? last.episode : "") });
    const notes = h("textarea", { rows: 2, placeholder: "Anything else: what you ate, medicine taken, how you slept…" }, s.notes || "");
    return h("form.stack", {
      onsubmit: async (e) => {
        e.preventDefault();
        const t = temp.value === "" ? null : Number(temp.value);
        if (t != null && (t < 34 || t > 43)) { toast("That temperature doesn't look right (°C)"); return; }
        const data = { day: s.day || today(), at: s.at || Date.now() / 1000, temp: t, symptoms: [...picked], severity: Number(sev.value), episode: ep.value.trim(), notes: notes.value.trim() };
        try {
          if (isNew) await addItem("symptom", { ...data, private: true }); else await saveItem("symptom", s.id, data);
          close();
          const l = feverLevel(t);
          if (l && l[1] === "bad") toast(l[2]);
        } catch (err) { fail(err); }
      },
    },
    h("label.field", h("span", "Temperature (°C)"), temp), lvl,
    h("label.field", h("span", "How unwell"), sev), sevLabel,
    h("div.field", h("span", "Symptoms"), h("div.chips", SYMPTOMS.map((x) => {
      const b = h("button.chip" + (picked.has(x) ? ".on" : ""), { type: "button", onclick: () => { picked.has(x) ? picked.delete(x) : picked.add(x); b.classList.toggle("on"); } }, x);
      return b;
    }))),
    h("label.field", h("span", "Illness (optional)"), ep),
    h("label.field", h("span", "Notes"), notes),
    h("button.btn.block", { type: "submit" }, isNew ? "Save" : "Save changes"),
    isNew ? null : h("button.btn.line.block", { type: "button", onclick: async () => { close(); removeItem("symptom", s.id).catch(fail); } }, "Delete"));
  });
}

const guideCard = (g) => h("details.k-more.guide",
  h("summary", kicon("health", { emoji: g.icon, cat: "body" }), h("span.k-more-l", h("b", g.t)), h("span.k-more-chev", glyph("chevron-down"))),
  h("div.k-more-body",
    h("p", h("small.muted", "Usually helps")), h("ul", g.help.map((x) => h("li", x))),
    h("p", h("small.muted", "See a doctor if")), h("ul.warn-list", g.see.map((x) => h("li", x)))));

function guideTab() {
  return [
    card({ tone: "bad", title: "Call 999 (or 112) for", icon: "alert" }, h("ul", EMERGENCY.map((x) => h("li", h("small", x))))),
    card({ title: "Common illnesses", icon: "doc" }, GUIDE.map(guideCard)),
    card({ title: "Staying well", icon: "sparkle" }, h("ul",
      ["Sleep 7–9 hours; it's when your body repairs.", "Wash hands before eating and after the toilet or public transport.", "Stay up to date with vaccines (flu yearly if you're at risk).",
        "In Malaysia: clear standing water at home weekly to stop Aedes mosquitoes (dengue).", "A yearly check-up after 30: blood pressure, sugar, cholesterol.",
        "Keep a small kit: thermometer, paracetamol, ORS, plasters, antiseptic, antihistamine.", "Finish antibiotics exactly as prescribed; never share them."].map((x) => h("li", h("small", x))))),
    h("p.center.muted", h("small", "General information for adults, based on common public-health advice. It isn't a diagnosis. When in doubt, ask a pharmacist or doctor.")),
  ];
}
