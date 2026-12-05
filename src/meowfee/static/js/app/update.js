// app/update — two safety nets.
//
// 1. A new version: Meowfee is updated often. A tab left open across an update keeps
//    the old code in memory and can end up mixing it with new files, so buttons quietly
//    stop working. We compare the server's build with the one this tab started with
//    (on start, when you come back to the tab, when the connection returns, every 10
//    minutes) and, when it changed, load the new version: straight away if the tab is
//    in the background, otherwise on your next move to another page (or with Reload).
// 2. Errors: anything that breaks in a button or a screen shows a short message
//    instead of nothing happening, and is written to the server's log.
import { bus, toast, isNative } from "../core.js";
import { api } from "../application/remote.js";

import { sessionPrefs } from "../application/prefs.js";
let mine = null, stale = false, offered = false, lastCheck = 0;

async function current() {
  try { return (await api("/api/version", { quiet: true })).build || null; } catch { return null; }
}
export async function checkVersion(force = false) {
  if (!force && Date.now() - lastCheck < 30000) return stale;
  lastCheck = Date.now();
  const b = await current();
  if (!b) return stale;
  if (!mine) { mine = b; return false; }
  if (b !== mine) {
    stale = true;
    if (document.visibilityState === "hidden") reload();
    else if (!offered) { offered = true; toast("Meowfee was just updated", { ms: 15000, action: { label: "Reload", fn: reload } }); }
  }
  return stale;
}
function reload() {
  try { sessionPrefs.setItem("meowfee.updated", String(Date.now())); } catch {}
  location.reload();
}
/** The router asks before drawing a page: an out-of-date tab reloads instead. */
export const needsReload = () => stale;
export { reload as reloadNow };

export function initUpdates() {
  // The Android app runs the web code from the phone: reloading wouldn't load the server's new
  // version. It updates itself instead (app/native: over-the-air, from the next start).
  if (isNative) return;
  checkVersion(true);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkVersion();
    else if (stale) reload();   // you've gone elsewhere: update quietly
  });
  bus.on("socket", (up) => up && checkVersion(true));   // reconnected: often a server update
  setInterval(() => checkVersion(), 10 * 60 * 1000);
}

// ── errors ──────────────────────────────────────────────────────────────────
let lastToast = 0, sent = 0;
function benign(err, msg) {
  if (!msg) return true;
  if (err && (err.name === "AbortError" || err.name === "NotAllowedError")) return true;
  if (err && typeof err.status === "number") return true;   // a refusal from the server: screens show those
  return /ResizeObserver loop|Script error\.?$|Load failed|Failed to fetch|NetworkError|cancelled|canceled|play\(\) (request|failed)|The play\(\) request/i.test(msg);
}
async function report(err, where) {
  const msg = String(err?.message || err || "").slice(0, 500);
  if (benign(err, msg)) return;
  console.error(err);
  const b = mine;
  if (sent++ < 30) api("/api/client-errors", { method: "POST", quiet: true, body: {
    message: msg, stack: String(err?.stack || "").slice(0, 3000), where: (location.hash || "#/").slice(0, 200) + (where ? ` ${where}` : ""),
    build: b || "", agent: navigator.userAgent.slice(0, 300),
  } }).catch(() => {});
  // An error right after an update is usually old code meeting new: check first.
  if (await checkVersion(true)) return;
  if (Date.now() - lastToast < 4000) return;
  lastToast = Date.now();
  toast(`Something went wrong: ${msg.slice(0, 120)}`, { ms: 8000, action: { label: "Reload", fn: reload } });
}
addEventListener("error", (e) => {
  // only our own code (not browser extensions or other sites' scripts)
  if (e.filename && !e.filename.startsWith(location.origin)) return;
  report(e.error || e.message, e.filename ? `${e.filename.replace(location.origin, "")}:${e.lineno}` : "");
});
addEventListener("unhandledrejection", (e) => report(e.reason, "promise"));
