// core/frame — one requestAnimationFrame for the whole app.
// Each frame runs in three steps, so nothing measures the page after something changed it
// (which makes the browser lay the whole page out again, mid-frame):
//   1. reads   read(fn): measure here (bounds(el) is cached; see below)
//   2. loops   loop(fn): animations: canvases, 3D, the cats; fn(t, dt) every frame
//   3. writes  write(fn): change styles here
// Loops stop while the app is in the background (the browser pauses frames) and start again
// with a fresh clock, so nothing jumps ahead on return. whileVisible(el, fn) also pauses a loop
// while its element is off screen. In a page, use the scope's s.loop / s.whileVisible, which
// end with the page.

const loops = new Set();
let reads = [], writes = [], raf = 0, last = 0, frames = 0, holdUntil = 0;

function schedule() { if (!raf) raf = requestAnimationFrame(tick); }
function tick(t) {
  raf = 0; frames++;
  const dt = Math.min(0.05, (t - (last || t)) / 1000) || 0.016;
  last = t;
  const r = reads, w = writes;
  reads = []; writes = [];
  for (const fn of r) run(fn);
  for (const l of [...loops]) {
    if (!loops.has(l)) continue;   // stopped by an earlier one this frame
    if (l.yieldNav && t < holdUntil) { l.at = 0; continue; }   // a page is being swapped in: canvases wait
    if (l.gap && t - l.at < l.gap) continue;
    const ldt = l.gap ? Math.min(0.05, (t - (l.at || t)) / 1000) || l.gap / 1000 : dt;
    l.at = t;
    try { l.fn(t, ldt); } catch (e) { console.error(e); l.stop(); l.onError?.(e); }
  }
  const now = w.concat(writes);   // (a loop may queue writes for this frame)
  writes = [];   // queued while writing: next frame
  for (const fn of now) run(fn);
  if (loops.size || reads.length || writes.length) schedule();
}
function run(fn) { try { fn(); } catch (e) { console.error(e); } }

// Back from the background: frames start again on a fresh clock (no giant step).
addEventListener("visibilitychange", () => { last = 0; for (const l of loops) l.at = 0; if (!document.hidden && loops.size) schedule(); });

/** Run fn once, at the start of the next frame (measure here). */
export function read(fn) { reads.push(fn); schedule(); }
/** Run fn once, at the end of the next frame (change styles here). */
export function write(fn) { writes.push(fn); schedule(); }

/** Run fn(t, dt) every frame (dt in seconds, at most 0.05) until stop() — or until it throws
 * (then onError(e) runs). fps: at most this many frames a second (a gently moving 3D scene). */
export function loop(fn, { fps = 0, onError, yieldNav = false } = {}) {
  const l = { fn, gap: fps ? 1000 / fps - 2 : 0, at: 0, onError, yieldNav };
  l.stop = () => { loops.delete(l); };
  loops.add(l); schedule();
  return l.stop;
}

/** loop(fn) only while el is on screen; stop() ends it for good. */
export function whileVisible(el, fn, opts) {
  let stopLoop = null, ended = false;
  const io = new IntersectionObserver(([e]) => {
    if (ended) return;
    if (e.isIntersecting && !stopLoop) stopLoop = loop(fn, { ...opts, onError: (err) => { stopLoop = null; opts?.onError?.(err); } });
    else if (!e.isIntersecting && stopLoop) { stopLoop(); stopLoop = null; }
  });
  io.observe(el);
  return () => { ended = true; io.disconnect(); stopLoop?.(); stopLoop = null; };
}

// ── cached measurements ───────────────────────────────────────────────────
// bounds(el) is getBoundingClientRect(), measured again only after something that can move or
// resize it: a scroll, the window resizing, the element's own size changing, things being
// added or removed, or a transition/animation ending (the dock sliding away after a scroll).
let epoch = 0;
const boxes = new WeakMap();
const bump = () => { epoch++; };
const sizeWatch = typeof ResizeObserver === "function" ? new ResizeObserver((es) => {
  for (const e of es) { boxes.delete(e.target); if (!e.target.isConnected) sizeWatch.unobserve(e.target); }   // gone: let it go
}) : null;
addEventListener("scroll", bump, { capture: true, passive: true });
addEventListener("resize", bump, { passive: true });
addEventListener("transitionend", bump, { capture: true, passive: true });
addEventListener("animationend", bump, { capture: true, passive: true });
const startWatching = () => new MutationObserver(bump).observe(document.body, { childList: true, subtree: true });
if (document.body) startWatching(); else addEventListener("DOMContentLoaded", startWatching, { once: true });

export function bounds(el) {
  const b = boxes.get(el);
  if (b && b.epoch === epoch) return b.rect;
  if (!b) sizeWatch?.observe(el);
  const rect = el.getBoundingClientRect();
  boxes.set(el, { rect, epoch });
  return rect;
}
/** Measure el again next time (it moved in a way none of the above catches). */
export function remeasure(el) { boxes.delete(el); }

/** Pause the heavy drawing (loops made with yieldNav: particles, 3D) for ms, while the router
 * swaps pages, so WebGL and canvas redraws don't compete with the new page's layout. */
export function holdFrames(ms = 150) { holdUntil = Math.max(holdUntil, performance.now() + ms); }

/** For checks: how many loops are running, and frames drawn so far. */
export const frameStats = () => ({ loops: loops.size, frames, running: !!raf, names: [...loops].map((l) => l.fn.name || "?") });
