// app/seasons — Meowfee dresses up for the holidays: Christmas, Chinese New Year, Hari Raya,
// Deepavali, Halloween, Valentine's, Mid-Autumn, Wesak, national days… and your own and
// your partner's birthdays and your anniversary. Colours change, a few decorations drift
// down when you open the app, and the day gets a greeting.
//
// Dates come from the server (/api/seasons, built from the public holiday calendars) and
// are kept for a day. Setting: meowfee.theme.season = "auto" (default) | "off" | <id>
// (try one now). theme-boot.js applies today's season before first paint.
import { store, toast, dayKey } from "../core.js";
import { themeGet } from "./theme.js";
import { api } from "../application/remote.js";
import { devicePrefs, sessionPrefs } from "../application/prefs.js";

const KEY = "meowfee.seasons", NOW = "meowfee.season.now";
// id -> decorations that drift down (emoji), and for personal days a name
export const DECOR = {
  christmas: ["❄️", "❄", "✨", "🎄", "⭐"], newyear: ["✨", "🎆", "🎉", "⭐"], cny: ["🧧", "🏮", "🍊", "✨"],
  valentine: ["💕", "💗", "💖", "🌹"], ramadan: ["🌙", "✨", "⭐"], raya: ["🌙", "✨", "🕌", "⭐"],
  easter: ["🐣", "🌸", "🥚", "🐰"], vesak: ["🪷", "✨", "🕯️"], haji: ["✨", "🌙", "⭐"],
  merdeka: ["🇲🇾", "✨", "🎉"], sgday: ["🇸🇬", "✨", "🎆"], idday: ["🇮🇩", "✨", "🎉"],
  midautumn: ["🏮", "🥮", "🌕", "🐇"], halloween: ["🎃", "🦇", "👻", "🍬"], deepavali: ["🪔", "✨", "🌼", "🎇"],
  birthday: ["🎈", "🎉", "🎂", "🎁"], anniversary: ["💞", "💕", "🌹", "✨"],
};
const PERSONAL = { birthday: ["Birthday", "🎂"], anniversary: ["Anniversary", "💞"] };

function cached() { try { return JSON.parse(devicePrefs.getItem(KEY) || "null"); } catch { return null; } }

async function calendar() {
  const country = (store.me?.profile?.country || "MY").toUpperCase();
  const c = cached();
  if (c && c.day === dayKey() && c.country === country) return c;
  try {
    const r = await api(`/api/seasons?country=${encodeURIComponent(country)}`, { quiet: true });
    const out = { day: dayKey(), country, items: r.items || [], all: r.all || [] };
    try { devicePrefs.setItem(KEY, JSON.stringify(out)); } catch {}
    return out;
  } catch { return c || { items: [], all: [] }; }
}

const md = (iso) => (iso || "").slice(5, 10);
function personal(today) {
  const t = md(today), out = [];
  const me = store.me, p = store.partner;
  if (me?.profile?.birthday && md(me.profile.birthday) === t) out.push({ id: "birthday", name: "Your birthday", emoji: "🎂", greeting: `Happy birthday, ${me.display_name || "you"}! 🎂` });
  else if (p?.profile?.birthday && md(p.profile.birthday) === t) out.push({ id: "birthday", name: `${p.display_name}'s birthday`, emoji: "🎂", greeting: `It's ${p.display_name}'s birthday today 🎂` });
  if (store.couple?.anniversary && p && md(store.couple.anniversary) === t && store.couple.anniversary.slice(0, 10) !== today)
    out.push({ id: "anniversary", name: "Your anniversary", emoji: "💞", greeting: "Happy anniversary, you two 💞" });
  return out;
}

/** Today's season (or the one you're trying), or null. */
export function pickSeason(cal, pref = themeGet().season || "auto", today = dayKey()) {
  if (pref === "off") return null;
  if (pref !== "auto") {
    const x = (cal.all || []).find((s) => s.id === pref) || (PERSONAL[pref] && { id: pref, name: PERSONAL[pref][0], emoji: PERSONAL[pref][1] });
    return x ? { ...x, trying: true } : null;
  }
  const mine = personal(today);
  if (mine.length) return mine[0];
  const on = (cal.items || []).filter((s) => s.start <= today && today <= s.end);
  // the shortest wins: Valentine's inside Ramadan, Merdeka over Mid-Autumn week
  on.sort((a, b) => (Date.parse(a.end) - Date.parse(a.start)) - (Date.parse(b.end) - Date.parse(b.start)));
  return on[0] || null;
}

function reduced() {
  return document.documentElement.dataset.motion === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** A few decorations drift down once (about 15 seconds), over everything, never in the way of a tap. */
export function sprinkle(id, n = 16) {
  if (reduced() || !DECOR[id]) return;
  document.getElementById("season-fx")?.remove();
  const layer = document.createElement("div");
  layer.id = "season-fx"; layer.setAttribute("aria-hidden", "true");
  const set = DECOR[id];
  for (let i = 0; i < n; i++) {
    const s = document.createElement("span");
    s.textContent = set[i % set.length];
    s.style.left = `${Math.random() * 100}%`;
    s.style.fontSize = `${14 + Math.random() * 16}px`;
    s.style.animationDelay = `${Math.random() * 6}s`;
    s.style.animationDuration = `${7 + Math.random() * 6}s`;
    s.style.setProperty("--drift", `${(Math.random() - .5) * 120}px`);
    layer.append(s);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 20000);
}

let current = null;
export async function applySeason({ greet = true } = {}) {
  const cal = await calendar();
  const s = pickSeason(cal);
  const root = document.documentElement;
  try { devicePrefs.setItem(NOW, JSON.stringify({ id: s?.id || null, day: dayKey() })); } catch {}
  if (!s) { delete root.dataset.season; current = null; document.getElementById("season-fx")?.remove(); return null; }
  const changed = current !== s.id;
  root.dataset.season = s.id;
  current = s.id;
  if (changed) {
    let shown = false;
    try { shown = sessionPrefs.getItem("meowfee.season.fx") === s.id; sessionPrefs.setItem("meowfee.season.fx", s.id); } catch {}
    if (!shown || s.trying) sprinkle(s.id);
    // the greeting: once a year per season (and once on a birthday)
    const gk = `meowfee.season.greeted.${s.id}.${dayKey().slice(0, s.id === "birthday" || s.id === "anniversary" ? 10 : 4)}`;
    let greeted = true;
    try { greeted = !!devicePrefs.getItem(gk); if (!greeted) devicePrefs.setItem(gk, "1"); } catch {}
    if (greet && !greeted && !s.trying && s.greeting)
      setTimeout(() => toast(`${s.emoji} ${s.greeting}`, { ms: 6000, action: { label: "Holiday themes", fn: () => { location.hash = "#/settings/look"; } } }), 1200);
  }
  return s;
}

/** For Settings: every season you can try. */
export async function seasonChoices() {
  const cal = await calendar();
  const now = pickSeason(cal, "auto");
  const next = (cal.items || []).filter((s) => s.start > dayKey())[0] || null;
  return { all: [...(cal.all || []), { id: "birthday", name: "Birthday", emoji: "🎂" }, { id: "anniversary", name: "Anniversary", emoji: "💞" }], now, next };
}

export function initSeasons() {
  applySeason();
  addEventListener("meowfee:season", () => applySeason({ greet: false }));
  // past midnight with the app open: tomorrow's season
  setInterval(() => { if (cached()?.day !== dayKey()) applySeason(); }, 30 * 60 * 1000);
}
