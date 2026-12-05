// life/budget — Finance (the Money tool in ./money/) as a lazy page, and the few figures other
// screens show (this month's spending). Finance's code loads the first time it opens.
import { lazy, warmFirst } from "../core.js";
export const budget = lazy(new URL("./money/index.js", import.meta.url), "money");
warmFirst(budget.load);   // a main tab: warmed before the other screens
export { monthSpend, myShare, balance } from "./money/shared.js";
export const expenseForm = lazy(new URL("./money/forms.js", import.meta.url), "transactionForm");
