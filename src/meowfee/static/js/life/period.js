// life/period — cycle tracking, for whoever has a cycle, plus a partner view.
//
// Who sees what:
// • Tracking is a per-person choice ("Track my cycle"), never decided by gender
//   alone. Female → offered once, male → off, other/unset → asked. Turning it on
//   asks for consent first (the server records when).
// • Logs belong to their author. One switch, "Share with <partner>", gives the partner a
//   read-only view of everything (services/cycle.py works it out): phase, predictions,
//   fertile days, and the full calendar with every day log (flow, symptoms, moods,
//   temperature, tests, notes…) so they can spot irregularities. Only the tracker can
//   change anything. Intimacy is never shared.
// • Two people who both track each see "Me" and the other's name as tabs.
// Predictions come from your own history and aren't contraception.
import { h, store, toast, fail, sheet, confirmBox, dayKey, fromKey, dateLabel } from "../core.js";
import {
  toolPage,
  sectionKey,
  keep,
  card,
  list,
  row,
  stats,
  stat,
  empty,
  fab,
  segmented,
  monthSwitch,
  banner,
  button,
  kicon,
} from "../ui/kit.js";
import { addItem, loadItems, saveItem } from "../ui/items.js";
import { api, del, patch, post } from "../application/remote.js";

// Today (phase, next period, log) · Calendar (log or change days) · Stats (cycle lengths, symptoms). Settings and
// sharing open from the banner. Consent, sharing and the partner view are unchanged. See ui/kit.js.
const SECTIONS = [
  { key: "today", label: "Today", icon: "period", cat: "body" },
  { key: "calendar", label: "Calendar", icon: "calendar", cat: "body" },
  { key: "stats", label: "Stats", icon: "report", cat: "body" },
];
const SINGLE = [{ key: "today", label: "Period", icon: "period", cat: "body" }];
// The icon each phase uses (the emoji above is for the classic-emoji style).
const PHASE_ICON = { period: "period", follicular: "sprout", fertile: "sparkle", ovulation: "target", luteal: "sleep", late: "clock" };
const phaseIcon = (phase) => kicon(PHASE_ICON[phase] || "period", { emoji: (PHASE[phase] || [""])[0], cat: "body" });

const FLOWS = [["spotting", "💧", "Spotting"], ["light", "🩸", "Light"], ["medium", "🩸🩸", "Medium"], ["heavy", "🩸🩸🩸", "Heavy"]];
const SYMPTOMS = ["Cramps", "Headache", "Backache", "Bloating", "Tender breasts", "Acne", "Tiredness", "Nausea", "Cravings", "Insomnia",
  "Diarrhoea", "Constipation", "Dizziness", "Hot flushes", "Joint pain", "Spotting"];
const MOODS = ["😊 Happy", "😌 Calm", "😢 Sad", "😠 Irritable", "😰 Anxious", "🥱 Low energy", "😍 Loving", "🤯 Moody"];
const DISCHARGE = [["", "None"], ["dry", "Dry"], ["sticky", "Sticky"], ["creamy", "Creamy"], ["watery", "Watery"], ["egg-white", "Egg white"], ["unusual", "Unusual"]];
const FLOW_SET = new Set(["light", "medium", "heavy"]);
const PHASE = {
  period: ["🌸", "Period", "Rest, warmth and iron-rich food help. Light exercise like walking or yoga can ease cramps."],
  follicular: ["🌱", "Follicular", "Energy usually rises. A good time for harder workouts and new things."],
  fertile: ["🌼", "Fertile window", "Pregnancy is most likely around now."],
  ovulation: ["🥚", "Ovulation (estimated)", "The most fertile day of the cycle."],
  luteal: ["🌙", "Luteal", "Some feel bloated or moody before a period (PMS). Sleep, magnesium-rich food and less salt can help."],
  late: ["⏰", "Period late", "Stress, travel, illness or pregnancy can delay a period. If you might be pregnant, a test is reliable from the first missed day."],
};
// For a partner: what's common in each phase, and simple ways to help. Neutral
// wording ("they", the person's name) so it fits any couple.
const SUPPORT = {
  period: ["Energy is often lower. Cramps, tiredness or headaches are common.",
    ["Ask what would help today: a hot-water bottle, a warm drink, a quiet night.", "Pick up a few extra chores without being asked.", "Keep plans flexible and snacks nearby."]],
  follicular: ["Energy and mood often lift after a period.",
    ["A good time for plans, dates and trying something new together.", "Join in if they feel like being active."]],
  fertile: ["Energy and confidence are often at their highest.",
    ["If you're trying for a baby, or trying not to, these are the days that matter most.", "Plan something fun together."]],
  luteal: ["Energy can dip towards the end. Some people get PMS: bloating, cravings, low mood or irritability.",
    ["Be patient, and don't take mood changes personally.", "Comfort food, rest and early nights help.", "Check in: “How are you feeling today?”"]],
  late: ["Periods can be late because of stress, travel, illness or pregnancy.",
    ["Check in gently, without pressure.", "Let them decide if and when to talk about it."]],
};
const NOTE = "Predictions are estimates from logged days. They aren't a form of contraception and can't rule out pregnancy. Talk to a doctor about very painful, very heavy or irregular periods.";

// ── the maths (same as services/cycle.py) ───────────────────────────────────
const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return dayKey(d); };
const diff = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 864e5);
const short = (k) => fromKey(k).toLocaleDateString([], { day: "numeric", month: "short" });
const plural = (n, one, many) => (n === 1 ? one : many).replace("{n}", n);
export function cyclePeriods(days) {
  const flow = [...new Set(days.filter((d) => FLOW_SET.has(d.flow)).map((d) => d.day))].sort();
  const out = [];
  for (const d of flow) { const last = out[out.length - 1]; if (last && diff(last[1], d) <= 2) last[1] = d; else out.push([d, d]); }
  return out;
}
export function cycleInfo(days, prof = {}, today = dayKey()) {
  const ps = cyclePeriods(days), starts = ps.map((p) => p[0]);
  const cycles = starts.slice(1).map((s, i) => diff(starts[i], s)).filter((n) => n >= 15 && n <= 60);
  const lens = ps.map(([a, b]) => diff(a, b) + 1).filter((n) => n < 15);
  const avg = (xs) => Math.round(xs.reduce((s, x) => s + x, 0) / xs.length);
  const cycle = cycles.length ? avg(cycles.slice(-6)) : Number(prof.cycle_len || 28);
  const period = lens.length ? avg(lens.slice(-6)) : Number(prof.period_len || 5);
  const luteal = Number(prof.luteal_len || 14);
  if (!starts.length) return { cycles, lens, cycle, period, luteal, periods: ps };
  const last = starts[starts.length - 1];
  const next = addDays(last, cycle);
  const late = today > next ? diff(next, today) : 0;
  const ovulation = addDays(next, -luteal);
  const fertileFrom = addDays(ovulation, -5), fertileTo = addDays(ovulation, 1);
  const cycleDay = diff(last, today) + 1;
  const inLogged = ps.some(([a, b]) => today >= a && today <= b);
  const endedEarly = days.some((d) => d.ended && d.day >= last && d.day <= today);
  const phase = late ? "late" : inLogged || (!endedEarly && cycleDay <= period && cycleDay >= 1) ? "period"
    : today === ovulation ? "ovulation" : today >= fertileFrom && today <= fertileTo ? "fertile" : today < fertileFrom ? "follicular" : "luteal";
  const spread = cycles.length >= 3 ? Math.max(...cycles.slice(-6)) - Math.min(...cycles.slice(-6)) : null;
  return { cycles, lens, cycle, period, luteal, periods: ps, last, next, late, ovulation, fertileFrom, fertileTo, cycleDay, phase, spread };
}
/** Predicted period / fertile / ovulation days for the calendar (next 3 cycles). */
function predicted(info) {
  const out = new Map();
  if (!info.next) return out;
  for (let c = 0; c < 3; c++) {
    const start = addDays(info.next, c * info.cycle), ov = addDays(start, -info.luteal);
    for (let i = -5; i <= 1; i++) out.set(addDays(ov, i), i === 0 ? "ovulation" : "fertile");
    for (let i = 0; i < info.period; i++) out.set(addDays(start, i), "pred");
  }
  return out;
}
const chance = (phase) => ({ fertile: "High", ovulation: "Highest", period: "Low", follicular: "Low", luteal: "Low", late: "—" })[phase] || "—";

// ── who tracks ──────────────────────────────────────────────────────────────
// Profiles from before "Track my cycle" existed: any cycle setting means they used it.
const LEGACY = ["cycle_len", "period_len", "luteal_len", "cycle_goal", "cycle_share", "cycle_remind_period", "cycle_remind_fertile", "cycle_remind_log", "cycle_notified"];
/** "on" | "off" | "ask" (not decided yet). */
export function trackState(p = store.me?.profile || {}) {
  if (p.cycle_track === true) return "on";
  if (p.cycle_track === false) return "off";
  if (LEGACY.some((k) => k in p)) return "on";
  return p.gender === "male" ? "off" : "ask";
}
const consented = (p = store.me?.profile || {}) => !!p.cycle_consent;
const partnerShares = () => !!store.partner?.profile?.cycle_shared;
/**
 * How the Period tool should appear for the signed-in person:
 *  "track"   – they track (or haven't decided and should be offered it); no partner summary
 *  "partner" – they don't track, but their partner shares a summary with them
 *  "both"    – they track and their partner shares too (tabs: Me / partner's name)
 *  "none"    – nothing to show (e.g. a man whose partner doesn't share); they can
 *              still turn tracking on in Settings → Personal info.
 */
export function periodMode() {
  const mine = trackState() !== "off", theirs = partnerShares();
  return mine && theirs ? "both" : mine ? "track" : theirs ? "partner" : "none";
}

// ── consent & switching on/off ──────────────────────────────────────────────
function consentCard(onYes, onNo) {
  const point = (icon, title, text) => h("li", h("span.pt-ic", { "aria-hidden": "true" }, kicon(icon, { cat: "body" })), h("div", h("b", title), h("br"), h("small", text)));
  return h("section.card.pt-consent",
    h("h3", "Before you start"),
    h("p.muted", h("small", "Cycle data is health data, so we ask first.")),
    h("ul.pt-points",
      point("doc", "What's saved", "Only what you log: period days, symptoms, moods and anything else you choose to add."),
      point("lock", "Private by default", "Only you can see your logs. Not your partner, not anyone else."),
      point("heart", "Sharing is up to you", "You can let your partner see your calendar and logs, read-only, and stop anytime."),
      point("delete", "Yours to delete", "Delete all your cycle data anytime in the tracker's settings. It stays on this Meowfee server and is never used for ads.")),
    h("button.btn.block", { onclick: onYes }, "I agree, start tracking"),
    onNo ? h("button.btn.ghost.block", { onclick: onNo, style: { marginTop: "10px" } }, "Not now") : null);
}
async function setTracking(on) {
  const r = await post("/api/cycle/tracking", { on });
  store.me = r.user;
  if (r.partner !== undefined) store.partner = r.partner;
}
/** Turn tracking on (asks for consent first). */
export function startTracking(after) {
  sheet(null, (close) => consentCard(async () => { try { await setTracking(true); close(); toast("Cycle tracking is on"); after?.(); } catch (e) { fail(e); } }, () => close()));
}
async function stopTracking(after) {
  if (!(await confirmBox("Turn off cycle tracking?", { ok: "Turn off" }))) return;
  try { await setTracking(false); toast("Cycle tracking is off. Your logs are kept until you delete them."); after?.(); } catch (e) { fail(e); }
}
async function deleteAll(after) {
  if (!(await confirmBox("Delete all your cycle data? Every logged day and cycle setting goes, and sharing stops. This can't be undone.", { ok: "Delete everything", danger: true }))) return;
  try {
    const r = await del("/api/cycle/data");
    store.me = r.user; store.items.cycle = []; store.items.cycle_share = [];
    toast("All your cycle data is deleted"); after?.();
  } catch (e) { fail(e); }
}
/** The "Track my cycle" row for Settings → Personal info. */
export function cycleSettingRow(after) {
  const on = trackState() === "on" && consented();
  const i = h("input", { type: "checkbox", checked: on, "aria-label": "Track my cycle" });
  i.addEventListener("change", () => { i.checked = on; on ? stopTracking(after) : startTracking(after); });
  return h("div.row.between.pt-setting", { style: { marginTop: "10px" } },
    h("div.grow", h("b", "Track my cycle"), h("br"), h("small.muted", on ? "On · private to you" : "Off · for anyone who has periods")),
    h("label.switch", i, h("span")));
}

// ── logging a day ───────────────────────────────────────────────────────────
function daySheet(key, existing, after) {
  const prof = store.me.profile || {};
  const st = { flow: "", symptoms: [], moods: [], discharge: "", temp: null, sex: "", test: "", pill: null, notes: "", ...(existing || {}) };
  let more = !!(st.discharge || st.temp || st.test || st.pill != null || st.notes || st.sex);
  sheet(key === dayKey() ? "Today" : dateLabel(fromKey(key)), (close) => {
    const body = h("div.stack.cycle-log");
    const toggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
    const draw = () => {
      const chips = (opts, isOn, onTap) => h("div.chips", opts.map(([v, l]) => h("button.chip" + (isOn(v) ? ".on" : ""), { type: "button", onclick: () => { onTap(v); draw(); } }, l)));
      const extra = () => {
        const temp = h("input", { type: "number", step: "0.01", min: "34", max: "40", inputmode: "decimal", placeholder: "e.g. 36.45", value: st.temp ?? "" });
        temp.addEventListener("input", () => (st.temp = temp.value === "" ? null : Number(temp.value)));
        const notes = h("textarea", { rows: 2, placeholder: "Anything else" }, st.notes || ""); notes.addEventListener("input", () => (st.notes = notes.value));
        return [
          h("div.field", h("span", "Discharge"), chips(DISCHARGE, (v) => st.discharge === v, (v) => (st.discharge = v))),
          // intimacy only for people who switched it on in settings (off by default)
          prof.cycle_intimacy || st.sex ? h("div.field", h("span", "Intimacy (private)"), chips([["", "—"], ["none", "None"], ["protected", "Protected"], ["unprotected", "Unprotected"]], (v) => st.sex === v, (v) => (st.sex = v))) : null,
          h("div.field", h("span", "Ovulation test"), chips([["", "—"], ["negative", "Negative"], ["positive", "Positive"]], (v) => st.test === v, (v) => (st.test = v))),
          h("div.field", h("span", "Pill"), chips([[null, "—"], [true, "Taken"], [false, "Missed"]], (v) => st.pill === v, (v) => (st.pill = v))),
          h("label.field", h("span", "Basal body temperature (°C, on waking)"), temp),
          h("label.field", h("span", "Notes"), notes)];
      };
      body.replaceChildren(
        h("div.field", h("span", "Flow"), chips([["", "None"], ...FLOWS.map(([v, e, l]) => [v, `${e} ${l}`])], (v) => st.flow === v, (v) => (st.flow = v))),
        h("div.field", h("span", "Symptoms"), chips(SYMPTOMS.map((x) => [x, x]), (v) => st.symptoms.includes(v), (v) => (st.symptoms = toggle(st.symptoms, v)))),
        h("div.field", h("span", "Mood"), chips(MOODS.map((x) => [x, x]), (v) => st.moods.includes(v), (v) => (st.moods = toggle(st.moods, v)))),
        more ? extra() : h("button.btn.small.ghost", { type: "button", onclick: () => { more = true; draw(); } }, "More: discharge, tests, temperature, notes"),
        h("button.btn.block", { type: "button", onclick: save }, "Save"));
    };
    async function save() {
      const data = { day: key, ...st };
      try { existing?.id ? await saveItem("cycle", existing.id, data) : await addItem("cycle", data); close(); after(); }
      catch (e) { fail(e); }
    }
    draw();
    return body;
  });
}

// ── settings ────────────────────────────────────────────────────────────────
function settingsSheet(after) {
  const p = store.me.profile || {};
  const st = { cycle_goal: p.cycle_goal || "track", cycle_len: p.cycle_len || 28, period_len: p.period_len || 5, luteal_len: p.luteal_len || 14,
    cycle_remind_period: p.cycle_remind_period !== false, cycle_remind_fertile: !!p.cycle_remind_fertile, cycle_remind_log: !!p.cycle_remind_log,
    cycle_intimacy: !!p.cycle_intimacy, cycle_share: !!p.cycle_share };
  const name = store.partner?.display_name;
  sheet("Period settings", (close) => {
    const body = h("div.stack.pt-settings");
    const num = (k, label, min, max) => { const i = h("input", { type: "number", min, max, value: st[k] }); i.addEventListener("input", () => (st[k] = Number(i.value))); return h("label.field", h("span", label), i); };
    const sw = (k, label, sub, redraw) => { const i = h("input", { type: "checkbox", checked: st[k] }); i.addEventListener("change", () => { st[k] = i.checked; if (redraw) draw(); }); return h("li", h("div.grow", h("b", label), sub ? [h("br"), h("small.muted", sub)] : null), h("label.switch", i, h("span"))); };
    const draw = () => body.replaceChildren(
      name ? h("section.pt-group",
        h("h3", "Sharing"),
        h("ul.list",
          sw("cycle_share", `Share with ${name}`, `${name} can see your whole period calendar and every log, read-only: periods, predictions, fertile days, flow, symptoms, moods, temperature, tests, the pill and notes. So they can check on you and notice if something's irregular. Only you can change anything.`)),
        h("small.muted", "Intimacy is never shared. You can stop sharing anytime.")) : null,
      h("section.pt-group",
        h("h3", "Reminders"),
        h("ul.list",
          sw("cycle_remind_period", "Period coming", "A notification 2 days before"),
          sw("cycle_remind_fertile", "Fertile window", "When your fertile days start"),
          sw("cycle_remind_log", "Daily log reminder", "At 8 pm"))),
      h("details.pt-group",
        h("summary", h("b", "Your cycle")),
        h("div.field", h("span", "Goal"), h("div.chips", [["track", "Just track"], ["avoid", "Avoid pregnancy"], ["conceive", "Trying to conceive"]].map(([k, l]) =>
          h("button.chip" + (st.cycle_goal === k ? ".on" : ""), { type: "button", onclick: () => { st.cycle_goal = k; draw(); } }, l)))),
        num("cycle_len", "Usual cycle length (days)", 18, 50), num("period_len", "Usual period length (days)", 1, 12), num("luteal_len", "Luteal phase (days, usually 12–16)", 9, 18),
        h("small.muted", "Used until you've logged a few cycles: then your own history takes over."),
        h("ul.list", sw("cycle_intimacy", "Log intimacy", "Optional, off by default. Private to you and never shared."))),
      h("button.btn.block", { type: "button", onclick: async () => {
        try { const r = await patch("/api/me", { profile: st }); store.me = r.user; close(); after(); } catch (e) { fail(e); }
      } }, "Save"),
      h("section.pt-group.pt-danger",
        h("h3", "Your data"),
        h("button.btn.ghost.block", { type: "button", onclick: () => { close(); stopTracking(after); } }, "Turn off cycle tracking"),
        h("button.btn.ghost.block.pt-delete", { type: "button", onclick: () => { close(); deleteAll(after); } }, "Delete all my cycle data")));
    draw();
    return body;
  });
}

// ── your partner's summary ──────────────────────────────────────────────────
async function loadPartner() {
  try { return (await api(`/api/cycle/partner?day=${dayKey()}`)).share; } catch { return null; }
}
function ring(day, len, cls = "") {
  return h("div.cycle-ring" + cls, { style: { "--p": `${Math.min(1, (day || 0) / len) * 360}deg` } },
    h("div", h("small", "Day"), h("b", String(day)), h("small", `of ~${len}`)));
}
function partnerStatus(s) {
  return s.phase === "period" ? "Period now" : s.late ? plural(s.late, "Late by {n} day", "Late by {n} days")
    : s.days_until === 0 ? "Period expected today" : plural(s.days_until, "Next period in about {n} day", "Next period in about {n} days");
}
/** Your partner's shared summary as a small card (Home). Fills itself in. */
export function partnerCycleCard() {
  if (!store.partner || !partnerShares()) return null;
  const card = h("a.card.cycle-partner.pt-mini", { href: "#/wellbeing/period" });
  loadPartner().then((s) => {
    if (!s) { card.remove(); return; }
    const [icon, label] = PHASE[s.phase] || ["🌸", "Cycle"];
    card.replaceChildren(h("b", `${icon} ${s.name}: ${label}`), h("br"), h("small", partnerStatus(s)),
      SUPPORT[s.phase] ? h("p.muted", h("small", SUPPORT[s.phase][1][0])) : null);
  });
  return card;
}
function partnerScreen(s, state, draw) {
  const name = store.partner?.display_name || "Your partner";
  if (!s) {
    return h("section.card.k-card.center.pt-empty", h("div.pt-big", kicon("heart", { cat: "body" })), h("h3", `${name}'s cycle`),
      h("p.muted", `When ${name} tracks their cycle and chooses to share it, you'll see it here: their phase, next period and how you can help.`));
  }
  const [icon, label] = PHASE[s.phase] || PHASE.follicular;
  const [expect, tips] = SUPPORT[s.phase] || SUPPORT.follicular;
  const prof = store.me.profile || {};
  const remind = h("input", { type: "checkbox", checked: !!prof.cycle_partner_remind });
  remind.addEventListener("change", async () => {
    try { const r = await patch("/api/me", { profile: { cycle_partner_remind: remind.checked } }); store.me = r.user; toast(remind.checked ? "We'll remind you 2 days before" : "Reminder off"); }
    catch (e) { remind.checked = !remind.checked; fail(e); }
  });
  const logged = [...(s.moods || []), ...(s.symptoms || [])];
  return [
    h("section.card.cycle-hero.pt-hero.pt-partner",
      ring(s.cycle_day, s.cycle_len, ".partner"),
      h("div.grow",
        h("small.muted", name), h("br"),
        h("b.pt-phase", phaseIcon(s.phase), label), h("br"),
        h("small", partnerStatus(s)),
        s.next_period && !s.late && s.phase !== "period" ? [h("br"), h("small.muted", `Around ${short(s.next_period)}`)] : null,
        // fertile window only when shared
        s.fertile_from ? [h("br"), h("small.muted", `Fertile ${short(s.fertile_from)} – ${short(s.fertile_to)}`)] : null)),
    logged.length ? h("section.card", h("small.muted", `Today ${name} logged`), h("p", logged.join(" · "))) : null,
    s.history ? partnerCalendar(s, state, draw, name) : null,
    s.history ? historyCard(s.history, name) : null,
    h("section.card.pt-support",
      h("h3", "How to support"),
      h("p.muted", h("small", expect)),
      h("ul.pt-tips", tips.map((t) => h("li", t))),
      h("small.muted", "Everyone is different: asking beats guessing.")),
    h("ul.list.card.pt-card-list",
      h("li", h("div.grow", h("b", `Remind me before ${name}'s period`), h("br"), h("small.muted", "A notification about 2 days before")), h("label.switch", remind, h("span")))),
    h("p.center.muted", h("small", `${name} chose to share this with you. It's read-only: only ${name} can change it.`)),
  ];
}
/** Your partner's calendar, worked out from the logs they share, the same way as your own. */
function partnerCalendar(s, state, draw, name) {
  const days = s.history.logs || [];
  const info = cycleInfo(days, { cycle_len: s.cycle_len, period_len: s.period_len, luteal_len: s.luteal }, s.today);
  state.pmonth ||= s.today.slice(0, 7);
  return calendarCard({ info, byDay: new Map(days.map((d) => [d.day, d])), today: s.today, month: state.pmonth, title: `${name}'s calendar`,
    onMonth: (mk) => { state.pmonth = mk; draw(); }, onDay: (k, d) => partnerDaySheet(k, d, name), hint: "Tap a day to see what they logged." });
}
/** The full details a partner chose to share: irregularity hint, periods, cycle lengths and day logs. */
function historyCard(hs, name) {
  const line = (d) => dayLine(d).join(" · ");
  const logs = [...hs.logs].reverse().filter((d) => line(d));   // a day with nothing to show is skipped
  return h("section.card.pt-history",
    h("h3", `${name}'s details`),
    hs.irregular ? h("p.pt-irregular", h("small", `⚠️ Recent cycles vary a lot (${Math.min(...hs.cycles)}–${Math.max(...hs.cycles)} days). If it keeps up, it may be worth mentioning to a doctor.`)) : null,
    hs.avg_cycle ? h("p", h("small", `Average cycle ~${hs.avg_cycle} days`, hs.cycles.length ? ` · recent: ${hs.cycles.join(", ")}` : "")) : null,
    hs.periods.length ? h("details", { open: true }, h("summary", h("b", "Periods")),
      h("ul.list", [...hs.periods].reverse().map((p) => h("li", h("div.grow", h("b", `${short(p.start)} – ${short(p.end)}`), h("br"), h("small.muted", plural(p.days, "{n} day", "{n} days"))))))) : null,
    h("details", h("summary", h("b", `Daily logs (${logs.length})`)),
      logs.length ? h("ul.list", logs.map((d) => h("li", h("div.grow", h("b", short(d.day)), h("br"), h("small", line(d)))))) : h("p.muted", "Nothing logged yet.")));
}

// ── the calendar (yours to log in; your partner's, read-only) ────────────────
function calendarCard({ info, byDay, today, month, onMonth, onDay, hint, title = "Calendar" }) {
  const pred = predicted(info), [y, m] = month.split("-").map(Number);
  const first = new Date(y, m - 1, 1), offset = (first.getDay() + 6) % 7, n = new Date(y, m, 0).getDate();
  const logged = new Set(info.periods.flatMap(([a, b]) => { const out = []; for (let k = a; k <= b; k = addDays(k, 1)) out.push(k); return out; }));
  const cells = [...Array(offset).fill(null), ...Array.from({ length: n }, (_, i) => dayKey(new Date(y, m - 1, i + 1)))];
  return card({ title, icon: "calendar" },
    monthSwitch(month, onMonth),
    h("div.cycle-cal", ["M", "T", "W", "T", "F", "S", "S"].map((d) => h("small.cc-h", d)), cells.map((k) => {
      if (!k) return h("span");
      const cls = logged.has(k) ? "period" : pred.get(k) || "";
      const d = byDay.get(k);
      return h("button.cc-d" + (cls ? `.${cls}` : "") + (k === today ? ".today" : ""), { onclick: () => onDay(k, d) },
        String(Number(k.slice(8))), d && (d.symptoms?.length || d.moods?.length || d.temp || d.notes) ? h("i.cc-dot") : null);
    })),
    h("div.cycle-legend", h("span.period", "Period"), h("span.pred", "Predicted"), h("span.fertile", "Fertile"), h("span.ovulation", "Ovulation")),
    h("p", h("small.muted", hint)));
}
/** One of your partner's days, to read (they shared it; only they can change it). */
function dayLine(d) {
  return [d.flow ? `Flow: ${FLOWS.find((f) => f[0] === d.flow)?.[2] || d.flow}` : null, d.moods?.length ? `Mood: ${d.moods.join(" ")}` : null,
    d.symptoms?.length ? `Symptoms: ${d.symptoms.join(", ")}` : null, d.discharge ? `Discharge: ${d.discharge}` : null, d.temp ? `Temperature: ${d.temp} °C` : null,
    d.test ? `Ovulation test: ${d.test}` : null, d.pill != null ? (d.pill ? "Pill taken" : "Pill missed") : null, d.notes ? `Notes: ${d.notes}` : null,
    d.ended ? "Period ended" : null].filter(Boolean);
}
function partnerDaySheet(k, d, name) {
  sheet(dateLabel(fromKey(k)), () => {
    const lines = d ? dayLine(d) : [];
    return h("div.stack", lines.length ? h("ul.list", lines.map((l) => h("li", h("span.grow", l)))) : h("p.muted", `${name} didn't log anything this day.`),
      h("small.muted", `Read-only: only ${name} can change their logs.`));
  });
}

// ── the screen ──────────────────────────────────────────────────────────────
export async function period(params, state, draw) {
  keep("period", state, ["who", "month", "pmonth"]);
  const prof = store.me.profile || {};
  const mine = trackState(prof), theirs = partnerShares();
  const name = store.partner?.display_name;
  const after = () => draw();
  const key = sectionKey(params, SECTIONS);
  // Who's showing: "me" or "partner". Men aren't shown an empty tracker for themselves.
  if (!state.who || (state.who === "partner" && !theirs) || (state.who === "me" && mine === "off" && theirs)) state.who = mine === "off" && theirs ? "partner" : "me";
  const whoSeg = (mine !== "off" && theirs) ? segmented([["me", "Me"], ["partner", name]], state.who, (v) => { state.who = v; draw(); }, { label: "Whose cycle" }) : null;
  const note = h("p.center.muted", h("small", NOTE));
  const single = (action, ...content) => toolPage({ tool: "period", sections: SINGLE, current: "today", cls: "life-tool pt", action }, ...content);
  const centred = (title, icon, ...kids) => card({ cls: "center pt-empty" }, h("div.pt-big", kicon(icon, { cat: "body" })), h("h3", title), ...kids);

  if (state.who === "partner") return single(null, whoSeg, partnerScreen(await loadPartner(), state, draw), note);

  // not tracking: a short, friendly explanation instead of an empty tracker
  if (mine === "off") {
    return single(null, centred("Cycle tracking is off", "period",
      h("p.muted", "For anyone who has periods: log your cycle privately and get gentle predictions."),
      name ? h("p.muted", h("small", `If ${name} tracks their cycle and shares it with you, you'll see it here.`)) : null,
      button("Track my cycle", () => startTracking(after), { icon: "period", kind: "ghost", small: false })));
  }
  if (mine === "ask" && !state.consenting) {
    return single(null, whoSeg, centred("Would you like to track your cycle?", "period",
      h("p.muted", "See where you are in your cycle, when your next period is likely, and get a heads-up before it starts. Private to you."),
      h("div.grid2",
        h("button.btn.ghost", { onclick: async () => { try { await setTracking(false); draw(); } catch (e) { fail(e); } } }, "Not for me"),
        h("button.btn", { onclick: () => { state.consenting = true; draw(); } }, "Yes, set it up")),
      h("p", h("small.muted", "You can change this anytime in Settings → Personal info."))));
  }
  if (!consented(prof)) {
    return single(null, whoSeg,
      prof.cycle_track !== true && mine === "on" ? h("p.muted.center", h("small", "Your logs are safe. We now ask everyone before tracking.")) : null,
      consentCard(async () => { try { await setTracking(true); state.consenting = false; draw(); } catch (e) { fail(e); } },
        mine === "ask" ? () => { state.consenting = false; draw(); } : null));
  }

  const days = (await loadItems("cycle")).filter((x) => x.user_id === store.me.id);
  const byDay = new Map(days.map((d) => [d.day, d]));
  const today = dayKey();
  const info = cycleInfo(days, prof, today);
  state.month ||= today.slice(0, 7);
  const sharing = !!(prof.cycle_share && name);
  const banners = banner({ icon: sharing ? "heart" : "lock", text: sharing ? `${name} can see your calendar and logs (read-only)` : "Private to you", action: { label: "Settings", onclick: () => settingsSheet(after) } });
  const page = (action, ...content) => toolPage({ tool: "period", sections: SECTIONS, current: key, cls: "life-tool pt", banners, action }, whoSeg, ...content, note);

  if (!info.periods.length) {
    const date = h("input", { type: "date", max: today, "aria-label": "First day of your last period" });
    date.addEventListener("change", async () => {
      const d = date.value; if (!d) return;
      try { for (let i = 0; i < Number(prof.period_len || 5); i++) { const k = addDays(d, i); if (k > today) break; if (!byDay.has(k)) await addItem("cycle", { day: k, flow: i === 0 ? "medium" : "light" }); } toast("Saved"); draw(); } catch (err) { fail(err); }
    });
    return page(null, centred("When did your last period start?", "period",
      h("p.muted", "Pick the first day. The more you log, the better the predictions."),
      h("label.field.pt-date", date),
      button("My period is today", () => daySheet(today, byDay.get(today), after), { icon: "add", kind: "ghost", small: false })));
  }

  if (key === "calendar") {
    return page(null, calendarCard({ info, byDay, today, month: state.month, onMonth: (mk) => { state.month = mk; draw(); },
      onDay: (k, d) => (k <= today ? daySheet(k, d, after) : toast("You can log days up to today")), hint: "Tap a day to log or change it." }));
  }

  if (key === "stats") {
    const counts = {};
    for (const d of days) for (const s of d.symptoms || []) counts[s] = (counts[s] || 0) + 1;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const recent = info.cycles.slice(-8), maxC = Math.max(35, ...recent);
    const regular = info.spread == null ? "Log 3+ cycles to see" : info.spread <= 7 ? `Regular (varies ${info.spread} days)` : `Irregular (varies ${info.spread} days)`;
    return page(null,
      stats([stat("Average cycle", `${info.cycle} d`), stat("Average period", `${info.period} d`), stat("Periods logged", String(info.periods.length), { sub: regular })]),
      recent.length ? card({ title: "Recent cycles", icon: "report" }, h("div.cycle-bars", recent.map((c) => h("div", h("i", { style: { height: `${(c / maxC) * 100}%` } }), h("small", String(c)))))) : null,
      top.length ? card({ title: "Most common symptoms", icon: "health" }, list(top.map(([s, c]) => row({ title: s, value: `${c}×` })))) : null,
      info.spread != null && info.spread > 9 ? card({ tone: "warn" }, h("small", "Cycles that vary a lot can be normal, but if it's new or comes with pain or heavy bleeding, a check-up is a good idea.")) : null);
  }

  // today: one calm summary, one main action
  const [, label, tip] = PHASE[info.phase] || PHASE.follicular;
  const t = byDay.get(today);
  const goal = prof.cycle_goal || "track";
  const untilNext = diff(today, info.next);
  const inPeriodNow = info.phase === "period" || (t && FLOW_SET.has(t.flow));
  const status = info.late ? plural(info.late, "Late by {n} day", "Late by {n} days")
    : info.phase === "period" ? "Period now" : untilNext === 0 ? "Period expected today" : plural(untilNext, "Next period in {n} day", "Next period in {n} days");
  const ended = inPeriodNow && !(t && t.ended);
  const main = ended
    ? fab({ label: "Period ended", icon: "check", onclick: async () => {
      try { t?.id ? await saveItem("cycle", t.id, { ended: true }) : await addItem("cycle", { day: today, ended: true }); toast("Period marked as ended"); draw(); } catch (e) { fail(e); }
    } })
    : fab({ label: "Period started", icon: "period", onclick: async () => { try { t?.id ? await saveItem("cycle", t.id, { flow: "medium" }) : await addItem("cycle", { day: today, flow: "medium" }); toast("Period started"); draw(); } catch (e) { fail(e); } } });
  // once this cycle's fertile days are over, show the next cycle's
  const fertile = today > info.fertileTo ? [addDays(info.fertileFrom, info.cycle), addDays(info.fertileTo, info.cycle)] : [info.fertileFrom, info.fertileTo];
  const todayText = t ? [t.flow ? FLOWS.find((f) => f[0] === t.flow)?.[2] + " flow" : null, ...(t.symptoms || []), ...(t.moods || [])].filter(Boolean).join(" · ") : "";
  return page(main,
    card({ cls: "pt-hero", title: "Today", icon: "period", action: { label: t ? "Edit today" : "Log today", icon: t ? "edit" : "add", onclick: () => daySheet(today, t, after) } },
      h("div.cycle-hero",
        ring(info.cycleDay, info.cycle),
        h("div.grow",
          h("b.pt-phase", phaseIcon(info.phase), label), h("br"),
          h("small", status), h("br"),
          info.late ? h("small.muted", `Expected ${short(info.next)}`) : null)),
      h("p.pt-tip", h("small", tip)),
      todayText ? h("p.pt-today", h("small.muted", "Today: "), h("small", todayText)) : null),
    stats([stat("Next period", short(info.next)), stat("Fertile window", `${short(fertile[0])} – ${short(fertile[1])}`),
      ...(goal !== "track" ? [stat("Pregnancy chance", chance(info.phase))] : [])]),
    goal === "conceive" ? card({ title: "Trying to conceive", icon: "heart" }, h("p", h("small", `Best days: ${short(info.fertileFrom)} – ${short(info.ovulation)}. Ovulation tests and basal temperature (a rise of ~0.3 °C after ovulation) make it more precise.`))) : null,
    goal === "avoid" ? card({ tone: "warn" }, h("small", "Calendar predictions alone aren't reliable birth control. Use a contraceptive method; this tracker can remind you about the pill and show your riskier days.")) : null);
}
