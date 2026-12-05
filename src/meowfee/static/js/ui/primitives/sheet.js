// ui/primitives/sheet — the bottom sheet every screen opens (sheet(), formSheet(), confirmBox()).
// Springs up (280ms) and away (220ms); swipe down to dismiss (velocity-aware), tap the backdrop,
// press Escape, or the phone's Back button (each open sheet is one history entry, ui/shell/history.js).
// Heights snap to "auto", 75% or 92% of the screen; drag up on a 75% sheet to open it fully.
// The on-screen keyboard never covers the field you're typing in (visualViewport).
import { add, h } from "../../core/dom.js";
import { backLayer } from "../shell/history.js";
import { dragCloses } from "./gestures.js";

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduce";
const CLOSE_MS = 220;

/**
 * @param {string|null} title
 * @param {(close: Function) => Node|Node[]} build
 * @param {{ onClose?: Function, detent?: "auto"|"75"|"92", label?: string }} [opts]
 * @returns {Function & { closed: Promise<void> }} close
 */
export function sheet(title, build, { onClose, detent = "auto", label } = {}) {
  const box = h("div.sheet", { role: "dialog", "aria-modal": "true", "aria-label": label || title || "Sheet", "data-detent": detent === "auto" ? null : detent },
    h("div.grab", { "aria-hidden": "true" }), title ? h("h2", title) : null);
  const bg = h("div.sheet-bg", { onclick: (e) => { if (e.target === bg) close(); } }, box);
  let closed = false, gone;
  close.closed = new Promise((r) => (gone = r));
  const release = backLayer(() => close(true));
  const before = document.activeElement;

  function close(fromBack) {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey);
    vv?.removeEventListener("resize", onViewport); vv?.removeEventListener("scroll", onViewport);
    if (fromBack !== true) release();
    bg.classList.add("closing");
    bg.classList.remove("open");
    setTimeout(() => { bg.remove(); onClose?.(); gone(); before?.focus?.({ preventScroll: true }); }, reduced() ? 0 : CLOSE_MS);
  }
  function onKey(e) { if (e.key === "Escape" && bg === [...document.querySelectorAll(".sheet-bg:not(.closing)")].pop()) close(); }
  document.addEventListener("keydown", onKey);

  // Keyboard avoidance: pad the sheet by however much of the screen the keyboard takes.
  const vv = window.visualViewport;
  function onViewport() {
    const kb = Math.max(0, innerHeight - vv.height - vv.offsetTop);
    box.style.setProperty("--kb", `${Math.round(kb)}px`);
    if (kb > 0) document.activeElement?.scrollIntoView?.({ block: "nearest" });
  }
  vv?.addEventListener("resize", onViewport); vv?.addEventListener("scroll", onViewport);

  // Swipe: from the grab handle anywhere, from the content only when it's scrolled to the top.
  let start = null;
  box.addEventListener("pointerdown", (e) => {
    const onGrab = e.target.closest(".grab");
    if (!onGrab && (box.scrollTop > 0 || e.target.closest("input, textarea, select, button, a, [contenteditable], .np-grid"))) return;
    start = { y: e.clientY, t: performance.now(), id: e.pointerId, moved: false, grab: !!onGrab };
  });
  box.addEventListener("pointermove", (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dy = e.clientY - start.y;
    if (!start.moved) {
      if (Math.abs(dy) < 6) return;
      if (dy < 0 && !start.grab) { start = null; return; }   // scrolling the content up
      start.moved = true;
      box.setPointerCapture?.(e.pointerId);
      bg.classList.add("dragging");
    }
    box.style.setProperty("--drag", `${Math.max(dy, -40)}px`);
    start.last = { y: e.clientY, t: performance.now() };
  });
  const end = (e) => {
    if (!start || e.pointerId !== start.id) return;
    const s = start; start = null;
    if (!s.moved) return;
    bg.classList.remove("dragging");
    const dy = e.clientY - s.y, dt = Math.max(1, performance.now() - (s.last?.t ?? s.t));
    const v = s.last ? (e.clientY - s.last.y) / dt : dy / Math.max(1, performance.now() - s.t);
    box.style.setProperty("--drag", "0px");
    if (dy < -30 && box.dataset.detent === "75") { box.dataset.detent = "92"; return; }
    if (dragCloses(dy, Math.max(v, dy / Math.max(1, performance.now() - s.t)), box.offsetHeight)) close();
  };
  box.addEventListener("pointerup", end);
  box.addEventListener("pointercancel", end);

  const content = build(close);
  add(box, [content]);
  // Opened from something full-screen (a photo, a call): on top of it, not behind.
  const over = [...document.querySelectorAll(".viewer, .call, .sheet-bg")].map((e) => Number(getComputedStyle(e).zIndex) || 0);
  const sheetZ = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--z-sheet"), 10) || 60;
  if (over.length) bg.style.zIndex = String(Math.max(sheetZ, ...over) + 1);
  document.body.append(bg);
  requestAnimationFrame(() => requestAnimationFrame(() => bg.classList.add("open")));
  setTimeout(() => box.querySelector("input:not([type=hidden]):not([readonly]),textarea")?.focus({ preventScroll: true }), reduced() ? 0 : 280);
  return close;
}
