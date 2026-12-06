// app/home — your day at a glance (and your person's, when you have one).
import { toolIcon, icon } from "../ui/primitives/icons.js";
import { h, fill, store, bus, toast, fail, sheet, formSheet, ago, dayKey, fromKey, daysBetween, money, tsDay } from "../core.js";
import { NUDGES, STATUSES, MOODS, DAILY_QUESTIONS, DATE_IDEAS } from "../data.js";
import { startsOn } from "../life/calendar.js";
import { nextCountdownDate } from "../life/countdowns.js";
import { miniMap, updateMiniMap, distanceKm } from "../map.js";
import { pinnedApps } from "../life/apps.js";
import { partnerCycleCard } from "../life/period.js";
import { topTools, toolHref } from "../life/index.js";
import { todayCalories } from "../life/food.js";
import { monthSpend } from "../life/budget.js";
import { single, us, inviteHidden, hideInvite, forMe } from "./solo.js";
import { rerender } from "./router.js";
import { avatarFill } from "./layout.js";
import { tapProfile } from "./profile.js";
import { myStatus, sendNudge, setStatus } from "./device.js";
import { recentActivity, activityRow, openActivity } from "./activity.js";
import { petCard } from "../pet/index.js";
import { dailyLog } from "../life/daylog.js";
import { weatherWidget } from "../life/daily.js";
import { factOfTheDay } from "../life/facts.js";
import { newsSummary } from "../life/news.js";
import { toolPath } from "../ui/shell/sections.js";
import { addItem, loadItems, saveItem } from "../ui/items.js";
import { devicePrefs } from "../application/prefs.js";
import { services } from "../application/services.js";
import { skeleton } from "../ui/primitives/states.js";
import { navigate } from "../ui/shell/history.js";
import { apkBanner } from "./apkupdate.js";

// Sections people can hide from Home (Settings → Home screen). Saved to the account.
export const HOME_SECTIONS = [
  ["briefing", "Today's briefing"], ["partner", "Partner card"], ["pet", "Your pet"], ["log", "Daily Log"], ["weather", "Weather & outfit"], ["nudges", "Send something"], ["news", "What's new"], ["today", "You, today"],
  ["question", "Today's question"], ["upcoming", "Coming up"], ["numbers", "Your day in numbers"], ["fact", "Fun fact"], ["headlines", "News headlines"], ["tools", "Tool shortcuts"], ["idea", "Date idea"],
];
// Cards that start hidden (switch them on in Settings → Appearance → Today screen).
const OFF_AT_FIRST = [];
// Sections that only mean something with a partner.
const DUO_SECTIONS = ["nudges", "news", "idea"];
// Simple mode keeps Home short: the essentials only.
/** The sections that can show for who's here and the mode they're in. */
export function homeSections() {
  return HOME_SECTIONS.filter(([k]) => (!single() || !DUO_SECTIONS.includes(k)))
    .map(([k, l]) => [k, k === "partner" && single() ? "Invite card" : l]);
}
const HIDE_KEY = "meowfee.home.hidden";
export function homeHidden() {
  let v = null;
  try { v = JSON.parse(devicePrefs.getItem(HIDE_KEY)); } catch {}
  // once per device: cards new in the Today layout that start hidden join the hidden list
  // (kept with your other choices, so switching one on sticks)
  try {
    if (!devicePrefs.getItem("meowfee.home.v2")) {
      const list = Array.isArray(v) ? v : [];
      const add = OFF_AT_FIRST.filter((k) => !list.includes(k));
      devicePrefs.setItem("meowfee.home.v2", "1");
      if (add.length) { v = [...list, ...add]; devicePrefs.setItem(HIDE_KEY, JSON.stringify(v)); }
    }
    // once: News headlines started hidden before; they're on by default now (you can still hide them)
    if (!devicePrefs.getItem("meowfee.home.v3")) {
      devicePrefs.setItem("meowfee.home.v3", "1");
      if (Array.isArray(v) && v.includes("headlines")) { v = v.filter((k) => k !== "headlines"); devicePrefs.setItem(HIDE_KEY, JSON.stringify(v)); }
    }
  } catch {}
  return Array.isArray(v) ? v : [...OFF_AT_FIRST];
}
export function setHomeHidden(list) { try { devicePrefs.setItem(HIDE_KEY, JSON.stringify(list)); } catch {} }

const hhmm = (ts) => new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function battIcon(b) {
  if (!b) return h("span", "—");
  const color = b.charging ? "var(--good)" : b.level <= 15 ? "var(--bad)" : b.level <= 30 ? "var(--warn)" : "inherit";
  return h("span.battery", { style: { color } }, h("i", h("b", { style: { width: `${Math.max(4, b.level) * 0.19}px` } })), `${b.level}%`);
}

function distanceNow() {
  const a = store.live.partner?.location, b = store.live.me?.location;
  return a && b ? distanceKm(a, b) : null;
}
function distanceText(km) {
  if (km == null) return null;
  if (km < 0.15) return "Together";
  return km < 1 ? `${Math.round(km * 1000)} m apart` : `${km.toFixed(km < 10 ? 1 : 0)} km apart`;
}

// ── the café table ──────────────────────────────────────────────────────────
function daysInfo() {
  const c = store.couple || {};
  const since = c.anniversary ? fromKey(c.anniversary) : new Date(c.created_at * 1000);
  // with no anniversary it's your day count on Meowfee, starting at day 1 (never "0 days")
  const days = daysBetween(since, new Date()) + (c.anniversary ? 0 : 1);
  let next = null;
  if (c.anniversary) {
    const a = fromKey(c.anniversary), now = new Date();
    let n = new Date(now.getFullYear(), a.getMonth(), a.getDate());
    if (n < fromKey(dayKey())) n = new Date(now.getFullYear() + 1, a.getMonth(), a.getDate());
    next = daysBetween(new Date(), n);
  }
  const milestone = [100, 200, 365, 500, 730, 1000, 1095, 1500, 1825, 2000, 2500, 3000, 3650].find((m) => m > days);
  return { days, next, milestone, label: c.anniversary ? "days together" : days === 1 ? "day on Meowfee" : "days on Meowfee" };
}

// The top of Today: a quiet greeting and your days together (or on Meowfee).
function todayHeader() {
  const info = daysInfo();
  return { el: h("header.today-head",
    h("h1", greeting()),
    h("a.today-days", { href: "#/life/memories", title: us("Open our story", "Open my story") }, h("b.num", String(info.days)), ` ${info.label}`)) };
}

function greeting() {
  const hr = new Date().getHours();
  return `${hr < 5 ? "Good night" : hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening"}, ${store.me?.display_name || ""}.`;
}
// The two of you (or just you): tap a picture to see that profile.
function pair() {
  return h("span.cafe-pair",
    tapProfile(h("span.avatar.sm.me", avatarFill(store.me)), "me"),
    store.partner ? tapProfile(h("span.avatar.sm.you", avatarFill(store.partner)), "partner") : null);
}
function cafeSub() {
  if (single()) return null;
  const { days, next, milestone } = daysInfo();
  const where = distanceText(distanceNow());
  return h("p.cafe-sub", pair(),
    where === "Together" ? "You're together right now. " : where ? `${where}. ` : "",
    next === 0 ? "Happy anniversary!" : next != null ? `Anniversary in ${next} days` : "Add your anniversary in Settings",
    milestone && next != null ? `, day ${milestone} in ${milestone - days}.` : ".");
}

// Your partner's period summary, only if they chose to share it.
function cycleSlot() {
  const slot = h("div.cycle-slot");
  loadItems("cycle_share").then((list) => { const c = partnerCycleCard(list); if (c) slot.replaceChildren(c); }).catch(() => {});
  return slot;
}

// On your own: one small, optional invitation. "Not now" puts it away for good
// (it stays in Settings → Link a partner).
export function linkCard(after = () => {}) {
  if (inviteHidden()) return null;
  return h("section.card.link-card",
    h("div.row", h("div.avatar.share-ic", icon("letters")),
      h("div.grow", h("b", "Share Meowfee with someone?"), h("br"),
        h("small.muted", "Optional. Link your partner to chat, plan and play together."))),
    h("div.row.end",
      h("button.btn.small.ghost", { onclick: () => { hideInvite(); after(); } }, "Not now"),
      h("a.btn.small", { href: "#/settings/partner" }, "Invite")));
}

export function partnerCard(keepMap = null) {
  const p = store.partner, l = store.live.partner || {};
  const paused = l.paused_until > Date.now() / 1000;
  const act = l.activity;
  const seen = l.sharing?.last_seen === false ? "Last seen hidden"
    : l.online ? (l.app_state === "active" ? `In Meowfee right now${l.screen ? ` · ${l.screen}` : ""}` : `Online${l.screen ? ` · last in ${l.screen}` : ""}`)
      : l.last_seen ? `Last seen ${ago(l.last_seen)}${l.screen ? ` · in ${l.screen}` : ""}` : "Hasn't been online yet";
  const where = l.place || distanceText(distanceNow()) || (l.location ? "On the map" : l.sharing?.location ? "Finding…" : "Not shared");
  const card = h("section.card.partner-card",
    h("div.row",
      tapProfile(h("div.avatar.lg.you", avatarFill(p), h("i.dot" + (l.online ? ".on" : ""))), "partner"),
      h("div.grow.who",
        h("h2", p.display_name),
        paused ? h("div.doing", `Sharing paused until ${hhmm(l.paused_until)}`)
          : act ? h("div.doing", `${act.emoji || ""} ${act.text || ""}`) : null,
        h("small", seen))),
    paused ? null : h("div.readouts",
      h("div", h("b", l.battery ? battIcon(l.battery) : "—"), h("small", l.battery?.charging ? "Charging" : "Battery")),
      h("a", { href: "#/map" }, h("b", l.place ? "📍" : l.location ? "🧭" : "—"), h("small", where)),
      h("div", h("b", l.location ? ago(l.location.at).replace(" ago", "") : "—"), h("small", "Location age"))));
  if (l.location && !paused) {
    if (keepMap) { card.append(keepMap); updateMiniMap(keepMap); }   // reuse the live map: just move the pins
    else {
      const mm = h("div.mini-map", { role: "link", "aria-label": "Open the map" });
      card.append(mm);
      requestAnimationFrame(() => miniMap(mm));
      mm.addEventListener("click", () => (navigate("#/map")));
    }
  }
  return card;
}

const TILT = [-7, 5, -3, 8, -5, 3, -8, 6];
function stamps() {
  return h("div.stamps", NUDGES.map(([e, l], i) => {
    const b = h("button.stamp", {
      style: { "--r": `${TILT[i % TILT.length]}deg`, "--i": i },
      onclick: () => { b.classList.remove("sent"); void b.offsetWidth; b.classList.add("sent"); sendNudge(e, l); },
    }, h("span", e), l);
    return b;
  }));
}

function dateBox(key) {
  const d = fromKey(key);
  return h("div.datebox", h("small", d.toLocaleDateString([], { month: "short" })), h("b", d.getDate()));
}

// The top headline, for people who switch the News card on.
function headlines() {
  const line = h("p", h("small.muted", "Loading the news…"));
  newsSummary().then((t) => { line.textContent = t || "No headlines right now."; }).catch(() => { line.textContent = "No headlines right now."; });
  return h("a.card.news-widget", { href: toolPath("news") }, h("small.muted", "News"), line);
}

export async function renderHome(view) {
  const hero = todayHeader();
  let petBox = null, logBox = null, wxBox = null, newsBox = null, briefBox = null;   // built once, keep themselves up to date
  const draw = async () => {
    const today = dayKey();
    let moods = [], answers = [], events = [], countdowns = [];
    try {
      [moods, answers, events, countdowns] = await Promise.all([loadItems("mood"), loadItems("answer"), loadItems("event"), loadItems("countdown")]);
    } catch (e) { fail(e); }
    const myMood = moods.find((m) => m.user_id === store.me.id && m.day === today);
    const theirMood = moods.find((m) => m.user_id !== store.me.id && m.day === today);
    const qs = forMe(DAILY_QUESTIONS), qIdx = DAILY_QUESTIONS.indexOf(qs[Math.floor(fromKey(today) / 864e5) % qs.length]);
    const myAns = answers.find((a) => a.day === today && a.user_id === store.me.id);
    const theirAns = answers.find((a) => a.day === today && a.user_id !== store.me.id);
    // Next 60 days: plans (with their repeats) and countdowns (yearly ones roll over); pinned countdowns first.
    const nextOf = (e) => { for (let n = 0; n < 60; n++) { const k = dayKey(new Date(Date.now() + n * 864e5)); if (startsOn(e, k)) return k; } return null; };
    const upcoming = [...events.map((e) => ({ title: e.title, date: nextOf(e), emoji: e.emoji || "📅" })).filter((e) => e.date),
      ...countdowns.map((c) => ({ title: c.title, date: nextCountdownDate(c), emoji: c.emoji || "⏳", pinned: c.pinned }))]
      .map((e) => ({ ...e, in: daysBetween(new Date(), fromKey(e.date)) }))
      .filter((e) => e.in >= 0).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || a.in - b.in).slice(0, 4);
    const st = myStatus();
    const name = (store.partner?.display_name ?? "your partner");
    const hidden = homeHidden(), allowed = homeSections().map(([k]) => k);
    const show = (k) => allowed.includes(k) && !hidden.includes(k);
    const news = recentActivity(3);
    fill(view,
      hero.el,
      apkBanner(),
      cafeSub(),
      pinnedApps(),
      show("briefing") ? (briefBox ||= briefingSlot()) : null,
      show("partner") ? (store.partner ? partnerCard() : linkCard(draw)) : null,
      store.partner ? cycleSlot() : null,
      show("pet") ? (petBox ||= petCard()) : null,
      show("log") ? [h("div.row.between", h("h2.section-title", "Daily Log"), h("a.btn.small.ghost", { href: "#/life/log" }, "History")), (logBox ||= dailyLog(today, { compact: true }))] : null,

      show("weather") ? (wxBox ||= weatherWidget()) : null,

      show("nudges") && store.partner ? [h("h2.section-title", `Send ${name} something`), stamps()] : null,

      show("news") && news.length ? [h("div.row.between", h("h2.section-title", "What's new"), h("button.btn.small.ghost", { onclick: openActivity }, "See all")),
        h("ul.list.card.news", news.map((x) => activityRow(x, (href) => (navigate(href)))))] : null,

      show("today") ? [h("h2.section-title", us("You, today", "How are you today?")),
      h("div.card",
        single() ? null : h("div.row.between",
          h("div", st ? h("b", `${st.emoji} ${st.text}`) : h("span.muted", store.partner ? `${name} can see what you're up to` : "What are you up to?"),
            st?.until ? h("small", ` until ${hhmm(st.until)}`) : null),
          h("button.btn.small.ghost", { onclick: statusSheet }, st ? "Change" : "Set status")),
        single() ? null : h("div.spacer"),
        show("log") ? null : h("div.chips", { role: "group", "aria-label": "Your mood today" }, MOODS.map(([e, l, score]) => h("button.chip" + (myMood?.emoji === e ? ".on" : ""), {
          onclick: async () => {
            try {
              if (myMood) await saveItem("mood", myMood.id, { emoji: e, label: l, score });
              else await addItem("mood", { day: today, emoji: e, label: l, score });
              draw();
            } catch (err) { fail(err); }
          },
        }, `${e} ${l}`))),
        store.partner ? h("small", theirMood ? `${name} is feeling ${theirMood.emoji} ${(theirMood.label || MOODS.find((x) => x[0] === theirMood.emoji)?.[1] || "").toLowerCase()}`.trim() : `${name} hasn't checked in yet`) : null)] : null,

      show("question") ? h("div.slip",
        h("small", "Today's question"),
        h("p.q", DAILY_QUESTIONS[qIdx]),
        myAns ? h("div.answers",
          h("p", h("b", "You:"), myAns.text),
          !store.partner ? null : theirAns ? h("p", h("b", `${name}:`), theirAns.text) : h("small", `${name}'s answer shows here once they reply.`))
          : h("div.row.between",
            h("small", !store.partner ? "A small question to think about. Only you see your answer." : theirAns ? `${name} answered. Reply to see it.` : "Answers stay hidden until you've both replied."),
            h("button.btn.small", { onclick: () => formSheet(DAILY_QUESTIONS[qIdx], [{ name: "text", label: "Your answer", type: "textarea", required: true }],
              async (d) => { await addItem("answer", { day: today, q: qIdx, text: d.text }); draw(); }, { submit: us("Share answer", "Save answer") }) }, "Answer"))) : null,

      show("upcoming") && upcoming.length ? [h("h2.section-title", "Coming up"),
        h("ul.list.card", upcoming.map((e) => h("li", dateBox(e.date), h("div.grow", h("b", `${e.emoji} ${e.title}`), h("br"),
          h("small", e.in === 0 ? "Today" : e.in === 1 ? "Tomorrow" : `In ${e.in} days`)))))] : null,

      show("numbers") ? await todayCard() : null,

      // Shortcuts to your own tools only (the full list is one tap away in Life).
      show("fact") ? (() => { const f = factOfTheDay(); return f ? h("a.card.fact-widget", { href: toolPath("facts") }, h("small.muted", "Fun fact"), h("p", f.text)) : null; })() : null,
      show("headlines") ? (newsBox ||= headlines()) : null,

      show("tools") ? [h("div.row.between", h("h2.section-title", "Your tools"), h("a.btn.small.ghost", { href: "#/tools" }, "All tools")),
        h("div.tiles", topTools(6).map((t) => h("a.tile", { href: toolHref(t) }, h("span.i", toolIcon(t.key, t.icon)), t.name)))] : null,

      show("idea") ? h("p.idea", "An idea for your next date", h("b", DATE_IDEAS[Math.floor(Math.random() * DATE_IDEAS.length)])) : null,
    );
  };
  await draw();
  const refreshPartner = () => {
    const c = view.querySelector(".partner-card");
    if (c) { const mm = c.querySelector(".mini-map"); c.replaceWith(partnerCard(mm?._map ? mm : null)); }
    const sub = view.querySelector(".cafe-sub");
    if (sub) sub.replaceWith(cafeSub());
  };
  const offs = [bus.on("live", refreshPartner), bus.on("mylocation", refreshPartner),
    bus.on("items", ({ kind }) => { if (["mood", "answer", "event", "countdown", "food", "expense", "exercise", "sleep"].includes(kind)) draw(); }),
    bus.on("profile", draw), bus.on("activity", () => { if (!homeHidden().includes("news")) draw(); })];
  return () => offs.forEach((o) => o());
}

// The briefing's place on Today: a skeleton of its shape at once (Today never waits for it),
// filled when Finance's numbers are in, and refreshed when money, habits or alarms change.
function briefingSlot() {
  const box = h("div.briefing-slot", h("h2.section-title", "Today's briefing"), skeleton({ lines: 3 }));
  const fill = () => briefingCard().then((parts) => { if (parts) box.replaceChildren(...parts); else box.replaceChildren(); });
  fill();
  bus.on("items", ({ kind }) => { if (["habit", "alarm", "recurring", "budget", "expense", "account"].includes(kind) && box.isConnected) fill(); });
  return box;
}
async function briefingCard() {
  try {
    const [{ loadMoney, fx }, { safeToSpend }] = await Promise.all([import("../life/money/shared.js"), import("../life/money/forecast.js")]);
    const [m, habits, alarms] = await Promise.all([loadMoney(), loadItems("habit").catch(() => []), loadItems("alarm").catch(() => [])]);
    const s = safeToSpend(m, "all");
    const b = services.today.getTodayBriefing({ today: dayKey(), now: new Date(), currency: fx.base, myId: store.me.id,
      pace: s.accounts.length || s.budget ? s.pace : null, recurring: m.recurring, habits, alarms });
    if (b.empty && !b.alarms.length) return null;
    const line = (href, ic, label, value, tone = "") => h("a.brief-row", { href },
      h("span.brief-i", icon(ic)), h("span.grow", label), h("b" + (tone ? "." + tone : ""), { "data-sensitive": ic === "budget" || ic === "bills" ? "" : null }, value));
    // A row with its own one-tap action: the label opens the item, the button does it here.
    const actRow = (href, ic, label, value, act, tone = "") => h("div.brief-row.has-act",
      h("a.brief-link", { href }, h("span.brief-i", icon(ic)), h("span.grow", label),
        value ? h("b" + (tone ? "." + tone : ""), { "data-sensitive": ic === "bills" ? "" : null }, value) : null),
      act);
    const paidBtn = (x) => h("button.btn.small.ghost.brief-act", { type: "button", "aria-label": `Mark ${x.title} paid`,
      onclick: async (e) => {
        const btn = e.currentTarget; btn.disabled = true;
        const { markPaid } = await import("../life/money/bills.js");
        if (!(await markPaid({ id: x.id, title: x.title, type: "expense" }))) btn.disabled = false;
      } }, "Paid");
    const tick = (r) => {
      const hb = habits.find((x) => x.id === r.id);
      return h("button.brief-tick" + (r.done ? ".on" : ""), { type: "button", "aria-pressed": String(r.done), "aria-label": `${r.name}: ${r.done ? "done (tap to undo)" : "mark done"}`,
        onclick: async (e) => {
          const btn = e.currentTarget; btn.disabled = true;
          try { await services.life.toggleDailyRoutine(hb, store.me.id, dayKey()); } catch (err) { fail(err); btn.disabled = false; }
        } }, icon("check"));
    };
    return [h("h2.section-title", "Today's briefing"),
      h("div.card.briefing",
        b.money ? line("#/finance", "budget", "Safe to spend", b.money.text, b.money.tone === "good" ? "" : b.money.tone) : null,
        ...b.bills.map((x) => actRow("#/finance/bills", "bills", [h("span.brief-t", x.title), h("small.brief-when" + (x.overdue ? ".warn" : ""), x.when)], x.amount, paidBtn(x))),
        b.routineText ? line(toolPath("habits"), "habits", "Habits", b.routineText) : null,
        ...b.routines.map((r) => actRow(toolPath("habits"), "habits", `${r.emoji} ${r.name}`, null, tick(r))),
        ...b.alarms.map((a) => line(toolPath("alarms"), "alarms", a.label, a.time)))];
  } catch { return null; }
}

export async function todayCard() {
  try {
    const [cal, spend, sleep, ex] = await Promise.all([todayCalories(), monthSpend(), loadItems("sleep"), loadItems("exercise")]);
    const lastSleep = sleep.find((s) => s.user_id === store.me.id);
    const today = dayKey();
    const exMin = ex.filter((e) => e.user_id === store.me.id && (e.day || tsDay(e.created_at)) === today).reduce((s, e) => s + (e.minutes || 0), 0);
    return [h("h2.section-title", "Your day in numbers"),
      h("div.card", { style: { padding: "4px 8px" } }, h("div.readouts", { style: { gridTemplateColumns: "repeat(4, 1fr)", marginTop: 0, borderTop: 0 } },
        h("a", { href: "#/life/food" }, h("b", Math.round(cal.eaten)), h("small", "kcal eaten")),
        h("a", { href: "#/life/exercise" }, h("b", exMin), h("small", "min active")),
        h("a", { href: "#/life/sleep" }, h("b", lastSleep ? `${(lastSleep.hours || 0).toFixed(1)}h` : "—"), h("small", "last sleep")),
        h("a", { href: "#/finance" }, h("b", { style: { fontSize: "1rem" } }, money(spend)), h("small", "spent"))))];
  } catch { return null; }
}

export function statusSheet() {
  sheet("What are you up to?", (close) => {
    const until = h("select", h("option", { value: "" }, "Until I change it"), h("option", { value: 1800 }, "30 minutes"), h("option", { value: 3600 }, "1 hour"),
      h("option", { value: 10800 }, "3 hours"), h("option", { value: 28800 }, "8 hours"));
    const custom = h("input", { type: "text", placeholder: "Write your own", maxlength: 60 });
    const pick = (emoji, text) => {
      setStatus({ emoji, text, until: until.value ? Date.now() / 1000 + Number(until.value) : null });
      close(); rerender(); toast("Status set");
    };
    return h("div.stack",
      h("div.chips", { style: { flexWrap: "wrap" } }, STATUSES.map(([e, t]) => h("button.chip", { onclick: () => pick(e, t) }, `${e} ${t}`))),
      h("div.row", custom, h("button.btn", { onclick: () => custom.value.trim() && pick("💬", custom.value.trim()) }, "Set")),
      h("label.field", h("span", "Show it for"), until),
      h("button.btn.line.block", { onclick: () => { setStatus(null); close(); rerender(); } }, "Clear status"));
  });
}
