// domain/finance/ledger — transactions as a list people scan: filtered, grouped by day
// (newest first) with each day's net in and out, and the month's totals.
import { add, sub, zero, negate } from "../money.js";
import { dayHeader, inRange } from "../dates.js";

/**
 * @typedef {import("../money.js").Money} Money
 * @typedef {{ id: any, type: "expense"|"income"|"transfer"|"settle", amount: Money, date: string,
 *   wallet?: any, toWallet?: any, category?: string, note?: string, tags?: string[] }} Transaction
 */

/** How a transaction moves the total: spending out, income in, transfers neither. */
export function signed(t) {
  if (t.type === "income") return t.amount;
  if (t.type === "expense") return negate(t.amount);
  return zero(t.amount.currency);
}

/**
 * @param {Transaction[]} list
 * @param {{ text?: string, wallet?: any, category?: string, type?: string, range?: import("../dates.js").DateRange }} f
 */
export function filterTransactions(list, f = {}) {
  const q = (f.text || "").trim().toLowerCase();
  return list.filter((t) =>
    (f.wallet == null || t.wallet === f.wallet || t.toWallet === f.wallet)
    && (!f.category || t.category === f.category)
    && (!f.type || t.type === f.type)
    && (!f.range || inRange(t.date, f.range))
    && (!q || [t.note, t.category, ...(t.tags || [])].some((s) => String(s || "").toLowerCase().includes(q))));
}

/**
 * Days newest first, each with its transactions and its net (+ in, − out).
 * @returns {{ day: string, label: string, items: Transaction[], net: Money, out: Money, in: Money }[]}
 */
export function groupByDay(list, today, currency, locale) {
  const days = new Map();
  for (const t of list) {
    let g = days.get(t.date);
    if (!g) days.set(t.date, (g = { day: t.date, label: dayHeader(t.date, today, locale), items: [], net: zero(currency), out: zero(currency), in: zero(currency) }));
    g.items.push(t);
    const s = signed(t);
    if (s.currency !== currency) continue;   // other currencies are listed but not summed here
    g.net = add(g.net, s);
    if (s.cents < 0) g.out = sub(g.out, s); else g.in = add(g.in, s);
  }
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
}

/** Money in, money out and the savings rate ((in − out) ÷ in) for a list in one currency. */
export function cashflow(list, currency) {
  let inn = zero(currency), out = zero(currency);
  for (const t of list) {
    if (t.amount.currency !== currency) continue;
    if (t.type === "income") inn = add(inn, t.amount);
    else if (t.type === "expense") out = add(out, t.amount);
  }
  const net = sub(inn, out);
  return { in: inn, out, net, savingsRate: inn.cents > 0 ? net.cents / inn.cents : null };
}

/** Spending per category, largest first, with each one's share of the total. */
export function byCategory(list, currency) {
  const m = new Map();
  for (const t of list) if (t.type === "expense" && t.amount.currency === currency) m.set(t.category || "Other", add(m.get(t.category || "Other") || zero(currency), t.amount));
  const total = [...m.values()].reduce((s, v) => s + v.cents, 0);
  return [...m.entries()].map(([category, amount]) => ({ category, amount, share: total ? amount.cents / total : 0 }))
    .sort((a, b) => b.amount.cents - a.amount.cents);
}
