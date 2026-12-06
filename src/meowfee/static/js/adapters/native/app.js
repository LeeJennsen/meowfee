// adapters/native/app — what the Android app adds around the web app (Capacitor plugins).
// Does nothing in a browser. Screens reach it through services.device.native and hand in what
// only they know (how to resume push, the pets' config, the "update the app" dialog) as hooks.
//
//   · over-the-air updates: the web code on the phone follows the server's (downloaded quietly,
//     used from the next start); a native app too old for it asks to be updated instead
//   · the phone's Back button walks back through Meowfee (closes the top sheet/menu first,
//     ui/shell/history), and leaves the app only from the first page
//   · status bar icons follow light/dark mode; the keyboard; short taps as haptics
//   · links to the app (app.meowfee.com) opened from elsewhere land on the right page, and so do
//     taps on notifications (MeowfeeFirebaseService opens the app with such a link)
//   · 24/7 live status (MeowfeeLiveService): the signed-in session and partner's name are handed
//     to the phone (syncLive) so it can keep sending battery/GPS/screen and show the partner's
//     status on the shade with the app closed; turned on in Settings → Sound & notifications
//   · permissions: all four asked once after sign-in, again when a feature needs one (app/permissions)
//   · screen pets (ShimejiOverlay): the same pets, theme, effects and sound are handed to the phone
//     whenever Meowfee goes to the background, where they come out over other apps (Settings → Look)
//   · notifications: the phone's FCM token goes to POST /api/push/fcm (chat/push), when they're on
//   · theme: Kinari / Evening Kissaten and a holiday's accent go to the phone (syncTheme) whenever
//     <html data-mode / data-season> change, so the widgets and the live notification match the app
import { isNative, plugin, backend, olderThan, BACKEND } from "../../core/native.js";
import { guardDevices } from "./permissions.js";

let started = false;
let hooks = { resumePush: async () => {}, needsNewApp: () => {}, newApp: () => {}, petsConfig: () => null, need: async () => true };
/** @param {{ resumePush?: () => Promise<any>, needsNewApp?: (url: string) => void, newApp?: (r: { installed: string, version: string|null, url: string }) => void, petsConfig?: () => Object|null, need?: (names: string[]) => Promise<boolean> }} h */
function init(h = {}) {
  hooks = { ...hooks, ...h };
  if (!isNative || started) return;
  started = true;
  document.documentElement.classList.add("native");
  // First: this web bundle started fine, so the updater keeps it (otherwise it would roll
  // back to the last good one after a few seconds).
  plugin("CapacitorUpdater")?.notifyAppReady().catch(() => {});
  guardDevices(hooks.need);   // camera, mic and location ask again when refused (app/permissions)
  backButton();
  statusBar();
  keyboard();
  haptics();
  links();
  hooks.resumePush().catch(() => {});
  updates();
  watchTheme();
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && syncPets());
}

// ── theme → widgets and the live notification ───────────────────────────────
let themeTimer = 0, lastTheme = "";
/** The app's theme as the phone needs it: light | dark, the holiday's accent (#RRGGBB) and id. */
function themeNow() {
  const root = document.documentElement;
  const holiday = root.dataset.season || "";
  const raw = holiday ? getComputedStyle(root).getPropertyValue("--accent-brand").trim() : "";
  return { mode: root.dataset.mode === "dark" ? "dark" : "light", accent: hex(raw), holiday };
}
function hex(c) {
  if (/^#[0-9a-f]{6}$/i.test(c)) return c.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(c)) return ("#" + c.slice(1).split("").map((x) => x + x).join("")).toUpperCase();
  const m = c.match(/^rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/i);
  return m ? "#" + m.slice(1, 4).map((x) => Number(x).toString(16).padStart(2, "0")).join("").toUpperCase() : "";
}
function syncTheme() {
  const L = plugin("MeowfeeLive"), t = themeNow(), key = JSON.stringify(t);
  if (!L || key === lastTheme) return;
  lastTheme = key;
  L.setTheme(t).catch(() => { lastTheme = ""; });   // an older app without setTheme: nothing to do
}
function watchTheme() {
  syncTheme();
  new MutationObserver(() => { clearTimeout(themeTimer); themeTimer = setTimeout(syncTheme, 300); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode", "data-season"] });
}

/** Tell the phone who is signed in (it reads the httpOnly session cookie itself); a no-op in a browser. */
function syncLive(partnerName = "") {
  plugin("MeowfeeLive")?.configure({ url: BACKEND, partner: partnerName }).catch(() => {});
  syncPets();
}

/** The screen pets over other apps: exactly the app's (looks, words, theme, effects, sound). */
function syncPets() {
  const L = plugin("MeowfeeLive"), config = hooks.petsConfig();
  if (!L || !config) return;
  L.setPets({ config }).catch(() => {});
}

// ── Back ───────────────────────────────────────────────────────────────────
function backButton() {
  const App = plugin("App");
  // A listener replaces Android's default (which would close the app from any page).
  App?.addListener("backButton", ({ canGoBack }) => {
    if (canGoBack) history.back();   // ui/shell/history closes the top layer; otherwise the page before
    else App.minimizeApp().catch(() => {});   // the first page: leave, like any app (it keeps running)
  });
}

// ── system bars, keyboard, haptics ──────────────────────────────────────────
function statusBar() {
  const bar = plugin("StatusBar");
  if (!bar) return;
  const root = document.documentElement;
  // DARK = light icons, for a dark page
  const sync = () => bar.setStyle({ style: root.dataset.mode === "dark" ? "DARK" : "LIGHT" }).catch(() => {});
  sync();
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ["data-mode"] });
}

function keyboard() {
  const kb = plugin("Keyboard");
  if (!kb) return;
  const root = document.documentElement;
  // The page itself shrinks above the keyboard (adjustResize); this only marks it, so the bottom
  // bar can step aside, and nudges layouts that measure on resize (the chat) once it has settled.
  kb.addListener("keyboardWillShow", () => root.classList.add("keyboard-open"));
  kb.addListener("keyboardDidShow", () => dispatchEvent(new Event("resize")));
  kb.addListener("keyboardWillHide", () => root.classList.remove("keyboard-open"));
  kb.addListener("keyboardDidHide", () => dispatchEvent(new Event("resize")));
}

function haptics() {
  const hap = plugin("Haptics");
  if (!hap) return;
  // Screens tap with navigator.vibrate(6…30): a real haptic tick in the app. Longer buzzes and
  // patterns (alarms, calls) still vibrate.
  const vibrate = navigator.vibrate?.bind(navigator);
  navigator.vibrate = (p) => {
    const ms = typeof p === "number" ? p : Array.isArray(p) && p.length === 1 ? p[0] : null;
    if (ms > 0 && ms <= 30) { hap.impact({ style: ms <= 12 ? "LIGHT" : "MEDIUM" }).catch(() => {}); return true; }
    return vibrate ? vibrate(p) : false;
  };
}

function links() {
  // https://app.meowfee.com/#/chat tapped in another app (or a notification) opens here, on that page
  const App = plugin("App");
  const go = (url) => {
    try {
      const u = new URL(url);
      // meowfee://finance/add (a widget's shortcut) → #/finance/add
      if (u.protocol === "meowfee:" && u.host !== "capture") location.hash = `#/${u.host}${u.pathname}`.replace(/\/+$/, "");
      else if (u.hash.startsWith("#/")) location.hash = u.hash;
    } catch {}
  };
  App?.addListener("appUrlOpen", ({ url }) => go(url));
  // ...also when that tap is what started the app
  App?.getLaunchUrl().then((r) => r?.url && go(r.url)).catch(() => {});
}

// ── over-the-air updates ────────────────────────────────────────────────────
let lastCheck = 0;
function updates() {
  checkUpdate();
  // coming back to the app after a while: check again (at most once an hour)
  plugin("App")?.addListener("resume", () => { if (Date.now() - lastCheck > 3600e3) checkUpdate(); });
}

/** The web bundle this app is running: written into it when it was packaged or downloaded. */
async function runningVersion(U) {
  try {
    const r = await fetch("/static/bundle-version.json", { cache: "no-store" });
    if (r.ok) return (await r.json()).version || null;
  } catch {}
  try { return (await U.current()).bundle?.version || null; } catch { return null; }
}

async function checkUpdate() {
  const U = plugin("CapacitorUpdater"), App = plugin("App");
  if (!U || !App) return;
  lastCheck = Date.now();
  try {
    const r = await fetch(backend("/api/app-bundle"), { credentials: "omit", cache: "no-store" });
    if (!r.ok) return;
    const info = await r.json();
    const native = (await App.getInfo()).version;
    // This app is older than the server can work with: new web code wouldn't help (it may need
    // what only a new app has). Ask for the new app; don't download anything.
    if (olderThan(native, info.min_native_version)) return askForNewApp(info.download_url);
    // A newer app release (GitHub's newest tag): offered, never forced.
    const latest = info.latest_native;
    hooks.newApp({ installed: native, version: latest?.version || null, url: latest?.url || info.download_url });
    if (!info.version || info.version === (await runningVersion(U))) return;
    // Downloaded already (on an earlier start)? Otherwise fetch it now, quietly.
    const { bundles = [] } = await U.list();
    let b = bundles.find((x) => x.version === info.version && ["pending", "success"].includes(x.status));
    b ||= await U.download({ url: info.bundle_url, version: info.version, checksum: info.checksum });
    // Used from the next start (or when the app goes to the background): never mid-use.
    await U.next({ id: b.id });
  } catch (e) {
    console.warn("update check failed", e);   // offline, or the server is down: next time
  }
}

let asked = false;
function askForNewApp(url) {
  if (asked) return;
  asked = true;
  hooks.needsNewApp(url);
}
/** Open a link outside the app (the system browser in the app, a new tab elsewhere). */
function openExternal(url) {
  const B = plugin("Browser");
  if (B) B.open({ url }).catch(() => window.open(url, "_blank"));
  else window.open(url, "_blank");
}

/** @returns {import("../../application/ports.js").NativeAppPort} */
export function nativeApp() {
  return {
    available: isNative,
    init, syncLive, syncPets, checkUpdate, openExternal,
    onResume: (fn) => plugin("App")?.addListener("resume", fn),
    /** The always-on status and screen-pets service (MeowfeeLive), or null on builds without it. */
    live: () => plugin("MeowfeeLive"),
  };
}
