// ui/primitives/toast — short notes at the bottom, above the tab bar. undoToast() is the
// 4-second "Deleted · Undo" that replaces "are you sure?" boxes, with a ring counting down.
import { h } from "../../core/dom.js";

export const UNDO_MS = 4000;

/** `action`: { label, fn } adds a button and keeps the toast up longer. */
export function toast(text, { big = false, ms = 2600, action } = {}) {
  const t = h("div.toast" + (big ? ".big" : "") + (action ? ".has-action" : ""), { role: "status" }, text,
    action ? h("button.toast-act", { onclick: () => { t.remove(); action.fn(); } }, action.label) : null);
  document.getElementById("toasts")?.append(t);
  setTimeout(() => t.remove(), action ? Math.max(ms, 6000) : ms);
  return t;
}

/** "Deleted · Undo" for 4 seconds. Resolves true if Undo was pressed. */
export function undoToast(text, onUndo, { ms = UNDO_MS } = {}) {
  return new Promise((resolve) => {
    const ring = h("span.toast-timer", { "aria-hidden": "true" });
    ring.innerHTML = '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>';
    const t = h("div.toast.has-action", { role: "status", style: { "--undo-ms": `${ms}ms` } }, ring, h("span", text),
      h("button.toast-act", { onclick: () => { clearTimeout(timer); t.remove(); resolve(true); onUndo?.(); } }, "Undo"));
    document.getElementById("toasts")?.append(t);
    const timer = setTimeout(() => { t.remove(); resolve(false); }, ms);
  });
}
