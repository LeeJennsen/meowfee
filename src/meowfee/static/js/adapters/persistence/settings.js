// adapters/persistence/settings — SettingsRepository over this device's localStorage: the
// meowfee.* keys (and voi.* ones from before the rename) for migrations; get / set / remove
// work on any key. core/prefsync.js copies the synced
// ones to your account as before.

const OURS = (k) => k.startsWith("meowfee.") || k.startsWith("voi.");
const KEEP = (k) => k.startsWith("meowfee.backup.v") || k === "meowfee.outbox";   // never replaced by writeAll

/** @returns {import("../../application/ports.js").SettingsRepository} */
export function localSettings(storage = globalThis.localStorage) {
  const keys = () => { const out = []; for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k && OURS(k)) out.push(k); } return out; };
  return {
    get: (k) => storage.getItem(k),
    readAll: () => Object.fromEntries(keys().map((k) => [k, storage.getItem(k)])),
    writeAll(prefs) {
      for (const k of keys()) if (!KEEP(k) && !(k in prefs)) storage.removeItem(k);
      for (const [k, v] of Object.entries(prefs)) if (storage.getItem(k) !== v) storage.setItem(k, v);
    },
    set: (k, v) => storage.setItem(k, v),
    remove: (k) => storage.removeItem(k),
  };
}
