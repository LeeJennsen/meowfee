// app/router
import { h, $, clear, store, bus, connect, scope, setPageScope, warmLazy, holdFrames, dayKey } from "../core.js";
import { initOffline } from "../ui/offline.js";
import { loadMoney } from "../life/money/shared.js";
import { chatRoutes, unreadInit } from "../chat/index.js";
import { initCalls } from "../chat/calls.js";
import { mapRoutes } from "../map.js";
import { lifeRoutes } from "../life/index.js";
import { playRoutes, GAMES } from "../games.js";
import { petRoutes } from "../pet/index.js";
import { communityRoutes, initCommunity } from "../community/index.js";
import { friendsRoutes } from "../chat/friends.js";
import { releaseChat } from "../chat/pane.js";
import { roomsRoutes } from "../rooms.js";
import { friendsUnread, paintFriendsBadge } from "../community/shared.js";

import { app } from "./session.js";
import { startDevice } from "./device.js";
import { icon, toolIcon, placeIcon, plainIcon } from "../ui/primitives/icons.js";
import { startCats } from "../fx/index.js";
import { renderHome } from "./home.js";
import { feedbackRoutes } from "./feedback.js";
import { faqRoutes } from "./faq.js";
import { renderSettings, sharingSheet, toggleLocation, settingsRoutes, linkPartnerBox, syncMyMusic } from "./settings.js";
import { openSearch } from "./search.js";
import { loadActivity, openActivity, unseenCount } from "./activity.js";
import { showLock, watchLock } from "./lock.js";
import { wordmark } from "../ui/brand.js";
import { logout } from "./session.js";
import { initLayout, toggleSidebar, avatarFill } from "./layout.js";

import { initUpdates, needsReload, reloadNow } from "./update.js";
import { initSeasons, applySeason } from "./seasons.js";
import { updatesRoutes, initAnnouncements, paintBadge as paintUpdates, countArea } from "./updates.js";
import { startI18n } from "../core/i18n.js";
import { initSleepDetect } from "../life/sleepdetect.js";
import { initFabLayer } from "./fablayer.js";
import { askOnce } from "./permissions.js";
import { watchAlarms } from "../life/alarms.js";
import { initMediaDock } from "./mediadock.js";

import { upTarget } from "./nav.js";
import { redirectOf, topOf } from "./sections.js";
import { renderTogether, playTop, openProfileMenu } from "./hubs.js";
import { services } from "../application/services.js";
import { initKeys } from "../ui/shell/keys.js";
import { loadItems } from "../ui/items.js";
import { api } from "../application/remote.js";

// ── router ─────────────────────────────────────────────────────────────────
// The five tabs, by how often they're used in a day. Phones: a bar at the bottom (thumb
// zone); 768px and wider: a rail on the left. Same routes and state either way.
export const NAV = [["today", "Today"], ["together", "Together"], ["finance", "Finance"], ["life", "Life"], ["play", "Play"]];
const playRoute = playRoutes.play;
export const routes = { today: { title: () => "Today", render: renderHome }, settings: { title: () => "Settings", render: renderSettings, back: "#/today" },
  together: { title: () => "Together", render: renderTogether },
  ...settingsRoutes, ...chatRoutes, ...mapRoutes, ...lifeRoutes, ...playRoutes, ...petRoutes, ...feedbackRoutes, ...faqRoutes, ...communityRoutes, ...friendsRoutes, ...updatesRoutes, ...roomsRoutes,
  play: { ...playRoute, render: (v, p) => { playTop(v); return playRoute.render(v, p); } } };

// Live 2-player games need someone on the other side. Nothing else is locked:
// on your own, Chat is your notes and the Map shows your places.
export function coupleOnly(key) {
  if (store.partner) return false;
  const g = key.startsWith("play/") && GAMES.find((x) => `play/${x.key}` === key);
  return !!g && !g.solo;
}
// A friendly door, not a wall: what the game is, the games you can play now,
// and (folded away) how to invite someone.
function forTwo(view, key) {
  const g = GAMES.find((x) => `play/${x.key}` === key) || {};
  const box = h("div.invite-fold.hidden", linkPartnerBox());
  view.append(h("div.for-two",
    h("div.big", toolIcon(g.key || "play", g.icon || "🎮")), h("h2", g.name || "Live game"),
    h("p.muted", "This one is played live with someone you link with. Invite them whenever you like."),
    h("button.btn.ghost", { onclick: (e) => { box.classList.remove("hidden"); e.currentTarget.remove(); } }, "Invite someone"),
    box,
    h("h3", "Play now, on your own"),
    h("div.tool-grid", GAMES.filter((x) => x.solo).map((x) => h("div.tool-tile", h("a", { href: `#/play/${x.key}` }, h("span.ti", toolIcon(x.key, x.icon)), h("b", x.name), h("small.sum", x.desc)))))));
}
// N or +: the page's own "+" (its primary action) if it has one, else the transaction sheet.
async function quickAdd() {
  const own = document.querySelector("#fab-layer .fab:not([hidden])");
  if (own) { own.click(); return; }
  const [{ transactionSheet }, m] = await Promise.all([import("../life/money/txsheet.js"), loadMoney()]);
  transactionSheet(m);
}
export let cleanup = null, started = false, current = null;
// The page before this one (for ‹, see app/nav.js).
let shownHash = null, cameFrom = null;
function goUp() {
  const to = upTarget(routes, location.hash, cameFrom);
  if (to) location.replace(to); else history.back();
}

export function startApp() {
  connect();
  api("/api/live").then((lv) => { store.live.me = { ...store.live.me, ...lv.me }; store.live.partner = lv.partner; bus.emit("live"); }).catch(() => {});
  startDevice();
  if (!started) {
    started = true;
    addEventListener("hashchange", route);
    initKeys({ tabs: NAV.map(([k]) => k), openSearch, quickAdd });   // 1–5, Ctrl/⌘+K, N or +, pull-down search
    initCalls();
    unreadInit();
    watchLock({ onForgot: logout });
    bus.on("activity", updateBell);
    initFabLayer(app);
    watchAlarms();
    setTimeout(askOnce, 1200);   // the Android app: notifications, location, camera, mic (once)
    initMediaDock();
    initOffline();   // a quiet bar while the connection is gone
    services.sync?.start();   // saves made while offline go out now
    // Amounts (anything marked data-sensitive) blur while the app is in the background, so the
    // phone's app switcher never shows balances.
    services.device.security.onBackground((hidden) => document.documentElement.classList.toggle("app-hidden", hidden));
    initCommunity();
    initUpdates();
    initSeasons();   // holiday themes (Christmas, CNY, Raya, Deepavali…)
    initAnnouncements();   // the Updates page: badge, and a note about anything new
    bus.on("prefs", () => applySeason({ greet: false }));
    loadItems("sound").then(() => syncMyMusic()).catch(() => {});   // your own music for "My music"
    bus.on("prefs", () => { if (document.querySelector(".appbar")) { shell(); route({ keepScroll: true }); } });   // settings arrived from your account: redraw in place
  }
  initLayout();
  startI18n();
  shell();
  route();
  startCats();
  initSleepDetect();
  loadActivity();
  showLock({ onForgot: logout });
}

// ── the frame ──────────────────────────────────────────────────────────────
// Rail (wide screens): the five tabs with their 1–5 shortcuts, search, quick add, you.
function rail() {
  const me = store.me;
  return h("aside.rail", { "aria-label": "Main" },
    h("div.rail-head",
      h("a.rail-brand", { href: "#/today" }, h("img.rail-icon", { src: "/static/icon.svg", alt: "" }), h("span.rail-word", wordmark())),
      h("button.icon-btn.rail-collapse", { onclick: toggleSidebar, "aria-label": "Collapse or expand the menu", title: "Collapse menu" }, icon("menu"))),
    h("button.rail-search", { onclick: openSearch, "aria-label": "Search everything", title: "Search (Ctrl or ⌘ + K)" },
      icon("search"), h("span.l", "Search"), h("kbd", navigator.platform?.startsWith("Mac") ? "⌘K" : "Ctrl K")),
    h("nav.rail-nav", NAV.map(([k, l], i) => h("a.rail-link", { href: `#/${k}`, "data-k": k, title: `${l} (${i + 1})` },
      placeIcon(k), h("span.l", l), k === "together" ? h("span.badge.hidden", { id: "side-chat-badge" }) : h("kbd.rail-key", String(i + 1))))),
    h("div.rail-foot",
      h("a.rail-link", { href: "#/tools", "data-k": "tools" }, placeIcon("tools"), h("span.l", "Tools")),
      h("button.rail-link.rail-me", { onclick: openProfileMenu, "aria-label": "You: settings, tools, updates, help" },
        h("span.avatar.sm", avatarFill(me)), h("span.l", me?.display_name || "You"), h("span.badge.hidden", { id: "rail-updates-badge" }))));
}
// Tab bar (phones): five tabs in the thumb zone, a pill that slides to the one you're on.
function tabBar() {
  const pillEl = h("span.tab-pill", { "aria-hidden": "true" });
  return h("nav.tabbar", { "aria-label": "Main" }, pillEl,
    NAV.map(([k, l]) => h("a.tab", { href: `#/${k}`, "data-k": k }, placeIcon(k), h("span.l", l),
      k === "together" ? h("span.badge.hidden", { id: "chat-badge" }) : null)));
}
function movePill() {
  const bar = document.querySelector(".tabbar"), on = bar?.querySelector(".tab.active"), pillEl = bar?.querySelector(".tab-pill");
  if (!pillEl) return;
  if (!on) { pillEl.style.opacity = "0"; return; }
  pillEl.style.opacity = "1";
  pillEl.style.width = `${on.offsetWidth - 16}px`;
  pillEl.style.transform = `translateX(${on.offsetLeft + 8}px)`;
}
addEventListener("resize", () => movePill());
// Long titles ("Appearance") shrink step by step until they fit beside the top-bar
// buttons, instead of being cut off; short ones keep the full size. Refit when the
// text is translated or the window changes size.
function fitTitle() {
  const el = document.querySelector(".appbar .title");
  if (!el) return;
  el.style.fontSize = "";
  requestAnimationFrame(() => {
    let px = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 1 && px > 13) { px -= 1; el.style.fontSize = `${px}px`; }
  });
}
let titleWatch = null;
function watchTitle() {
  titleWatch?.disconnect();
  const el = document.querySelector(".appbar .title");
  if (!el) return;
  titleWatch = new MutationObserver(() => { titleWatch.disconnect(); fitTitle(); requestAnimationFrame(() => titleWatch.observe(el, { childList: true, characterData: true, subtree: true })); });
  titleWatch.observe(el, { childList: true, characterData: true, subtree: true });
}
addEventListener("resize", () => fitTitle());
// web fonts arrive after the first paint and make the text wider: fit again then
document.fonts?.addEventListener?.("loadingdone", () => fitTitle());
document.fonts?.ready.then(() => fitTitle());
export function shell() {
  forgetPages();   // the frame is rebuilt: kept tabs are drawn again
  clear(app).append(
    rail(),
    h("header.appbar",
      h("button.icon-btn.back.hidden", { onclick: goUp, "aria-label": "Back" }, icon("back")),
      h("div.title", "Today"),
      h("div.top-actions",
        store.partner ? locationBtn() : null,
        h("button.icon-btn.search-btn", { onclick: openSearch, title: "Search", "aria-label": "Search everything" }, icon("search")),
        h("button.icon-btn.bell", { onclick: openActivity, title: "What's new", "aria-label": "What's new" }, icon("bell"), h("span.badge.hidden", { id: "bell-badge" })),
        h("button.icon-btn.me-btn", { onclick: openProfileMenu, title: "You: settings, tools, updates, help", "aria-label": "Profile menu" },
          h("span.avatar.sm", avatarFill(store.me)), h("span.badge.hidden", { id: "side-updates-badge" })))),
    h("main", { id: "view" }),
    tabBar(),
  );
  updateBadge();
  paintFriendsBadge();
  paintUpdates();
  updateBell();
  watchTitle();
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
export function locationBtn() {
  const s = store.sharing || {};
  const on = !!s.location && !(s.paused_until > Date.now() / 1000);
  const t = on ? "Sharing your location: tap to stop" : s.location ? "Location sharing paused: tap to resume" : "Share your location";
  const paused = !!s.location && !on;
  // tap: share / stop / resume; press and hold (or right-click): all sharing options
  const b = h("button.icon-btn.loc-btn" + (on ? ".on" : paused ? ".paused" : ""), {
    id: "loc-btn", title: `${t} · hold for more`, "aria-label": t, "aria-pressed": String(on),
    oncontextmenu: (e) => { e.preventDefault(); sharingSheet(); },
  }, plainIcon("map", "📍"));
  let hold = 0, held = false;
  b.addEventListener("pointerdown", () => { held = false; hold = setTimeout(() => { held = true; sharingSheet(); }, 550); });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(ev, () => clearTimeout(hold));
  b.addEventListener("click", (e) => { if (held) { e.preventDefault(); held = false; return; } toggleLocation(); });
  return b;
}
export function updatePill() {
  const p = $("#sharing-pill"); if (p) p.replaceWith(sharingPill());
  const l = $("#loc-btn"); if (l) l.replaceWith(locationBtn());
}

// ── the main tabs stay alive ───────────────────────────────────────────────
// Today, Together, Finance, Life and Community (their first page, no sub-page) are
// drawn once and kept: switching tabs hides one and shows the other, with its scroll position,
// in an instant. A kept tab's scope is paused while it's hidden (its every() and loop() wait)
// and only ends when the tabs are drawn again (settings changed: rerender), on signing out or
// on reload. Chat isn't kept: it pins itself to the screen with page-wide classes.
const KEEP = new Set(["today", "together", "finance", "life", "community"]);
const kept = new Map();   // key -> { key, main, scope, cleanup, y }
let active = null;        // the page whose scope is current: { main, entry (if kept), scope }
let pendingMain = null;   // a sub-page drawing out of sight, shown when it's ready
// Sub-pages are drawn out of sight and shown whole (no cards popping in one by one), except the
// ones that pin or measure themselves on the screen as they open (chats, maps, rooms).
const NO_ATOMIC = /^(chat|friends|community|map|rooms)/;
const keptEntry = (main) => [...kept.values()].find((e) => e.main === main);
function putOnPage(main) { const nav = app.querySelector(":scope > nav.tabbar"); app.insertBefore(main, nav || null); }
function takeOff(main) {
  if (!main) return;
  main.removeAttribute("id");
  if (keptEntry(main)) main.hidden = true; else main.remove();
}
// Leave the page whose scope is current: a kept tab pauses (remembering where you were),
// anything else ends (its cleanup, then its scope).
function leave() {
  if (!active) return;
  const e = active.entry;
  if (e && kept.get(e.key) === e) { if (e.main.id === "view") e.y = scrollY; e.scope.pause(); }
  else { if (typeof cleanup === "function") { try { cleanup(); } catch (err) { console.error(err); } } cleanup = null; active.scope.end(); }
  active = null;
}
/** Let go of every kept tab (drawn again next time). */
export function forgetPages() {
  for (const e of kept.values()) {
    try { e.cleanup?.(); } catch (err) { console.error(err); }
    e.scope.end();
    if (e.main.id !== "view") e.main.remove();
  }
  kept.clear();
}
bus.on("signedout", () => { leave(); forgetPages(); });

function chrome(key, params, r, parts) {
  current = key;
  countArea(["life", "today", "settings"].includes(parts[0]) ? parts.slice(0, 2).join("/") : key);
  $(".appbar .title").textContent = r.title(params);
  fitTitle();
  $(".appbar .back").classList.toggle("hidden", !r.back);
  const top = topOf(key);
  document.querySelectorAll(".tabbar .tab, .rail a[data-k]").forEach((a) => {
    const on = top === a.dataset.k;
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  movePill();
}

// Once Today is up: while the phone is idle, the other main tabs' first data (so they open with
// it already there), then the rest of the code (warmLazy: main tabs first).
let warming = false;
function afterFirstPage() {
  if (warming) return;
  warming = true;
  const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 400));
  idle(() => {
    if (navigator.connection?.saveData) return warmLazy();
    const days = Array.from({ length: 7 }, (_, i) => dayKey(new Date(Date.now() - i * 864e5)));
    Promise.allSettled([
      loadMoney(),
      ...["alarm", "habit", "water", "diary", "list", "memo", "moment", "photo"].map((k) => loadItems(k)),
      ...days.map((d) => api(`/api/day/${d}`, { swr: true, quiet: true })),
    ]).finally(warmLazy);
  });
}

// keepScroll: the same page drawn again (settings changed): stay where you were.
// Every page change gets a number; only the newest one may show anything or keep its cleanup.
let navSeq = 0, pageScope = null;
export function route({ keepScroll = false } = {}) {
  if (needsReload()) { reloadNow(); return; }   // a new version came out: open the page in it
  const seq = ++navSeq;
  const y = keepScroll ? scrollY : 0;
  // The old "Watch & listen" page became Rooms: old links and bookmarks land there.
  if (/^#\/play\/watch(\/|$)/.test(location.hash)) { location.replace("#/rooms"); return; }
  // Old addresses (Home, Life's tools, Finance under Life) land on their new place:
  // bookmarks, emails and notifications keep working.
  const moved = redirectOf(location.hash);
  if (moved) history.replaceState(history.state, "", moved);
  if (location.hash !== shownHash) { cameFrom = shownHash; shownHash = location.hash; }
  const parts = (location.hash.slice(2) || "today").split("/");
  let key = parts[0], params = parts.slice(1);
  if (parts.length > 1 && routes[`${parts[0]}/${parts[1]}`]) { key = `${parts[0]}/${parts[1]}`; params = parts.slice(2); }
  const r = routes[key] || routes.today;
  const startHash = location.hash;   // (a page that sends you elsewhere changes it)
  const keepKey = routes[key] && KEEP.has(key) && !params.length && !coupleOnly(key) ? key : null;
  holdFrames(150);   // the 3D and particles wait a moment while the page changes (core/frame)
  // Leave the page you were on (a kept tab pauses; anything else ends: listeners, timers,
  // observers and requests made through its scope stop here, even if it was still loading).
  leave();
  if (keepScroll) forgetPages();   // drawn again in place (settings changed): every tab afresh
  // A chat pins itself to the screen with page-wide classes. Let go of them here, on
  // every page change, so a chat that was still loading (its cleanup not handed back
  // yet) or that failed can't leave the next page clipped to the chat's layout.
  releaseChat();
  const out = $("#view");   // on screen now: stays until the next page is ready
  if (pendingMain && pendingMain !== out) pendingMain.remove();   // a sub-page you didn't wait for
  pendingMain = null;
  if (!out && !app.querySelector(":scope > nav.tabbar")) return;   // not signed in (no app frame)

  // A kept tab: show it as you left it.
  const hit = keepKey && kept.get(keepKey);
  if (hit) {
    takeOff(out);
    hit.main.hidden = false; hit.main.id = "view";
    active = { main: hit.main, entry: hit, scope: hit.scope };
    pageScope = hit.scope; setPageScope(hit.scope); hit.scope.resume();
    chrome(key, params, r, parts);
    scrollTo(0, hit.y || 0);
    return;
  }

  // A new page, in a brand-new screen area: a page you left while it was still loading
  // (Money waiting on exchange rates…) finishes into its own, discarded one instead of
  // drawing over the page you went to.
  pageScope = scope();
  setPageScope(pageScope);
  const s = pageScope;
  const view = h("main");
  const entry = keepKey ? { key: keepKey, main: view, scope: s, cleanup: null, y: 0 } : null;
  if (entry) kept.set(keepKey, entry);
  active = { main: view, entry, scope: s };
  const atomic = !entry && !keepScroll && !!out && !NO_ATOMIC.test(key) && !coupleOnly(key);
  // Where it's supported, the swap is a quick cross-fade.
  const fade = atomic && typeof document.startViewTransition === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let shown = false;
  const show = () => {
    if (shown || s.ended || pendingMain !== view) return;
    shown = true; pendingMain = null;
    const swap = () => { takeOff($("#view")); view.classList.remove("view-pending"); view.id = "view"; window.scrollTo(0, 0); };
    if (fade) document.startViewTransition(swap); else swap();
  };
  if (atomic) {
    view.className = "view-pending"; pendingMain = view; putOnPage(view);
    s.after(250, show);   // a slow page shows what it has after a quarter second
  } else {
    takeOff(out); view.id = "view"; putOnPage(view); shown = true;
    window.scrollTo(0, 0);
  }
  const backTo = () => {
    if (!y) return;
    let n = 0;
    const tryScroll = () => { if (document.documentElement.scrollHeight - innerHeight >= y - 2 || ++n > 40) scrollTo(0, y); else requestAnimationFrame(tryScroll); };
    requestAnimationFrame(tryScroll);
  };
  chrome(key, params, r, parts);
  if (coupleOnly(key)) { forTwo(view, key); return; }
  const latest = () => seq === navSeq;
  // A page that couldn't load says so where it would have been, with a way to try again.
  const broke = (e) => {
    if (e?.name === "AbortError") return;   // the page was left while loading: nothing broke
    console.error(e);
    if (entry && kept.get(entry.key) === entry) kept.delete(entry.key);   // drawn afresh next time
    if (!latest()) return;
    releaseChat();
    view.replaceChildren(h("div.card.center", h("p", "This page didn't load."), h("small.muted", String(e?.message || e || "")), h("div.spacer"),
      h("button.btn", { onclick: () => route() }, "Try again")));
    show();
  };
  let result;
  try { result = r.render(view, params, s); } catch (e) { broke(e); }
  // A screen may return its cleanup function directly, or a promise of one. A kept tab keeps
  // it for when the tabs are let go; anything else you've already moved on from is cleaned up
  // straight away instead of lingering.
  const settle = (c) => {
    if (entry) {
      // A tab that sent you elsewhere instead of drawing (Community opening one of its sections):
      // nothing to keep, or the next visit would show it empty.
      if (kept.get(entry.key) === entry && (!latest() || location.hash !== startHash) && !view.childElementCount) {
        kept.delete(entry.key); entry.scope.end(); view.remove();
      }
      if (kept.get(entry.key) === entry) { if (typeof c === "function") entry.cleanup = c; }
      else if (typeof c === "function") { try { c(); } catch (e) { console.error(e); } }
    } else if (latest()) { if (typeof c === "function") cleanup = c; }
    else if (typeof c === "function") { try { c(); } catch (e) { console.error(e); } }
    if (!latest()) return;
    show();
    backTo();
    afterFirstPage();   // the first page is up: get the other tabs ready while idle
  };
  if (typeof result?.then === "function") result.then(settle, broke);
  else settle(result);
}
export const currentRoute = () => current;
export function rerender() { route({ keepScroll: true }); }

// Chat's badge: your partner's new messages, plus new friend chats and requests.
export function updateBadge() {
  const n = (current === "chat" && store.chatTab === "partner" ? 0 : store.unread) + friendsUnread();
  for (const b of [$("#chat-badge"), $("#side-chat-badge")]) {
    if (!b) continue;
    b.textContent = n > 99 ? "99+" : n;
    b.classList.toggle("hidden", !n);
  }
}
bus.on("unread", updateBadge);
bus.on("community:unread", updateBadge);
