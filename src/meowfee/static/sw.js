// Meowfee service worker: caches the app shell so it opens offline and installs as an app.
// API calls always go to the network.
const CACHE = "meowfee-v12";   // v12: media never cached (drops copies v11 kept)
// The minimum to open offline. Every other file is cached the first time it loads.
const SHELL = ["/", "/static/css/tokens.css", "/static/css/features.css", "/static/css/games.css", "/static/css/primitives.css", "/static/css/shell.css", "/static/css/ambient.css",
  "/static/icon.svg", "/static/manifest.webmanifest",
  "/static/js/bootstrap/theme-boot.js", "/static/js/app.js", "/static/vendor/leaflet/leaflet.js", "/static/vendor/leaflet/leaflet.css"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // Server data and people's photos, videos and voice notes go straight to the network: never
  // kept in this cache (they're private, some are view-once), and a video's Range requests
  // (206 responses, which a cache can't hold) must reach the server as they are.
  if (/^\/(api|ws|media|social)(\/|$)/.test(url.pathname) || e.request.headers.has("range")) return;
  // Network first, fall back to cache — so updates show up immediately when online.
  e.respondWith(
    fetch(e.request).then((res) => {
      // Only whole, cacheable answers are kept (not errors, partial content or no-store).
      if (res.status === 200 && res.type === "basic" && !/no-store/i.test(res.headers.get("cache-control") || "")) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      }
      return res;
    }).catch(async () => (await caches.match(e.request))
      // offline and never saved: open the app (it shows what it has) instead of the browser's error page
      || (e.request.mode === "navigate" ? caches.match("/") : Response.error()))
  );
});
// The page hands over the screens it hasn't opened yet (core/dom warmLazy): they are saved here,
// with every module they import, so the offline copy has every screen without the page
// downloading or running them. Files already saved are only read (for their imports).
self.addEventListener("message", (e) => {
  if (e.data?.t === "precache" && Array.isArray(e.data.urls)) e.waitUntil(precache(e.data.urls));
});
// import … from "x.js", export … from "x.js", import "x.js", import("x.js"), new URL("x.js", import.meta.url)
const IMPORTS = /(?:\bimport\s*(?:[\w*{}\s,$]+?\s*from\s*)?|\bexport\s*[\w*{}\s,$]+?\s*from\s*|\bimport\s*\(\s*)["']([^"'\n]+\.m?js)["']|\bnew\s+URL\(\s*["']([^"'\n]+\.m?js)["']\s*,\s*import\.meta\.url/g;
const ownScript = (u, base) => {
  try {
    const x = new URL(u, base);
    return x.origin === location.origin && x.pathname.startsWith("/static/") ? x.origin + x.pathname : null;
  } catch { return null; }
};
async function precache(urls) {
  const cache = await caches.open(CACHE);
  const seen = new Set();
  let batch = urls.map((u) => ownScript(u, location.origin)).filter(Boolean);
  while (batch.length) {
    batch = batch.filter((u) => !seen.has(u) && seen.add(u));
    const missing = [];
    for (const u of batch) if (!(await cache.match(u))) missing.push(u);
    if (missing.length) {
      // all at once; if one fails (a file renamed by a deploy), the others still go in
      try { await cache.addAll(missing); } catch { await Promise.all(missing.map((u) => cache.add(u).catch(() => {}))); }
    }
    const next = [];
    for (const u of batch) {
      const res = await cache.match(u);
      if (!res) continue;
      for (const m of (await res.text()).matchAll(IMPORTS)) {
        const dep = ownScript(m[1] || m[2], u);
        if (dep && !seen.has(dep)) next.push(dep);
      }
    }
    batch = next;
  }
}

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  if (e.action === "stop") return;   // alarm stopped
  if (e.action === "snooze" && e.notification.data?.alarm) {
    e.waitUntil(fetch(`/api/alarms/${e.notification.data.alarm}/snooze`, { method: "POST", headers: { "x-meowfee": "1" }, credentials: "same-origin" }).catch(() => {}));
    return;
  }
  // Medicine: log the dose or snooze straight from the notification
  const med = e.notification.data?.medicine;
  if (med && (e.action === "taken" || e.action === "msnooze")) {
    const slot = e.notification.data.slot || "";
    const req = e.action === "taken"
      ? fetch(`/api/medicines/${med}/dose`, { method: "POST", headers: { "x-meowfee": "1", "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ slot }) })
      : fetch(`/api/medicines/${med}/snooze?minutes=10&slot=${encodeURIComponent(slot)}`, { method: "POST", headers: { "x-meowfee": "1" }, credentials: "same-origin" });
    e.waitUntil(req.catch(() => {}));
    return;
  }
  if (e.action === "decline") {   // tell the caller straight away; Meowfee stays closed
    e.waitUntil(fetch("/api/calls/decline", { method: "POST", headers: { "x-meowfee": "1" }, credentials: "same-origin" }).catch(() => {}));
    return;
  }
  const url = e.notification.data?.url || "/#/chat";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    const c = cs[0];
    if (c) { c.navigate?.(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});

// Web Push: a new message while Meowfee is closed (or in the background).
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "Meowfee", body: e.data?.text() }; }
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (cs) => {
    // A call ended before it was answered: the ringing notification becomes a missed call.
    if (d.ended) {
      for (const n of await self.registration.getNotifications({ tag: "call" })) n.close();
      return self.registration.showNotification(d.title, { body: d.body, tag: "call-missed", icon: "/static/icon.svg", badge: "/static/icon.svg", data: { url: d.url || "/#/chat" } });
    }
    // Medicine time: shown even while Meowfee is open, stays until you answer it.
    if (d.medicine) {
      return self.registration.showNotification(d.title, {
        body: d.body, tag: d.tag, renotify: true, requireInteraction: true, icon: "/static/icon.svg", badge: "/static/icon.svg",
        vibrate: [300, 150, 300, 150, 300], data: { url: d.url, medicine: d.medicine, slot: d.slot },
        actions: [{ action: "taken", title: "✅ Taken" }, { action: "msnooze", title: "⏰ In 10 min" }],
      });
    }
    // If Meowfee is open and on screen, the app shows it itself.
    if (cs.some((c) => c.visibilityState === "visible" && c.focused)) return;
    // Alarm: stays until stopped, long vibration, Snooze / Stop.
    if (d.alarm) {
      return self.registration.showNotification(d.title, {
        body: d.body, tag: d.tag, renotify: true, requireInteraction: true, icon: "/static/icon.svg", badge: "/static/icon.svg",
        vibrate: [800, 400, 800, 400, 800, 400, 800, 400, 800, 400, 800], data: { url: d.url, alarm: d.alarm },
        actions: [{ action: "snooze", title: "😴 Snooze" }, { action: "stop", title: "Stop" }],
      });
    }
    // Incoming call: stays until answered or declined, rings in pulses, two buttons.
    if (d.call) {
      return self.registration.showNotification(d.title, {
        body: d.body, tag: "call", renotify: true, requireInteraction: true, icon: "/static/icon.svg", badge: "/static/icon.svg",
        vibrate: [600, 300, 600, 300, 600, 300, 600, 300, 600], data: { url: d.url || "/#/chat", call: true },
        actions: [{ action: "answer", title: "📞 Answer" }, { action: "decline", title: "Decline" }],
      });
    }
    return self.registration.showNotification(d.title || "Meowfee", {
      body: d.body || "New message", tag: d.tag || "Meowfee", renotify: true, icon: "/static/icon.svg", badge: "/static/icon.svg",
      data: { url: d.url || "/#/chat" }, vibrate: [80, 40, 80],
    });
  }));
});
