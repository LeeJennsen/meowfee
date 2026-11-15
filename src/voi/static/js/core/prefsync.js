// core/prefsync — settings follow your account, not the device.
// Screens keep reading and writing their settings in localStorage as before; this
// watches the keys below, saves them to your account (a moment after a change)
// and, when you sign in on any device, brings the account's settings down.
// Device-only things (app-lock PIN, camera/mic choice, drafts, timers) stay local.
import { api } from "./api.js";

export const SYNCED = ["voi.sound", "voi.theme", "voi.fx", "voi.lang", "voi.home.hidden", "voi.pins", "voi.currency",
  "voi.mapstyle", "voi.side", "voi.side.open", "voi.money.view", "voi.emoji.recent", "voi.stickers.recent", "voi.watch.recent"];

let applying = false, timer = 0, ready = false;
const store = window.localStorage;
const proto = Storage.prototype, rawSet = proto.setItem, rawRemove = proto.removeItem;
proto.setItem = function (k, v) { rawSet.call(this, k, v); if (this === store && !applying && SYNCED.includes(k)) queue(); };
proto.removeItem = function (k) { rawRemove.call(this, k); if (this === store && !applying && SYNCED.includes(k)) queue(); };

function snapshot() {
  const out = {};
  for (const k of SYNCED) { const v = store.getItem(k); if (v != null) out[k] = v; }
  return out;
}
function queue() {
  if (!ready) return;   // not signed in yet
  clearTimeout(timer);
  timer = setTimeout(() => api("/api/me", { method: "PATCH", body: { profile: { prefs: snapshot() } }, quiet: true }).catch(() => {}), 1200);
}

/**
 * Called with the account's saved settings after sign-in / on every refresh.
 * Returns the keys that changed on this device (so the caller can re-apply them).
 * An account with nothing saved yet takes this device's settings as its own.
 */
export function applyAccountPrefs(prefs) {
  ready = true;
  if (!prefs || typeof prefs !== "object") {
    if (Object.keys(snapshot()).length) queue();
    return [];
  }
  const changed = [];
  applying = true;
  try {
    for (const k of SYNCED) {
      const want = typeof prefs[k] === "string" ? prefs[k] : null;
      if (store.getItem(k) === want) continue;
      want == null ? rawRemove.call(store, k) : rawSet.call(store, k, want);
      changed.push(k);
    }
  } finally { applying = false; }
  return changed;
}
export function stopPrefSync() { ready = false; clearTimeout(timer); }
