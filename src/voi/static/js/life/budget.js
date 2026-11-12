// life/budget — kept so older imports keep working; the Money tool lives in ./money/.
export { money as budget } from "./money/index.js";
export { monthSpend, myShare, balance } from "./money/shared.js";
export { transactionForm as expenseForm } from "./money/forms.js";
