// Runs every tests/js/*.test.mjs (the pure game logic under static/js/games/logic).
// Each test file exports `tests`: { name: () => void } and throws on failure.
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
let failed = 0, passed = 0;
for (const f of readdirSync(here).filter((x) => x.endsWith(".test.mjs")).sort()) {
  const { tests } = await import(pathToFileURL(join(here, f)).href);
  for (const [name, fn] of Object.entries(tests)) {
    try { await fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${f} › ${name}\n  ${e?.stack || e}`); }
  }
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
