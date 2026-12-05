// app/hubs — the main sections' own pages: Together (every chat in one inbox, plus
// Rooms, Map and Community), Play (your pet, games and Discover), and the profile
// menu behind your avatar (Settings, Updates, Help, Feedback, My apps, Devices).
import { h, store, sheet } from "../core.js";
import { inbox } from "../chat/inbox.js";
import { toolIcon, placeIcon, icon } from "../ui/primitives/icons.js";
import { petCard } from "../pet/index.js";
import { TOOLS, SECTION_GROUPS, toolsIn, toolHref } from "../life/index.js";
import { avatarFill } from "./layout.js";
import { single } from "./solo.js";
import { paintBadge as paintUpdates } from "./updates.js";
import { subnav } from "../ui/primitives/subnav.js";

const tile = (href, ic, label, extra = null) => h("a.tile", { href }, h("span.i", ic), label, extra);

/** Together's own pages, one pill bar across them: Chats · Rooms · Map · Friends · Community. */
export function togetherNav(current) {
  return subnav([
    { key: "together", label: "Chats", href: "#/together" },
    { key: "rooms", label: "Rooms", href: "#/rooms" },
    { key: "map", label: single() ? "My places" : "Map", href: "#/map" },
    { key: "friends", label: "Friends", href: "#/friends" },
    store.features?.community ? { key: "community", label: "Community", href: "#/community" } : null,
  ].filter(Boolean), current, { label: "Together" });
}

/** Together: your partner (pinned on top) and friend chats in one inbox. */
export function renderTogether(view) {
  const box = inbox();
  view.append(togetherNav("together"), h("div.inbox-page.together-inbox", box.el));
  return () => box.stop();
}

/** Play: your pet up top, then Discover (books, learning, facts, the equation solver), then the games. */
export function playTop(view) {
  const pet = petCard();
  pet.classList?.add("subnav-target"); if (pet.id === "") pet.id = "play-pet";
  const discover = h("h2.section-title.subnav-target", { id: "play-discover" }, "Discover");
  const games = h("h2.section-title.subnav-target", { id: "play-games" }, "Games");
  const nav = subnav([
    { key: "pet", label: "Pet", target: pet },
    { key: "discover", label: "Discover", target: discover },
    { key: "games", label: "Games", target: games },
  ], "pet", { label: "Play", spy: true });
  view.append(nav, pet, discover,
    h("div.tiles", toolsIn(SECTION_GROUPS.play[0][1]).map((t) => tile(toolHref(t), toolIcon(t.key, t.icon), t.name))),
    games);
  return () => nav.stop?.();
}

/** The menu behind your picture (top right): you and everything about the app, in one place. */
export function openProfileMenu() {
  const me = store.me || {};
  const tool = (k) => TOOLS.find((t) => t.key === k);
  sheet(null, (close) => {
    const row = (href, ic, label, sub = null, extra = null) => h("a.pm-row", { href, onclick: close },
      h("span.pm-i", ic), h("span.grow", h("span.pm-l", label), sub ? h("small", sub) : null), extra, h("span.pm-chev", icon("chevron")));
    const el = h("div.profile-menu",
      h("a.pm-me", { href: "#/settings", onclick: close }, h("span.avatar", avatarFill(me)),
        h("div.grow", h("b.no-i18n", me.display_name || ""), h("small.muted", "Profile & settings"))),
      h("nav.pm-list", { "aria-label": "Profile menu" },
        row("#/settings", icon("settings"), "Settings", "Profile, money, appearance, notifications, privacy, data"),
        row("#/tools", placeIcon("tools"), "Tools", "Calculator, converters, devices and every tool, searchable"),
        row("#/updates", placeIcon("updates"), "Updates", null, h("span.badge.hidden", { id: "side-updates-badge" })),
        row("#/faq", placeIcon("faq"), "Help & FAQ"),
        row("#/feedback", placeIcon("feedback"), "Feedback"),
        store.account?.role === "admin" ? row("#/settings/admin", icon("chart"), "Admin", "People, numbers, misuse") : null,
        row(toolHref(tool("apps")), toolIcon("apps"), "My apps"),
        row(toolHref(tool("devices")), toolIcon("devices"), "Devices")));
    setTimeout(paintUpdates, 0);
    return el;
  }, { label: "Profile menu" });
}
