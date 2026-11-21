// pet/icons — line icons for the pet area, drawn on the same 24 grid and stroke
// as app/icons.js. They follow the icon style in Settings → Appearance: line
// icons, or the emoji for "Classic emoji".
import { h } from "../core.js";

const P = {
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
function iconStyle() {
  try { return JSON.parse(localStorage.getItem("meowfee.theme") || "{}").icons || "line"; } catch { return "line"; }
}
/** An icon for the pet area: the line drawing, or `emoji` in the emoji icon style. */
// Emoji for the "Classic emoji" style, so every pet icon has one even when a caller passes none.
const EMOJI = { talk: "🗣️", feed: "🍚", play: "🧶", bathe: "🫧", cuddle: "💗", sleep: "🌙", wake: "☀️", shop: "🛍️", style: "🎀", visit: "🏡",
  games: "🎮", room: "🛋️", decorate: "🖌️", gift: "🎁", laser: "🔴", bulb: "💡", coin: "🪙", care: "🧴", star: "🌟" };
/** An icon for the pet area in the chosen style: line, soft colour (`tile` slots only:
 *  tabs, menu and big action buttons; small inline icons stay as lines) or classic emoji. */
export function petIcon(name, emoji = "", { tile = false } = {}) {
  const style = iconStyle(), e = emoji || EMOJI[name] || "";
  if (style === "emoji" && e) return h("span.pi.pi-emoji", { "aria-hidden": "true" }, e);
  const soft = style === "soft" && tile;
  const el = h(soft ? "span.pi.ticon.ticon-soft" : "span.pi", { "aria-hidden": "true", "data-cat": soft ? "play" : null });
  el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false">${(P[name] || "").replaceAll(' class="f"', ' class="f" fill="currentColor" fill-opacity=".18"')}</svg>`;
  return el;
}
