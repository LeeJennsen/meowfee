// core/format
import { h } from "./dom.js";
import { store } from "./store.js";

// ── formatting ─────────────────────────────────────────────────────────────
export const pad = (n) => String(n).padStart(2, "0");
export const dayKey = (d = new Date()) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const fromKey = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
export const tsDay = (ts) => dayKey(new Date(ts * 1000));
export function ago(ts) {
  if (!ts) return "never";
  const s = Date.now() / 1000 - ts;
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d ago`;
  return new Date(ts * 1000).toLocaleDateString();
}
export const timeOf = (ts) => new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
export function dateLabel(key) {
  const d = typeof key === "string" ? fromKey(key) : new Date(key);
  const today = dayKey(), y = dayKey(new Date(Date.now() - 864e5));
  const k = dayKey(d);
  if (k === today) return "Today";
  if (k === y) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}
export function money(n, cur) {
  cur = cur || store.couple?.currency || localStorage.getItem("voi.currency") || "USD";
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency: cur, maximumFractionDigits: 2 }).format(n || 0); }
  catch { return `${cur} ${(n || 0).toFixed(2)}`; }
}
export const daysBetween = (a, b) => Math.round((fromKey(dayKey(b)) - fromKey(dayKey(a))) / 864e5);
export function lastNDays(n) { const out = []; for (let i = n - 1; i >= 0; i--) out.push(dayKey(new Date(Date.now() - i * 864e5))); return out; }
