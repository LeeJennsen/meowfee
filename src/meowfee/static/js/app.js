// Meowfee entry point. The app lives in ./app/; this re-exports it (other screens
// import from here) and starts it.
export * from "./app/session.js";
export * from "./app/theme.js";
export * from "./app/router.js";
export * from "./app/device.js";
export * from "./app/home.js";
export * from "./app/settings.js";
import "./app/update.js";   // error messages instead of silent failures; picks up new versions
import { boot } from "./app/session.js";
import { initFx } from "./fx/index.js";
import { i18nReady } from "./core/i18n.js";
import { bootstrap } from "./bootstrap/main.js";

bootstrap();   // adapters, use cases and settings migrations (bootstrap/main.js)
initFx();
// Not in English: the translation tables first (they started loading already), so the first
// screen comes up translated. In English this is immediate.
i18nReady.then(boot);
