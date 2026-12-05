// ui/primitives/numpad — the calculator keypad of the transaction sheet: 0–9 . ⌫ + − × ÷ =,
// with inline receipt maths ("18.90 + 2.50 =") worked out by the safe parser, never eval.
// The key rules are domain/calc/receiptInput.js (tested in tests/js/shell.test.mjs); this draws the keypad.
import { h } from "../../core/dom.js";
import { tryReceipt, formatMoney, numpadKey } from "../../application/tools/receipt.js";
export { numpadKey };

/**
 * The keypad. onChange({ expr, money }) on every key; money is null while the sum isn't valid.
 * The physical keyboard works too (digits, . , + - * / Enter Backspace Escape).
 */
export function numpad({ currency = "MYR", value = "", onChange, onDone } = {}) {
  let expr = String(value || "");
  const exprEl = h("div.np-expr", { "aria-live": "polite" });
  const valEl = h("div.np-value");
  const paint = () => {
    const m = tryReceipt(expr, currency);
    exprEl.textContent = /[+−×÷]/.test(expr) ? expr : "";
    valEl.textContent = m ? formatMoney(m) : expr ? expr : formatMoney({ cents: 0, currency });
    valEl.classList.toggle("invalid", !!expr && !m);
    onChange?.({ expr, money: m });
  };
  const press = (k) => { expr = numpadKey(expr, k, { currency }); paint(); if (k === "=") onDone?.(tryReceipt(expr, currency)); };
  const key = (k, cls = "", aria = k) => h("button.np-key" + cls, { type: "button", "aria-label": aria, onclick: () => press(k) }, k);
  const grid = h("div.np-grid", { role: "group", "aria-label": "Amount keypad" },
    key("7"), key("8"), key("9"), key("÷", ".op", "divide"),
    key("4"), key("5"), key("6"), key("×", ".op", "times"),
    key("1"), key("2"), key("3"), key("−", ".op", "minus"),
    key("."), key("0"), key("⌫", ".op", "delete"), key("+", ".op", "plus"),
    h("button.np-key.eq", { type: "button", style: { gridColumn: "1 / -1" }, onclick: () => press("=") }, "="));
  const el = h("div.numpad", { tabindex: "0",
    onkeydown: (e) => {
      const map = { "*": "×", x: "×", "/": "÷", "-": "−", Enter: "=", Backspace: "⌫", Escape: "C", ",": "." };
      const k = map[e.key] || e.key;
      if (/^[\d.+−×÷=⌫C]$/.test(k)) { e.preventDefault(); press(k); }
    } }, h("div.np-display", exprEl, valEl), grid);
  el.value = () => tryReceipt(expr, currency);
  el.setExpr = (v) => { expr = String(v ?? ""); paint(); };
  el.expr = () => expr;
  paint();
  return el;
}
