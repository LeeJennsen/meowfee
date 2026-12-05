// ui/primitives/states — the four states every view has: loading (skeleton the shape of the
// content), empty (one calm sentence and one action), error (inline, with Retry) and populated.
import { h } from "../../core/dom.js";
import { glyph } from "./icons.js";

/** A skeleton card: `lines` text lines (and an avatar circle) in warm paper. */
export function skeleton({ lines = 3, avatar = false, blocks = 0 } = {}) {
  return h("div.skel-card", { "aria-busy": "true", "aria-label": "Loading" },
    avatar ? h("div.row", h("span.skel.circle"), h("span.skel.line.mid", { style: { flex: "1" } })) : null,
    Array.from({ length: blocks }, () => h("span.skel.block")),
    Array.from({ length: lines }, (_, i) => h("span.skel.line" + (i === lines - 1 ? ".short" : i % 2 ? ".mid" : ""))));
}

/** Empty: what this place is for, and the one thing to do first. */
export function emptyState({ icon = "sparkle", title, text, action } = {}) {
  return h("div.empty-state",
    h("span.es-i", glyph(icon)), title ? h("h3", title) : null, text ? h("p", text) : null,
    action ? h("button.btn", { type: "button", onclick: action.onclick }, action.label) : null);
}

/** Error: says what didn't work, never blocks the page, one tap to try again. */
export function errorState({ text = "That didn't load.", onRetry } = {}) {
  return h("div.error-state", { role: "alert" }, h("span", text),
    onRetry ? h("button.btn.small.ghost", { type: "button", onclick: onRetry }, "Retry") : null);
}

/**
 * Show a skeleton, then whatever `load()` resolves to: rendered by `render(data)`, or the
 * empty state when `isEmpty(data)`, or an inline error with Retry.
 */
export function fourState(load, render, { skeletonOpts, isEmpty = (d) => Array.isArray(d) && !d.length, empty, errorText } = {}) {
  const box = h("div.four-state");
  const run = () => {
    box.replaceChildren(skeleton(skeletonOpts));
    Promise.resolve().then(load).then(
      (d) => box.replaceChildren(...[].concat(isEmpty(d) && empty ? emptyState(empty) : render(d)).filter(Boolean)),
      () => box.replaceChildren(errorState({ text: errorText, onRetry: run })));
  };
  run();
  return box;
}
