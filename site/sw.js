// The app moved to app.meowfee.com. Phones that installed it from meowfee.com still
// run the old app's service worker here: this replacement clears its caches and
// unregisters itself, so meowfee.com shows the website.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) await caches.delete(k);
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: "window" })) c.navigate(c.url);
  })());
});
