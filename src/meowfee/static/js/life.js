// Life trackers — one module per tool in ./life/. Only what other screens use is re-exported
// here: re-exporting every tool (export *) loaded them all at startup. Each tool's code now
// loads the first time it's opened (see life/index.js).
export * from "./life/index.js";
export * from "./life/common.js";
export { monthSpend } from "./life/budget.js";
export { todayCalories } from "./life/food.js";
