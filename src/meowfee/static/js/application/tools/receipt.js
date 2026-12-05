// application/tools/receipt — the numpad's receipt maths ("18.90 + 2.50 ="), for screens.
export { evalReceipt, tryReceipt, isExpression, CalcError } from "../../domain/calc/receipt.js";
export { formatMoney, toDecimal, minorUnits } from "../../domain/money.js";
export { numpadKey } from "../../domain/calc/receiptInput.js";
