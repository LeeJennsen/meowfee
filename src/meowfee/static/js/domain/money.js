// domain/money — Money as whole minor units (sen, cents) plus a currency code.
// Pure: language built-ins only (Intl is part of the language). All finance maths in
// domain/ and application/ works on these; decimals exist only at the edges
// (adapters/persistence/items.js reads and writes the server's decimal amounts).

/** @typedef {{ cents: number, currency: string }} Money  cents: integer minor units, may be negative */

// ISO 4217 minor units that aren't 2.
const MINOR = { JPY: 0, KRW: 0, VND: 0, CLP: 0, ISK: 0, UGX: 0, PYG: 0, XAF: 0, XOF: 0, BHD: 3, KWD: 3, OMR: 3, JOD: 3, TND: 3, IQD: 3, LYD: 3 };
/** Digits after the decimal point for a currency (2 unless ISO says otherwise). */
export const minorUnits = (currency) => MINOR[currency] ?? 2;
const scale = (currency) => 10 ** minorUnits(currency);

export class MoneyError extends Error {}
const check = (cents) => {
  if (!Number.isSafeInteger(cents)) throw new MoneyError(`Not a whole number of minor units: ${cents}`);
  return cents;
};
const same = (a, b) => {
  if (a.currency !== b.currency) throw new MoneyError(`Currencies differ: ${a.currency} and ${b.currency}`);
};

/** @returns {Money} */
export const money = (cents, currency) => Object.freeze({ cents: check(cents === 0 ? 0 : cents), currency });
export const zero = (currency) => money(0, currency);

/**
 * A decimal amount (as the server stores it) → Money, rounded half away from zero to the
 * currency's minor unit. 18.9 → 1890; 0.1 + 0.2 → 30 (not 30.000000000000004).
 */
export function fromDecimal(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n)) throw new MoneyError(`Not an amount: ${amount}`);
  // toFixed on a slightly larger precision first clears binary noise like 1.005 → 1.00499…
  const scaled = Number((Math.abs(n) * scale(currency)).toFixed(6));
  return money(Math.sign(n) * Math.round(scaled), currency);
}
/** Money → the decimal the server stores (1890 MYR → 18.9). */
export const toDecimal = (m) => {
  const d = minorUnits(m.currency);
  return Number((m.cents / 10 ** d).toFixed(d));
};

export const add = (a, b) => (same(a, b), money(a.cents + b.cents, a.currency));
export const sub = (a, b) => (same(a, b), money(a.cents - b.cents, a.currency));
export const negate = (a) => money(-a.cents, a.currency);
export const abs = (a) => money(Math.abs(a.cents), a.currency);
/** Multiply by a plain number (a rate, a share), rounding half away from zero. */
export function mul(a, factor) {
  const v = a.cents * factor;
  return money(Math.sign(v) * Math.round(Number(Math.abs(v).toFixed(6))), a.currency);
}
/** Sum of a list (all one currency); an empty list is zero in `currency`. */
export const sum = (list, currency) => list.reduce((t, m) => add(t, m), zero(list[0]?.currency || currency));
export const compare = (a, b) => (same(a, b), Math.sign(a.cents - b.cents));
export const isZero = (a) => a.cents === 0;
export const isNegative = (a) => a.cents < 0;
export const max = (a, b) => (compare(a, b) >= 0 ? a : b);
export const min = (a, b) => (compare(a, b) <= 0 ? a : b);

/**
 * Split into `parts` shares that add back up exactly: 1000 ÷ 3 → 334, 333, 333.
 * The leftover minor units go to the first shares.
 */
export function allocate(a, parts) {
  if (!Number.isInteger(parts) || parts < 1) throw new MoneyError("parts must be a whole number ≥ 1");
  const sign = Math.sign(a.cents) || 1, total = Math.abs(a.cents);
  const base = Math.floor(total / parts), rest = total - base * parts;
  return Array.from({ length: parts }, (_, i) => money(sign * (base + (i < rest ? 1 : 0)), a.currency));
}
/** Divide for a per-day figure: rounded down (towards zero) so a pace is never overstated. */
export function divideFloor(a, by) {
  if (!(by > 0)) throw new MoneyError("divide by a positive number");
  return money(Math.trunc(a.cents / by), a.currency);
}
/** a / b as a plain ratio (spent ÷ budget). 0 when b is zero. */
export const ratio = (a, b) => (same(a, b), b.cents === 0 ? 0 : a.cents / b.cents);

// ── formatting (the single place money is turned into text) ─────────────────
// ms-MY writes "RM 1,234.50" and id-ID "Rp 10.000", the way payslips print them.
const LOCALE = { MYR: "ms-MY", IDR: "id-ID" };
// Shown without decimals even though ISO gives them 2 (nobody writes sen on rupiah).
const SHOW_WHOLE = new Set(["IDR", "JPY", "KRW", "VND"]);
export const MASK = "••••••";

/**
 * "RM 1,234.50", "-RM 14.50", "+RM 250.00" (sign: "always"), or "RM ••••••" when masked.
 * @param {Money} m
 * @param {{ masked?: boolean, sign?: "auto"|"always"|"never", locale?: string, compact?: boolean }} [opts]
 */
export function formatMoney(m, { masked = false, sign = "auto", locale, compact = false } = {}) {
  const value = (sign === "never" ? Math.abs(m.cents) : m.cents) / scale(m.currency);
  const whole = SHOW_WHOLE.has(m.currency);
  let parts;
  try {
    parts = new Intl.NumberFormat(locale || LOCALE[m.currency] || "en", {
      style: "currency", currency: m.currency, signDisplay: sign === "always" ? "exceptZero" : "auto",
      ...(compact ? { notation: "compact", maximumFractionDigits: 1 }
        : whole ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : { minimumFractionDigits: minorUnits(m.currency), maximumFractionDigits: minorUnits(m.currency) }),
    }).formatToParts(value);
  } catch {
    const s = `${m.currency} ${Math.abs(value).toFixed(whole ? 0 : minorUnits(m.currency))}`;
    return masked ? `${m.currency} ${MASK}` : (value < 0 ? "-" : sign === "always" && value > 0 ? "+" : "") + s;
  }
  if (!masked) return parts.map((p) => p.value).join("");
  // Keep the currency symbol and its spacing; hide every digit and separator (and the sign).
  const NUM = new Set(["integer", "group", "decimal", "fraction", "compact"]);
  let out = "", hidden = false;
  for (const p of parts) {
    if (p.type === "minusSign" || p.type === "plusSign") continue;
    if (NUM.has(p.type)) { if (!hidden) { out += MASK; hidden = true; } } else out += p.value;
  }
  return out.trim();
}
