// app/router
import { h, $, clear, api, store, bus, connect, fail, loadItems } from "../core.js";
import { chatRoutes, initCalls, unreadInit } from "../chat.js";
import { mapRoutes } from "../map.js";
import { lifeRoutes, TOOL_GROUPS, toolsIn } from "../life.js";
import { playRoutes, GAMES } from "../games.js";
import { app } from "./session.js";
import { startDevice } from "./device.js";
import { icon } from "./icons.js";
import { enter, startCats } from "../fx/index.js";
import { renderHome } from "./home.js";
import { renderSettings, sharingSheet, settingsRoutes, linkPartnerBox, syncMyMusic } from "./settings.js";
import { openSearch } from "./search.js";
import { loadActivity, openActivity, unseenCount } from "./activity.js";
import { showLock, watchLock } from "./lock.js";
import { logout } from "./session.js";
import { initLayout, toggleSidebar, closeDrawer, applyWallpaper, avatarFill } from "./layout.js";
import { startI18n } from "../core/i18n.js";
import { initSleepDetect } from "../life/sleepdetect.js";
import { initFabLayer } from "./fablayer.js";
import { watchAlarms } from "../life/alarms.js";
import { initMediaDock } from "./mediadock.js";

// ── router ─────────────────────────────────────────────────────────────────
export const NAV = [["home", "🏠", "Home"], ["chat", "💬", "Chat"], ["map", "📍", "Map"], ["life", "🗓️", "Life"], ["play", "🎮", "Play"]];
export const routes = { home: { title: () => "Meowfee", render: renderHome }, settings: { title: () => "Settings", render: renderSettings, back: "#/home" },
  ...settingsRoutes, ...chatRoutes, ...mapRoutes, ...lifeRoutes, ...playRoutes };

// On your own, the couple-only places are greyed out until you link a partner.
export function coupleOnly(key) {
  if (store.partner) return false;
  if (key === "chat" || key === "map") return true;
  const g = key.startsWith("play/") && GAMES.find((x) => `play/${x.key}` === key);
  return !!g && !g.solo;
}
const LOCKED_WHAT = { chat: ["💬", "Chat and calls"], map: ["📍", "The live map"] };
function needPartner(view, key) {
  const [ic, what] = LOCKED_WHAT[key] || ["🎮", "Live games"];
  view.append(h("div.need-partner",
    h("div.big", ic), h("h2", `${what} need a partner`),
    h("p.muted", "Meowfee works on your own too. When you're ready, link with your partner: share your code, or type theirs."),
    linkPartnerBox()));
}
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
    initFabLayer(app);
    watchAlarms();
    initMediaDock();
    loadItems("sound").then(() => syncMyMusic()).catch(() => {});   // your own music for "My music"
    bus.on("prefs", () => { if (document.querySelector(".topbar")) { shell(); route(); } });   // settings arrived from your account
  }
  initLayout();
  startI18n();
  shell();
  applyWallpaper();
  route();
  startCats();
  initSleepDetect();
  loadActivity();
  showLock({ onForgot: logout });
}

// The full menu: a sidebar on wide screens, a drawer on phones. Life and Play open
// into their tools and games (collapsible; remembered on this device).
const SUBS = {
  life: () => TOOL_GROUPS.map(([g, keys]) => [g, toolsIn(keys).map((t) => [`life/${t.key}`, t.icon, t.name])]),
  play: () => [[null, GAMES.map((g) => [`play/${g.key}`, g.icon, g.name])]],
};
const OPEN_KEY = "meowfee.side.open";
const openGroups = () => { try { return JSON.parse(localStorage.getItem(OPEN_KEY)) || []; } catch { return []; } };
function toggleGroup(k, el) {
  const open = !el.classList.contains("open");
  el.classList.toggle("open", open);
  el.querySelector(".side-toggle")?.setAttribute("aria-expanded", String(open));
  const s = new Set(openGroups()); open ? s.add(k) : s.delete(k);
  try { localStorage.setItem(OPEN_KEY, JSON.stringify([...s])); } catch {}
}
function sidebar() {
  const sameClose = (e) => { if (e.currentTarget.getAttribute("href") === location.hash) closeDrawer(); };
  const link = (k, l) => h("a.side-link" + (coupleOnly(k) ? ".locked" : ""), { href: `#/${k}`, "data-k": k, onclick: sameClose }, h("span.i", icon(k)), h("span.l", l),
    k === "chat" ? h("span.badge.hidden", { id: "side-chat-badge" }) : null);
  const act = (ic, l, fn) => h("button.side-link", { onclick: () => { closeDrawer(); fn(); } }, h("span.i", icon(ic)), h("span.l", l));
  const group = (k, l) => {
    const isOpen = openGroups().includes(k);
    const el = h("div.side-group" + (isOpen ? ".open" : ""), { "data-k": k },
      h("div.side-row", link(k, l),
        h("button.side-toggle", { "aria-expanded": String(isOpen), "aria-label": `Show or hide ${l}`, onclick: () => toggleGroup(k, el) }, "▾")),
      h("div.side-sub", SUBS[k]().map(([g, items]) => [
        g ? h("div.side-sub-h", g) : null,
        items.map(([href, ic, name]) => h("a.side-sublink" + (coupleOnly(href) ? ".locked" : ""), { href: `#/${href}`, "data-sub": href, onclick: sameClose }, h("span.e", ic), h("span.l", name))),
      ])));
    return el;
  };
  const me = store.me;
  return h("aside.sidebar", { "aria-label": "Menu" },
    h("div.side-head",
      h("a.side-brand", { href: "#/home", onclick: sameClose }, h("span.side-title", h("img.side-icon", { src: "/static/icon.svg", alt: "" }), h("span.side-logo", "Meowfee")), h("span.l.side-sub", store.partner ? `you & ${(store.partner?.display_name ?? "your partner")}` : "just you, for now")),
      h("button.side-collapse", { onclick: toggleSidebar, "aria-label": "Collapse or expand the menu", title: "Collapse menu" }, "«")),
    h("nav.side-nav", NAV.map(([k, , l]) => (SUBS[k] ? group(k, l) : link(k, l)))),
    h("div.side-sep"),
    h("div.side-nav",
      act("search", "Search", openSearch),
      act("bell", "What's new", openActivity),
      link("settings", "Settings")),
    h("a.side-me", { href: "#/settings", onclick: sameClose }, h("span.avatar.sm", avatarFill(me)), h("span.l", me?.display_name || "")));
}

export function shell() {
  clear(app).append(
    sidebar(),
    h("div.drawer-bg", { onclick: closeDrawer }),
    h("header.topbar",
      h("button.icon-btn.menu-btn", { onclick: toggleSidebar, "aria-label": "Menu", title: "Menu" }, "☰"),
      h("button.back.hidden", { onclick: () => history.back() }, "‹"), h("div.title", "Meowfee"), sharingPill(),
      h("div.top-actions",
        h("button.icon-btn", { onclick: openSearch, title: "Search", "aria-label": "Search everything" }, icon("search")),
        h("button.icon-btn.bell", { onclick: openActivity, title: "What's new", "aria-label": "What's new" }, icon("bell"), h("span.badge.hidden", { id: "bell-badge" })),
        h("button.icon-btn", { onclick: () => (location.hash = "#/settings"), title: "Settings", "aria-label": "Settings" }, icon("settings")))),
    h("main", { id: "view" }),
    h("nav.nav", NAV.map(([k, , l]) => h("a" + (coupleOnly(k) ? ".locked" : ""), { href: `#/${k}`, "data-k": k }, icon(k), l, k === "chat" ? h("span.badge.hidden", { id: "chat-badge" }) : null))),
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
  document.querySelectorAll(".nav a, .sidebar a[data-k]").forEach((a) => a.classList.toggle("active", key.split("/")[0] === a.dataset.k));
  document.querySelectorAll(".sidebar a[data-sub]").forEach((a) => a.classList.toggle("active", key === a.dataset.sub));
  // open the sidebar section of the page you're on
  const grp = document.querySelector(`.side-group[data-k="${key.split("/")[0]}"]`);
  if (grp && key.includes("/") && !grp.classList.contains("open")) toggleGroup(grp.dataset.k, grp);
  if (coupleOnly(key)) { needPartner(view, key.split("/")[0] === "play" ? "play" : key); enter(view); return; }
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
  for (const b of [$("#chat-badge"), $("#side-chat-badge")]) {
    if (!b) continue;
    b.textContent = store.unread > 99 ? "99+" : store.unread;
    b.classList.toggle("hidden", !store.unread || current === "chat");
  }
}
bus.on("unread", updateBadge);
