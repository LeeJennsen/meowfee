// life/index
import { h, clear, bus, store, dayKey, fromKey, daysBetween, money, lazy } from "../core.js";
import { toolIcon, icon } from "../ui/primitives/icons.js";
import { themeSet, lookGet } from "../app/theme.js";
import { calendar, startsOn } from "./calendar.js";
import { budget } from "./budget.js";
import { food } from "./food.js";
import { water, waterGoal } from "./water.js";
import { moods } from "./moods.js";
import { countdowns } from "./countdowns.js";
import { monthSpend } from "./budget.js";
import { todayCalories } from "./food.js";
import { weather } from "./daily.js";
import { alarms } from "./alarms.js";
import { news, newsSummary } from "./news.js";
import { facts } from "./facts.js";
import { period, periodMode } from "./period.js";
import { apps } from "./apps.js";
import { us, single } from "../app/solo.js";
import { toolPath, sectionOf, MERGED, HOST_OF, mergedKey } from "../ui/shell/sections.js";
import { logPage, logHistory } from "./daylog.js";
import { loadItems } from "../ui/items.js";
import { devicePrefs } from "../application/prefs.js";
import { subnav } from "../ui/primitives/subnav.js";

// Tools whose code loads the first time they're opened (not at startup). The ones Today and the
// daily log use (calendar, food, water, moods, period, news…) are imported above as usual.
const exercise = lazy(new URL("./exercise.js", import.meta.url), "exercise");
const sleep = lazy(new URL("./sleep.js", import.meta.url), "sleep");
const weight = lazy(new URL("./weight.js", import.meta.url), "weight");
const plan = lazy(new URL("./plan.js", import.meta.url), "plan");
const diary = lazy(new URL("./diary.js", import.meta.url), "diary");
const memos = lazy(new URL("./memos.js", import.meta.url), "memos");
const lists = lazy(new URL("./lists.js", import.meta.url), "lists");
const photos = lazy(new URL("./photos.js", import.meta.url), "photos");
const letters = lazy(new URL("./letters.js", import.meta.url), "letters");
const habits = lazy(new URL("./habits.js", import.meta.url), "habits");
const wishes = lazy(new URL("./wishes.js", import.meta.url), "wishes");
const story = lazy(new URL("./story.js", import.meta.url), "story");
const insights = lazy(new URL("./insights.js", import.meta.url), "insights");
const outfit = lazy(new URL("./outfit.js", import.meta.url), "outfit");
const health = lazy(new URL("./health.js", import.meta.url), "health");
const media = lazy(new URL("./media.js", import.meta.url), "media");
const learn = lazy(new URL("./learn.js", import.meta.url), "learn");
const voice = lazy(new URL("./voice.js", import.meta.url), "voice");
const library = lazy(new URL("./library.js", import.meta.url), "library");
const family = lazy(new URL("./family.js", import.meta.url), "family");
const calc = lazy(new URL("./calc.js", import.meta.url), "calc");
const calm = lazy(new URL("./calm.js", import.meta.url), "calm");
const devices = lazy(new URL("./devices.js", import.meta.url), "devices");
const notes = lazy(new URL("./notes.js", import.meta.url), "notes");

export const TOOLS = [
  { key: "notes", icon: "📝", name: "Notes", get desc() { return us("Diary, memos and voice memos: private or shared", "Diary, memos and voice memos"); }, render: notes },
  { key: "memories", icon: "💞", name: "Memories", get desc() { return us("Your story, photos and letters to open later", "Your story, photos and letters to future you"); }, render: story },
  { key: "story", icon: "💞", get name() { return us("Our story", "My story"); }, get desc() { return us("Days together, milestones, your timeline", "Milestones and memories on one timeline"); }, render: story },
  { key: "weather", icon: "🌤️", name: "Weather", get desc() { return us("Live forecast for you and your partner", "Live forecast where you are"); }, render: weather },
  { key: "outfit", icon: "👗", name: "Outfit", desc: "What to wear: weather, occasion, your style and wardrobe", render: outfit },
  { key: "calc", icon: "🧮", name: "Equation solver", desc: "Step-by-step maths: equations, percentages, interest, units. Quick sums: type them in Search", render: calc },
  { key: "alarms", icon: "⏰", name: "Alarms & reminders", desc: "Alarms that ring at a time, and timers", render: alarms },
  { key: "facts", icon: "💡", name: "Fun facts", desc: "Hundreds of facts by topic, today in history, random discoveries", render: facts },
  { key: "learn", icon: "🎓", name: "Learn", desc: "Free courses by subject, quizzes, flashcards, focus timer", render: learn },
  { key: "family", icon: "🌳", name: "Family tree", desc: "Parents, partners, children and siblings, with photos and dates", render: family },
  { key: "library", icon: "📚", name: "Books, music & films", desc: "Free books, audiobooks, films, music and radio", render: library },
  { key: "voice", icon: "🎙️", name: "Voice memos", desc: "Record anything: ideas, songs, reminders. Only you hear them", render: voice },
  { key: "news", icon: "📰", name: "News", desc: "Latest headlines: your country or the world", render: news },
  { key: "media", icon: "🎬", name: "Media Converter", desc: "Download audio or video from a link, convert or compress files", render: media },
  { key: "insights", icon: "📊", name: "Insights", get desc() { return us("The two of you in numbers", "Your life in numbers"); }, render: insights },
  { key: "calendar", icon: "📅", name: "Calendar", get desc() { return us("Plans, reminders, free time together", "Plans and reminders"); }, render: calendar },
  { key: "budget", icon: "💰", name: "Finance", desc: "Spending, pay & tax, investments, goals, calculators", render: budget },
  { key: "plan", icon: "🎯", name: "Body plan", desc: "One plan for food, exercise, water, weight & sleep around your goal", render: plan },
  { key: "food", icon: "🍱", name: "Food", desc: "Meals & calories", render: food },
  { key: "exercise", icon: "🏃", name: "Exercise", desc: "Workouts & timer", render: exercise },
  { key: "sleep", icon: "😴", name: "Sleep", desc: "Bedtime & sleep quality", render: sleep },
  { key: "water", icon: "💧", name: "Water", desc: "Drinks, goal, pace & streak", render: water },
  { key: "weight", icon: "⚖️", name: "Weight", desc: "Body weight & BMI", render: weight },
  { key: "period", icon: "🌸", name: "Period", desc: "Cycle, predictions, fertile window, symptoms and reminders", render: period },
  { key: "calm", icon: "🫶", name: "Calm", desc: "Panic & anxiety help, breathing, grounding, mood check-ins, thought records, helplines", render: calm },
  { key: "health", icon: "💊", name: "Health", desc: "Medicine reminders, fever & symptoms, self-care guide", render: health },
  { key: "diary", icon: "📔", name: "Diary", get desc() { return us("Private or shared entries", "Your private journal"); }, render: diary },
  { key: "memos", icon: "🗒️", name: "Memos", get desc() { return us("Sticky notes for both", "Quick sticky notes"); }, render: memos },
  { key: "lists", icon: "✅", name: "Lists", desc: "Shopping, to-do, bucket list", render: lists },
  { key: "photos", icon: "📸", name: "Photos", get desc() { return us("Your shared album", "Your photo album"); }, render: photos },
  { key: "moods", icon: "🌈", name: "Moods", get desc() { return us("How you've both felt", "How you've been feeling"); }, render: moods },
  { key: "countdowns", icon: "⏳", name: "Countdowns", desc: "Days until…", render: countdowns },
  { key: "letters", icon: "💌", name: "Letters", get desc() { return us("“Open when…” notes", "Notes to open later, for future you"); }, render: letters },
  { key: "habits", icon: "🔥", name: "Habits", get desc() { return us("Build streaks together", "Build streaks, one day at a time"); }, render: habits },
  { key: "apps", icon: "📲", name: "My apps", desc: "Your banking, telco, chat and work apps and favourite sites, in your own sections", render: apps },
  { key: "devices", icon: "🎧", name: "Devices", desc: "Bluetooth heart-rate & battery, remote camera shutter (keys, voice, partner)", render: devices },
  { key: "wishes", icon: "🎁", name: "Wishlist", get desc() { return us("Gift ideas for each other", "Things you'd love, and gift ideas"); }, render: wishes },
];

// Every tool lives in a main section: #/life/water, #/life/calendar, #/play/library…
// (see ui/shell/sections.js). Finance is its own section (#/finance/<section>) and reuses the
// tool's page. Old #/life/<tool> and #/life/budget links are redirected by the router.
export const toolHref = (t) => toolPath(t.key);
const SECTION_TITLES = { life: "Life", play: "Play", today: "Today" };
// A merged tool's page (Calendar, Notes, Memories, Lists) has a row of tabs for the tools
// inside it; #/life/<host>/<tool>/… opens one of them.
function mergedTabs(host, on) {
  const kids = MERGED[host] || [];
  const label = (k) => TOOLS.find((t) => t.key === k)?.name || k;
  return h("nav.chips.merge-tabs", { "aria-label": label(host) },
    [host, ...kids].map((k) => h("a.chip" + (k === on ? ".on" : ""), { href: k === host ? toolPath(host) : toolPath(k), "aria-current": k === on ? "page" : null }, label(k))));
}
const withTabs = (host, t) => ({ ...t, render: async (params, state, draw) => h("div.merged", mergedTabs(host, t.key), await t.render(params, state, draw)) });
function hostRoute(t, sec) {
  const kids = MERGED[t.key];
  return { title: (p) => TOOLS.find((x) => x.key === p?.[0] && kids.includes(x.key))?.name || t.name, back: `#/${sec}`, section: SECTION_TITLES[sec],
    render: (v, p = []) => {
      const kid = kids.includes(p[0]) && TOOLS.find((x) => x.key === p[0]);
      return kid ? withRefresh(v, p.slice(1), withTabs(t.key, kid)) : withRefresh(v, p, withTabs(t.key, t));
    } };
}
export const lifeRoutes = {
  tools: { title: () => "All tools", render: (v, p) => hub(v, p) },
  life: { title: () => "Life", render: (v) => hub(v, null, { section: "life", top: logHistory() }) },
  "life/log": { title: () => "Daily Log", back: "#/life", render: logPage },
  finance: { title: () => "Finance", render: (v, p) => withRefresh(v, p, TOOLS.find((t) => t.key === "budget")) },
  ...Object.fromEntries(TOOLS.filter((t) => t.key !== "budget" && !HOST_OF[t.key]).map((t) => {
    const sec = sectionOf(t.key);
    if (MERGED[t.key]) return [`${sec}/${t.key}`, hostRoute(t, sec)];
    return [`${sec}/${t.key}`, { title: () => t.name, back: `#/${sec}`, section: SECTION_TITLES[sec], render: (v, p) => withRefresh(v, p, t) }];
  })),
};

export const KINDS = { notes: ["diary", "memo", "recording"], memories: ["moment", "photo", "event", "exercise", "letter"], apps: ["applink", "appsection"], devices: [], story: ["moment", "photo", "event", "exercise", "letter"], insights: ["mood", "sleep", "exercise", "expense", "water", "food", "fincfg"], calendar: ["event", "countdown", "recurring"], budget: ["expense", "budget", "account", "goal", "recurring", "salary", "fincfg", "holding", "itx", "asset", "watch", "envelope", "moneydate"], plan: ["food", "exercise", "water", "weight", "sleep"], food: ["food", "exercise"], exercise: ["exercise"], sleep: ["sleep"],
  water: ["water"], weight: ["weight"], diary: ["diary"], memos: ["memo"], lists: ["list"], photos: ["photo"], moods: ["mood"],
  countdowns: ["countdown"], letters: ["letter"], habits: ["habit"], wishes: ["wish", "gift"], outfit: ["outfit", "garment"], alarms: ["alarm"], health: ["medicine", "dose", "symptom"], period: ["cycle", "cycle_share"], calm: ["calm"] };

// Re-render a tool when its data changes (also when the partner changes it).
export async function withRefresh(view, params, tool) {
  let state = {};
  noteUse(tool.key);
  // Only the newest render is shown: a slow earlier one (waiting on the
  // network) must never land on top of a newer tap. Taps while one is
  // running are folded into a single follow-up render.
  let seq = 0, running = null, again = false;
  const draw = async () => {
    if (running) { again = true; seq++; return running; }
    running = (async () => {
      do {
        again = false;
        const mine = ++seq;
        try {
          const content = await tool.render(params, state, draw);
          if (mine === seq) clear(view).append(content);
        } catch (e) { console.error(e); if (mine === seq) clear(view).append(h("p", "Couldn't load: " + e.message)); }
      } while (again);
    })();
    try { await running; } finally { running = null; }
  };
  await draw();
  const off = bus.on("items", ({ kind }) => { if (KINDS[tool.key]?.includes(kind)) draw(); });
  return () => { off(); state.cleanup?.(); };
}

// Tools grouped by section and what they're about (the All tools page, and each
// section's own page). On your own there's no "Us": the same tools under plain names.
export const SECTION_GROUPS = {
  life: [
    ["Check-ins", ["moods", "water", "sleep", "food", "exercise", "weight", "habits"]],
    ["Plans", ["calendar", "lists"]],
    ["Body & health", ["plan", "health", "period", "calm"]],
    ["Notes & memories", ["notes", "memories", "family"]],
    ["Trends", ["insights"]],
  ],
  play: [["Discover", ["news", "library", "learn", "facts", "calc"]]],
  // News is also a Today card (on by default). My apps, Devices and the Media Converter are
  // also in your profile menu.
  today: [["Daily helpers", ["weather", "outfit", "apps", "devices", "media"]]],
};
// The Tools hub (#/tools, from your profile menu and search): utilities first, then every
// Life tool, so one search finds anything.
export const TOOL_GROUPS = [
  ["Utilities", ["calc", "media", "devices", "apps"]],
  ["Daily helpers", ["weather", "outfit", "news"]],
  ["Discover", ["library", "learn", "facts"]],
  ...SECTION_GROUPS.life,
];
const SOLO_GROUPS = TOOL_GROUPS;
export const toolGroups = () => (single() ? SOLO_GROUPS : TOOL_GROUPS);
// The Period tool shows when you track a cycle or your partner shares theirs (see periodMode()).
const shown = (t) => t.key !== "period" || periodMode() !== "none";
export const toolsIn = (keys) => keys.map((k) => TOOLS.find((t) => t.key === k)).filter(Boolean).filter(shown);

// Pinned tools live on this device, so each of you can pin your own.
const PIN_KEY = "meowfee.pins";
// One-time: Finance left Life (it has its own section now), so drop it from Life pins.
try {
  const v = JSON.parse(devicePrefs.getItem(PIN_KEY));
  if (Array.isArray(v) && v.includes("budget")) devicePrefs.setItem(PIN_KEY, JSON.stringify(v.filter((k) => k !== "budget")));
} catch {}
export function pins() {
  // Finance has its own section now, so it's never a Life pin (pins also sync from other devices)
  // and a pinned tool that was merged (Diary, Photos…) shows as its new home (Notes, Memories…)
  try { const v = JSON.parse(devicePrefs.getItem(PIN_KEY)); if (Array.isArray(v)) return [...new Set(v.filter((k) => k !== "budget").map(mergedKey))]; } catch {}
  return single() ? ["calendar", "lists", "habits"] : ["story", "calendar", "lists"];
}
// How often each tool is opened on this device, so simple mode can show the
// ones you actually use first.
const USE_KEY = "meowfee.tools.used";
function usage() {
  let u = {};
  try { u = JSON.parse(devicePrefs.getItem(USE_KEY)) || {}; } catch {}
  // a merged tool's opens count for its new home (Diary → Notes)
  const out = {};
  for (const [k, n] of Object.entries(u)) out[mergedKey(k)] = (out[mergedKey(k)] || 0) + n;
  return out;
}
function rawUsage() { try { return JSON.parse(devicePrefs.getItem(USE_KEY)) || {}; } catch { return {}; } }
function noteUse(key) { const u = rawUsage(); u[key] = (u[key] || 0) + 1; try { devicePrefs.setItem(USE_KEY, JSON.stringify(u)); } catch {} }
/** Pinned tools first, then the most used: what simple mode shows up front. */
export function topTools(n = 6) {
  const u = usage(), p = pins();
  const used = Object.keys(u).filter((k) => !p.includes(k)).sort((a, b) => u[b] - u[a]);
  return toolsIn([...p, ...used]).slice(0, Math.max(n, p.length));
}
function togglePin(key) {
  const p = pins();   // already mapped to the merged tools
  const next = p.includes(key) ? p.filter((k) => k !== key) : [...p, key];
  try { devicePrefs.setItem(PIN_KEY, JSON.stringify(next)); } catch {}
  return next;
}

// One short live line per tool ("1,240 kcal today"). Each is independent, so
// one failing tracker never blanks the rest.
const SUMMARIES = {
  async story() {
    if (single()) { const n = (await loadItems("moment")).length; return n ? `${n} moment${n === 1 ? "" : "s"}` : "Add a memory"; }
    const a = store.couple?.anniversary;
    return a ? `Day ${daysBetween(fromKey(a), new Date()).toLocaleString()}` : "Set your anniversary";
  },
  async calendar() {
    const today = dayKey();
    const evs = await loadItems("event");
    for (let n = 0; n < 60; n++) {
      const k = dayKey(new Date(Date.now() + n * 864e5));
      const next = evs.filter((e) => startsOn(e, k)).sort((a, b) => (a.time || "").localeCompare(b.time || ""))[0];
      if (next) return `${next.title} · ${n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`}`;
    }
    return "Nothing planned";
  },
  async countdowns() {
    const today = dayKey();
    const c = (await loadItems("countdown")).filter((x) => x.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
    return c ? `${daysBetween(new Date(), fromKey(c.date))} days to ${c.title}` : "Nothing to count down to";
  },
  async budget() { return `${money(await monthSpend())} this month`; },
  async food() { return `${Math.round((await todayCalories()).eaten).toLocaleString()} kcal today`; },
  async water() {
    const w = (await loadItems("water")).find((x) => x.user_id === store.me.id && x.day === dayKey());
    return `${((w ? w.ml ?? (w.glasses || 0) * 250 : 0) / 1000).toFixed(1)} / ${(waterGoal(store.me) / 1000).toFixed(1)} L`;
  },
  news: newsSummary,
  async habits() {
    const all = (await loadItems("habit")).filter((x) => !x.paused), today = dayKey();
    const done = all.filter((x) => (x.done?.[store.me.id] || []).includes(today)).length;
    return all.length ? `${done} of ${all.length} done today` : "Start a streak";
  },
  async lists() {
    const open = (await loadItems("list")).reduce((s, l) => s + (l.items || []).filter((i) => !i.done).length, 0);
    return open ? `${open} thing${open > 1 ? "s" : ""} left to do` : "All done";
  },
  async photos() { const n = (await loadItems("photo")).length; return `${n} photo${n === 1 ? "" : "s"}`; },
  async notes() { const n = (await loadItems("diary")).length + (await loadItems("memo")).filter((m) => !m.archived).length; return n ? `${n} note${n === 1 ? "" : "s"}` : "Write your first note"; },
  async memories() { const n = (await loadItems("photo")).length + (await loadItems("moment")).length; return n ? `${n} memor${n === 1 ? "y" : "ies"}` : "Add a memory"; },
  async moods() {
    const mine = (await loadItems("mood")).find((x) => x.user_id === store.me.id && x.day === dayKey());
    if (single()) return mine ? `Today: ${mine.emoji}` : "Check in today";
    const m = (await loadItems("mood")).find((x) => x.user_id !== store.me.id && x.day === dayKey());
    return m ? `${(store.partner?.display_name ?? "your partner")} feels ${m.emoji}` : "Check in today";
  },
};

const hubNav = new WeakMap();
export function hub(view, _params, { filter = "", all = false, section = null, top = null } = {}) {
  const q = filter.trim().toLowerCase();
  const match = (t) => !q || `${t.name} ${t.desc}`.toLowerCase().includes(q);
  const again = (opts = {}) => { clear(view); hub(view, null, { filter: search.value, all: openAll, section, top, ...opts }); };
  const search = h("input.tool-search", { type: "search", placeholder: "Find a tool", value: filter, "aria-label": "Find a tool" });
  search.addEventListener("input", () => {
    again();
    const s = view.querySelector(".tool-search"); s.focus(); s.setSelectionRange(s.value.length, s.value.length);
  });
  // Cards or list, right here (the same setting as Appearance → Layout → Life tools).
  const viewBtn = (k, ic, label) => h("button.icon-btn.hub-view" + (lookGet().hub === k ? ".on" : ""), {
    type: "button", "aria-pressed": String(lookGet().hub === k), "aria-label": label, title: label,
    onclick: () => { if (lookGet().hub !== k) { themeSet({ hub: k }); again(); } } }, icon(ic));
  const bar = h("div.hub-bar", search, h("div.hub-views", { role: "group", "aria-label": "Show tools as" }, viewBtn("cards", "grid", "Cards"), viewBtn("list", "lists", "List")));
  const pinned = pins();
  let openAll = all;
  const tile = (t) => {
    const line = h("small.sum", t.desc);
    SUMMARIES[t.key]?.().then((txt) => { if (txt) { line.textContent = txt; line.classList.add("live"); } }).catch(() => {});
    const on = pinned.includes(t.key);
    return h("div.tool-tile",
      h("a", { href: toolHref(t) }, h("span.ti", toolIcon(t.key, t.icon)), h("b", t.name), line),
      h("button.pin" + (on ? ".on" : ""), {
        "aria-label": on ? `Unpin ${t.name}` : `Pin ${t.name}`, "aria-pressed": String(on), title: on ? "Unpin" : "Pin to the top",
        onclick: () => { togglePin(t.key); again(); },
      }, icon("star", { filled: on })));
  };
  const groups = (section ? SECTION_GROUPS[section] : toolGroups()).map(([title, keys]) => [title, toolsIn(keys).filter(match)]).filter(([, ts]) => ts.length);
  // Groups use compact rows (icon, name, one line) so the whole list fits in a few screens.
  const slug = (t) => `hub-${t.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  const grouped = groups.map(([title, ts]) => h("section.subnav-target", { id: slug(title) }, h("h2.section-title", title), h("div.tool-grid.compact", ts.map(tile))));
  // A main section's own page (Life): one pill bar jumps between its parts (ui/primitives/subnav).
  hubNav.get(view)?.stop?.();
  const nav = section ? subnav([
    top ? { key: "top", label: "Daily log", target: top } : null,
    ...groups.map(([title]) => ({ key: slug(title), label: title, target: slug(title) })),
  ].filter(Boolean), top ? "top" : slug(groups[0]?.[0] || ""), { label: "Sections", spy: true }) : null;
  if (nav) hubNav.set(view, nav);
  top?.classList?.add("subnav-target");
  const pinnedTools = toolsIn(pinned).filter(match).filter((t) => !section || sectionOf(t.key) === section);
  view.append(...[
    nav,
    top,
    bar,
    pinnedTools.length ? h("section", h("h2.section-title", "Pinned"), h("div.tool-grid", pinnedTools.map(tile))) : null,
    ...grouped,
    !pinnedTools.length && !groups.length ? h("p.center.muted", `No tool called “${filter}”.`) : null,
    section ? h("p.center", h("a.btn.small.ghost", { href: "#/tools" }, "All tools")) : null,
  ].filter(Boolean));
}
