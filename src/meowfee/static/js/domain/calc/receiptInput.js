// domain/calc/receiptInput — how a receipt sum is typed on the numpad, key by key: one
// operator in a row, one decimal point per number, the currency's minor digits, no leading
// zeros, "=" works it out (domain/calc/receipt.js, never eval).
import { tryReceipt } from "./receipt.js";
import { toDecimal, minorUnits } from "../money.js";

const OPS = ["+", "−", "×", "÷"];
const lastNumber = (s) => s.split(/[+−×÷]/).pop();

/**
 * The expression after one key. key: "0"–"9", ".", "⌫", "C", "+", "−", "×", "÷", "=".
 * Keeps it a well-formed sum: one operator in a row (a new one replaces the old), one
 * decimal point per number, at most the currency's minor digits, no leading zeros.
 */
export function numpadKey(expr, key, { currency = "MYR", maxLen = 40 } = {}) {
  const s = String(expr || "");
  const dp = minorUnits(currency);
  if (key === "C") return "";
  if (key === "⌫") return s.slice(0, -1);
  if (key === "=") {
    const m = tryReceipt(s, currency);
    return m ? String(toDecimal(m)) : s;
  }
  if (s.length >= maxLen) return s;
  if (OPS.includes(key)) {
    if (!s) return key === "−" ? "" : s;          // amounts are positive: no leading operator
    return OPS.includes(s.at(-1)) ? s.slice(0, -1) + key : s.endsWith(".") ? s.slice(0, -1) + key : s + key;
  }
  const num = lastNumber(s);
  if (key === ".") {
    if (!dp || num.includes(".")) return s;
    return s + (num === "" ? "0." : ".");
  }
  if (/^\d$/.test(key)) {
    if (num.includes(".") && num.split(".")[1].length >= dp) return s;
    if (num === "0") return s.slice(0, -1) + key;  // "0" then "5" is "5", not "05"
    return s + key;
  }
  return s;
}


/** An amount someone copied: "RM 12.50", "12,50", "Total: 1,234.00" → a positive decimal, or null. */
export function amountIn(text) {
  const t = String(text || "").trim();
  if (t.length > 200) return null;
  const m = t.replace(/(\d),(\d{3})\b/g, "$1$2").match(/(\d+(?:[.,]\d{1,2})?)/);
  if (!m) return null;
  // Only when it looks like money: a currency word or sign, cents, or nothing but the number.
  const money = /\b(rm|myr|sgd|s\$|usd|idr|rp|total|amount|paid|jumlah)\b|[$€£¥]/i.test(t) || /[.,]\d{1,2}\b/.test(m[1]) || /^[\d.,\s]+$/.test(t);
  if (!money) return null;
  const v = Number(m[1].replace(",", "."));
  return v > 0 && v < 1e9 ? v : null;
}

