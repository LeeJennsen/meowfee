// app/router
import { h, $, clear, store, bus, connect, scope, setPageScope, warmLazy, holdFrames, dayKey } from "../core.js";
import { fxGet } from "../fx/state.js";
import { initOffline } from "../ui/offline.js";
import { loadMoney } from "../life/money/shared.js";
import { chatRoutes, initCalls, unreadInit } from "../chat.js";
import { mapRoutes } from "../map.js";
import { lifeRoutes, toolsIn, SECTION_GROUPS } from "../life.js";
import { playRoutes, GAMES } from "../games.js";
import { petRoutes, PET_PAGES } from "../pet/index.js";
import { communityRoutes, initCommunity } from "../community/index.js";
import { friendsRoutes } from "../chat/friends.js";
import { releaseChat } from "../chat/pane.js";
import { roomsRoutes } from "../rooms.js";
import { friendsUnread, paintFriendsBadge } from "../community/shared.js";
import { petIcon } from "../pet/icons.js";
import { app } from "./session.js";
import { startDevice } from "./device.js";
import { icon, toolIcon, placeIcon, plainIcon } from "./icons.js";
import { enter, startCats } from "../fx/index.js";
import { renderHome } from "./home.js";
import { feedbackRoutes } from "./feedback.js";
import { faqRoutes } from "./faq.js";
import { renderSettings, sharingSheet, toggleLocation, settingsRoutes, linkPartnerBox, syncMyMusic } from "./settings.js";
import { openSearch } from "./search.js";
import { loadActivity, openActivity, unseenCount } from "./activity.js";
import { showLock, watchLock } from "./lock.js";
import { wordmark } from "../ui/brand.js";
import { logout } from "./session.js";
import { initLayout, toggleSidebar, closeDrawer, applyWallpaper, avatarFill } from "./layout.js";
import { tapProfile } from "./profile.js";
import { initUpdates, needsReload, reloadNow } from "./update.js";
import { initSeasons, applySeason } from "./seasons.js";
import { updatesRoutes, initAnnouncements, paintBadge as paintUpdates, countArea } from "./updates.js";
import { startI18n } from "../core/i18n.js";
import { initSleepDetect } from "../life/sleepdetect.js";
import { initFabLayer } from "./fablayer.js";
import { askOnce } from "./permissions.js";
import { watchAlarms } from "../life/alarms.js";
import { initMediaDock } from "./mediadock.js";
import { single } from "./solo.js";
import { upTarget } from "./nav.js";
import { redirectOf, topOf, migrateOpenGroups } from "./sections.js";
import { renderTogether, playTop, openProfileMenu } from "./hubs.js";
import { services } from "../application/services.js";
import { loadItems } from "../ui/items.js";
import { api } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";

// ── router ─────────────────────────────────────────────────────────────────
// The main sections. Each opens into its tools in the menu (see SUBS).
export const NAV = [["today", "☀️", "Today"], ["together", "💞", "Together"], ["finance", "💰", "Finance"], ["wellbeing", "🌿", "Wellbeing"], ["plans", "🗓️", "Plans & Memories"], ["play", "🎮", "Play"]];
const navLabel = (k, l) => l;
// The phone's tab bar: Today · Together · Finance · Wellbeing · More (More opens the menu).
function dockItems() {
  return ["today", "together", "finance", "wellbeing"].map((k) => [k, NAV.find((x) => x[0] === k)[2]]);
}
const playRoute = playRoutes.play;
export const routes = { today: { title: () => "Meowfee", render: renderHome }, settings: { title: () => "Settings", render: renderSettings, back: "#/today" },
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
    addEventListener("keydown", (e) => {
      if ((e.key === "/" || (e.key === "k" && (e.metaKey || e.ctrlKey))) && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) { e.preventDefault(); openSearch(); }
    });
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
    initCommunity();
    initUpdates();
    initSeasons();   // holiday themes (Christmas, CNY, Raya, Deepavali…)
    initAnnouncements();   // the Updates page: badge, and a note about anything new
    bus.on("prefs", () => applySeason({ greet: false }));
    loadItems("sound").then(() => syncMyMusic()).catch(() => {});   // your own music for "My music"
    bus.on("prefs", () => { if (document.querySelector(".topbar")) { shell(); route({ keepScroll: true }); } });   // settings arrived from your account: redraw in place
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
  together: () => [[null, [["chat", placeIcon("chat"), "Chats"], ["friends", placeIcon("friends"), "Friends"], ["rooms", placeIcon("rooms"), "Rooms"],
    ["map", placeIcon("map"), single() ? "My places" : "Map & sharing"], ...(store.features?.community ? [["community", placeIcon("community"), "Community"]] : [])]]],
  wellbeing: () => SECTION_GROUPS.wellbeing.map(([g, keys]) => [g, toolsIn(keys).map((t) => [`wellbeing/${t.key}`, toolIcon(t.key, t.icon), t.name])]),
  plans: () => SECTION_GROUPS.plans.map(([g, keys]) => [g, toolsIn(keys).map((t) => [`plans/${t.key}`, toolIcon(t.key, t.icon), t.name])]),
  play: () => [["Pet", PET_PAGES.filter((x) => !x[4] || store.partner).map(([href, ic, e, name]) => [href, petIcon(ic, e, { tile: true }), name])],
    ["Games & Discover", [["play", placeIcon("play"), "All games"], ...toolsIn(SECTION_GROUPS.play[0][1]).map((t) => [`play/${t.key}`, toolIcon(t.key, t.icon), t.name])]]],
};
const OPEN_KEY = "meowfee.side.open";
// Sections saved open before the new layout ("life", "pet") open their new sections.
const openGroups = () => { try { return migrateOpenGroups(JSON.parse(devicePrefs.getItem(OPEN_KEY)) || []); } catch { return []; } };
function toggleGroup(k, el) {
  const open = !el.classList.contains("open");
  el.classList.toggle("open", open);
  el.querySelector(".side-toggle")?.setAttribute("aria-expanded", String(open));
  const s = new Set(openGroups()); open ? s.add(k) : s.delete(k);
  try { devicePrefs.setItem(OPEN_KEY, JSON.stringify([...s])); } catch {}
}
function sidebar() {
  const sameClose = (e) => { if (e.currentTarget.getAttribute("href") === location.hash) closeDrawer(); };
  const link = (k, l) => h("a.side-link", { href: `#/${k}`, "data-k": k, onclick: sameClose }, h("span.i", placeIcon(k)), h("span.l", l),
    k === "together" ? h("span.badge.hidden", { id: "side-chat-badge" }) : k === "community" ? h("span.badge.hidden", { id: "side-community-badge" }) : k === "friends" ? h("span.badge.hidden", { id: "side-friends-badge" }) : k === "updates" ? h("span.badge.hidden", { id: "side-updates-badge" }) : null);
  const group = (k, l) => {
    const isOpen = openGroups().includes(k);
    // Tapping the name opens or closes the section (and goes to its overview); the arrow does the same.
    const lk = link(k, l);
    lk.addEventListener("click", () => { if (location.hash === `#/${k}` || !el.classList.contains("open")) toggleGroup(k, el); });
    const el = h("div.side-group" + (isOpen ? ".open" : ""), { "data-k": k },
      h("div.side-row", lk,
        h("button.side-toggle", { "aria-expanded": String(isOpen), "aria-label": `Show or hide ${l}`, onclick: () => toggleGroup(k, el) }, "▾")),
      h("div.side-sub", SUBS[k]().map(([g, items]) => [
        g ? h("div.side-sub-h", g) : null,
        items.map(([href, ic, name]) => h("a.side-sublink" + (coupleOnly(href) ? ".two" : ""), { href: `#/${href}`, "data-sub": href, onclick: sameClose }, h("span.e", ic), h("span.l", name))),
      ])));
    return el;
  };
  const me = store.me;
  // Search, What's new and Settings live in the top bar on every screen size, so
  // the menu lists places only (plus you, which opens Settings). In simple mode
  // the places stay short: no long lists of every tool and game.
  return h("aside.sidebar", { "aria-label": "Menu" },
    h("div.side-head",
      h("a.side-brand", { href: "#/today", onclick: sameClose }, h("span.side-title", h("img.side-icon", { src: "/static/icon.svg", alt: "" }), h("span.side-logo", wordmark())), store.partner ? h("span.l.side-sub", `you & ${store.partner.display_name}`) : null),
      h("button.side-collapse", { onclick: toggleSidebar, "aria-label": "Collapse or expand the menu", title: "Collapse menu" }, "«")),
    h("nav.side-nav", NAV.filter(([k]) => k !== "community" || store.features?.community).map(([k, , l]) => (SUBS[k] ? group(k, navLabel(k, l)) : link(k, navLabel(k, l)))), link("tools", "All tools")),
    h("div.side-sep"),
    h("a.side-me", { href: "#/settings", onclick: sameClose, "data-k": "settings" }, tapProfile(h("span.avatar.sm", avatarFill(me)), "me"), h("span.l", me?.display_name || ""), h("span.side-me-sub", "Settings")));
}

// The icon style changed (Settings → Appearance): redraw the menu so its icons follow.
// Icon style changed: redraw the side menu, the tab bar and the screen you're on.
addEventListener("meowfee:look", () => {
  const old = document.querySelector("aside.sidebar"); if (old) old.replaceWith(sidebar());
  const nav = document.querySelector("nav.nav"); if (nav) { nav.replaceWith(navBar()); updateBadge(); }
  if (document.querySelector("#view") && !location.hash.startsWith("#/settings")) route({ keepScroll: true });   // settings redraws itself
});
// Long titles ("Appearance") shrink step by step until they fit beside the top-bar
// buttons, instead of being cut off; short ones keep the full size. Refit when the
// text is translated or the window changes size.
function fitTitle() {
  const el = document.querySelector(".topbar .title");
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
  const el = document.querySelector(".topbar .title");
  if (!el) return;
  titleWatch = new MutationObserver(() => { titleWatch.disconnect(); fitTitle(); requestAnimationFrame(() => titleWatch.observe(el, { childList: true, characterData: true, subtree: true })); });
  titleWatch.observe(el, { childList: true, characterData: true, subtree: true });
}
addEventListener("resize", () => fitTitle());
// web fonts arrive after the first paint and make the text wider: fit again then
document.fonts?.addEventListener?.("loadingdone", () => fitTitle());
document.fonts?.ready.then(() => fitTitle());
function navBar() {
  return h("nav.nav", { "aria-label": "Main" }, dockItems().map(([k, l]) => h("a", { href: `#/${k}`, "data-k": k }, placeIcon(k), l, k === "together" ? h("span.badge.hidden", { id: "chat-badge" }) : null)),
    h("a.more", { role: "button", tabindex: "0", "aria-label": "More: the full menu", onclick: (e) => { e.preventDefault(); toggleSidebar(); },
      onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSidebar(); } } }, placeIcon("more"), "More"));
}
export function shell() {
  forgetPages();   // the frame is rebuilt: kept tabs are drawn again
  document.body.classList.remove("simple");   // simple mode is gone; clear it for anyone who had it on
  clear(app).append(
    sidebar(),
    h("div.drawer-bg", { onclick: closeDrawer }),
    h("header.topbar",
      h("button.icon-btn.menu-btn", { onclick: toggleSidebar, "aria-label": "Menu", title: "Menu" }, "☰"),
      h("button.back.hidden", { onclick: goUp }, "‹"), h("div.title", "Meowfee"),
      h("div.top-actions",
        store.partner ? locationBtn() : null,
        h("button.icon-btn", { onclick: openSearch, title: "Search", "aria-label": "Search everything" }, icon("search")),
        h("button.icon-btn.bell", { onclick: openActivity, title: "What's new", "aria-label": "What's new" }, icon("bell"), h("span.badge.hidden", { id: "bell-badge" })),
        h("button.icon-btn.me-btn", { onclick: openProfileMenu, title: "You: settings, updates, help", "aria-label": "Profile menu" },
          h("span.avatar.sm", avatarFill(store.me)), h("span.badge.hidden", { id: "side-updates-badge" })))),
    h("main", { id: "view" }),
    navBar(),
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
// Today, Together, Finance, Wellbeing, Plans and Community (their first page, no sub-page) are
// drawn once and kept: switching tabs hides one and shows the other, with its scroll position,
// in an instant. A kept tab's scope is paused while it's hidden (its every() and loop() wait)
// and only ends when the tabs are drawn again (settings changed: rerender), on signing out or
// on reload. Chat isn't kept: it pins itself to the screen with page-wide classes.
const KEEP = new Set(["today", "together", "finance", "wellbeing", "plans", "community"]);
const kept = new Map();   // key -> { key, main, scope, cleanup, y }
let active = null;        // the page whose scope is current: { main, entry (if kept), scope }
let pendingMain = null;   // a sub-page drawing out of sight, shown when it's ready
// Sub-pages are drawn out of sight and shown whole (no cards popping in one by one), except the
// ones that pin or measure themselves on the screen as they open (chats, maps, rooms).
const NO_ATOMIC = /^(chat|friends|community|map|rooms)/;
const keptEntry = (main) => [...kept.values()].find((e) => e.main === main);
function putOnPage(main) { const nav = app.querySelector(":scope > nav.nav"); app.insertBefore(main, nav || null); }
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
  countArea(["wellbeing", "plans", "today", "settings"].includes(parts[0]) ? parts.slice(0, 2).join("/") : key);
  $(".topbar .title").textContent = r.title(params);
  $(".topbar .title").classList.toggle("brand", key === "today");
  fitTitle();
  $(".topbar .back").classList.toggle("hidden", !r.back);
  document.querySelectorAll(".nav a, .sidebar a[data-k]").forEach((a) => a.classList.toggle("active", topOf(key) === a.dataset.k));
  document.querySelectorAll(".sidebar a[data-sub]").forEach((a) => a.classList.toggle("active", key === a.dataset.sub));
  // open the sidebar section of the page you're on
  const grp = document.querySelector(`.side-group[data-k="${topOf(key)}"]`);
  if (grp && (key.includes("/") || topOf(key) !== key) && !grp.classList.contains("open")) toggleGroup(grp.dataset.k, grp);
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
  if (!out && !app.querySelector(":scope > nav.nav")) return;   // not signed in (no app frame)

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
  // Where it's supported and the 3D entrance is off, the swap is a quick cross-fade instead.
  const fade = atomic && typeof document.startViewTransition === "function" && fxGet().level === "off" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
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
  if (coupleOnly(key)) { forTwo(view, key); enter(view); return; }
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
    // The 3D entrance only for pages you go into, not for switching main tabs (they snap like an
    // app's), a cross-faded swap, or a chat pinned to the screen (the entrance's perspective
    // makes the page the frame position: fixed is measured from, squashing the chat).
    if (!entry && !keepScroll && !fade && !document.body.classList.contains("in-chat")) enter(view);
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
