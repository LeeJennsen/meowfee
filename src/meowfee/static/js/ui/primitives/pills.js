// ui/primitives/pills — small rounded choices: filter pills (with ×), wallet pills, chips.
import { h } from "../../core/dom.js";

/** One pill. `pressed` makes it a toggle; `onRemove` adds a × (an active filter). */
export function pill(label, { pressed, onclick, onRemove, value, title } = {}) {
  return h("button.pill" + (pressed ? ".on" : ""), {
    type: "button", "aria-pressed": pressed == null ? null : String(!!pressed), onclick, title, "data-value": value,
  }, h("span", label), onRemove ? h("span.pill-x", { "aria-label": `Remove ${label}`, onclick: (e) => { e.stopPropagation(); onRemove(); } }, "×") : null);
}

/** A row of pills that scrolls sideways: one choice (`value`) or several (`values`). */
export function pills(options, { value, values, onPick, label = "Filter" } = {}) {
  return h("div.pills", { role: "group", "aria-label": label },
    options.map(([v, l]) => pill(l, { pressed: values ? values.includes(v) : v === value, value: v, onclick: () => onPick?.(v) })));
}
