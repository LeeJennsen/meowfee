// app/device
import { $, store, bus, toast, fail, burst, notify, applyRemoteItem } from "../core.js";
import { sendLive as send } from "../application/remote.js";
import { refreshMe } from "./session.js";
import { play } from "../fx/sound.js";
import { post } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";

// ── device status: battery, app state, activity, location ──────────────────
export let geoWatch = null, battery = null, lastGeoSent = 0, heartbeat = null, deviceOn = false;
export const statusKey = "meowfee.status";
export function myStatus() { try { return JSON.parse(devicePrefs.getItem(statusKey) || "null"); } catch { return null; } }
export function setStatus(st) {
  try { st ? devicePrefs.setItem(statusKey, JSON.stringify(st)) : devicePrefs.removeItem(statusKey); } catch {}
  pushState();
}
// Activity set automatically by the app (workout timer, sleep mode). Wins over a manual status while on.
export function setAutoActivity(a) {
  try { a ? devicePrefs.setItem("meowfee.auto", JSON.stringify(a)) : devicePrefs.removeItem("meowfee.auto"); } catch {}
  pushState();
}
export function autoActivity() { try { return JSON.parse(devicePrefs.getItem("meowfee.auto") || "null"); } catch { return null; } }

export function pushState(extra = {}) {
  const st = myStatus();
  const msg = {
    t: "state",
    app_state: document.visibilityState === "visible" ? "active" : "background",
    screen: document.querySelector(".topbar .title")?.textContent || "",
    activity: autoActivity() || (st && (!st.until || st.until > Date.now() / 1000) ? st : null),
    ...extra,
  };
  if (battery) msg.battery = { level: Math.round(battery.level * 100), charging: battery.charging };
  send(msg);
}

export function startDevice() {
  if (deviceOn) return;
  deviceOn = true;
  bus.on("socket", (up) => up && pushState());
  document.addEventListener("visibilitychange", () => pushState());
  addEventListener("hashchange", () => setTimeout(() => pushState(), 300));   // which part of Meowfee you're in
  if (navigator.getBattery) {
    navigator.getBattery().then((b) => {
      battery = b;
      b.addEventListener("levelchange", () => pushState());
      b.addEventListener("chargingchange", () => pushState());
      pushState();
    }).catch(() => {});
  }
  heartbeat = setInterval(() => { if (document.visibilityState === "visible") pushState(); }, 60000);
  syncGeo();
}
export function stopDevice() {
  deviceOn = false;
  clearInterval(heartbeat);
  if (geoWatch != null) navigator.geolocation.clearWatch(geoWatch);
  geoWatch = null;
}
let lastGeo = null;
function metres(a, b) {
  const R = 6371000, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export function syncGeo() {
  // Send your position while anyone may see it: your partner, your friends, or a live share.
  let liveShare = 0; try { liveShare = Number(devicePrefs.getItem("meowfee.liveshare.until")) || 0; } catch {}
  const want = (store.sharing?.location || store.sharing?.friends_location || liveShare > Date.now() / 1000) && !(store.sharing?.paused_until > Date.now() / 1000);
  if (want && geoWatch == null && navigator.geolocation) {
    geoWatch = navigator.geolocation.watchPosition((pos) => {
      const now = Date.now();
      const { latitude: lat, longitude: lng, accuracy: acc, speed } = pos.coords;
      const last = lastGeo;
      // Phones give a rough network fix first, then sharper GPS fixes. Send a reading
      // straight away when it's much more accurate or you've clearly moved; otherwise
      // at most every 20 s. A much worse reading never replaces a recent good one.
      const moved = last ? metres(last, { lat, lng }) : Infinity;
      const sharper = !last || acc < last.acc * 0.6;
      const worse = last && acc > last.acc * 2 && now - last.t < 120000 && moved < acc;
      if (worse) return;
      if (!sharper && moved < Math.max(25, acc) && now - lastGeoSent < 20000) return;
      lastGeoSent = now; lastGeo = { lat, lng, acc, t: now };
      store.live.me = { ...store.live.me, location: { lat, lng, acc, at: now / 1000 } };
      pushState({ location: { lat, lng, acc, speed } });
      bus.emit("mylocation");
    }, (err) => {
      if (err.code === 1) toast("Location permission is blocked in your browser settings");
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  } else if (!want && geoWatch != null) {
    navigator.geolocation.clearWatch(geoWatch);
    geoWatch = null;
  }
}

// A friend (or your partner) started sharing their location with you.
bus.on("ws:mapshare", (m) => {
  if (location.hash.startsWith("#/map")) return;   // the map shows it already
  toast(m.mode === "live" ? `📡 ${m.name || "A friend"} is sharing their live location with you. Open Map to see them.` : `📍 ${m.name || "A friend"} sent you their location. Open Map to see it.`, { ms: 6000 });
});

// ── live updates from partner ──────────────────────────────────────────────
bus.on("ws:live", (m) => {
  const before = store.live.partner;
  store.live.partner = m.live;
  if (before && before.online === false && m.live.online) bus.emit("partner-online");
  bus.emit("live");
});
bus.on("ws:items", (m) => applyRemoteItem(m));
bus.on("ws:profile", async () => { await refreshMe(); bus.emit("profile"); });
bus.on("ws:msg", ({ msg }) => {
  if (msg.user_id === store.me?.id) return;
  if (msg.kind !== "system") play("receive");
  if (msg.kind === "nudge") {
    const [emoji] = (msg.body || "❤️ ").split(" ");
    burst(emoji);
    toast(`${store.partner?.display_name}: ${msg.body}`, { big: true });
    notify(store.partner?.display_name || "Meowfee", msg.body);
  } else if (msg.kind === "system") {
    toast(msg.body);
    notify("Meowfee", msg.body);
  } else if (devicePrefs.getItem("meowfee.push") !== "1") {
    // With push on, the service worker shows the notification; don't show two.
    const label = { photo: "📷 Photo", video: "🎥 Video", voice: "🎤 Voice message", file: "📄 Document", poll: "📊 Poll", location: "📍 Location" }[msg.kind];
    notify(store.partner?.display_name || "Meowfee", msg.meta?.once ? "New message" : label || msg.body);
  }
});

export async function sendNudge(emoji, label) {
  try {
    await post("/api/messages", { kind: "nudge", body: `${emoji} ${label}` });
    burst(emoji, 6);
    toast(`Sent ${emoji}`);
  } catch (e) { fail(e); }
}
