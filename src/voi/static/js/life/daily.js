// life/daily — every-day tools: weather (live, from Open-Meteo via the server),
// outfit of the day (from the weather and the occasion) and alarms (a push that
// stays on screen with Snooze / Stop, rung by the server even when voi is closed).
import { h, store, api, toast, fail, formSheet, confirmBox, loadItems, addItem, saveItem, removeItem, dayKey, fromKey, dateLabel } from "../core.js";
import { fab } from "./common.js";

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
    h("p.center.muted", h("small", "Weather by Open-Meteo.com, fetched by your voi server.")));
}

// ── outfit of the day ──────────────────────────────────────────────────────
const OCCASIONS = [["casual", "😎 Casual"], ["work", "💼 Work"], ["date", "💕 Date"], ["workout", "🏃 Workout"], ["formal", "🎩 Formal"], ["home", "🏠 Home"]];
const WARDROBE = {
  hot: { casual: [["Linen shirt", "Cotton tee", "Tank top"], ["Shorts", "Light chinos", "Flowy skirt"], ["Sandals", "Canvas sneakers"]],
    work: [["Breathable shirt", "Light blouse"], ["Light trousers", "Midi skirt"], ["Loafers", "Flats"]],
    date: [["Floral shirt", "Sundress", "Linen shirt"], ["Light chinos", "Skirt"], ["Clean sneakers", "Strappy sandals"]],
    formal: [["Light blazer + shirt", "Elegant dress"], ["Tailored trousers"], ["Leather shoes", "Heels"]] },
  warm: { casual: [["T-shirt", "Polo", "Blouse"], ["Jeans", "Chinos", "Skirt"], ["Sneakers", "Loafers"]],
    work: [["Shirt", "Blouse", "Knit polo"], ["Chinos", "Trousers", "Pencil skirt"], ["Loafers", "Flats", "Oxford shoes"]],
    date: [["Nice shirt", "Dress", "Fitted tee"], ["Dark jeans", "Skirt"], ["Clean sneakers", "Boots"]],
    formal: [["Blazer + shirt", "Dress"], ["Tailored trousers"], ["Leather shoes", "Heels"]] },
  cool: { casual: [["Long-sleeve tee", "Light sweater", "Hoodie"], ["Jeans", "Chinos"], ["Sneakers", "Boots"]],
    work: [["Shirt + cardigan", "Sweater"], ["Trousers", "Skirt + tights"], ["Loafers", "Boots"]],
    date: [["Knit sweater", "Dress + cardigan"], ["Dark jeans"], ["Boots", "Clean sneakers"]],
    formal: [["Suit", "Dress + blazer"], ["Tailored trousers"], ["Leather shoes", "Heels"]] },
};
const ALWAYS = { workout: [["Dri-fit tee", "Sports top"], ["Running shorts", "Leggings"], ["Running shoes"]], home: [["Comfy tee", "Oversized hoodie"], ["Lounge pants", "Shorts"], ["Slippers"]] };
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
function suggest(w, occasion) {
  const t = w?.now?.feels ?? w?.now?.temp ?? 30;
  const band = t >= 28 ? "hot" : t >= 20 ? "warm" : "cool";
  const sets = ALWAYS[occasion] || WARDROBE[band][occasion] || WARDROBE[band].casual;
  const out = sets.map(pickOne);
  const d = w?.days?.[0] || {};
  if ((d.rain ?? 0) >= 50) out.push(pickOne(["Compact umbrella", "Light rain jacket"]));
  if ((d.uv ?? 0) >= 8 && occasion !== "home") out.push(pickOne(["Sunglasses", "Cap", "Sunscreen"]));
  if (band === "cool" && occasion !== "home") out.push("Jacket");
  return out;
}
export async function outfit(_, state, draw) {
  const w = await myWeather().catch(() => null);
  state.occasion ||= "casual";
  state.pick ||= suggest(w, state.occasion);
  const today = dayKey();
  const worn = (await loadItems("outfit")).filter((x) => x.user_id === store.me.id).sort((a, b) => b.day.localeCompare(a.day));
  const todays = worn.find((x) => x.day === today);
  return h("div.life-tool",
    h("section.card",
      h("h3", "👗 What to wear today"),
      w && !w.unavailable ? h("small.muted", `${w.now.emoji} ${Math.round(w.now.temp)}° (feels ${Math.round(w.now.feels)}°), ${w.now.words.toLowerCase()}${(w.days?.[0]?.rain ?? 0) >= 50 ? ", rain likely" : ""}`) : h("small.muted", "Allow location for weather-aware outfits."),
      h("div.chips", { style: { marginTop: "8px" } }, OCCASIONS.map(([k, l]) => h("button.chip" + (state.occasion === k ? ".on" : ""), { onclick: () => { state.occasion = k; state.pick = suggest(w, k); draw(); } }, l))),
      h("ul.outfit", state.pick.map((x) => h("li", x))),
      h("div.row", { style: { justifyContent: "center" } },
        h("button.btn.ghost", { onclick: () => { state.pick = suggest(w, state.occasion); draw(); } }, "🔀 Shuffle"),
        h("button.btn", { onclick: async () => {
          const data = { day: today, items: state.pick, occasion: state.occasion, weather: w?.now ? `${w.now.emoji} ${Math.round(w.now.temp)}°` : "" };
          try { todays ? await saveItem("outfit", todays.id, data) : await addItem("outfit", data); toast("Today's outfit saved"); draw(); } catch (e) { fail(e); }
        } }, todays ? "Wear this instead" : "👍 Wear this"))),
    worn.length ? h("section.card", h("h3", "Recently worn"),
      h("ul.list", worn.slice(0, 14).map((x) => h("li", h("div.grow", h("b", x.day === today ? "Today" : dateLabel(fromKey(x.day))), h("br"), h("small", x.items.join(" · "))), h("small", x.weather || ""))))) : null);
}

// ── alarms ─────────────────────────────────────────────────────────────────
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function alarmSheet(a) {
  formSheet(a ? "Edit alarm" : "New alarm", [
    { name: "time", label: "Time", type: "time", value: a?.time || "07:00", required: true },
    { name: "label", label: "Label", value: a?.label || "", placeholder: "Work, Gym, Medicine…" },
    { name: "repeat", label: "Repeat", type: "select", value: a ? (a.days?.length === 7 ? "daily" : a.days?.length === 5 && !a.days.includes(5) ? "weekdays" : a.days?.length ? "custom" : "once") : "weekdays",
      options: [["once", "Once"], ["daily", "Every day"], ["weekdays", "Weekdays"], ["weekends", "Weekends"]] },
  ], async (d) => {
    const days = { once: [], daily: [0, 1, 2, 3, 4, 5, 6], weekdays: [0, 1, 2, 3, 4], weekends: [5, 6] }[d.repeat] ?? a?.days ?? [];
    const data = { time: d.time, label: d.label, days, on: true, fired: null, snooze: null };
    a ? await saveItem("alarm", a.id, data) : await addItem("alarm", data);
    toast(`Alarm set for ${d.time}`);
  }, { submit: "Save alarm", extra: a ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" },
    onclick: async () => { if (await confirmBox("Delete this alarm?", { danger: true, ok: "Delete" })) { await removeItem("alarm", a.id).catch(fail); close(); } } }, "Delete alarm") : null });
}
export async function alarms() {
  const list = (await loadItems("alarm")).filter((x) => x.user_id === store.me.id).sort((a, b) => a.time.localeCompare(b.time));
  const notif = "Notification" in window ? Notification.permission : "unsupported";
  return h("div.life-tool",
    notif !== "granted" ? h("section.card", h("p", "⏰ Alarms ring as a notification, so turn notifications on first."), h("small.muted", "Settings → 🔔 Notifications. They ring even when voi is closed.")) : null,
    list.length ? h("ul.list.card", list.map((a) => {
      const sw = h("input", { type: "checkbox", checked: a.on !== false });
      sw.addEventListener("change", () => saveItem("alarm", a.id, { on: sw.checked, fired: null }).catch(fail));
      return h("li",
        h("div.grow", { onclick: () => alarmSheet(a), style: { cursor: "pointer" } },
          h("b.alarm-t", a.time), h("br"),
          h("small", `${a.label || "Alarm"} · ${a.days?.length ? (a.days.length === 7 ? "every day" : a.days.map((d) => DAYS[d]).join(" ")) : "once"}`)),
        h("label.switch", sw, h("span")));
    })) : h("section.card.center", h("p", "No alarms yet."), h("small.muted", "Tap + to add one. It rings on your phone with Snooze and Stop.")),
    fab(() => alarmSheet(null)));
}
