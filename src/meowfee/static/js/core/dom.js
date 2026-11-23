// core/dom
import { loop as frameLoop, whileVisible as frameWhileVisible } from "./frame.js";
import { isNative } from "./native.js";

// The browser's own append()/replaceChildren() print a missing piece as the text "null"
// (or "false", or "a,b" for a list): `cond ? card : null` then showed "null" on screen.
// Screens build pages that way all over, so these skip empty pieces and spread lists,
// the way h() always has.
const tidy = (nodes) => nodes.flat(Infinity).filter((n) => n != null && n !== false);
for (const proto of [Element.prototype, DocumentFragment.prototype, Document.prototype]) {
  for (const name of ["append", "prepend", "replaceChildren"]) {
    const native = proto[name];
    if (typeof native === "function") proto[name] = function (...nodes) { return native.apply(this, tidy(nodes)); };
  }
}
for (const name of ["before", "after", "replaceWith"]) {
  const native = Element.prototype[name];
  Element.prototype[name] = function (...nodes) { return native.apply(this, tidy(nodes)); };
}

// ── DOM ────────────────────────────────────────────────────────────────────
export function h(tag, attrs, ...kids) {
  const [name, ...classes] = tag.split(".");
  const el = document.createElement(name || "div");
  if (classes.length) el.className = classes.join(" ");
  if (attrs !== null && attrs !== undefined && (typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs))) {
    kids.unshift(attrs);
    attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    // Safety: data can end up here (a plain object where text was expected), so no
    // raw-HTML attribute exists, handlers must be real functions, and links can't
    // carry javascript:/data: URLs.
    if (k.startsWith("on")) { if (typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v); continue; }
    if (k === "html" || k === "innerHTML" || k === "outerHTML" || k === "srcdoc") continue;
    if ((k === "href" || k === "src" || k === "action" || k === "formaction" || k === "xlink:href") && /^\s*(javascript|data|vbscript):/i.test(String(v)) && !(k === "src" && /^\s*data:image\//i.test(String(v)))) continue;
    else if (k === "class") el.className += (el.className ? " " : "") + v;
    else if (k === "style" && typeof v === "object") {
      // CSS variables (--x) need setProperty; Object.assign silently drops them.
      for (const [sk, sv] of Object.entries(v)) sk.startsWith("--") ? el.style.setProperty(sk, sv) : (el.style[sk] = sv);
    }
    else if (k in el && k !== "list" && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  add(el, kids);
  return el;
}
export function add(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const $ = (s, root = document) => root.querySelector(s);
export function clear(el) { while (el.firstChild) el.firstChild.remove(); return el; }
export function fill(el, ...kids) { clear(el); add(el, kids); return el; }
/** An element from a constant, trusted SVG/HTML string (never pass data in). */
export function trustedHTML(tag, markup) { const el = document.createElement(tag); el.innerHTML = markup; return el; }
export function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }

// ── lifetimes ──────────────────────────────────────────────────────────────
// A scope is something with a lifetime (a page, a sheet, a game): an AbortSignal plus helpers
// that tie listeners, timers, frames and observers to it, so ending it undoes them all at once.
// The router gives every page one and ends it when you leave: `render(view, params, s)`.
//   s.listen(window, "resize", fn)   s.every(1000, tick)   s.after(300, fn)
//   s.frame(fn)   s.observe(new ResizeObserver(fn))   s.onEnd(fn)   api(path, { signal: s.signal })
//   s.loop(fn, { fps })   s.whileVisible(el, fn, { fps }): animation on the shared frame (core/frame.js)
// A scope made from a parent (`scope(parentScope)`, or a parent's signal) ends with it, or on its
// own earlier. A kept page that's hidden is paused (s.pause()): its every() and loop() callbacks
// skip until s.resume(), and scopes made from it pause with it.
export function scope(parent) {
  const ctl = new AbortController();
  const { signal } = ctl;
  const up = parent?.signal ? parent : null;   // a parent scope (not just a signal): pauses with it
  if (up) parent = up.signal;
  let paused = false;
  const isPaused = () => paused || !!up?.paused;
  if (parent?.aborted) ctl.abort();
  else parent?.addEventListener("abort", () => ctl.abort(), { once: true, signal });
  const onEnd = (fn) => { if (signal.aborted) fn(); else signal.addEventListener("abort", fn, { once: true }); };
  // A timer that ran stops listening for the end, so a long page doesn't pile up dead handlers.
  const timer = (start, stop) => {
    if (signal.aborted) return null;
    let id = null;
    const cancel = () => stop(id);
    signal.addEventListener("abort", cancel, { once: true });
    id = start(() => signal.removeEventListener("abort", cancel));
    return id;
  };
  return {
    signal,
    get ended() { return signal.aborted; },
    get paused() { return isPaused(); },
    pause() { paused = true; },
    resume() { paused = false; },
    end: () => ctl.abort(),
    onEnd,
    listen(target, type, fn, opts) { if (!signal.aborted) target.addEventListener(type, fn, { ...(typeof opts === "boolean" ? { capture: opts } : opts), signal }); },
    every(ms, fn) { if (signal.aborted) return null; const id = setInterval(() => { if (!isPaused()) fn(); }, ms); onEnd(() => clearInterval(id)); return id; },
    after: (ms, fn) => timer((ran) => setTimeout(() => { ran(); fn(); }, ms), clearTimeout),
    frame: (fn) => timer((ran) => requestAnimationFrame((t) => { ran(); fn(t); }), cancelAnimationFrame),
    observe(obs) { onEnd(() => obs.disconnect()); return obs; },
    loop(fn, opts) { if (signal.aborted) return () => {}; const stop = frameLoop((t, dt) => { if (!isPaused()) fn(t, dt); }, opts); onEnd(stop); return stop; },
    whileVisible(el, fn, opts) { if (signal.aborted) return () => {}; const stop = frameWhileVisible(el, fn, opts); onEnd(stop); return stop; },
  };
}
// The page on screen now, for code that runs deep inside a page without the render arguments.
let page = null;
export const pageScope = () => page;
export function setPageScope(s) { page = s; }
export const isAbort = (e) => e?.name === "AbortError";

/** A screen whose code loads the first time it's opened:
 *   lazy(new URL("./x.js", import.meta.url), "x")
 * stands in for the function x from ./x.js (same arguments, returns a promise of its result).
 * If you've left the page by the time the code arrives (a slow connection), it does nothing:
 * nothing late draws over the page you went to. A failed load is tried again next time.
 * Loading needs more than import() (keeping the module, say)? Pass a function and its address:
 *   lazy(() => import("./x.js").then(keep), "x", new URL("./x.js", import.meta.url)) */
export function lazy(spec, name, url) {
  const load = typeof spec === "function" ? spec : () => import(String(spec));
  if (typeof spec !== "function") url = spec;
  let mod = null;
  const get = () => (mod ||= load().catch((e) => { mod = null; throw e; }));
  const fn = async (...args) => {
    const s = page;   // the page this was opened on
    const m = await get();
    if (s?.ended) return undefined;
    return m[name](...args);
  };
  fn.load = get;
  warmLater(url);
  return fn;
}
// The offline copy (web only). sw.js keeps every file the app has loaded, but lazy() screens load
// only when opened, so once the first page is up:
//   · main tabs (warmFirst: Finance) load for real, while the phone is idle, so they open at once;
//   · every other lazy screen's address goes to the service worker, which saves it, and the files
//     it imports, in its own thread: nothing is downloaded, parsed or run on this page for screens
//     you may never open (1.5 MB of games and tools).
// In the Android app every file is on the phone already (core/native): nothing to do.
// Not when the phone asks to save data.
const later = new Set(), firsts = new Set();
const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 5000 }) : setTimeout(fn, 300));
/** Keep this module in the offline copy without loading it: its address (new URL(…, import.meta.url)). */
export const warmLater = (url) => { if (url) later.add(String(url)); };
/** Load this one for real once the first page is up (a main tab, like Finance): a function that imports it. */
export const warmFirst = (load) => { firsts.add(load); };
let warming = false;
export function warmLazy() {
  if (warming || isNative || navigator.connection?.saveData) return;
  warming = true;
  const queue = [...firsts];
  const next = () => {
    const f = queue.shift();
    if (!f) return precache();
    f().catch(() => {}).finally(() => idle(next));
  };
  idle(next);
}
/** The module addresses the service worker is asked to keep (for tests and the curious). */
export const warmList = () => [...later];
async function precache() {
  const urls = [...later];
  if (!urls.length || !("serviceWorker" in navigator)) return;
  try {
    const sw = navigator.serviceWorker.controller || (await navigator.serviceWorker.ready).active;
    sw?.postMessage({ t: "precache", urls });
  } catch {}
}
