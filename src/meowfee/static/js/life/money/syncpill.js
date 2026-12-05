// life/money/syncpill — the small "Auto-Sync ⚡" status pill (Overview, Wealth) and a wallet's
// "Synced 5 min ago". Kept apart from the Auto-Sync screen (sync.js) so Overview stays light.
import { h, dateLabel } from "../../core.js";
import { autoStatus } from "./autoadd.js";

const ago = (iso) => {
  if (!iso) return null;
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  return s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : dateLabel(iso.slice(0, 10));
};
/** "Last synced 5 min ago" for a wallet, or null. */
export const lastSynced = (a) => (a.synced_at ? `Synced ${ago(a.synced_at)}` : null);

/** The small "Auto-Sync ⚡" pill: On / Off at a glance, one tap to the Auto-Sync screen. */
export function syncPill(m, ctx) {
  const state = h("span.sync-pill-s", "…");
  const b = h("button.mpill.sync-pill", { type: "button", "aria-label": "Auto-Sync: connect banks, e-wallets and cards", onclick: () => ctx.go("sync") },
    h("span", "Auto-Sync ⚡"), state);
  autoStatus().then((st) => { state.textContent = st?.on ? "On" : "Off"; b.classList.toggle("on", !!st?.on); });
  return b;
}
