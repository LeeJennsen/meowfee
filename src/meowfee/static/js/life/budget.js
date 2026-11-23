// life/budget — kept so older imports keep working; the Money tool lives in ./money/.
// Its code (most of Finance) loads the first time you open it, not at startup.
import { lazy } from "../core.js";
export const budget = lazy(() => import("./money/index.js"), "money");
export { monthSpend, myShare, balance } from "./money/shared.js";
export const expenseForm = lazy(() => import("./money/forms.js"), "transactionForm");
