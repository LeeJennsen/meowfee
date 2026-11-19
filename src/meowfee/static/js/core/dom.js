// core/dom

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
