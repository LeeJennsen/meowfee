// ui/shell/tabs — the five main tabs: the bar at the bottom on phones, the rail on the left
// from 768px. One place decides which tab is lit (setActiveTab) and what a tap on a tab does:
//   another tab                      → go there (it opens as you left it)
//   the tab you're on, on its page   → scroll smoothly to the top
//   the tab you're on, on a sub-page → back to the tab's own page
import { h } from "../../core.js";
import { icon, placeIcon } from "../primitives/icons.js";
import { wordmark } from "../brand.js";
import { navigate } from "./history.js";

/** The bottom bar. A pill slides to the tab you're on. */
export function tabBar(nav) {
  const pillEl = h("span.tab-pill", { "aria-hidden": "true" });
  return h("nav.tabbar", { "aria-label": "Main" }, pillEl,
    nav.map(([k, l]) => h("a.tab", { href: `#/${k}`, "data-k": k, onclick: tapTab },
      placeIcon(k), h("span.l", l), k === "together" ? h("span.badge.hidden", { id: "chat-badge", "aria-hidden": "true" }) : null)));
}

/** The rail (wide screens): the five tabs with their 1–5 shortcuts, search, Tools, you. */
export function rail({ nav, me, avatar, openSearch, toggleSidebar, openProfileMenu }) {
  return h("aside.rail", { "aria-label": "Main" },
    h("div.rail-head",
      h("a.rail-brand", { href: "#/today" }, h("img.rail-icon", { src: "/static/icon.svg", alt: "" }), h("span.rail-word", wordmark())),
      h("button.icon-btn.rail-collapse", { onclick: toggleSidebar, "aria-label": "Collapse or expand the menu", title: "Collapse menu" }, icon("menu"))),
    h("button.rail-search", { onclick: openSearch, "aria-label": "Search everything", title: "Search (Ctrl or ⌘ + K)" },
      icon("search"), h("span.l", "Search"), h("kbd", { "aria-hidden": "true" }, navigator.platform?.startsWith("Mac") ? "⌘K" : "Ctrl K")),
    h("nav.rail-nav", nav.map(([k, l], i) => h("a.rail-link", { href: `#/${k}`, "data-k": k, title: `${l} (${i + 1})`, onclick: tapTab },
      placeIcon(k), h("span.l", l), k === "together" ? h("span.badge.hidden", { id: "side-chat-badge", "aria-hidden": "true" }) : h("kbd.rail-key", { "aria-hidden": "true" }, String(i + 1))))),
    h("div.rail-foot",
      h("a.rail-link", { href: "#/tools", "data-k": "tools", onclick: tapTab }, placeIcon("tools"), h("span.l", "Tools")),
      h("button.rail-link.rail-me", { onclick: openProfileMenu, "aria-label": "You: settings, tools, updates, help" },
        h("span.avatar.sm", avatar), h("span.l", me?.display_name || "You"), h("span.badge.hidden", { id: "rail-updates-badge" }))));
}

function tapTab(e) {
  const a = e.currentTarget;
  if (!a.classList.contains("active") || e.metaKey || e.ctrlKey || e.shiftKey) return;   // another tab: the link does it
  e.preventDefault();
  const home = a.getAttribute("href");
  if (location.hash !== home && location.hash !== "" ) { navigate(home); return; }   // on a sub-page of this tab
  window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/** Light the tab `k` (or none: null), everywhere it appears. */
export function setActiveTab(k) {
  document.querySelectorAll(".tabbar .tab, .rail a[data-k]").forEach((a) => {
    const on = k != null && k === a.dataset.k;
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  movePill();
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
