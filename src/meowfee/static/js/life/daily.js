// life/daily — live weather (Open-Meteo via the server). Outfit and alarms live in
// life/outfit.js and life/alarms.js.
import { toolPath } from "../app/sections.js";
import { h, store, fromKey, dateLabel } from "../core.js";
import { toolPage, card, list, row, stats, stat } from "../ui/kit.js";
import { api } from "../application/remote.js";

const SECTIONS = [{ key: "all", label: "Weather", icon: "weather", cat: "day" }];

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
  if ((d.rain ?? 0) >= 60 || (w.hours || []).slice(0, 8).some((x) => x.rain >= 60)) t.push("Rain likely: take an umbrella");
  if ((d.uv ?? 0) >= 8) t.push("Very high UV: sunscreen, sunglasses, a cap");
  if ((n.feels ?? 0) >= 35) t.push("Feels very hot: drink extra water, light clothes");
  if ((n.temp ?? 30) <= 15) t.push("Chilly: bring a jacket");
  if (!t.length) t.push("Nice out: nothing special to bring");
  return t;
}
/** Today's weather and what to wear in one small card. It never asks for your location
 *  on its own: until you've allowed it, it waits for a tap. */
export function weatherWidget() {
  const box = h("div.card.wx-widget", { "aria-label": "Weather and what to wear" });
  const links = () => h("div.row.wrap.wx-links", h("a.btn.small.ghost", { href: toolPath("weather") }, "Forecast ›"), h("a.btn.small.ghost", { href: toolPath("outfit") }, "👗 What to wear ›"));
  const show = () => {
    box.replaceChildren(h("small.muted", "Checking the weather…"));
    myWeather().then((w) => {
      if (w.unavailable || !w.now) { box.replaceChildren(h("small.muted", "Weather is unavailable right now."), links()); return; }
      const n = w.now;
      box.replaceChildren(
        h("div.row.wx-w-top", h("span.wx-e", n.emoji), h("div.grow", h("b", `${Math.round(n.temp)}° · ${n.words}`), h("br"), h("small.muted", `Feels ${Math.round(n.feels)}°`))),
        h("p.wx-tip", tip(w).join(" · ")), links());
    }).catch((e) => box.replaceChildren(h("small.muted", e.message || "No weather right now."), links()));
  };
  const ask = () => box.replaceChildren(h("div.row.between", h("span", "🌤️ Weather and what to wear"), h("button.btn.small", { type: "button", onclick: show }, "Show")));
  if (navigator.permissions?.query) navigator.permissions.query({ name: "geolocation" }).then((p) => (p.state === "granted" ? show() : ask())).catch(ask);
  else ask();
  return box;
}

function weatherCard(w, title) {
  if (w.unavailable) return card({ title, icon: "weather" }, h("p.muted", "Weather is unavailable right now."));
  const n = w.now, d = w.days?.[0] || {};
  return card({ cls: "weather", title, icon: "weather", note: w.place || null },
    h("div.wx-now", h("span.wx-e", n.emoji), h("div", h("b.wx-t", `${Math.round(n.temp)}°`), h("small", `${n.words} · feels ${Math.round(n.feels)}°`))),
    stats([stat("High / low", `${Math.round(d.max)}° / ${Math.round(d.min)}°`), stat("Rain", `${d.rain ?? 0}%`), stat("UV", String(Math.round(d.uv ?? 0))),
      stat("Humidity", `${n.humidity}%`), stat("Wind", `${Math.round(n.wind)} km/h`), stat("Sun", `${d.sunrise} / ${d.sunset}`, { sub: "rise / set" })]),
    h("ul.wx-tips", tip(w).map((x) => h("li", x))),
    h("div.wx-hours", (w.hours || []).filter((_, i) => i % 2 === 0).slice(0, 12).map((x) => h("div", h("small", x.time), h("span", x.emoji), h("b", `${Math.round(x.temp)}°`), x.rain >= 30 ? h("small.wx-rain", `${x.rain}%`) : null))),
    list((w.days || []).map((x, i) => row({ emoji: x.emoji, title: i === 0 ? "Today" : dateLabel(fromKey(x.date)), sub: `${x.rain}% rain`, value: `${Math.round(x.min)}° – ${Math.round(x.max)}°` }))));
}
export async function weather() {
  const [mine, theirs] = await Promise.all([myWeather().catch((e) => ({ error: e.message })), store.partner ? partnerWeather().catch(() => ({ shared: false })) : null]);
  const pn = store.partner?.display_name ?? "your partner";
  return toolPage({ tool: "weather", sections: SECTIONS, current: "all", cls: "life-tool weather-tool" },
    mine.error ? card({ title: "Your weather", icon: "weather" }, h("p.muted", mine.error)) : weatherCard(mine, "Your weather"),
    theirs ? (theirs.shared ? weatherCard(theirs, `${pn}'s weather`) : card({ title: `${pn}'s weather`, icon: "weather" }, h("p.muted", "Shows when they share their location."))) : null,
    h("p.center.muted", h("small", "Weather by Open-Meteo.com, fetched by your Meowfee server.")));
}
