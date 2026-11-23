// Meowfee service worker: caches the app shell so it opens offline and installs as an app.
// API calls always go to the network.
const CACHE = "meowfee-v10";
// The minimum to open offline. Every other file is cached the first time it loads.
const SHELL = ["/", "/static/css/app.css", "/static/css/stickers.css", "/static/css/effects.css", "/static/css/editor.css", "/static/css/calm.css", "/static/css/layout.css", "/static/css/simple.css", "/static/css/period.css", "/static/css/auth.css", "/static/css/kit.css", "/static/css/personal.css", "/static/icon.svg", "/static/manifest.webmanifest", "/static/css/pet.css", "/static/css/community.css", "/static/css/fx3d.css", "/static/css/seasons.css", "/static/css/brand.css", "/static/css/tools.css",
  "/static/js/theme-boot.js", "/static/js/app.js", "/static/vendor/leaflet/leaflet.js", "/static/vendor/leaflet/leaflet.css"];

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
  if (url.pathname.startsWith("/api") || url.pathname.startsWith("/ws") || url.pathname.startsWith("/media")) return;
  // Network first, fall back to cache — so updates show up immediately when online.
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(async () => (await caches.match(e.request))
      // offline and never saved: open the app (it shows what it has) instead of the browser's error page
      || (e.request.mode === "navigate" ? caches.match("/") : Response.error()))
  );
});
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
