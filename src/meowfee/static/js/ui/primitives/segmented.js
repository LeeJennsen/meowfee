// ui/primitives/segmented — 2–5 views of the same thing, with a pill that slides to the choice
// (220ms). A radio group: arrow keys move the choice. options: [[value, label, icon?], …]
import { h } from "../../core/dom.js";
import { glyph } from "./icons.js";

let refocus = null;

export function segmented(options, value, onChange, { label = "View", small = false, cls = "" } = {}) {
  const ind = h("span.seg-ind", { "aria-hidden": "true" });
  const place = () => {
    const b = el.querySelector('[aria-checked="true"]');
    if (!b || !b.offsetWidth) return;
    ind.style.width = `${b.offsetWidth}px`;
    ind.style.transform = `translateX(${b.offsetLeft}px)`;
  };
  const pick = (v) => {
    if (v === value) return;
    value = v;
    el.querySelectorAll(".k-seg-b").forEach((b, i) => { const on = options[i][0] === v; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; });
    place();
    onChange(v);
  };
  const onKey = (e) => {
    const i = options.findIndex(([v]) => v === value);
    const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    refocus = label;
    pick(options[(to + options.length) % options.length][0]);
    el.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
  };
  const el = h("div.k-seg.seg" + (options.length > 5 ? ".scroll" : "") + (small ? ".small" : "") + (cls ? "." + cls : ""),
    { role: "radiogroup", "aria-label": label, onkeydown: onKey }, ind,
    options.map(([v, l, ic]) => h("button.k-seg-b", {
      type: "button", role: "radio", "aria-checked": String(v === value), tabindex: v === value ? "0" : "-1", onclick: () => pick(v),
    }, ic ? glyph(ic) : null, h("span", l))));
  // Measure once it's on screen (and again if it changes size).
  new ResizeObserver(place).observe(el);
  if (refocus === label) requestAnimationFrame(() => { refocus = null; el.querySelector("[aria-checked=true]")?.focus({ preventScroll: true }); });
  return el;
}
