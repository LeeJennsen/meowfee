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
// With no currency chosen yet, guess from the phone's time zone (MYR in Malaysia).
export function defaultCurrency() {
  try { const c = localStorage.getItem("kopimew.currency"); if (c) return c; } catch {}
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  return /Kuala_Lumpur|Kuching/.test(tz) ? "MYR" : /Singapore/.test(tz) ? "SGD" : "USD";
}
const LOCALE = { MYR: "ms-MY", IDR: "id-ID" };
const NO_DECIMALS = new Set(["IDR", "JPY", "KRW", "VND"]);
// Short form for tight spaces: "RM 249.7K", "Rp 1.2M" (exact amounts below 10,000).
export function moneyShort(n, cur) {
  cur = cur || store.baseCurrency || defaultCurrency();
  if (Math.abs(n || 0) < 10_000) return money(n, cur);
  try {
    return new Intl.NumberFormat(LOCALE[cur], { style: "currency", currency: cur, notation: "compact", maximumFractionDigits: 1 }).format(n || 0);
  } catch { return money(n, cur); }
}
export function money(n, cur) {
  cur = cur || store.baseCurrency || defaultCurrency();
  // ms-MY writes "RM 1,234.50" and id-ID "Rp 10.000", the way payslips print them.
  try {
    return new Intl.NumberFormat(LOCALE[cur], { style: "currency", currency: cur, ...(NO_DECIMALS.has(cur) ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : { maximumFractionDigits: 2 }) }).format(n || 0);
  } catch { return `${cur} ${(n || 0).toFixed(2)}`; }
}
export const daysBetween = (a, b) => Math.round((fromKey(dayKey(b)) - fromKey(dayKey(a))) / 864e5);
export function lastNDays(n) { const out = []; for (let i = n - 1; i >= 0; i--) out.push(dayKey(new Date(Date.now() - i * 864e5))); return out; }
