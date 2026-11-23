// core/native — Meowfee inside the Android app (Capacitor), or in a browser.
//
// In the app, this web code runs from the phone itself (https://localhost), so everything that
// lives on meowfee's server (/api, /media, the live socket) is asked of CONFIG.backend instead
// of the page's own address, with the session cookie. In a browser nothing changes: the same
// origin, the same requests as always (isNative is false and every helper here is a no-op).
//
// Leaf module: imports nothing, so anything (core/api, core/socket, core/dom) may import it.

export const CONFIG = {
  // meowfee's server, for the app. Keep it the same as plugins.Meowfee.backend in
  // capacitor.config.json (the app fetches photos and files from there; a test checks they match).
  backend: "https://app.meowfee.com",
};

const cap = globalThis.Capacitor;
export const isNative = !!cap?.isNativePlatform?.();
export const BACKEND = isNative ? CONFIG.backend.replace(/\/+$/, "") : "";
/** fetch()'s credentials: the app calls another origin, so the cookie must be asked for. */
export const CREDENTIALS = isNative ? "include" : "same-origin";

/** A server address (/api/…, /media/…) as this page must ask for it: unchanged in a browser,
 * on CONFIG.backend in the app. Full URLs and anything else pass through. */
export function backend(path) {
  return isNative && typeof path === "string" && /^\/(?!\/)/.test(path) ? BACKEND + path : path;
}
/** The live socket's address. */
export function socketUrl(path) {
  if (isNative) return BACKEND.replace(/^http/, "ws") + path;
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${path}`;
}

// ── native plugins ──────────────────────────────────────────────────────────
// Capacitor's bridge (injected into the app's WebView) can call any installed plugin; the usual
// @capacitor/core wrapper needs a bundler, so this is the same thing in a few lines:
//   await plugin("App").getInfo()      plugin("App").addListener("backButton", fn)
// null in a browser, or when the plugin isn't in this build of the app.
const proxies = {};
export function plugin(name) {
  if (!isNative || !(cap.PluginHeaders || []).some((p) => p.name === name)) return null;
  return (proxies[name] ||= new Proxy({}, {
    get(_, method) {
      if (method === "then") return undefined;   // so `await plugin(x)` doesn't mistake it for a promise
      if (method === "addListener") return (event, fn) => Promise.resolve(cap.addListener(name, event, fn));
      return (opts = {}) => cap.nativePromise(name, String(method), opts);
    },
  }));
}

/** "1.20.3" < "1.21"? Missing or non-numeric parts count as 0 ("dev" is 0). */
export function olderThan(a, b) {
  const p = (v) => String(v || "0").split(/[.+-]/).map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  }
  return false;
}
