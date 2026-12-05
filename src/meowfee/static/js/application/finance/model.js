// application/finance/model — Finance's read model for the screens: the domain engine and
// forecast (made with the live context the screens hold) and the fixed lists. Screens import
// this, never domain/ directly.
export { makeFinanceEngine, CFG_DEFAULTS } from "../../domain/finance/engine.js";
export { makeForecast } from "../../domain/finance/forecast.js";
export * from "../../domain/finance/catalog.js";
export { smartDefaults, noteSuggestions } from "../../domain/finance/defaults.js";
