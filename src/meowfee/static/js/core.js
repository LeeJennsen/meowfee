// Shared helpers — re-exported from small modules in ./core/.
export * from "./core/dom.js";
export { read, write, loop, whileVisible, bounds, remeasure, frameStats, holdFrames } from "./core/frame.js";
export * from "./core/events.js";
export * from "./core/api.js";
export * from "./core/transfer.js";
export * from "./core/store.js";
export * from "./core/socket.js";
export * from "./core/ui.js";
export * from "./core/format.js";
export * from "./core/effects.js";
export * from "./core/charts.js";
export * from "./core/back.js";
export { isNative, backend, CREDENTIALS } from "./core/native.js";
export * from "./core/i18n.js";
