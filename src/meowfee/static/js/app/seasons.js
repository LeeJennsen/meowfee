// app/seasons — Meowfee dresses up for the holidays: Christmas, Chinese New Year, Hari Raya,
// Deepavali, Halloween, Valentine's, Mid-Autumn, Wesak, national days… and your own and
// your partner's birthdays and your anniversary. The accent colour changes, a quiet holiday
// layer drifts behind the content (ui/ambient.js), the pets dress up, and the day gets a greeting.
//
// Dates come from the server (/api/seasons, built from the public holiday calendars) and
// are kept for a day. Setting: meowfee.theme.season = "auto" (default) | "off" | <id>
// (try one now). theme-boot.js applies today's season before first paint.
import { store, toast, dayKey } from "../core.js";
import { themeGet } from "./theme.js";
import { api } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";
import { setAmbient, seasonNow, seasonPalette, BURST_OF } from "../ui/ambient.js";
import { burstAt } from "../fx/particles.js";
import { fxGet, fxOn } from "../fx/state.js";
import { navigate } from "../ui/shell/history.js";

const KEY = "meowfee.seasons", NOW = "meowfee.season.now";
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

let current = null;
export async function applySeason({ greet = true } = {}) {
  const cal = await calendar();
  const s = pickSeason(cal);
  const root = document.documentElement;
  try { devicePrefs.setItem(NOW, JSON.stringify({ id: s?.id || null, day: dayKey() })); } catch {}
  if (!s) { delete root.dataset.season; current = null; setAmbient(null); return null; }
  const changed = current !== s.id;
  root.dataset.season = s.id;
  current = s.id;
  const fx = fxGet();
  setAmbient(fx.ambient === "on" ? s.id : null, { weak: fx.weak });   // the quiet holiday layer, for as long as the holiday lasts
  if (changed) {
    // the greeting: once a year per season (and once on a birthday)
    const gk = `meowfee.season.greeted.${s.id}.${dayKey().slice(0, s.id === "birthday" || s.id === "anniversary" ? 10 : 4)}`;
    let greeted = true;
    try { greeted = !!devicePrefs.getItem(gk); if (!greeted) devicePrefs.setItem(gk, "1"); } catch {}
    if (greet && !greeted && !s.trying && s.greeting)
      setTimeout(() => toast(s.greeting, { ms: 6000, action: { label: "Holidays", fn: () => { navigate("#/settings/look"); } } }), 1200);
  }
  return s;
}

/** The seasons on today (the holiday sets on sale): their ids, and each one's name, emoji and end. */
export async function seasonsOnToday(today = dayKey()) {
  const cal = await calendar();
  const on = (cal.items || []).filter((s) => s.start <= today && today <= s.end);
  return { ids: new Set(on.map((s) => s.id)), byId: Object.fromEntries(on.map((s) => [s.id, s])) };
}

/** For Settings: every season you can try. */
export async function seasonChoices() {
  const cal = await calendar();
  const now = pickSeason(cal, "auto");
  const next = (cal.items || []).filter((s) => s.start > dayKey())[0] || null;
  return { all: [...(cal.all || []), { id: "birthday", name: "Birthday", emoji: "🎂" }, { id: "anniversary", name: "Anniversary", emoji: "💞" }], now, next };
}

// A little celebration in the holiday's colours: on moving to another page (from the title),
// and on saving something (from the bottom of the screen). Never with reduced motion (the
// holiday layer is off then, so there's no season to celebrate), at most every 1.2 s.
let lastBurst = 0;
function celebrate(where) {
  const id = seasonNow(), kind = id && BURST_OF[id];
  if (!kind || document.hidden || Date.now() - lastBurst < 1200) return;
  lastBurst = Date.now();
  const colors = seasonPalette() || undefined;
  if (where === "nav") {
    const t = document.querySelector(".appbar .title")?.getBoundingClientRect();
    if (t?.width) burstAt(t.left + Math.min(t.width, 140) / 2, t.top + t.height / 2, { kind, n: 9, power: 0.45, size: 9, colors, gravity: 260 });
  } else burstAt(innerWidth / 2, innerHeight - 120, { kind, n: 16, power: 0.7, size: 11, colors });
}

export function initSeasons() {
  applySeason();
  addEventListener("hashchange", () => setTimeout(() => celebrate("nav"), 120));
  addEventListener("meowfee:action", () => celebrate("save"));
  fxOn(() => applySeason({ greet: false }));   // the holiday layer switched on or off
  addEventListener("meowfee:season", () => applySeason({ greet: false }));
  // past midnight with the app open: tomorrow's season
  setInterval(() => { if (cached()?.day !== dayKey()) applySeason(); }, 30 * 60 * 1000);
}
