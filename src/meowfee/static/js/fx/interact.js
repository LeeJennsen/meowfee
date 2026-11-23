// fx/interact — feedback for every press, 3D tilt toward the finger, and
// the staggered 3D entrance when a screen opens. All by event delegation, so
// every screen (and anything added later) gets it automatically.
import { burstAt } from "./particles.js";
import { fxGet } from "./state.js";
import { read, write, bounds, remeasure } from "../core/frame.js";

const PRESSABLE = "button, .btn, .chip, .tile, .icon-btn, .nav a, a.card, .stamp, .fab, .theme-swatches button, .cal .d";
const TILTABLE = ".card, .tile, .slip, .memo, .gallery button, .stamp span";

function ripple(el, x, y) {
  const r = el.getBoundingClientRect();
  if (getComputedStyle(el).position === "static") el.style.position = "relative";
  if (getComputedStyle(el).overflow !== "hidden") return; // only where it can be clipped
  const d = Math.max(r.width, r.height);
  const s = document.createElement("span");
  s.className = "ripple";
  Object.assign(s.style, { width: `${d}px`, height: `${d}px`, left: `${x - r.left - d / 2}px`, top: `${y - r.top - d / 2}px` });
  el.append(s);
  setTimeout(() => s.remove(), 650);
}

function pop(el) {
  el.classList.remove("pop");
  void el.offsetWidth; // restart the animation
  el.classList.add("pop");
  setTimeout(() => el.classList.remove("pop"), 500);
}

function onPress(e) {
  const el = e.target.closest(PRESSABLE);
  if (!el || el.disabled || el.closest(".cat")) return;
  const level = fxGet().level;
  if (level === "off") return;
  ripple(el, e.clientX, e.clientY);
  if (!el.matches(".btn, .icon-btn, .fab, .tile, .ttt button, .c4 button, .memory button")) pop(el);
  navigator.vibrate?.(6);
  // Small burst; bigger and pinker for the important buttons.
  const strong = el.matches(".btn:not(.ghost):not(.line), .fab, .stamp, .nav a");
  if (level === "full" || strong) {
    burstAt(e.clientX, e.clientY, {
      kind: el.matches(".stamp") ? "heart" : strong ? "mix" : "star",
      n: el.matches(".stamp") ? 18 : strong ? 10 : 5, power: strong ? 0.8 : 0.45, size: strong ? 13 : 9,
    });
  }
}

// Anything you can press, type in or pick from: a card holding one must stay
// perfectly still, or the control moves under the finger and the tap misses.
const CONTROLS = "input, select, textarea, button, a[href], label, summary, [onclick], [tabindex], [role=button], .chip, li.tx, li.qrow";
let tilted = null, aim = null, queued = false;
// A mouse move only notes where the mouse is; once a frame the card is measured (cached, see
// core/frame) and then tilted, so moving the mouse never makes the page lay itself out again.
function onMove(e) {
  // Tilt only follows a mouse; under a finger it would move what you're pressing.
  if (fxGet().level === "off" || e.pointerType !== "mouse" || e.buttons) { aim = null; if (tilted) reset(tilted); return; }
  const el = e.target.closest?.(TILTABLE);
  if (tilted && tilted !== el) reset(tilted);
  if (!el || el.closest(".sheet, .cat, .money") || e.target.closest(CONTROLS) || el.querySelector(CONTROLS)) { aim = null; if (el && tilted === el) reset(el); return; }
  if (el !== tilted && el !== aim?.el) remeasure(el);   // a new card: measure it fresh
  aim = { el, x: e.clientX, y: e.clientY };
  if (queued) return;
  queued = true;
  read(() => {
    queued = false;
    const a = aim;
    if (!a || !a.el.isConnected) return;
    const r = bounds(a.el);
    if (!r.width || !r.height) return;
    const px = (a.x - r.left) / r.width - 0.5, py = (a.y - r.top) / r.height - 0.5;
    const max = r.width > 260 ? 5 : 12; // big cards tilt less
    write(() => {
      if (aim?.el !== a.el) return;   // moved off it meanwhile
      a.el.style.setProperty("--rx", `${(-py * max).toFixed(2)}deg`);
      a.el.style.setProperty("--ry", `${(px * max).toFixed(2)}deg`);
      tilted = a.el;
    });
  });
}
function reset(el) { el.style.removeProperty("--rx"); el.style.removeProperty("--ry"); if (tilted === el) tilted = null; if (aim?.el === el) aim = null; }

// Called by the router after a screen renders.
export function enter(view) {
  if (fxGet().level === "off") return;
  [...view.children].forEach((c, i) => c.style.setProperty("--i", Math.min(i, 12)));
  view.classList.remove("enter");
  void view.offsetWidth;
  view.classList.add("enter");
  setTimeout(() => view.classList.remove("enter"), 1600);
}

export function initInteract() {
  document.addEventListener("pointerdown", (e) => { if (tilted) reset(tilted); onPress(e); }, { passive: true });
  document.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerup", () => tilted && reset(tilted), { passive: true });
  document.addEventListener("pointerleave", () => tilted && reset(tilted), { passive: true });
}
