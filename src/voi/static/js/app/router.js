// app/router
import { h, $, clear, api, store, bus, connect, fail } from "../core.js";
import { chatRoutes, initCalls, unreadInit } from "../chat.js";
import { mapRoutes } from "../map.js";
import { lifeRoutes } from "../life.js";
import { playRoutes } from "../games.js";
import { app } from "./session.js";
import { startDevice } from "./device.js";
import { icon } from "./icons.js";
import { enter, startCats } from "../fx/index.js";
import { renderHome } from "./home.js";
import { renderSettings, sharingSheet } from "./settings.js";
import { openSearch } from "./search.js";
import { loadActivity, openActivity, unseenCount } from "./activity.js";
import { showLock, watchLock } from "./lock.js";
import { logout } from "./session.js";

// ── router ─────────────────────────────────────────────────────────────────
export const NAV = [["home", "🏠", "Home"], ["chat", "💬", "Chat"], ["map", "📍", "Map"], ["life", "🗓️", "Life"], ["play", "🎮", "Play"]];
export const routes = { home: { title: () => "voi", render: renderHome }, settings: { title: () => "Settings", render: renderSettings, back: "#/home" },
  ...chatRoutes, ...mapRoutes, ...lifeRoutes, ...playRoutes };
export let cleanup = null, started = false, current = null;

export function startApp() {
  connect();
  api("/api/live").then((lv) => { store.live.me = { ...store.live.me, ...lv.me }; store.live.partner = lv.partner; bus.emit("live"); }).catch(() => {});
  startDevice();
  if (!started) {
    started = true;
    addEventListener("hashchange", route);
    addEventListener("keydown", (e) => {
      if ((e.key === "/" || (e.key === "k" && (e.metaKey || e.ctrlKey))) && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) { e.preventDefault(); openSearch(); }
    });
    initCalls();
    unreadInit();
    watchLock({ onForgot: logout });
    bus.on("activity", updateBell);
  }
  shell();
  route();
  startCats();
  loadActivity();
  showLock({ onForgot: logout });
}

export function shell() {
  clear(app).append(
    h("header.topbar", h("button.back.hidden", { onclick: () => history.back() }, "‹"), h("div.title", "voi"), sharingPill(),
      h("div.top-actions",
        h("button.icon-btn", { onclick: openSearch, title: "Search", "aria-label": "Search everything" }, icon("search")),
        h("button.icon-btn.bell", { onclick: openActivity, title: "What's new", "aria-label": "What's new" }, icon("bell"), h("span.badge.hidden", { id: "bell-badge" })),
        h("button.icon-btn", { onclick: () => (location.hash = "#/settings"), title: "Settings", "aria-label": "Settings" }, icon("settings")))),
    h("main", { id: "view" }),
    h("nav.nav", NAV.map(([k, , l]) => h("a", { href: `#/${k}`, "data-k": k }, icon(k), l, k === "chat" ? h("span.badge.hidden", { id: "chat-badge" }) : null))),
  );
  updateBadge();
  updateBell();
}

export function updateBell() {
  const b = $("#bell-badge");
  if (!b) return;
  const n = unseenCount();
  b.textContent = n > 9 ? "9+" : n;
  b.classList.toggle("hidden", !n);
}

export function sharingPill() {
  const s = store.sharing || {};
  const paused = s.paused_until > Date.now() / 1000;
  const on = ["location", "battery", "activity", "last_seen"].filter((k) => s[k]);
  const pill = h("button.sharing-pill" + (paused ? ".paused" : on.length ? ".on" : ""), { onclick: sharingSheet, id: "sharing-pill" },
    paused ? "Paused" : on.includes("location") ? "Sharing location" : on.length ? "Sharing" : "Not sharing");
  return pill;
}
export function updatePill() { const p = $("#sharing-pill"); if (p) p.replaceWith(sharingPill()); }

export function route() {
  const parts = (location.hash.slice(2) || "home").split("/");
  let key = parts[0], params = parts.slice(1);
  if (parts.length > 1 && routes[`${parts[0]}/${parts[1]}`]) { key = `${parts[0]}/${parts[1]}`; params = parts.slice(2); }
  const r = routes[key] || routes.home;
  if (typeof cleanup === "function") { try { cleanup(); } catch (e) { console.error(e); } }
  cleanup = null;
  const view = $("#view");
  if (!view) return;
  clear(view);
  window.scrollTo(0, 0);
  current = key;
  $(".topbar .title").textContent = r.title(params);
  $(".topbar .back").classList.toggle("hidden", !r.back);
  document.querySelectorAll(".nav a").forEach((a) => a.classList.toggle("active", key.split("/")[0] === a.dataset.k));
  let result;
  try { result = r.render(view, params); } catch (e) { console.error(e); view.append(h("p", "Something went wrong: " + e.message)); }
  // A screen may return its cleanup function directly, or a promise of one.
  if (typeof result?.then === "function") {
    result.then((c) => { if (current === key && typeof c === "function") cleanup = c; else if (typeof c === "function") c(); enter(view); })
      .catch((e) => { console.error(e); fail(e); });
  } else {
    if (typeof result === "function") cleanup = result;
    enter(view);
  }
}
export const currentRoute = () => current;
export function rerender() { route(); }

export function updateBadge() {
  const b = $("#chat-badge");
  if (!b) return;
  b.textContent = store.unread > 99 ? "99+" : store.unread;
  b.classList.toggle("hidden", !store.unread || current === "chat");
}
bus.on("unread", updateBadge);
