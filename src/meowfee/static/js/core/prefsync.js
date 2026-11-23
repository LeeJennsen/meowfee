// core/prefsync — settings follow your account, not the device.
// Screens keep reading and writing their settings in localStorage as before; this
// watches the keys below, saves them to your account (a moment after a change)
// and, when you sign in on any device, brings the account's settings down.
// Device-only things (app-lock PIN, camera/mic choice, drafts, timers) stay local.
import { api } from "./api.js";
import { backend, CREDENTIALS } from "./native.js";

export const SYNCED = ["meowfee.sound", "meowfee.theme", "meowfee.fx", "meowfee.lang", "meowfee.home.hidden", "meowfee.pins", "meowfee.currency",
  "meowfee.mapstyle", "meowfee.side", "meowfee.side.open", "meowfee.money.view", "meowfee.emoji.recent", "meowfee.stickers.recent", "meowfee.media",
  "meowfee.simple", "meowfee.invite.hidden", "meowfee.family.colours", "meowfee.family.collapsed"];

let applying = false, timer = 0, ready = false;
// Keys changed on this device that the account doesn't have yet: the account's older
// copy must never overwrite them (that made a tap look like it did nothing).
const pending = new Set();
const store = window.localStorage;
const proto = Storage.prototype, rawSet = proto.setItem, rawRemove = proto.removeItem;
proto.setItem = function (k, v) { rawSet.call(this, k, v); if (this === store && !applying && SYNCED.includes(k)) { if (ready) pending.add(k); queue(); } };
proto.removeItem = function (k) { rawRemove.call(this, k); if (this === store && !applying && SYNCED.includes(k)) { if (ready) pending.add(k); queue(); } };

function snapshot() {
  const out = {};
  for (const k of SYNCED) { const v = store.getItem(k); if (v != null) out[k] = v; }
  return out;
}
let dirty = false;
function queue() {
  if (!ready) return;   // not signed in yet
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(() => flushPrefs().catch(() => {}), 1200);
}
/** Save now (e.g. before a reload). */
export function flushPrefs() {
  clearTimeout(timer);
  if (!ready || !dirty) return Promise.resolve();
  dirty = false;
  const sending = new Set(pending), snap = snapshot();
  return api("/api/me", { method: "PATCH", body: { profile: { prefs: snap } }, quiet: true })
    .then((r) => { for (const k of sending) if (store.getItem(k) === (snap[k] ?? null)) pending.delete(k); return r; })
    .catch((e) => { dirty = true; clearTimeout(timer); timer = setTimeout(() => flushPrefs().catch(() => {}), 15000); throw e; });   // try again in a bit
}
// Leaving or hiding the page with a change still waiting: send it anyway.
addEventListener("pagehide", () => {
  if (!ready || !dirty) return;
  dirty = false;
  try { fetch(backend("/api/me"), { method: "PATCH", keepalive: true, credentials: CREDENTIALS, headers: { "content-type": "application/json", "x-meowfee": "1" }, body: JSON.stringify({ profile: { prefs: snapshot() } }) }); } catch {}
});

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
  // settings saved to the account before the rename used voi.* names: read them,
  // then save them back under the new names (once)
  const hadOld = Object.keys(prefs).some((k) => k.startsWith("voi."));
  prefs = Object.fromEntries(Object.entries(prefs).map(([k, v]) => [k.startsWith("voi.") ? "meowfee." + k.slice(4) : k, v]));
  const changed = [];
  applying = true;
  try {
    for (const k of SYNCED) {
      if (pending.has(k)) continue;   // changed here a moment ago and not saved yet: this device wins
      const want = typeof prefs[k] === "string" ? prefs[k] : null;
      if (store.getItem(k) === want) continue;
      want == null ? rawRemove.call(store, k) : rawSet.call(store, k, want);
      changed.push(k);
    }
  } finally { applying = false; }
  if (hadOld) queue();
  return changed;
}
export function stopPrefSync() { ready = false; clearTimeout(timer); pending.clear(); }
