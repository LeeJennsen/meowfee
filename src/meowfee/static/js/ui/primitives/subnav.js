// ui/primitives/subnav — the one bar for moving around inside a main section (Finance,
// Together, Life, Play and every tool with sections): a row of pills directly under the top
// bar, sticky while the page scrolls, sliding sideways when it doesn't fit.
//
//   subnav(items, current, { label })                   links: item.href (sections that are pages)
//   subnav(items, current, { label, onSelect })         buttons: the owner handles the choice
//   subnav(items, current, { label, spy: true })        in-page: item.target is an element (or its
//                                                       id); a tap scrolls to it and the pill
//                                                       follows the section on screen
// items: [{ key, label, href?, target?, badge? }]
import { h } from "../../core.js";

export function subnav(items, current, { label = "Sections", onSelect, spy = false } = {}) {
  let jump = () => {};
  const pills = items.map((it) => {
    const on = it.key === current;
    const attrs = { "data-k": it.key };
    let el;
    if (it.href && !onSelect && !spy) {
      el = h("a.subnav-pill", { ...attrs, href: it.href, ...(on ? { "aria-current": "page" } : {}) }, it.label, it.badge || null);
    } else {
      el = h("button.subnav-pill", { ...attrs, type: "button", "aria-pressed": String(on),
        onclick: () => { if (spy) jump(it); else onSelect?.(it.key, it); } }, it.label, it.badge || null);
    }
    return el;
  });
  const row = h("div.subnav-row", pills);
  const bar = h("nav.subnav", { "aria-label": label }, row);
  const mark = (key) => {
    for (const p of pills) {
      const on = p.dataset.k === key;
      if (p.tagName === "A") { if (on) p.setAttribute("aria-current", "page"); else p.removeAttribute("aria-current"); }
      else p.setAttribute("aria-pressed", String(on));
      if (on) centre(p);
    }
  };
  // Keep the chosen pill in view by sliding the row only (never the page).
  function centre(p) { if (row.scrollWidth > row.clientWidth) row.scrollLeft = p.offsetLeft - (row.clientWidth - p.offsetWidth) / 2; }
  bar.mark = mark;
  if (spy) {
    const targets = () => items.map((it) => [it.key, typeof it.target === "string" ? document.getElementById(it.target) : it.target]).filter(([, el]) => el);
    let lock = 0;
    jump = (it) => {
      const el = typeof it.target === "string" ? document.getElementById(it.target) : it.target;
      if (!el) return;
      mark(it.key); lock = Date.now() + 700;
      el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    };
    // The pill follows the section nearest the top of the screen.
    const onScroll = () => {
      if (Date.now() < lock || !bar.offsetParent) return;   // (a hidden kept tab: not now)
      const top = bar.getBoundingClientRect().bottom + 8;
      let cur = items[0]?.key;
      for (const [k, el] of targets()) if (el.getBoundingClientRect().top <= top + 40) cur = k;
      mark(cur);
    };
    addEventListener("scroll", onScroll, { passive: true });
    bar.stop = () => removeEventListener("scroll", onScroll);
  }
  requestAnimationFrame(() => { const on = bar.querySelector('[aria-current="page"], [aria-pressed="true"]'); if (on) centre(on); });
  return bar;
}
