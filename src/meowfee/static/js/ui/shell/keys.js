// ui/shell/keys — the keyboard and the pull-down gesture.
//   1–5              switch tabs (Today, Together, Finance, Life, Play)
//   Ctrl/⌘ + K or /  search everything
//   N or +           quick add: the page's own "+" if it has one, else a quick transaction
// On phones, pulling down past the top of a page opens search too.

const typingIn = (el) => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);

/** Pure: what a key press means. → { search } | { tab: index } | { quickAdd } | null */
export function keyAction(e, { typing = false, sheetOpen = false } = {}) {
  if (e.key?.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey) return { search: true };
  if (typing || e.metaKey || e.ctrlKey || e.altKey || sheetOpen) return null;
  if (e.key === "/") return { search: true };
  if (/^[1-5]$/.test(e.key)) return { tab: Number(e.key) - 1 };
  if (e.key === "n" || e.key === "N" || e.key === "+") return { quickAdd: true };
  return null;
}

/**
 * @param {{ tabs: string[], openSearch: () => void, quickAdd: () => void }} p
 */
export function initKeys({ tabs, openSearch, quickAdd, go }) {   // go: ui/shell/history navigate
  addEventListener("keydown", (e) => {
    const a = keyAction(e, { typing: typingIn(document.activeElement), sheetOpen: !!document.querySelector(".sheet-bg:not(.closing)") });
    if (!a) return;
    e.preventDefault();
    if (a.search) openSearch();
    else if (a.tab != null && tabs[a.tab]) go(`#/${tabs[a.tab]}`);
    else if (a.quickAdd) quickAdd();
  });
  pullToSearch(openSearch);
}

// Pull down from the very top of a page (touch only): past 72px, let go, and search opens.
function pullToSearch(openSearch) {
  let start = null;
  const hint = document.createElement("div");
  hint.className = "pull-hint"; hint.setAttribute("aria-hidden", "true"); hint.textContent = "Pull to search";
  document.body.append(hint);
  addEventListener("touchstart", (e) => {
    if (scrollY > 0 || e.touches.length !== 1 || document.querySelector(".sheet-bg") || document.body.classList.contains("in-chat")
      || e.target.closest("input, textarea, .map, .leaflet-container, canvas, .np-grid, [data-no-pull]")) return;
    start = { y: e.touches[0].clientY, x: e.touches[0].clientX, d: 0 };
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (!start) return;
    const dy = e.touches[0].clientY - start.y, dx = Math.abs(e.touches[0].clientX - start.x);
    if (dy < 0 || dx > dy) { start = null; hint.style.transform = ""; hint.classList.remove("ready"); return; }
    start.d = dy;
    hint.style.transform = `translate(-50%, ${Math.min(dy, 110) * 0.6}px)`;
    hint.classList.toggle("ready", dy > 72);
  }, { passive: true });
  addEventListener("touchend", () => {
    if (!start) return;
    const go = start.d > 72;
    start = null; hint.style.transform = ""; hint.classList.remove("ready");
    if (go) openSearch();
  });
}
