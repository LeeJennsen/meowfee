// core/charts
import { esc, fill, h, trustedHTML } from "./dom.js";

// ── charts ───
// Simple SVG bar chart: values [{label, a, b?}] (b = partner, optional)
export function bars(values, { max, fmt = (v) => v } = {}) {
  const top = max || Math.max(1, ...values.flatMap((v) => [v.a || 0, v.b || 0]));
  return h("div.bars", values.map((v) => h("div.b",
    h("small", v.a ? fmt(v.a) : ""),
    v.b !== undefined
      ? h("div.pair-b", h("i", { style: { height: `${(100 * (v.a || 0)) / top}%` } }), h("i.alt", { style: { height: `${(100 * (v.b || 0)) / top}%` } }))
      : h("i", { style: { height: `${(100 * (v.a || 0)) / top}%` } }),
    h("small", v.label))));
}

// Donut ring: parts [{value, color, label}]
export function donut(parts, centerText = "") {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  let acc = 0;
  const r = 50, c = 2 * Math.PI * r;
  const svg = `<svg viewBox="0 0 120 120" class="ring"><circle cx="60" cy="60" r="${r}" fill="none" stroke="var(--bg-2)" stroke-width="14"/>` +
    parts.map((p) => {
      const len = (p.value / total) * c;
      const s = `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${p.color}" stroke-width="14" stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-acc}" transform="rotate(-90 60 60)"/>`;
      acc += len;
      return s;
    }).join("") +
    `<text x="60" y="66" text-anchor="middle" font-weight="800" font-size="15" fill="var(--ink)">${esc(centerText)}</text></svg>`;
  return trustedHTML("div", svg);   // built from constants and numbers; centre text goes through esc()
}

export const PALETTE = ["#f0679a", "#e8a25e", "#6fb886", "#7c9cf0", "#b28ee0", "#ff8a7a", "#8b5e4a", "#ffb74d", "#5bc0be", "#d97ab8"];
