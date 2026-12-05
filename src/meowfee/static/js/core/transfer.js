// core/transfer — a small tray pinned to the top of the screen that shows uploads and imports
// while they run (name, percent, progress bar). It lives outside the page (in the toast layer),
// so a transfer keeps going and keeps showing its progress when you move to another screen.
import { h } from "./dom.js";
import { plainIcon } from "../ui/primitives/icons.js";

let tray = null;
const active = new Set();

// The tray sits at the top of the toast layer, so toasts stack under it instead of on top of it.
function ensureTray() {
  if (tray?.isConnected) return tray;
  tray = h("div.transfer-tray", { role: "region", "aria-label": "Uploads", "aria-live": "polite" });
  const host = document.getElementById("toasts");
  host ? host.prepend(tray) : document.body.append(tray);
  return tray;
}

// Start showing a transfer. Returns { progress(0-100|null, text?), done(text?), fail(text?) }.
// progress(null) = unknown length: the bar just keeps moving (e.g. the server is reading the file).
// Every transfer must end with done() or fail(); both remove the card after a moment.
export function trackTransfer(label, { note = "Uploading…" } = {}) {
  const bar = h("i", { style: "width:4%" });
  const pct = h("span.tt-pct", "0%");
  const sub = h("small.tt-sub", note);
  const meter = h("div.progress", { role: "progressbar", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": 0 }, bar);
  // Hiding only tucks the card away (so it never blocks the top bar on a phone): the upload goes on.
  const hide = h("button.tt-hide", { type: "button", "aria-label": "Hide (keeps uploading)", title: "Hide (keeps uploading)", onclick: () => remove() }, plainIcon("close"));
  const el = h("div.transfer", h("div.tt-top", h("b.tt-name", label), pct, hide), meter, sub);
  ensureTray().append(el);
  const item = {};
  active.add(item);
  let closed = false, timer = 0;
  const remove = () => {
    clearTimeout(timer);
    el.classList.add("out");
    setTimeout(() => { el.remove(); if (tray && !tray.children.length) { tray.remove(); tray = null; } }, 250);
  };
  const close = (ms) => {
    if (closed) return;
    closed = true; active.delete(item);
    timer = setTimeout(remove, ms);
  };
  const end = (cls, mark, text) => {
    el.classList.add(cls); meter.classList.remove("busy"); meter.setAttribute("aria-valuenow", 100);
    bar.style.width = "100%"; pct.replaceChildren(plainIcon(mark)); sub.textContent = text;
  };
  return {
    progress(p, text) {
      if (closed) return;
      if (p == null) { meter.classList.add("busy"); pct.textContent = ""; meter.removeAttribute("aria-valuenow"); bar.style.width = "100%"; }
      else {
        meter.classList.remove("busy");
        const v = Math.max(0, Math.min(100, Math.round(p)));
        bar.style.width = Math.max(4, v) + "%"; pct.textContent = v + "%"; meter.setAttribute("aria-valuenow", v);
      }
      if (text) sub.textContent = text;
    },
    done(text = "Done") { if (closed) return; end("ok", "check", text); close(1800); },
    fail(text = "Didn't work") { if (closed) return; end("bad", "alert", text); close(5000); },
  };
}

// Leaving or closing the page mid-upload would lose it: ask first.
window.addEventListener("beforeunload", (e) => { if (active.size) { e.preventDefault(); e.returnValue = ""; } });
