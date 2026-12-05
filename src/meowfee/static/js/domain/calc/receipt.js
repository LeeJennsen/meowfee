// domain/calc/receipt — the numpad's inline receipt maths: "18.90 + 2.50 =", "45 / 3",
// "(12 + 8.5) * 1.06". Uses calcmath's recursive-descent parser (never eval / Function),
// limited to what a receipt needs, and rounds the answer to the currency's minor unit.
import { parse, evaluate, CalcError } from "./calcmath.js";
import { fromDecimal } from "../money.js";

export { CalcError };
// Digits, a decimal point, thousands commas, + − × ÷ * / ( ) and spaces. No names, powers
// or functions: "sin" or "2^8" on a money keypad is a typo, not a request.
const ALLOWED = /^[0-9.,+\-−×÷*/()\s]*$/;

/** Is this a sum to work out (has an operator after the first number), not a plain amount? */
export const isExpression = (src) => /\d\s*[+\-−×÷*/]/.test(String(src || ""));

/**
 * Evaluate a receipt expression to Money.
 * @param {string} src  e.g. "18.90 + 2.50 =" (a trailing "=" is allowed)
 * @param {string} currency
 * @returns {import("../money.js").Money}
 * @throws {CalcError} on anything that isn't simple arithmetic, or an infinite / non-number answer
 */
export function evalReceipt(src, currency) {
  const s = String(src ?? "").trim().replace(/=\s*$/, "").trim();
  if (!s) throw new CalcError("Type an amount");
  if (!ALLOWED.test(s)) throw new CalcError("Only numbers and + − × ÷ ( )");
  if (s.length > 200) throw new CalcError("That's too long");
  const v = evaluate(parse(s));
  if (typeof v !== "number" || !Number.isFinite(v)) throw new CalcError("That doesn't work out to an amount");
  return fromDecimal(v, currency);
}

/** Like evalReceipt, but null instead of throwing (for a live preview while typing). */
export function tryReceipt(src, currency) {
  try { return evalReceipt(src, currency); } catch { return null; }
}
