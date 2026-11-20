// core/transfer — a small tray pinned to the top of the screen that shows uploads and imports
// while they run (name, percent, progress bar). It lives outside the page, so a transfer keeps
// going and keeps showing its progress when you move to another screen.
import { h } from "./dom.js";

let tray = null;
const active = new Set();

function ensureTray() {
  if (tray?.isConnected) return tray;
  tray = h("div.transfer-tray", { role: "region", "aria-label": "Uploads in progress", "aria-live": "polite" });
  document.body.append(tray);
  return tray;
}

// Start showing a transfer. Returns { progress(0-100|null), done(text?), fail(text?) }.
// progress(null) = unknown length: the bar just keeps moving (e.g. the server is reading the file).
export function trackTransfer(label, { note = "Uploading" } = {}) {
  const bar = h("i", { style: "width:4%" });
  const pct = h("span.tt-pct", "0%");
  const sub = h("small.tt-sub", note);
  const meter = h("div.progress", { role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": 0 }, bar);
  const el = h("div.transfer", h("div.tt-top", h("b.tt-name", label), pct), meter, sub);
  ensureTray().append(el);
  const item = {};
  active.add(item);
  let closed = false;
  const close = (ms) => {
    if (closed) return;
    closed = true; active.delete(item);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => { el.remove(); if (!tray.children.length) tray.remove(); }, 250); }, ms);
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
    done(text = "Done") { if (closed) return; el.classList.add("ok"); meter.classList.remove("busy"); bar.style.width = "100%"; pct.textContent = "✓"; sub.textContent = text; close(1800); },
    fail(text = "Didn't work") { if (closed) return; el.classList.add("bad"); meter.classList.remove("busy"); pct.textContent = "!"; sub.textContent = text; close(4000); },
  };
}

// Leaving or closing the page mid-upload would lose it: ask first.
window.addEventListener("beforeunload", (e) => { if (active.size) { e.preventDefault(); e.returnValue = ""; } });
