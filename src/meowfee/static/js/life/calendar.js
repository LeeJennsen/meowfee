// life/calendar — your plans together: month, week and agenda views;
// categories and filters (yours, theirs, both); all-day and multi-day plans;
// repeats every N days/weeks/months/years until a date, with single
// occurrences skipped; reminders that reach your phone; free time you both
// have; and everything with a date elsewhere in the app (holidays, birthdays, your
// cycle, countdowns, paydays and bills, reminders). All shown until you hide a kind.
import { h, store, fail, formSheet, confirmBox, dayKey, fromKey, dateLabel, nameOf, sheet, toast } from "../core.js";
import { EVENT_COLORS } from "../data.js";
import { mine } from "./common.js";
import { addDays } from "./kit.js";
import { cycleInfo, trackState } from "./period.js";
import { lookGet } from "../app/theme.js";
import { toolPage, card, list, row, fab, segmented, monthSwitch, disclosure, button, glyph } from "../ui/kit.js";
import { addItem, loadItems, saveItem } from "../ui/items.js";
import { api, patch } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";

const SECTIONS = [{ key: "plans", label: "Calendar", icon: "calendar", cat: "us" }];
// ‹ label › for a week (monthSwitch is for whole months).
const weekSwitch = (label, prev, next) => h("div.k-month", { role: "group", "aria-label": "Week" },
  h("button.k-month-b", { type: "button", onclick: prev, "aria-label": "Previous week" }, glyph("back")), h("div.k-month-l", h("b", label)),
  h("button.k-month-b.next", { type: "button", onclick: next, "aria-label": "Next week" }, glyph("chevron")));

export const CATEGORIES = [["date", "💕", "Date night", "#f0679a"], ["work", "💼", "Work", "#7c9cf0"], ["health", "🏥", "Health", "#6fb886"], ["family", "👨‍👩‍👧", "Family", "#e8a25e"],
  ["friends", "🎉", "Friends", "#b28ee0"], ["travel", "✈️", "Travel", "#4aa8ff"], ["errand", "🛒", "Errands", "#8b5e4a"], ["other", "📅", "Other", "#9aa0a6"]];
const catOf = (e) => CATEGORIES.find((c) => c[0] === e.category) || null;
// Icons follow the icon style in Settings → Appearance (line / soft colour / emoji).
const CAT_ICON = { date: "heart", work: "briefcase", health: "health", family: "users", friends: "sparkle", travel: "map", errand: "check", other: "calendar" };
// What can be shown on the calendar. Everything is on until you hide it.
const LAYERS = [["plans", "calendar", "Plans", "us"], ["holidays", "flag", "Holidays", "day"], ["special", "star", "Birthdays & anniversary", "us"],
  ["countdowns", "countdowns", "Countdowns", "us"], ["cycle", "period", "Cycle", "body"], ["money", "budget", "Paydays & bills", "together"],
  ["reminders", "bell", "Reminders & due dates", "words"]];
const REMINDER_ICON = { memo: "memos", list: "lists", goal: "target", letter: "letters" };
export function layerOf(e) {
  if (!e.builtin) return "plans";
  if (e.src === "holiday") return "holidays";
  if (e.src === "countdown") return "countdowns";
  if (e.src === "period") return "cycle";
  if (e.src === "money") return "money";
  if (REMINDER_ICON[e.src]) return "reminders";
  return "special";
}
function iconOf(e) {
  const l = layerOf(e);
  if (l === "plans") return CAT_ICON[e.category] || "calendar";
  if (l === "holidays") return "flag";
  if (l === "special") return e.category === "date" ? "heart" : "star";
  if (l === "cycle") return /fertile/i.test(e.title) ? "sun" : "period";
  if (l === "money") return e.emoji === "💰" ? "income" : "receipt";
  if (l === "reminders") return REMINDER_ICON[e.src];
  return "countdowns";
}
const catTone = (e) => LAYERS.find((x) => x[0] === layerOf(e))?.[3] || "us";
// Hidden kinds, remembered on this device: layer keys and "cat:<category>".
const HIDE_KEY = "meowfee.cal.hide";
const hiddenGet = () => { try { const v = JSON.parse(devicePrefs.getItem(HIDE_KEY)); return new Set(Array.isArray(v) ? v : []); } catch { return new Set(); } };
const hiddenSave = (set) => { try { devicePrefs.setItem(HIDE_KEY, JSON.stringify([...set])); } catch {} };
const emojiStyle = () => lookGet().icons === "emoji";
const colorOf = (e) => e.color || catOf(e)?.[3] || "var(--me)";
const MONTHS = (a, b) => (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();

// Does a plan start on `key`? Repeats every N, until a date, minus skipped days.
export function startsOn(e, key) {
  if (!e.date || key < e.date || (e.skip || []).includes(key) || (e.until && key > e.until)) return false;
  if (e.date === key) return true;
  const a = fromKey(e.date), b = fromKey(key), n = Math.max(1, e.every || 1), days = Math.round((b - a) / 864e5);
  if (e.repeat === "daily") return days % n === 0;
  if (e.repeat === "weekly") return days % (7 * n) === 0;
  if (e.repeat === "monthly") { const last = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate(); return MONTHS(a, b) % n === 0 && b.getDate() === Math.min(a.getDate(), last); }
  if (e.repeat === "yearly") {
    if ((b.getFullYear() - a.getFullYear()) % n) return false;
    if (a.getMonth() === 1 && a.getDate() === 29 && new Date(b.getFullYear(), 1, 29).getMonth() !== 1) return b.getMonth() === 1 && b.getDate() === 28;
    return a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }
  return false;
}
// On `key` at all: started that day, or a multi-day plan still running.
export function occursOn(e, key) {
  if (startsOn(e, key)) return true;
  if (!e.end_date || e.end_date <= e.date) return false;
  const len = Math.round((fromKey(e.end_date) - fromKey(e.date)) / 864e5);
  for (let i = 1; i <= Math.min(len, 60); i++) if (startsOn(e, addDays(key, -i))) return true;
  return false;
}

// ── public holidays of your country (server-cached Google holiday calendars) ──
const TZ_COUNTRY = { "Asia/Kuala_Lumpur": "MY", "Asia/Kuching": "MY", "Asia/Singapore": "SG", "Asia/Jakarta": "ID", "Asia/Makassar": "ID",
  "Asia/Jayapura": "ID", "Asia/Manila": "PH", "Asia/Bangkok": "TH", "Asia/Ho_Chi_Minh": "VN", "Asia/Tokyo": "JP", "Asia/Seoul": "KR",
  "Asia/Shanghai": "CN", "Asia/Hong_Kong": "HK", "Asia/Taipei": "TW", "Asia/Kolkata": "IN", "Australia/Sydney": "AU", "Australia/Melbourne": "AU",
  "Pacific/Auckland": "NZ", "Europe/London": "GB" };
export function holidayPrefs() {
  const p = store.me?.profile || {};
  let tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch {}
  return { country: p.holiday_country || TZ_COUNTRY[tz] || "MY", show: p.holiday_show || "public,regional",
    region: p.holiday_region || "", skip: new Set(Array.isArray(p.holiday_skip) ? p.holiday_skip : []) };
}
const holCache = new Map();
const holidayList = (country) => {
  if (!holCache.has(country)) holCache.set(country, api(`/api/holidays?country=${country}`).then((r) => r.items).catch(() => { holCache.delete(country); return []; }));
  return holCache.get(country);
};
// Which holidays count for you: the kinds you show, your state's regional ones,
// minus the ones you don't get off (companies don't give every holiday).
const forYou = (x, { show, region, skip }) => new Set(show.split(",")).has(x.kind)
  && !(region && x.kind === "regional" && x.regions?.length && !x.regions.includes(region)) && !skip.has(x.name);
async function holidayEvents() {
  const prefs = holidayPrefs();
  if (prefs.show === "none") return [];
  const look = { public: ["🎌", "#e05d6f"], regional: ["📍", "#d39a4b"], observance: ["✨", "#9a8fc4"] };
  return (await holidayList(prefs.country)).filter((x) => forYou(x, prefs)).map((x) => ({
    title: x.kind === "regional" && x.regions.length && !prefs.region ? `${x.name} (${x.regions.join(", ")})` : x.name,
    date: x.date, emoji: look[x.kind][0], color: look[x.kind][1], builtin: true, src: "holiday", category: "holiday", kind: x.kind,
  }));
}
// Country, which kinds, your state, and a tick list of the holidays you actually get off.
export function holidaySheet(draw) {
  const prefs = holidayPrefs();
  Promise.all([api("/api/holidays/countries"), holidayList(prefs.country)]).then(([countries, items]) => sheet("Holidays on the calendar", (close) => {
    const st = { country: prefs.country, show: prefs.show, region: prefs.region, skip: new Set(prefs.skip), items };
    const body = h("div.stack.hol-sheet");
    const select = (label, value, options, onchange) => {
      const el = h("select", options.map(([v, l]) => h("option", { value: v, selected: v === value }, l)));
      el.addEventListener("change", () => onchange(el.value));
      return h("label.field", h("span", label), el);
    };
    const draw2 = () => {
      const regions = [...new Set(st.items.flatMap((x) => x.kind === "regional" ? x.regions || [] : []))].sort();
      const kinds = new Set(st.show.split(","));
      const today = dayKey(), year = today.slice(0, 4);
      // each holiday once (by name), its next date this year or next
      const byName = new Map();
      for (const x of st.items) {
        if (!kinds.has(x.kind) || (st.region && x.kind === "regional" && x.regions?.length && !x.regions.includes(st.region))) continue;
        if (x.date < `${year}-01-01`) continue;
        const cur = byName.get(x.name);
        if (!cur || (cur.date < today && x.date >= today) || (x.date >= today && x.date < cur.date)) byName.set(x.name, x);
      }
      const names = [...byName.values()].sort((a, b) => (a.date < today) - (b.date < today) || a.date.localeCompare(b.date));   // upcoming first
      const tick = (x) => {
        const i = h("input", { type: "checkbox", checked: !st.skip.has(x.name), "aria-label": x.name });
        i.addEventListener("change", () => { i.checked ? st.skip.delete(x.name) : st.skip.add(x.name); count.textContent = `${names.filter((n) => !st.skip.has(n.name)).length} of ${names.length} on`; });
        return h("label.hol-tick", i, h("span.grow", h("b", x.name), h("small.muted", `${dateLabel(x.date)}${x.kind === "regional" && x.regions?.length && !st.region ? ` · ${x.regions.join(", ")}` : ""}`)));
      };
      const count = h("small.muted", `${names.filter((n) => !st.skip.has(n.name)).length} of ${names.length} on`);
      body.replaceChildren(
        select("Country", st.country, countries.map((c) => [c.code, c.name]), async (v) => { st.country = v; st.region = ""; st.skip = new Set(); st.items = await holidayList(v); draw2(); }),
        select("Show", st.show, [["public", "National public holidays"], ["public,regional", "Public + state/regional holidays"],
          ["public,regional,observance", "Everything, incl. observances (Valentine's, Ramadan start…)"], ["none", "No holidays"]], (v) => { st.show = v; draw2(); }),
        regions.length && kinds.has("regional") ? select("Your state", st.region, [["", "All states"], ...regions.map((r) => [r, r])], (v) => { st.region = v; draw2(); }) : null,
        st.show === "none" ? null : h("div.field",
          h("div.row.between", h("span", "Holidays you get off"), count),
          h("small.muted", "Untick the ones your work doesn't give you. They won't show on your calendar."),
          h("div.row", { style: { gap: "6px" } },
            button("Tick all", () => { st.skip = new Set(); draw2(); }, { kind: "ghost", icon: "check" }),
            button("Untick all", () => { st.skip = new Set(names.map((n) => n.name)); draw2(); }, { kind: "ghost", icon: "close" })),
          names.length ? h("div.hol-list", names.map(tick)) : h("p.muted", "No holidays found for this choice.")),
        h("button.btn.block", { type: "button", onclick: async () => {
          try {
            const r = await patch("/api/me", { profile: { holiday_country: st.country, holiday_show: st.show, holiday_region: st.region, holiday_skip: [...st.skip].slice(0, 60) } });
            store.me = r.user; close(); draw?.(); toast("Holidays updated");
          } catch (e) { fail(e); }
        } }, "Save"));
    };
    draw2();
    return body;
  })).catch(fail);
}

// Things that belong on the calendar without being added: birthdays, the
// anniversary, countdowns, holidays, your cycle (and what your partner shares),
// memo / list / goal / letter dates, and paydays and bills (on by default).
export async function builtInEvents(withMoney = false) {
  const out = [];
  const c = store.couple;
  if (c?.anniversary) out.push({ title: "Our anniversary", date: c.anniversary, repeat: "yearly", emoji: "💞", color: "#e8577a", builtin: true, category: "date" });
  for (const u of [store.me, store.partner]) if (u?.profile?.birthday) out.push({ title: `${u.display_name}'s birthday`, date: u.profile.birthday, repeat: "yearly", emoji: "🎂", color: "#f59e0b", builtin: true, category: "family" });
  for (const x of await loadItems("countdown").catch(() => [])) out.push({ title: x.title, date: x.date, emoji: x.emoji || "⏳", color: "#b28ee0", builtin: true, repeat: x.yearly ? "yearly" : "", src: "countdown" });
  out.push(...(await holidayEvents()));
  // Each source on its own: one failing never blanks the rest of the calendar.
  for (const more of [cycleEvents, partnerCycleEvents, dueDates]) out.push(...(await more().catch(() => [])));
  if (withMoney) for (const r of await loadItems("recurring").catch(() => [])) {
    if (r.active === false || !r.next || r.after || (r.private && !mine(r))) continue;
    out.push({ title: r.title, date: r.next, repeat: { monthly: "monthly", yearly: "yearly", weekly: "weekly" }[r.every] || "", every: r.every === "quarterly" ? 3 : 1, until: r.until,
      emoji: r.type === "income" ? "💰" : "🧾", color: r.type === "income" ? "#2fb36d" : "#c77b14", builtin: true, src: "money" });
  }
  return out;
}
// Your cycle: the next three predicted periods (with their length) and fertile
// windows. Only when you track, and only on your own calendar (cycle data is private).
async function cycleEvents() {
  const p = store.me?.profile || {};
  if (trackState(p) !== "on" || !p.cycle_consent) return [];
  const days = (await loadItems("cycle")).filter((d) => d.user_id === store.me.id);
  const info = cycleInfo(days, p);
  if (!info.next) return [];
  const out = [];
  for (let c = 0; c < 3; c++) {
    const start = c === 0 && info.late ? dayKey() : addDays(info.next, c * info.cycle);
    out.push({ title: c === 0 && info.late ? "Period (late)" : "Period expected", date: start, end_date: addDays(start, info.period - 1),
      emoji: "🌸", color: "#e8577a", builtin: true, category: "health", src: "period", private: true });
    const ov = addDays(addDays(info.next, c * info.cycle), -info.luteal);
    if (ov > dayKey()) out.push({ title: "Fertile window", date: addDays(ov, -5), end_date: addDays(ov, 1), emoji: "🌼", color: "#e3bd4f", builtin: true, category: "health", src: "period", private: true });
  }
  return out;
}
// What your partner chose to share about their cycle.
async function partnerCycleEvents() {
  if (!store.partner?.profile?.cycle_shared) return [];
  const s = (await api("/api/cycle/partner", { quiet: true }))?.share;
  if (!s?.next_period) return [];
  const name = store.partner.display_name || "Your partner";
  const out = [{ title: `${name}'s period expected`, date: s.next_period, end_date: addDays(s.next_period, 4), emoji: "🌸", color: "#e8577a", builtin: true, category: "health", src: "period" }];
  if (s.fertile_from && s.fertile_to) out.push({ title: `${name}'s fertile window`, date: s.fertile_from, end_date: s.fertile_to, emoji: "🌼", color: "#e3bd4f", builtin: true, category: "health", src: "period" });
  return out;
}
// Dates set elsewhere in the app: memo reminders, list items due, goal deadlines,
// letters that unlock.
async function dueDates() {
  const today = dayKey(), out = [];
  const [memos, lists, goals, letters] = await Promise.all(["memo", "list", "goal", "letter"].map((k) => loadItems(k).catch(() => [])));
  for (const m of memos) if (m.due && !m.archived) out.push({ title: m.title || (m.text || "").split("\n")[0].slice(0, 60) || "Memo", date: m.due, emoji: "🗒️", color: "#ae98e0", builtin: true, category: "other", src: "memo" });
  for (const l of lists) for (const it of l.items || []) if (it.due && !it.done) out.push({ title: `${it.text || "To do"} · ${l.title || "List"}`, date: it.due, emoji: "✅", color: "#7fc39c", builtin: true, category: "other", src: "list" });
  for (const g of goals) if (g.deadline && !g.done && !g.archived) out.push({ title: `Goal: ${g.title || g.name || "Goal"}`, date: g.deadline, emoji: "🎯", color: "#2fb36d", builtin: true, category: "other", src: "goal" });
  for (const x of letters) if (x.unlock && x.unlock >= today && !x.opened_at && (x.to_self ? mine(x) : !mine(x))) out.push({ title: `A letter unlocks: ${x.prompt || "Open when…"}`, date: x.unlock, emoji: "💌", color: "#f0679a", builtin: true, category: "date", src: "letter" });
  return out;
}
// Tapping an automatic entry opens where it came from.
const SOURCE = { period: "#/wellbeing/period", memo: "#/plans/notes/memos", list: "#/plans/lists", goal: "#/finance/goals", letter: "#/plans/memories/letters",
  countdown: "#/plans/calendar/countdowns", money: "#/finance/bills" };
function openSource(e) { if (SOURCE[e.src]) location.hash = SOURCE[e.src]; }
// The next few things after the chosen day (up to 60 days ahead), one row each;
// a multi-day entry (a period, a trip) shows once, on its first day.
function comingUp(on, from) {
  const rows = [];
  for (let n = 1; n <= 60 && rows.length < 6; n++) {
    const k = addDays(from, n);
    for (const e of on(k)) if (rows.length < 6 && !(e.end_date && k > e.date && addDays(k, -1) >= e.date && on(addDays(k, -1)).includes(e))) rows.push([e, k]);
  }
  return rows.length ? card({ title: "Coming up", icon: "calendar" }, list(rows.map(([e, k]) => eventRow(e, k, { when: true })))) : null;
}
const mineOrBoth = (e, f) => f === "all" || e.builtin || (f === "both" ? (e.who || "both") === "both" : f === "me" ? mine(e) : !mine(e) && (e.who || "both") !== "both");

export async function calendar(_params, state, draw) {
  const own = await loadItems("event");
  state.view ||= "month"; state.who ||= "all";
  const hide = hiddenGet();
  const shown = (e) => !hide.has(layerOf(e)) && !(layerOf(e) === "plans" && hide.has(`cat:${e.category || "other"}`));
  const all = [...own, ...(await builtInEvents(true))];
  const events = all.filter((e) => mineOrBoth(e, state.who) && shown(e));
  const q = (state.q || "").trim().toLowerCase();
  const today = dayKey();
  state.month ||= today.slice(0, 7);
  state.sel ||= today;
  const on = (k) => events.filter((e) => occursOn(e, k)).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  const flip = (key) => { hide.has(key) ? hide.delete(key) : hide.add(key); hiddenSave(hide); draw(); };
  const chip = (key, icon, label) => h("button.chip.cal-show" + (hide.has(key) ? "" : ".on"), { type: "button", "aria-pressed": String(!hide.has(key)), onclick: () => flip(key) },
    glyph(icon), h("span", label));
  const hiddenCount = hide.size + (state.who !== "all" ? 1 : 0);
  const filters = disclosure("Filters", { icon: "filter", sub: hiddenCount ? `${hiddenCount} hidden` : "Showing everything", open: !!state.fOpen, onToggle: (o) => { state.fOpen = o; } },
    store.partner ? segmented([["all", "Everyone"], ["both", "Together"], ["me", "Mine"], ["them", store.partner?.display_name || "Theirs"]], state.who, (v) => { state.who = v; draw(); }, { label: "Whose plans", small: true }) : null,
    h("small.muted", "Tap to hide or show"),
    h("div.chips", LAYERS.filter(([k]) => k !== "cycle" || trackState() === "on" || store.partner?.profile?.cycle_shared).map(([k, ic, l]) => chip(k, ic, l))),
    hide.has("plans") ? null : [h("small.muted", "Kinds of plans"), h("div.chips", CATEGORIES.map(([k, , l]) => chip(`cat:${k}`, CAT_ICON[k], l)))],
    h("div.row", { style: { gap: "6px", flexWrap: "wrap" } },
      hiddenCount ? button("Show everything", () => { hiddenSave(new Set()); state.who = "all"; draw(); }, { icon: "check" }) : null,
      button(`Holidays: ${holidayPrefs().country}`, () => holidaySheet(draw), { icon: "flag", kind: "ghost", aria: "Choose the country and which holidays to show" })));
  let body;
  if (q) {
    const hits = events.filter((e) => [e.title, e.location, e.note].some((v) => (v || "").toLowerCase().includes(q))).sort((a, b) => a.date.localeCompare(b.date));
    body = card({ title: `Search: ${hits.length} found`, icon: "search" }, hits.length ? list(hits.slice(0, 40).map((e) => eventRow(e, e.date))) : h("p.muted", "Nothing matches."));
  } else if (state.view === "agenda") {
    const rows = [];
    for (let i = 0; i < 90 && rows.length < 60; i++) { const k = addDays(today, i); for (const e of on(k)) if (startsOn(e, k) || i === 0) rows.push([k, e]); }
    let last = null;
    body = card({ title: "Next 90 days", icon: "calendar" }, rows.length ? list(rows.flatMap(([k, e]) => { const head = k !== last ? h("li.cal-day-h", dateLabel(k)) : null; last = k; return [head, eventRow(e, k)]; })) : h("p.muted", "Nothing planned."));
  } else if (state.view === "week") {
    const start = addDays(state.sel, -((fromKey(state.sel).getDay() + 6) % 7));
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    body = card({},
      weekSwitch(`${dateLabel(days[0])} – ${dateLabel(days[6])}`, () => { state.sel = addDays(state.sel, -7); draw(); }, () => { state.sel = addDays(state.sel, 7); draw(); }),
      h("ul.list.cal-week", days.map((k) => h("li.cal-week-day" + (k === today ? ".today" : ""), h("div.cal-week-date", h("b", fromKey(k).toLocaleDateString([], { weekday: "short" })), h("small", fromKey(k).getDate())),
        h("div.grow", on(k).length ? on(k).map((e) => h("div.cal-chip", { style: { borderColor: colorOf(e) }, onclick: () => (e.builtin ? openSource(e) : openEvent(e, k)) }, glyph(iconOf(e)), ` ${e.time ? e.time + " " : ""}${e.title}`)) : h("small.muted", "free"),
          h("button.linkish", { onclick: () => eventForm({ date: k }) }, glyph("add"), "Add"))))));
  } else {
    const [y, m] = state.month.split("-").map(Number);
    const first = new Date(y, m - 1, 1), start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7));
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const k = dayKey(d), evs = on(k);
      const hol = evs.some((e) => layerOf(e) === "holidays" && e.kind !== "observance"), cyc = evs.some((e) => layerOf(e) === "cycle" && !/fertile/i.test(e.title));
      cells.push(h("button.d" + (d.getMonth() !== m - 1 ? ".other" : "") + (k === today ? ".today" : "") + (k === state.sel ? ".sel" : "") + (hol ? ".hol" : "") + (cyc ? ".cyc" : ""),
        { onclick: () => { state.sel = k; draw(); }, "aria-label": `${dateLabel(k)}${evs.length ? `, ${evs.length} on the calendar` : ""}` }, d.getDate(),
        evs.length ? h("span.dots", evs.slice(0, 3).map((e) => h("i", { style: { background: colorOf(e) } })), evs.length > 3 ? h("b.more", `+${evs.length - 3}`) : null) : null));
    }
    const dayEvents = on(state.sel);
    body = [card({},
      monthSwitch(state.month, (mk) => { state.month = mk; draw(); }),
      state.month !== today.slice(0, 7) || state.sel !== today ? h("div.cal-today-row", button("Today", () => { state.month = today.slice(0, 7); state.sel = today; draw(); }, { icon: "calendar", kind: "ghost" })) : null,
      h("div.cal", ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => h("div.dow", d)), cells)),
    card({ title: dateLabel(state.sel), icon: "calendar", action: { label: "Add on this day", icon: "add", onclick: () => eventForm({ date: state.sel }) } },
      dayEvents.length ? list(dayEvents.map((e) => eventRow(e, state.sel))) : h("p.muted", "Nothing planned.")),
    comingUp(on, state.sel)];
  }
  const search = h("input.tool-search", { type: "search", placeholder: "Search plans", value: state.q || "", "aria-label": "Search plans" });
  search.addEventListener("change", () => { state.q = search.value; draw(); });
  return toolPage({ tool: "calendar", sections: SECTIONS, current: "plans", cls: "life-tool cal-tool", action: fab({ label: "New plan", onclick: () => eventForm({ date: state.sel }) }) },
    segmented([["month", "Month", "calendar"], ["week", "Week", "report"], ["agenda", "Agenda", "lists"]], state.view, (v) => { state.view = v; draw(); }, { label: "Calendar view" }),
    search, filters, body,
    store.partner && !q ? freeTime(own) : null);
}

// Evenings (after 6 pm) and weekend days in the next 14 days with nothing planned by either of you.
function freeTime(own) {
  const slots = [];
  for (let i = 0; i < 14 && slots.length < 6; i++) {
    const k = addDays(dayKey(), i), d = fromKey(k), weekend = d.getDay() === 0 || d.getDay() === 6;
    const busy = own.filter((e) => occursOn(e, k));
    const eveningBusy = busy.some((e) => !e.time || (e.end || e.time) >= "18:00");
    if (weekend ? !busy.length : !eveningBusy) slots.push([k, weekend ? "all day" : "evening"]);
  }
  return slots.length ? card({ title: "Free together", icon: "heart" },
    h("p.muted", "Neither of you has plans then. Book a date?"),
    h("div.chips", slots.map(([k, part]) => h("button.chip", { onclick: () => eventForm({ date: k, category: "date", emoji: "💕", time: part === "evening" ? "19:30" : "" }) }, `${dateLabel(k)} · ${part}`)))) : null;
}

export function eventRow(e, k, { when = false } = {}) {
  return row({ icon: iconOf(e), cat: catTone(e), title: e.title, onclick: e.builtin ? (SOURCE[e.src] ? () => openSource(e) : null) : () => openEvent(e, k),
    sub: [when ? dateLabel(k) : null, k && k !== e.date && e.end_date ? `day ${Math.round((fromKey(k) - fromKey(e.date)) / 864e5) + 1}` : null, e.time ? `${e.time}${e.end ? `–${e.end}` : ""}` : "all day",
      e.end_date && e.end_date !== e.date ? `until ${dateLabel(e.end_date)}` : null, e.builtin ? null : (e.who || "both") === "both" ? "both of us" : nameOf(e.user_id), e.location, e.repeat ? `repeats${e.every > 1 ? ` every ${e.every}` : ""} ${e.repeat}` : null, e.remind != null ? "reminder" : null].filter(Boolean).join(" · "),
    trailing: h("i", { style: { width: "10px", height: "10px", borderRadius: "50%", background: colorOf(e), flex: "none" } }) });
}

function openEvent(e, k) {
  if (!e.repeat) return eventForm(e);
  sheet(e.title, (close) => h("div.stack",
    h("p.muted", `${dateLabel(k)}${e.time ? ` at ${e.time}` : ""} · repeats`),
    h("button.btn.block", { onclick: () => { close(); eventForm(e); } }, "Edit every occurrence"),
    h("button.btn.ghost.block", { onclick: async () => { close(); await saveItem("event", e.id, { skip: [...(e.skip || []), k].slice(-200) }).catch(fail); toast(`Removed ${dateLabel(k)} only`); } }, "Remove just this one"),
    h("button.btn.ghost.block", { onclick: async () => { close(); await saveItem("event", e.id, { until: addDays(k, -1) }).catch(fail); toast("Stopped from this date"); } }, "Stop repeating from here")));
}

export function eventForm(e = {}) {
  formSheet(e.id ? "Edit plan" : "New plan", [
    { name: "title", label: "What", value: e.title, required: true, placeholder: "Dinner date, Dentist, Movie…" },
    { name: "category", label: "Kind", type: "chips", value: e.category || "other", options: CATEGORIES.map(([k, em, l]) => [k, emojiStyle() ? `${em} ${l}` : l]) },
    { name: "date", label: "Date", type: "date", value: e.date || dayKey(), required: true },
    { name: "end_date", label: "Until (for plans over several days)", type: "date", value: e.end_date || "" },
    { name: "time", label: "Start time (blank = all day)", type: "time", value: e.time || "" },
    { name: "end", label: "End time", type: "time", value: e.end || "" },
    { name: "location", label: "Where", value: e.location || "" },
    { name: "who", label: "Who's going", type: "select", value: e.who || "both", options: [["both", "Both of us"], ["me", "Just me"]] },
    { name: "repeat", label: "Repeats", type: "select", value: e.repeat || "", options: [["", "Doesn't repeat"], ["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"], ["yearly", "Yearly"]] },
    { name: "every", label: "Every (e.g. 2 = every other week)", type: "number", value: e.every || 1, min: 1, max: 52 },
    { name: "until", label: "Stop repeating after", type: "date", value: e.until || "" },
    { name: "remind", label: "Remind me", type: "select", value: e.remind ?? "", options: [["", "No reminder"], ["0", "At the time"], ["15", "15 min before"], ["30", "30 min before"], ["60", "1 hour before"], ["120", "2 hours before"], ["1440", "1 day before"], ["10080", "1 week before"]] },
    { name: "color", label: "Colour (blank = the kind's colour)", type: "chips", value: e.color || "", options: [["", "Auto"], ...EVENT_COLORS.map((c) => [c, "●"])] },
    { name: "note", label: "Notes", type: "textarea", value: e.note || "", rows: 2 },
  ], async (d) => {
    if (d.end_date && d.end_date < d.date) { toast("The end date is before the start"); return false; }
    if (d.time && d.end && d.end < d.time && !d.end_date) { toast("The end time is before the start"); return false; }
    const c = CATEGORIES.find((x) => x[0] === d.category);
    const out = { ...d, every: Math.max(1, Number(d.every) || 1), end_date: d.end_date || null, until: d.until || null, remind: d.remind === "" ? null : Number(d.remind),
      time: d.time || null, end: d.end || null, color: d.color || null, emoji: e.emoji && e.id ? e.emoji : c?.[1] || "📅" };
    if (out.remind != null && e.remind !== out.remind) out.reminded = [];
    e.id ? await saveItem("event", e.id, out) : await addItem("event", out);
  }, { submit: e.id ? "Save" : "Add", extra: e.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { if (await confirmBox("Delete this plan (every occurrence)?", { danger: true, ok: "Delete" })) { const { removeItem } = await import("../core.js"); await removeItem("event", e.id).catch(fail); close(); } } }, "Delete") : null });
}
