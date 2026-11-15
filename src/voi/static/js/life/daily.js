// life/daily — live weather (Open-Meteo via the server). Outfit and alarms live in
// life/outfit.js and life/alarms.js.
import { h, store, api, fromKey, dateLabel } from "../core.js";

// ── weather ────────────────────────────────────────────────────────────────
let posCache = null;
function here() {
  if (posCache && Date.now() - posCache.at < 10 * 60e3) return Promise.resolve(posCache);
  return new Promise((ok, bad) => {
    if (!navigator.geolocation) return bad(new Error("This device can't share its location"));
    navigator.geolocation.getCurrentPosition(
      (p) => ok((posCache = { lat: p.coords.latitude, lng: p.coords.longitude, at: Date.now() })),
      () => bad(new Error("Allow location to see your weather")), { timeout: 15000, maximumAge: 600000 });
  });
}
export async function myWeather() { const p = await here(); return api(`/api/weather?lat=${p.lat.toFixed(3)}&lng=${p.lng.toFixed(3)}`); }
export const partnerWeather = () => api("/api/weather/partner");

function tip(w) {
  const d = w.days?.[0] || {}, n = w.now || {};
  const t = [];
  if ((d.rain ?? 0) >= 60 || (w.hours || []).slice(0, 8).some((x) => x.rain >= 60)) t.push("☂️ Rain likely: take an umbrella");
  if ((d.uv ?? 0) >= 8) t.push("🧴 Very high UV: sunscreen, sunglasses, a cap");
  if ((n.feels ?? 0) >= 35) t.push("🥵 Feels very hot: drink extra water, light clothes");
  if ((n.temp ?? 30) <= 15) t.push("🧥 Chilly: bring a jacket");
  if (!t.length) t.push("👌 Nice out: nothing special to bring");
  return t;
}
function weatherCard(w, title) {
  if (w.unavailable) return h("section.card", h("h3", title), h("p.muted", "Weather is unavailable right now."));
  const n = w.now, d = w.days?.[0] || {};
  return h("section.card.weather",
    h("div.row.between", h("h3", title), w.place ? h("small.muted", w.place) : null),
    h("div.wx-now", h("span.wx-e", n.emoji), h("div", h("b.wx-t", `${Math.round(n.temp)}°`), h("small", `${n.words} · feels ${Math.round(n.feels)}°`))),
    h("div.wx-facts",
      h("span", `↑${Math.round(d.max)}° ↓${Math.round(d.min)}°`), h("span", `💧 ${n.humidity}%`), h("span", `💨 ${Math.round(n.wind)} km/h`),
      h("span", `☔ ${d.rain ?? 0}%`), h("span", `UV ${Math.round(d.uv ?? 0)}`), h("span", `🌅 ${d.sunrise} · 🌇 ${d.sunset}`)),
    h("ul.wx-tips", tip(w).map((x) => h("li", x))),
    h("div.wx-hours", (w.hours || []).filter((_, i) => i % 2 === 0).slice(0, 12).map((x) => h("div", h("small", x.time), h("span", x.emoji), h("b", `${Math.round(x.temp)}°`), x.rain >= 30 ? h("small.wx-rain", `${x.rain}%`) : null))),
    h("ul.list.wx-days", (w.days || []).map((x, i) => h("li", h("b.grow", i === 0 ? "Today" : dateLabel(fromKey(x.date))), h("span", x.emoji), h("small", `${x.rain}% ☔`), h("b", `${Math.round(x.min)}° – ${Math.round(x.max)}°`)))));
}
export async function weather() {
  const [mine, theirs] = await Promise.all([myWeather().catch((e) => ({ error: e.message })), store.partner ? partnerWeather().catch(() => ({ shared: false })) : null]);
  return h("div.life-tool",
    mine.error ? h("section.card", h("h3", "Your weather"), h("p.muted", mine.error)) : weatherCard(mine, "Your weather"),
    theirs ? (theirs.shared ? weatherCard(theirs, `${(store.partner?.display_name ?? "your partner")}'s weather`) : h("section.card", h("h3", `${(store.partner?.display_name ?? "your partner")}'s weather`), h("p.muted", "Shows when they share their location."))) : null,
    h("p.center.muted", h("small", "Weather by Open-Meteo.com, fetched by your KopiMew server.")));
}
