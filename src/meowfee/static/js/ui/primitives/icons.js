// ui/primitives/icons — Meowfee's one icon set, drawn for this app (no third-party paths).
// Grid: 24×24, live area 2–22, stroke 1.6 = currentColor, round caps and joins, everywhere:
// tabs, rail, buttons, rows, categories, pets.
// Shapes marked class="f" get a soft fill in the "filled" variant (the active tab).
//
//   icon(name, { filled })   → <span class="i"><svg>…</svg></span>   (dock, top bar, buttons)
//   toolIcon(key, emoji)     → the icon for a tool / game / place (the emoji only when no
//                              drawing exists yet, e.g. a custom category's own emoji)
//   glyph(name), kicon(name) → the same icons in controls and list rows
//   petIcon(name)            → the pet area's icons
import { h } from "../../core/dom.js";

// ── little geometry helpers (keep hearts, flowers and stars identical everywhere) ──
const n = (v) => +v.toFixed(2);
// A heart w wide whose lobes start at y = top; it is 0.85·w tall.
function heart(cx, top, w, cls = "") {
  const r = w / 4, y = top + r;
  return `<path${cls} d="M${n(cx)} ${n(y)}A${n(r)} ${n(r)} 0 0 0 ${n(cx - 2 * r)} ${n(y)}C${n(cx - 2 * r)} ${n(y + 1.25 * r)} ${n(cx - 0.7 * r)} ${n(y + 1.9 * r)} ${n(cx)} ${n(y + 2.4 * r)}`
    + `C${n(cx + 0.7 * r)} ${n(y + 1.9 * r)} ${n(cx + 2 * r)} ${n(y + 1.25 * r)} ${n(cx + 2 * r)} ${n(y)}A${n(r)} ${n(r)} 0 0 0 ${n(cx)} ${n(y)}z"/>`;
}
// The outline of `k` round petals (radius rp) set d away from the centre.
function flower(cx, cy, k, d, rp) {
  const half = Math.PI / k;
  const t = d * Math.cos(half) - Math.sqrt(rp * rp - (d * Math.sin(half)) ** 2);   // notch between petals
  const pt = (a) => `${n(cx + t * Math.cos(a))} ${n(cy + t * Math.sin(a))}`;
  let p = `M${pt(-Math.PI / 2 - half)}`;
  for (let i = 0; i < k; i++) p += `A${rp} ${rp} 0 1 1 ${pt(-Math.PI / 2 + half + (2 * Math.PI * i) / k)}`;
  return `<path class="f" d="${p}z"/>`;
}
function star(cx, cy, R, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rad = i % 2 ? r : R;
    pts.push(`${n(cx + rad * Math.cos(a))} ${n(cy + rad * Math.sin(a))}`);
  }
  return `<path class="f" d="M${pts.join("L")}z"/>`;
}
const F = ' class="f"';
// A cog: `k` flat-topped teeth between radius r (root) and R (tip).
function gear(cx, cy, k, R, r) {
  const pts = [], step = (2 * Math.PI) / k, tw = step * 0.22, rw = step * 0.3;
  for (let i = 0; i < k; i++) {
    const a = -Math.PI / 2 + i * step;
    for (const [ang, rad] of [[a - rw, r], [a - tw, R], [a + tw, R], [a + rw, r]]) pts.push(`${n(cx + rad * Math.cos(ang))} ${n(cy + rad * Math.sin(ang))}`);
  }
  return `<path class="f" d="M${pts.join("L")}z"/>`;
}
const CAL = '<rect class="f" x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.8h17M8 3v3.6M16 3v3.6"/>';

const PATHS = {
  // ── places (dock, sidebar, top bar) ──
  home: '<path class="f" d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
  chat: '<path class="f" d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-8L6.5 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z"/><path d="M8 11h.01M12 11h.01M16 11h.01" stroke-width="2.6"/>',
  map: '<path class="f" d="M12 20.5s6.5-5.6 6.5-11a6.5 6.5 0 1 0-13 0c0 5.4 6.5 11 6.5 11z"/><circle cx="12" cy="9.5" r="2.4"/>',
  life: '<rect class="f" x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M8 14h3"/>',
  play: '<path class="f" d="M7.5 8.5h9a4.5 4.5 0 0 1 4.3 5.8l-.6 2a2.6 2.6 0 0 1-4.5.9L14.2 15H9.8l-1.5 2.2a2.6 2.6 0 0 1-4.5-.9l-.6-2A4.5 4.5 0 0 1 7.5 8.5z"/><path d="M8.5 11v3M7 12.5h3M15.5 12h.01M17 13.5h.01" />',
  pet: '<path class="f" d="M12 11.6c-3 0-5.6 2.9-5.6 5.4 0 1.7 1.2 2.7 2.7 2.7 1.3 0 1.8-.7 2.9-.7s1.6.7 2.9.7c1.5 0 2.7-1 2.7-2.7 0-2.5-2.6-5.4-5.6-5.4z"/><ellipse cx="5.6" cy="10.4" rx="1.8" ry="2.3"/><ellipse cx="9.3" cy="5.9" rx="1.8" ry="2.4"/><ellipse cx="14.7" cy="5.9" rx="1.8" ry="2.4"/><ellipse cx="18.4" cy="10.4" rx="1.8" ry="2.3"/>',
  search: '<circle class="f" cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
  bell: '<path class="f" d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2H5z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  settings: '<path d="M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9"/><circle class="f" cx="15" cy="7.5" r="2.2"/><circle class="f" cx="9" cy="16.5" r="2.2"/>',

  // ── Life tools ──
  weather: '<circle cx="8" cy="8.2" r="2.8"/><path d="M8 3.9V2.7M3.7 8.2H2.5M4.96 5.16l-.86-.86M11.04 5.16l.86-.86M4.96 11.24l-.86.86M12.3 8.2h1.2"/>'
    + '<path class="f" d="M9 20h8.5a3.5 3.5 0 0 0 .5-6.96A4.5 4.5 0 0 0 9.6 13.6 3.2 3.2 0 0 0 9 20z"/>',
  media: '<path class="f" d="M5.5 5.5h13a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z"/><path d="m10.2 9.3 4.6 2.7-4.6 2.7zM7 3.5v2M17 3.5v2M7 18.5v2M17 18.5v2"/>',
  news: '<path class="f" d="M6.5 4.5h12a1.5 1.5 0 0 1 1.5 1.5v12a2 2 0 0 1-2 2H6a2.5 2.5 0 0 1-2.5-2.5V8.5a1 1 0 0 1 1-1h2z"/><path d="M6.5 4.5v13a2 2 0 0 1-2 2M10 9h6M10 12.5h6M10 16h3.5"/>',
  outfit: '<path class="f" d="M9 3.8 4.2 6.2l-1.7 4.3 3 1.3L7 10.2v10.3h10V10.2l1.5 1.6 3-1.3-1.7-4.3L15 3.8a3 3 0 0 1-6 0z"/>',
  alarms: '<circle class="f" cx="12" cy="13" r="7"/><path d="M12 9.5V13l2.3 1.5M3.8 6.8l2.8-2.8M20.2 6.8l-2.8-2.8M7.2 18.6l-1.6 1.9M16.8 18.6l1.6 1.9"/>',
  insights: '<path d="M3.5 20.5h17"/><rect class="f" x="5" y="12" width="3.2" height="5.5" rx="1"/><rect class="f" x="10.4" y="5" width="3.2" height="12.5" rx="1"/><rect class="f" x="15.8" y="8.5" width="3.2" height="9" rx="1"/>',
  calendar: '<rect class="f" x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.8h17M8 3v3.6M16 3v3.6"/><path d="M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 17h.01M12 17h.01" stroke-width="2.4"/>',
  budget: '<path class="f" d="M4.5 7.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-12a2 2 0 0 1-2-2z"/><path d="M4.5 7.5V7a2 2 0 0 1 2-2h9.5a1 1 0 0 1 1 1v1.5M20 11.2h-3a1.8 1.8 0 0 0 0 3.6h3"/>',
  food: '<path class="f" d="M3.5 11.5h17a8.5 7.2 0 0 1-17 0z"/><path d="M9.5 20.5h5M12.5 9 18.5 3M15.5 9.8l5-4.6"/>',
  exercise: '<rect class="f" x="5" y="6.5" width="3.2" height="11" rx="1.3"/><rect class="f" x="15.8" y="6.5" width="3.2" height="11" rx="1.3"/><path d="M2.6 10v4M21.4 10v4M8.2 12h7.6"/>',
  sleep: '<path class="f" d="M19.5 14.6A8 8 0 1 1 9.4 4.5a8.4 8.4 0 0 0 10.1 10.1z"/><path d="M14.5 3h3.3l-3.3 3.6h3.3"/>',
  water: '<path class="f" d="M12 3.2s6.2 6.4 6.2 11.2a6.2 6.2 0 0 1-12.4 0C5.8 9.6 12 3.2 12 3.2z"/><path d="M9.2 14.6a2.8 2.8 0 0 0 2.3 2.7"/>',
  weight: '<rect class="f" x="3.5" y="4" width="17" height="16.5" rx="4"/><path d="M7.5 11a4.5 4.5 0 0 1 9 0zM12 11l1.7-2.4"/>',
  plan: '<circle class="f" cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><path d="M12 12l5-5M15.5 6.5v2h2"/>',
  health: '<g transform="rotate(-45 12 12)"><rect class="f" x="3.2" y="8.3" width="17.6" height="7.4" rx="3.7"/><path d="M12 8.3v7.4"/></g>',
  story: '<path class="f" d="M5 4.5h10.5a3 3 0 0 1 3 3v12H8a3 3 0 0 1-3-3z"/><path d="M5 16.5a3 3 0 0 1 3-3h10.5"/><path d="M11.8 7.4c-.9-.9-2.6-.3-2.6 1 0 1.4 2.6 3 2.6 3s2.6-1.6 2.6-3c0-1.3-1.7-1.9-2.6-1z"/>',
  period: '<circle class="f" cx="12" cy="12" r="3"/><path d="M12 9a3 3 0 1 1 3 3M15 12a3 3 0 1 1-3 3M12 15a3 3 0 1 1-3-3M9 12a3 3 0 1 1 3-3"/>',
  faq: '<circle class="f" cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 16.5h.01"/>',
  feedback: '<path class="f" d="M4.5 5.5h15a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 3.5V17.5h-1A1.5 1.5 0 0 1 3 16V7a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M12 8.5v4M12 15h.01"/>',
  facts: '<path class="f" d="M8.6 14.6A6.3 6.3 0 1 1 15.4 14.6c-.6.5-.9 1.1-.9 1.8v.6h-5v-.6c0-.7-.3-1.3-.9-1.8z"/><path d="M9.5 20.5h5M12 7v3.5M12 13h.01"/>',
  learn: '<path class="f" d="M2.5 9 12 4.5 21.5 9 12 13.5z"/><path d="M6.5 11v4.2c0 1.6 2.5 3.3 5.5 3.3s5.5-1.7 5.5-3.3V11M21.5 9v5.5"/>',
  calc: '<rect class="f" x="5" y="2.5" width="14" height="19" rx="2.5"/><rect x="7.8" y="5.3" width="8.4" height="3.6" rx=".8"/><path d="M8.6 12.5h.01M12 12.5h.01M15.4 12.5h.01M8.6 15.7h.01M12 15.7h.01M8.6 18.8h.01M12 18.8h.01" stroke-width="2.4"/><path d="M15.4 15.4v3.6"/>',
  calm: '<path class="f" d="M12 20.5c-4.4-2.3-7.5-5.6-7.5-9.4a4.1 4.1 0 0 1 7.5-2.3 4.1 4.1 0 0 1 7.5 2.3c0 3.8-3.1 7.1-7.5 9.4z"/><path d="M7.6 12.6h2.2l1.2-2.2 2 4.2 1.2-2h2.2"/>',
  family: '<circle class="f" cx="12" cy="5.5" r="2.2"/><circle class="f" cx="5.5" cy="18" r="2.2"/><circle class="f" cx="12" cy="18" r="2.2"/><circle class="f" cx="18.5" cy="18" r="2.2"/><path d="M12 7.7v8.1M5.5 15.8v-2.6h13v2.6"/>',
  library: '<rect class="f" x="3.5" y="4" width="4" height="16" rx="1"/><rect class="f" x="8.5" y="6" width="4" height="14" rx="1"/><path d="m14.2 6.6 3.8-1 3 13.6-3.8 1z"/>',
  video: '<rect class="f" x="2.8" y="6.5" width="12.7" height="11" rx="2.4"/><path d="m15.5 10.3 4.6-2.8a.6.6 0 0 1 .9.5v8a.6.6 0 0 1-.9.5l-4.6-2.8z"/>',
  videonote: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="m10.2 8.8 5 3.2-5 3.2z"/>',
  sticker: '<path class="f" d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v7l-6 6h-7a2 2 0 0 1-2-2z"/><path d="M19.5 13.5h-4a2 2 0 0 0-2 2v4M9 10h.01M15 10h.01M9.5 13.5c.8.7 1.6 1 2.5 1"/>',
  once: '<circle class="f" cx="12" cy="12" r="8.5" stroke-dasharray="3 2.2"/><path d="M10.6 9.3 12.4 8v8.2"/>',
  poll: '<rect class="f" x="4" y="11" width="3.6" height="8.5" rx="1"/><rect class="f" x="10.2" y="5" width="3.6" height="14.5" rx="1"/><rect class="f" x="16.4" y="8.5" width="3.6" height="11" rx="1"/>',
  screen: '<rect class="f" x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.5V20M12 13V8.2M9.8 10.2 12 8l2.2 2.2"/>',
  apps: '<rect class="f" x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><path d="M17 13.5v7M13.5 17h7"/>',
  devices: '<rect class="f" x="7" y="6" width="10" height="12" rx="3"/><path d="M9 6V3.5h6V6M9 18v2.5h6V18M12 9.5v3l1.8 1.2"/>',
  diary: '<rect class="f" x="4.5" y="3.5" width="15" height="17" rx="1.8"/><path d="M8 3.5v17M13 3.5v6.2l1.8-1.3 1.8 1.3V3.5"/>',
  memos: '<path class="f" d="M5.5 4h13A1.5 1.5 0 0 1 20 5.5v9L14.5 20h-9A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4z"/><path d="M20 14.5h-4a1.5 1.5 0 0 0-1.5 1.5v4M8 9h8M8 12.5h4.5"/>',
  lists: '<path d="M11 6.5h9M11 12h9M11 17.5h9M3.6 6.6l1.5 1.5 2.6-3M3.6 12.1l1.5 1.5 2.6-3"/><rect class="f" x="3.6" y="15.5" width="4" height="4" rx="1"/>',
  photos: '<rect class="f" x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="15.5" cy="9.2" r="1.6"/><path d="M3.5 16.5l4.8-4.8 4 4 2.2-2.2 6 5.2"/>',
  moods: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="M9 10h.01M15 10h.01" stroke-width="2.6"/><path d="M8.5 14.2a4 4 0 0 0 7 0"/>',
  countdowns: '<path d="M6.5 3.5h11M6.5 20.5h11"/><path class="f" d="M8 3.5v2.6a4.5 4.5 0 0 0 1.6 3.4L12 12l2.4-2.5A4.5 4.5 0 0 0 16 6.1V3.5M8 20.5v-2.6a4.5 4.5 0 0 1 1.6-3.4L12 12l2.4 2.5a4.5 4.5 0 0 1 1.6 3.4v2.6z"/>',
  letters: '<rect class="f" x="3" y="5" width="18" height="14" rx="2.2"/><path d="M3.6 6.6 12 11.2l8.4-4.6"/>' + heart(12, 13, 5.2),
  habits: '<path class="f" d="M12 21c-3.6 0-6.5-2.7-6.5-6.3 0-3.4 2.3-5.4 3.6-7.7.3 1.7 1.2 2.9 2.4 3.4.8-3.6 2.1-5.8 4.1-7.4.1 3.3 3.9 5.6 3.9 11.2 0 3.9-2.9 6.8-6.5 6.8z"/><path d="M12 21a2.6 2.6 0 0 1-2.6-2.6c0-1.9 1.4-2.9 2.6-4.6 1.2 1.7 2.6 2.7 2.6 4.6A2.6 2.6 0 0 1 12 21z"/>',
  wishes: '<rect class="f" x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7M12 8v12.5"/><path d="M12 8C10.6 5 7.2 3.9 7.2 6.1 7.2 7.4 9.2 8 12 8zM12 8c1.4-3 4.8-4.1 4.8-1.9 0 1.3-2 1.9-4.8 1.9z"/>',

  // ── games ──
  watch: '<rect class="f" x="3" y="4.5" width="18" height="12.5" rx="2.5"/><path d="M10.5 8.4v4.7l3.9-2.35z"/><path d="M9 20.5h6"/>',
  ttt: '<path d="M9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16"/>',
  c4: '<rect class="f" x="3.5" y="4" width="17" height="14.5" rx="2.5"/><path d="M5.5 18.5v2M18.5 18.5v2"/><circle cx="8.2" cy="8.8" r="1.5"/><circle cx="12" cy="8.8" r="1.5"/><circle cx="15.8" cy="8.8" r="1.5"/><circle cx="8.2" cy="13.6" r="1.5"/><circle cx="12" cy="13.6" r="1.5"/><circle cx="15.8" cy="13.6" r="1.5"/>',
  draw: '<path class="f" d="M12 3.5a8.5 8.5 0 0 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.4-1.3-1.6-1.3-2.8 0-.9.7-1.5 1.6-1.5h2.2a4.2 4.2 0 0 0 4.2-4.2c0-3.8-3.8-6.8-8.5-6.8z"/><path d="M7.8 12h.01M9.3 8h.01M13.6 7.2h.01" stroke-width="2.6"/>',
  memory: '<path d="M5.5 16V5a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 16.5 5"/><rect class="f" x="8.5" y="6.5" width="11" height="14" rx="2"/>' + heart(14, 11.2, 5),
  wyr: '<path d="M12 21v-7.5M12 13.5 6.5 8M12 13.5 17.5 8M6.5 8v4M6.5 8h4M17.5 8v4M17.5 8h-4"/>',
  cards: '<rect class="f" x="5" y="3.5" width="14" height="17" rx="2.2"/><path d="M9.8 9.6a2.2 2.2 0 1 1 3.1 2c-.6.3-.9.8-.9 1.4v.5"/><path d="M12 16.6h.01" stroke-width="2.6"/>',
  rps: '<circle class="f" cx="6.5" cy="6.8" r="2.6"/><circle class="f" cx="6.5" cy="17.2" r="2.6"/><path d="M8.7 8.3 20 16.5M8.7 15.7 20 7.5"/>',
  word: '<path d="M3.5 18.5 7.6 6.5l4.1 12M5 14.5h5.2"/><path d="M14.8 9.2a2.6 2.6 0 1 1 3.7 2.4c-.7.3-1 .9-1 1.5v.7"/><path d="M17.5 17.8h.01" stroke-width="2.6"/>',
  chess: '<circle class="f" cx="12" cy="6.3" r="2.5"/><path class="f" d="M9.6 10.2h4.8l1.4 6.8H8.2z"/><path d="M8.6 10.2h6.8M6.5 20.5h11M7.4 17h9.2v3.5H7.4z"/>',
  checkers: '<ellipse class="f" cx="12" cy="8.5" rx="7.5" ry="3"/><path d="M4.5 8.5v3c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-3M4.5 11.5v3.5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-3.5"/>',
  reversi: '<circle class="f" cx="8.6" cy="12" r="5.6"/><circle cx="15.4" cy="12" r="5.6"/>',
  gomoku: '<path d="M3.5 4.5h17M3.5 19.5h17"/><circle class="f" cx="4.6" cy="12" r="1.7"/><circle class="f" cx="8.3" cy="12" r="1.7"/><circle class="f" cx="12" cy="12" r="1.7"/><circle class="f" cx="15.7" cy="12" r="1.7"/><circle class="f" cx="19.4" cy="12" r="1.7"/>',
  dots: '<path class="f" d="M5 5h7v7H5z"/><path d="M5 5h.01M12 5h.01M19 5h.01M5 12h.01M12 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01" stroke-width="2.8"/>',
  congkak: '<path class="f" d="M2.5 10h19l-1.8 5.6a2.2 2.2 0 0 1-2.1 1.5H6.4a2.2 2.2 0 0 1-2.1-1.5z"/><circle cx="8" cy="13.4" r="1.1"/><circle cx="12" cy="13.4" r="1.1"/><circle cx="16" cy="13.4" r="1.1"/><path d="M9 6.8h.01M12 5.8h.01M15 6.8h.01" stroke-width="2.6"/>',
  battleship: '<path class="f" d="M3 13h18l-2.6 5H5.6z"/><path d="M7 13V9.8h8.5V13M11 9.8V5.5l4 1.8-4 1.6M2.5 21c1.6 0 1.6-.9 3.2-.9s1.6.9 3.2.9 1.6-.9 3.2-.9 1.6.9 3.2.9 1.6-.9 3.2-.9 1.6.9 3.2.9"/>',
  snakes: '<path d="M16.8 5.2c-2.3-1.4-6.3-.9-6.5 1.8-.2 2.9 6.4 3.1 6.1 6.9-.3 3.6-6.8 3.9-9.9 1.6"/><path d="M6.5 15.5 4.2 17l2.6 1"/><circle class="f" cx="18" cy="6.2" r="1.9"/>',
  ludo: '<path class="f" d="M9 3.5h6V9h5.5v6H15v5.5H9V15H3.5V9H9z"/><path d="M12 3.5V9M12 15v5.5M3.5 12H9M15 12h5.5"/><circle cx="12" cy="12" r="1.4"/>',
  scramble: '<rect class="f" x="3" y="3.5" width="8" height="8" rx="1.8"/><rect class="f" x="13" y="12.5" width="8" height="8" rx="1.8"/><path d="M14 4.5h3.5a2 2 0 0 1 2 2V9M10 19.5H6.5a2 2 0 0 1-2-2V15M17.5 7.5l2 2 2-2M6.5 16.5l-2-2-2 2"/>',
  trivia: '<path class="f" d="M5 16a7 7 0 0 1 14 0z"/><path d="M3.5 16h17v3.5h-17zM12 8.8V6.5M8.6 5.3 7.6 3.8M15.4 5.3l1-1.5"/>',
  sudoku: '<rect class="f" x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17"/><path d="M6.4 6.4h.01M17.6 12h.01M12 17.6h.01" stroke-width="2.6"/>',
  g2048: '<rect class="f" x="3.5" y="3.5" width="7.5" height="7.5" rx="1.8"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="1.8"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="1.8"/><rect class="f" x="13" y="13" width="7.5" height="7.5" rx="1.8"/><path d="M15.5 7.2h2.5M5.9 16.7h2.6"/>',
  mines: '<circle class="f" cx="10.5" cy="13.5" r="6.5"/><path d="M15.2 8.8 17.6 6.4M18.8 3.6v1.6M21.2 6h-1.6M20.6 4.2l-1.1 1.1M8 11a2.8 2.8 0 0 1 2.5-1.5"/>',

  // ── chat bar ──
  attach: '<path d="m19.5 11.5-7.2 7.2a4.5 4.5 0 0 1-6.4-6.4l7.6-7.6a3 3 0 0 1 4.2 4.2l-7.5 7.5a1.5 1.5 0 0 1-2.1-2.1l6.9-6.9"/>',
  camera: '<path class="f" d="M4.5 7.5h3L9 5h6l1.5 2.5h3a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.4"/>',
  phone: '<path class="f" d="M6.5 3.8h2.8l1.5 4-2 1.4a11 11 0 0 0 5 5l1.4-2 4 1.5v2.8a1.8 1.8 0 0 1-1.9 1.8A15.5 15.5 0 0 1 4.7 5.7 1.8 1.8 0 0 1 6.5 3.8z"/>',

  // ── actions ──
  add: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path class="f" d="M4.2 19.8l.9-4.5L15.6 4.8a1.6 1.6 0 0 1 2.3 0l1.3 1.3a1.6 1.6 0 0 1 0 2.3L8.7 18.9z"/><path d="M13.6 6.8l3.6 3.6"/>',
  delete: '<path d="M4.5 6.5h15M9.5 6.5V4.5h5v2"/><path class="f" d="M6.5 6.5l.9 12.2A1.5 1.5 0 0 0 8.9 20h6.2a1.5 1.5 0 0 0 1.5-1.3l.9-12.2"/><path d="M10.2 10.5v6M13.8 10.5v6"/>',
  share: '<path d="M12 14.5V3.5M8 7.5l4-4 4 4"/><path class="f" d="M8.5 10.5h-2A1.5 1.5 0 0 0 5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7a1.5 1.5 0 0 0-1.5-1.5h-2"/>',
  lock: '<rect class="f" x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2"/>',
  unlock: '<rect class="f" x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V8a4 4 0 0 1 7.6-1.7M12 14.5v2"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  more: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="2.8"/>',
  pin: '<path class="f" d="M9 3.5h6M10 3.5v5L7 12v1.5h10V12l-3-3.5v-5"/><path d="M12 13.5v7"/>',
  star: star(12, 12.4, 9, 4),
  heart: heart(12, 5, 17, F),
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  chevron: '<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>',
  "chevron-down": '<path d="m5.5 9.5 6.5 6.5 6.5-6.5"/>',
  "chevron-up": '<path d="m5.5 14.5 6.5-6.5 6.5 6.5"/>',
  undo: '<path d="M9 14 4.5 9.5 9 5"/><path d="M4.5 9.5H15a5 5 0 0 1 0 10h-3"/>',
  repeat: '<path d="M4 12v-1.5A3.5 3.5 0 0 1 7.5 7H19l-3-3M20 12v1.5a3.5 3.5 0 0 1-3.5 3.5H5l3 3"/>',
  swap: '<path d="M4 8.5h15l-3.5-3.5M20 15.5H5l3.5 3.5"/>',
  income: '<path d="M12 3.5v12M6.5 10 12 15.5 17.5 10"/><path class="f" d="M4.5 17.5v1.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-1.5"/>',
  expense: '<path d="M12 15.5v-12M6.5 9 12 3.5 17.5 9"/><path class="f" d="M4.5 17.5v1.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-1.5"/>',
  download: '<path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5"/><path class="f" d="M4 15v3.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V15"/>',
  filter: '<path class="f" d="M4 5h16l-6.2 7.6v5.9L10.2 20v-7.4z"/>',
  info: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><path d="M12 7.8h.01" stroke-width="2.6"/>',
  alert: '<path class="f" d="M10.3 4.9a2 2 0 0 1 3.4 0l7.1 12.6a2 2 0 0 1-1.7 3H4.9a2 2 0 0 1-1.7-3z"/><path d="M12 9.5v4.5"/><path d="M12 17h.01" stroke-width="2.6"/>',
  bulb: '<path class="f" d="M8.6 15.6A6.3 6.3 0 1 1 15.4 15.6c-.6.5-.9 1.1-.9 1.8v.1h-5v-.1c0-.7-.3-1.3-.9-1.8z"/><path d="M9.5 20.5h5"/>',
  sparkle: '<path class="f" d="M12 3.5c.8 4.6 3.9 7.7 8.5 8.5-4.6.8-7.7 3.9-8.5 8.5-.8-4.6-3.9-7.7-8.5-8.5 4.6-.8 7.7-3.9 8.5-8.5z"/>',
  globe: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.3 3.8 5.2 3.8 8.5s-1.2 6.2-3.8 8.5c-2.6-2.3-3.8-5.2-3.8-8.5S9.4 5.8 12 3.5z"/>',
  stopwatch: '<circle class="f" cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M10 3h4M18.2 6.8l1.3-1.3"/>',
  list: '<rect class="f" x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 12.5h8M8 16h5"/>',
  dice: '<rect class="f" x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" stroke-width="2.6"/>',
  refresh: '<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19.5 4.5V8H16"/>',
  book: '<path class="f" d="M5 4.5h5.5A2.5 2.5 0 0 1 13 7v12.5a2 2 0 0 0-2-2H5z"/><path d="M19 4.5h-3.5A2.5 2.5 0 0 0 13 7v12.5a2 2 0 0 1 2-2h4z"/>',
  leave: '<path class="f" d="M13.5 4.5h-7a1.5 1.5 0 0 0-1.5 1.5v12a1.5 1.5 0 0 0 1.5 1.5h7"/><path d="M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5"/>',
  hangup: '<path class="f" d="M3 14.2c5.4-4 12.6-4 18 0l-1.7 2.6-3.4-1.5v-2.2a10 10 0 0 0-7.8 0v2.2l-3.4 1.5z"/>',
  micoff: '<rect class="f" x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7M4 4l16 16"/>',
  mic: '<rect class="f" x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  school: '<path class="f" d="M2.5 9.5 12 5l9.5 4.5L12 14z"/><path d="M6.5 11.5v4.2c1.6 1.4 3.4 2.1 5.5 2.1s3.9-.7 5.5-2.1v-4.2M21.5 9.5v5"/>',
  focus: '<circle class="f" cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12h.01" stroke-width="2.6"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l2.8-2.8a4.5 4.5 0 0 0-6.4-6.4L11.5 6"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-2.8 2.8a4.5 4.5 0 0 0 6.4 6.4l1.3-1.2"/>',
  bookmark: '<path d="M7 4.5h10a1 1 0 0 1 1 1V20l-6-4-6 4V5.5a1 1 0 0 1 1-1z"/>',
  tree: '<rect class="f" x="9" y="3" width="6" height="4.5" rx="1.2"/><rect x="3" y="16.5" width="6" height="4.5" rx="1.2"/><rect x="15" y="16.5" width="6" height="4.5" rx="1.2"/><path d="M12 7.5V12M6 16.5V12h12v4.5"/>',
  film: '<rect class="f" x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M7.5 5v14M16.5 5v14M3.5 9.5h4M3.5 14.5h4M16.5 9.5h4M16.5 14.5h4"/>',
  music: '<path d="M9 18V6l10-2v12"/><circle class="f" cx="6.5" cy="18" r="2.5"/><circle class="f" cx="16.5" cy="16" r="2.5"/>',
  radio: '<rect class="f" x="3.5" y="8" width="17" height="12" rx="2.5"/><path d="m7 8 9.5-4.5"/><circle cx="9" cy="14" r="2.6"/><path d="M15 12.5h2.5M15 15.5h2.5"/>',
  headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect class="f" x="3.5" y="14" width="4.5" height="6.5" rx="1.8"/><rect class="f" x="16" y="14" width="4.5" height="6.5" rx="1.8"/>',
  rooms: '<rect class="f" x="3.5" y="5" width="17" height="11" rx="2.5"/><path d="M8.5 20h7M12 16v4"/><path d="m10.5 8.5 4 2-4 2z"/>',
  updates: '<path class="f" d="M4 10v4h3l8 4.5v-13L7 10z"/><path d="M18 9.5a3.5 3.5 0 0 1 0 5M7 14l1.2 5h2.3l-1-5"/>',
  megaphone: '<path class="f" d="M4 10v4h3l8 4.5v-13L7 10z"/><path d="M18 9.5a3.5 3.5 0 0 1 0 5M7 14l1.2 5h2.3l-1-5"/>',
  chart: '<path d="M4 4.5V19.5h16"/><path class="f" d="M7.5 16v-4M11.5 16V8M15.5 16v-6"/>',
  clock: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  user: '<circle class="f" cx="12" cy="8" r="3.8"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  community: '<circle class="f" cx="12" cy="7" r="2.8"/><circle cx="5.5" cy="10" r="2.2"/><circle cx="18.5" cy="10" r="2.2"/><path d="M7.2 19.5a4.8 4.8 0 0 1 9.6 0"/><path d="M2.5 18.5a3.2 3.2 0 0 1 4.6-2.9M21.5 18.5a3.2 3.2 0 0 0-4.6-2.9"/>',
  friends: '<circle class="f" cx="9" cy="8.5" r="3.3"/><path d="M2.8 19.5a6.2 6.2 0 0 1 12.4 0"/><path d="M15.2 5.4a3.3 3.3 0 0 1 0 6.2M17.4 13.9a6.2 6.2 0 0 1 3.8 5.6"/>',
  users: '<circle class="f" cx="9" cy="8.5" r="3.3"/><path d="M2.8 19.5a6.2 6.2 0 0 1 12.4 0"/><path d="M15.2 5.4a3.3 3.3 0 0 1 0 6.2M17.4 13.9a6.2 6.2 0 0 1 3.8 5.6"/>',
  grid: '<rect class="f" x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect class="f" x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
  gear: gear(12, 12, 8, 9.2, 6.9) + '<circle cx="12" cy="12" r="2.6"/>',
  doc: '<path class="f" d="M6.5 3.5h8l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M14.5 3.5V8H19M8.5 12.5h7M8.5 16h5"/>',
  cup: '<path class="f" d="M5 8.5h11V14a4.5 4.5 0 0 1-4.5 4.5h-2A4.5 4.5 0 0 1 5 14z"/><path d="M16 10.5h1.2a2.5 2.5 0 0 1 0 5H16M8.2 3.5v2.5M12 3.5v2.5M4 21h13"/>',
  glass: '<path class="f" d="M6 4h12l-1.6 15.1a1.6 1.6 0 0 1-1.6 1.4H9.2a1.6 1.6 0 0 1-1.6-1.4z"/><path d="M6.6 9.5h10.8"/>',

  // ── Life extras ──
  sun: '<circle class="f" cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  thermo: '<path class="f" d="M10 14.2V5a2 2 0 0 1 4 0v9.2a4 4 0 1 1-4 0z"/><path d="M12 9.5V16"/>',
  slideshow: '<rect class="f" x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M10 9v6l5-3z"/>',

  // ── money ──
  overview: '<rect class="f" x="3.5" y="3.5" width="7.5" height="9" rx="1.8"/><rect x="13" y="3.5" width="7.5" height="5.5" rx="1.8"/><rect x="3.5" y="14.5" width="7.5" height="6" rx="1.8"/><rect class="f" x="13" y="11" width="7.5" height="9.5" rx="1.8"/>',
  receipt: '<path class="f" d="M6 3.5h12v17l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>',
  bank: '<path class="f" d="M3.5 9.5 12 4l8.5 5.5z"/><path d="M6 9.5v7.5M10 9.5v7.5M14 9.5v7.5M18 9.5v7.5M4.5 17h15M3.5 20.5h17"/>',
  chain: '<g transform="rotate(-45 12 12)"><rect class="f" x="2.5" y="9" width="10.5" height="6" rx="3"/><rect x="11" y="9" width="10.5" height="6" rx="3"/></g>',
  compass: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1z"/>',
  forecast: '<circle class="f" cx="12" cy="10.5" r="6.5"/><path d="M6.8 20.5h10.4l-1.6-3.4H8.4z"/><path d="M9.3 8.7a3 3 0 0 1 2.4-1.9"/>',
  envelope: '<rect class="f" x="3" y="5.5" width="18" height="13" rx="2.2"/><path d="m3.6 7.2 8.4 6 8.4-6"/>',
  target: '<circle class="f" cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  calculator: '<rect class="f" x="5" y="3" width="14" height="18" rx="2.2"/><rect x="8" y="6" width="8" height="3.5" rx=".8"/><path d="M8.6 13h.01M12 13h.01M15.4 13h.01M8.6 16.8h.01M12 16.8h.01M15.4 16.8h.01" stroke-width="2.4"/>',
  fees: '<circle class="f" cx="10.5" cy="10.5" r="6.5"/><path d="m15.3 15.3 5 5"/><path d="M10.5 7.2v6.6M12.4 8.6H9.8a1.2 1.2 0 0 0 0 2.4h1.4a1.2 1.2 0 0 1 0 2.4H8.6"/>',
  live: '<circle class="f" cx="12" cy="12" r="2.2"/><path d="M8.3 8.3a5.2 5.2 0 0 0 0 7.4M15.7 8.3a5.2 5.2 0 0 1 0 7.4M5.5 5.5a9.2 9.2 0 0 0 0 13M18.5 5.5a9.2 9.2 0 0 1 0 13"/>',
  trending: '<path class="f" d="M3.5 17.5 9 12l3.5 3.5 7.5-7.5v12.5H3.5z" stroke="none"/><path d="M3.5 17.5 9 12l3.5 3.5 7.5-7.5"/><path d="M15 8h5v5"/>',
  briefcase: '<rect class="f" x="3.5" y="7.5" width="17" height="12.5" rx="2.2"/><path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3.5 12.8h17M12 11.6v2.4"/>',
  report: '<rect class="f" x="4" y="3.5" width="16" height="17" rx="2.2"/><path d="M8 16.5v-3M12 16.5V8M16 16.5v-5.5"/>',
  sprout: '<path d="M12 20.5V11.5"/><path class="f" d="M12 12.5C12 8.5 9.6 6 5 6c0 4 2.4 6.5 7 6.5zM12 10.5c0-3.6 2.2-5.8 6.8-5.8 0 3.6-2.2 5.8-6.8 5.8z"/><path d="M7.5 20.5h9"/>',
  bills: CAL + '<path d="M9.2 15.4a2.9 2.9 0 0 1 5.2-1.7M14.8 15.2a2.9 2.9 0 0 1-5.2 1.7"/><path d="M14.6 12v1.9h-1.9M9.4 18.6v-1.9h1.9"/>',
  "money-date": CAL + heart(12, 12.2, 7.5),
  coins: '<ellipse class="f" cx="9" cy="7" rx="5.5" ry="2.5"/><path d="M3.5 7v4c0 1.4 2.5 2.5 5.5 2.5M3.5 11v4c0 1.4 2.5 2.5 5.5 2.5"/><ellipse class="f" cx="15" cy="14" rx="5.5" ry="2.5"/><path d="M9.5 14v3.5c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5V14"/>',
  scale: '<path d="M12 4v16.5M7.5 20.5h9M5 7h14"/><path class="f" d="M2.8 14 5 8l2.2 6a2.2 2.2 0 0 1-4.4 0zM16.8 14 19 8l2.2 6a2.2 2.2 0 0 1-4.4 0z"/>',
  creditcard: '<rect class="f" x="3" y="5.5" width="18" height="13" rx="2.2"/><path d="M3 10h18M6.5 14.5h3.5"/>',
  wallet: '<path class="f" d="M4.5 7.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-12a2 2 0 0 1-2-2z"/><path d="M4.5 7.5V7a2 2 0 0 1 2-2h9.5a1 1 0 0 1 1 1v1.5M20 11.2h-3a1.8 1.8 0 0 0 0 3.6h3"/>',

  // ── navigation (Map) ──
  route: '<circle cx="6" cy="18" r="2.2"/><circle class="f" cx="18" cy="4.5" r="2.2"/><path d="M8.2 18h6.3a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-6.5h6.3"/>',
  car: '<path class="f" d="M4.5 16.5v-3.2l1.8-4.6a2 2 0 0 1 1.9-1.2h7.6a2 2 0 0 1 1.9 1.2l1.8 4.6v3.2z"/><path d="M4.5 13.5h15M5.5 16.5V19h2.5v-2.5M16 16.5V19h2.5v-2.5M7.8 15h.01M16.2 15h.01" stroke-width="2.2"/>',
  walk: '<circle class="f" cx="13" cy="4.5" r="1.8"/><path d="M12.5 8.5 10 12l3 3v5.5M10 12l-2.5 1.5M12.5 8.5l3 2.5 2.5.5M13 15l2.5 5.5"/>',
  bike: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l3.5-7h5l3.5 7M9.5 9 12 16M14.5 9h2.5M9 6.5h2.5"/>',
  navigate: '<path class="f" d="M12 3 5.5 20 12 16.5 18.5 20z"/>',
  straight: '<path d="M12 20V5M6.5 10.5 12 5l5.5 5.5"/>',
  "turn-left": '<path d="M17 20v-8a3 3 0 0 0-3-3H6M10 5 6 9l4 4"/>',
  "turn-right": '<path d="M7 20v-8a3 3 0 0 1 3-3h8M14 5l4 4-4 4"/>',
  uturn: '<path d="M8 20V9a4 4 0 0 1 8 0v8M12.5 13.5 16 17l3.5-3.5"/>',
  roundabout: '<circle cx="12" cy="14" r="3.8"/><path d="M12 10.2V3M9.5 5.5 12 3l2.5 2.5M12 17.8V21"/>',
  flag: '<path class="f" d="M5.5 4.5h12l-2.5 4 2.5 4h-12z"/><path d="M5.5 4v17"/>',
  voice: '<path class="f" d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path class="f" d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  fuel: '<path class="f" d="M5.5 20V5.5A1.5 1.5 0 0 1 7 4h6a1.5 1.5 0 0 1 1.5 1.5V20z"/><path d="M4 20h12M8 8h4M14.5 9.5 18 12v5a1.5 1.5 0 0 0 3 0V8.5L18.5 6"/>',
  toilets: '<circle class="f" cx="8" cy="5" r="1.8"/><circle class="f" cx="16" cy="5" r="1.8"/><path d="M8 8.5v11M5.5 12.5 8 8.5l2.5 4M16 8.5v4M13.5 12.5h5l-1.5-4h-2zM15 12.5v7M17 12.5v7"/>',
  parking: '<rect class="f" x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="M10 16.5v-9h3a2.5 2.5 0 0 1 0 5h-3"/>',
  ev: '<path class="f" d="M13 3 6.5 13H12l-1 8 6.5-10H12z"/>',
  ferry: '<path class="f" d="M4 14h16l-2 5H6z"/><path d="M7 14V9h10v5M12 9V5M9.5 5h5M3 21.5c1.5 0 1.5-1 3-1s1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1"/>',
  road: '<path class="f" d="M8.5 3 5 21h14L15.5 3z"/><path d="M12 5v2.5M12 10.5v3M12 16.5V19"/>',
  "arrow-up": '<path d="M12 19V5M6.5 10.5 12 5l5.5 5.5"/>',
  "arrow-down": '<path d="M12 5v14M6.5 13.5 12 19l5.5-5.5"/>',
  stop: '<circle class="f" cx="12" cy="12" r="7"/><path d="M12 9v6M9 12h6"/>',
};

// The emoji each icon stands for in the "Classic emoji" style (when the caller gives none).
export const ICON_EMOJI = {
  videonote: "⭕", sticker: "🧸", once: "①", poll: "📊", screen: "🖥️",
  apps: "📲", devices: "⌚", finance: "💰", media: "🎬", feedback: "💌", faq: "❓", news: "📰", community: "🌐", friends: "👋", facts: "💡", learn: "🎓", library: "📚", talk: "🐱", family: "🌳", calc: "🧮", calm: "🫶", rooms: "📺", announcements: "📣", updates: "📣", home: "🏠", today: "☀️", together: "💞", wellbeing: "🌿", plans: "🗓️", tools: "🧰", chat: "💬", map: "📍", life: "📅", play: "🎮", search: "🔍", bell: "🔔", settings: "⚙️",
  add: "➕", edit: "✏️", delete: "🗑️", share: "📤", lock: "🔒", unlock: "🔓", more: "⋯", pin: "📌", star: "⭐", heart: "💗", check: "✔️", close: "✖️",
  chevron: "›", undo: "↩️", repeat: "🔁", swap: "🔁", income: "📥", expense: "📤", download: "📥", filter: "🔎", info: "ℹ️", alert: "⚠️",
  bulb: "💡", sparkle: "✨", clock: "🕒", user: "🙋", users: "👫", grid: "▦", gear: "⚙️", doc: "📜", cup: "☕", glass: "🥛",
  overview: "🏠", receipt: "🧾", bank: "🏦", chain: "⛓️", compass: "🧭", forecast: "🔮", envelope: "✉️", target: "🎯", calculator: "🧮",
  fees: "🔍", live: "📡", trending: "📈", briefcase: "💼", report: "📊", sprout: "🌱", back: "‹", bills: "📆", "money-date": "💞", coins: "🪙",
  scale: "⚖️", creditcard: "💳", wallet: "👛",
  route: "🗺️", car: "🚗", walk: "🚶", bike: "🚲", navigate: "🧭", straight: "⬆️", "turn-left": "⬅️", "turn-right": "➡️", uturn: "↩️",
  roundabout: "🔄", voice: "🔊", mute: "🔇",
  fuel: "⛽", toilets: "🚻", parking: "🅿️", ev: "🔌", ferry: "⛴️", road: "🛣️", "arrow-up": "⬆️", "arrow-down": "⬇️", stop: "📍",
  attach: "📎", camera: "📷", phone: "📞", leave: "🚪", video: "🎥", moods: "😊",
  sun: "☀️", thermo: "🌡️", flag: "🎌", slideshow: "▶️", "chevron-up": "ˆ",
  ttt: "⭕", c4: "🟡", draw: "🎨", memory: "🃏", wyr: "🤔", cards: "💬", rps: "✊", word: "🔤",
  chess: "♟️", checkers: "⛀", reversi: "⚫", gomoku: "⚪", dots: "🔲", congkak: "🫘", battleship: "🚢", snakes: "🐍", ludo: "🎲",
  scramble: "🔀", trivia: "❓", sudoku: "🔢", g2048: "🧩", mines: "💣",
};

PATHS.finance = PATHS.budget;   // Finance in the menu uses the tool's drawing
export const ICON_NAMES = Object.keys(PATHS);
// The main sections reuse existing drawings.
Object.assign(PATHS, {
  eye: '<path class="f" d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  "eye-off": '<path d="M4.5 7.2C3.2 8.7 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1M9.5 5.9c.8-.2 1.6-.4 2.5-.4 6 0 9.5 6.5 9.5 6.5s-.7 1.3-2 2.8M3.5 3.5l17 17"/><path d="M10 10.2a3 3 0 0 0 4 4"/>',
  send: '<path class="f" d="M4 11.6 20 4.5l-5.8 15-3.1-6.4z"/><path d="m11.1 13.1 4-4"/>',
  trash: '<path d="M4.5 6.5h15M9.5 6.5V4.8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.7"/><path class="f" d="M6.5 6.5l.9 12.2a1.6 1.6 0 0 0 1.6 1.5h6a1.6 1.6 0 0 0 1.6-1.5l.9-12.2"/><path d="M10.2 10.5v6M13.8 10.5v6"/>',
  profile: '<circle class="f" cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.9-3.7 3.9-6 7.5-6s6.6 2.3 7.5 6"/>',
  shield: '<path class="f" d="M12 3.5 5 6.3v5.2c0 4.3 2.9 7.6 7 9 4.1-1.4 7-4.7 7-9V6.3z"/><path d="m9.2 12.2 2 2 3.8-4"/>',
  inbox: '<path d="M3.5 13.5 6 5.5h12l2.5 8v5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z"/><path class="f" d="M3.5 13.5h5l1.2 2.3h4.6l1.2-2.3h5"/>',
});
Object.assign(PATHS, { finance: PATHS.budget, menu: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/>', today: PATHS.sun, together: PATHS.heart, wellbeing: PATHS.moods, plans: PATHS.life, tools: PATHS.grid, notes: PATHS.diary || PATHS.memos, memories: PATHS.story || PATHS.photos });
export const hasIcon = (name) => Object.hasOwn(PATHS, name);

function svg(name, filled) {
  let body = PATHS[name] || "";
  body = filled ? body.replaceAll(' class="f"', ' class="f" fill="currentColor" fill-opacity=".22"') : body;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" focusable="false">${body}</svg>`;
}

/** A line icon. `filled` adds a soft fill (use it for the active tab). */
/**
 * The app's one back control: a crisp SVG chevron in a 44×44 pill (with an optional text label,
 * e.g. "Plan"), never a typed ‹. Pages that show one in their content hide the top bar's (shell.css).
 */
export function backButton({ label = "", aria = "Back", cls = "", onclick } = {}) {
  const b = h("button.back-btn" + (cls ? "." + cls.split(" ").join(".") : "") + (label ? ".has-label" : ""), { type: "button", "aria-label": label ? null : aria, onclick },
    icon("back"), label ? h("span.back-l", label) : null);
  return b;
}

export function icon(name, { filled = false } = {}) {
  const el = h("span.i" + (filled ? ".filled" : ""), { "aria-hidden": "true" });
  el.innerHTML = svg(name, filled);
  return el;
}

// ── tools, games and places ─────────────────────────────────────────────────
/**
 * The icon for a Life tool, game or place. key: the tool/game key ("water", "ttt", "home"…);
 * emoji: shown only for a key with no drawing yet (custom categories bring their own).
 * Sizes follow the surrounding font-size.
 */
export function toolIcon(key, emoji = "") {
  if (!hasIcon(key)) return h("span.ticon.ticon-emoji", { "aria-hidden": "true" }, emoji || ICON_EMOJI[key] || "");
  const el = h("span.ticon.ticon-line", { "aria-hidden": "true" });
  el.innerHTML = svg(key, false);
  return el;
}
/** A plain drawn icon for buttons that have their own background. */
export const plainIcon = (key, emoji = ICON_EMOJI[key] || "") => (hasIcon(key) ? icon(key) : toolIcon(key, emoji));
/** A main place (today, together, finance…): tabs, rail, menus. */
export const placeIcon = (key, opts = {}) => (hasIcon(key) ? icon(key, opts) : toolIcon(key));

/** An icon in a list row or tile (with an optional accessible label). Unknown names fall back to the emoji. */
export function kicon(name, { emoji, label } = {}) {
  const el = toolIcon(hasIcon(name) ? name : "", emoji || "");
  el.classList.add("k-ic");
  if (label) { el.removeAttribute("aria-hidden"); el.setAttribute("role", "img"); el.setAttribute("aria-label", label); }
  return el;
}
/** A small icon inside a control (a chevron, the + on a button, a segment's icon). */
export const glyph = (name, opts = {}) => kicon(name, opts);

// ── the pet area (same grid and stroke) ──────────────────────────────────────
const PET = {
  talk: '<path class="f" d="M5 6.5 7 3l2.6 3h4.8L17 3l2 3.5V13a7 7 0 0 1-14 0z"/><path d="M9.5 11h.01M14.5 11h.01" stroke-width="2.4"/><path d="M10.5 14.5c.8.8 2.2.8 3 0"/><path d="M20.5 17.5c.9.7 1.5 1.7 1.5 2.8M3.5 17.5c-.9.7-1.5 1.7-1.5 2.8"/>',
  feed: '<path class="f" d="M3.5 12.5h17l-1.6 5.6a2 2 0 0 1-1.9 1.4H7a2 2 0 0 1-1.9-1.4z"/><circle cx="9" cy="9.5" r="1.6"/><circle cx="12.5" cy="8" r="1.6"/><circle cx="15.5" cy="10" r="1.4"/>',
  play: '<circle class="f" cx="11" cy="11" r="7"/><path d="M5.5 8.5c3 1.2 7.8.8 11.3-2.4M4.6 12.6c4.4.9 9.6-.4 12.9-4.4M6.6 16.4c3.8-.2 7.6-2.4 10.2-6"/><path d="M16 16.5c2 1 3.4 2.6 4 4"/>',
  bathe: '<circle class="f" cx="9" cy="14" r="5"/><circle cx="16.5" cy="8" r="3"/><circle cx="18.5" cy="15.5" r="1.8"/><circle cx="10" cy="5" r="1.4"/><path d="M7 12.5a2.2 2.2 0 0 1 2-1.6"/>',
  cuddle: '<path class="f" d="M12 19.5s-7.5-4.3-7.5-9.6A4 4 0 0 1 12 7.6a4 4 0 0 1 7.5 2.3c0 5.3-7.5 9.6-7.5 9.6z"/><path d="M9.2 11.2c.8-1 2-1 2.8 0"/>',
  sleep: '<path class="f" d="M18.5 14.6A7.4 7.4 0 1 1 9.4 5.5a7.8 7.8 0 0 0 9.1 9.1z"/><path d="M15 3.5h3l-3 3.4h3"/>',
  wake: '<circle class="f" cx="12" cy="12" r="4.2"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  shop: '<path class="f" d="M5 8.5h14l-1 11a1.5 1.5 0 0 1-1.5 1.4h-9A1.5 1.5 0 0 1 6 19.5z"/><path d="M9 10.5V7a3 3 0 0 1 6 0v3.5"/>',
  style: '<path class="f" d="M12 11.5 5.2 7.4a1.6 1.6 0 0 0-2.4 1.4v5.4a1.6 1.6 0 0 0 2.4 1.4zM12 11.5l6.8-4.1a1.6 1.6 0 0 1 2.4 1.4v5.4a1.6 1.6 0 0 1-2.4 1.4z"/><circle cx="12" cy="11.5" r="1.8"/>',
  visit: '<path class="f" d="M4 11 12 4.5l8 6.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M12 17.2s-3-1.8-3-3.8a1.6 1.6 0 0 1 3-.8 1.6 1.6 0 0 1 3 .8c0 2-3 3.8-3 3.8z"/>',
  games: '<path class="f" d="M7.5 8.5h9a4.5 4.5 0 0 1 4.3 5.8l-.6 2a2.6 2.6 0 0 1-4.5.9L14.2 15H9.8l-1.5 2.2a2.6 2.6 0 0 1-4.5-.9l-.6-2A4.5 4.5 0 0 1 7.5 8.5z"/><path d="M8.5 11v3M7 12.5h3M15.5 12h.01M17 13.5h.01"/>',
  room: '<path class="f" d="M3.5 19.5v-6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v6"/><path d="M6 11.5V9a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2.5M3.5 16.5h17M5 19.5v1.5M19 19.5v1.5"/>',
  decorate: '<path class="f" d="M14.5 4.5l5 5-8.2 8.2-5-5z"/><path d="M6.3 12.7 4 20l7.3-2.3M12.5 6.5l5 5"/>',
  gift: '<rect class="f" x="4" y="9" width="16" height="11" rx="1.5"/><path d="M3 9h18M12 9v11M12 9C10.5 6 7.5 5 7.5 7c0 1.2 2 2 4.5 2zM12 9c1.5-3 4.5-4 4.5-2 0 1.2-2 2-4.5 2z"/>',
  laser: '<circle class="f" cx="17" cy="7" r="2.6"/><path d="M3.5 20.5 14.8 9.2"/><path d="M17 2.5v1.2M21.5 7h-1.2M20.2 3.8l-.9.9"/>',
  bulb: '<path class="f" d="M12 3.5a6 6 0 0 0-3.5 10.9V17h7v-2.6A6 6 0 0 0 12 3.5z"/><path d="M9.5 20h5"/>',
  care: '<path class="f" d="M8 9h8v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z"/><path d="M10 9V6h4v3M12 4V2.5h3M12 13.4a1.6 1.6 0 0 0-2.6.7c0 1.3 2.6 2.6 2.6 2.6s2.6-1.3 2.6-2.6a1.6 1.6 0 0 0-2.6-.7z"/>',
  star: '<path class="f" d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  coin: '<circle class="f" cx="12" cy="12" r="8"/><path d="M12 7.5v9M14.5 9.3c-.5-.8-1.4-1.2-2.5-1.2-1.4 0-2.5.8-2.5 1.9 0 2.6 5 1.3 5 4 0 1.1-1.1 1.9-2.5 1.9-1.1 0-2-.4-2.5-1.2"/>',
};
// Fallbacks for a pet icon with no drawing yet.
const PET_EMOJI = { talk: "🗣️", feed: "🍚", play: "🧶", bathe: "🫧", cuddle: "💗", sleep: "🌙", wake: "☀️", shop: "🛍️", style: "🎀", visit: "🏡",
  games: "🎮", room: "🛋️", decorate: "🖌️", gift: "🎁", laser: "🔴", bulb: "💡", coin: "🪙", care: "🧴", star: "🌟" };
/** An icon for the pet area (a line drawing; the emoji only if there's no drawing). */
export function petIcon(name, emoji = "") {
  if (!PET[name]) return h("span.pi.pi-emoji", { "aria-hidden": "true" }, emoji || PET_EMOJI[name] || "");
  const el = h("span.pi", { "aria-hidden": "true" });
  el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" focusable="false">${PET[name]}</svg>`;
  return el;
}

// Drawings shared by the pet area and the rest of the app (categories, rows).
for (const k of ["shop", "gift", "care", "coin"]) if (!Object.hasOwn(PATHS, k) && PET[k]) PATHS[k] = PET[k];
