// Architecture fitness check: the hexagonal layers under static/js only depend inwards.
//
//   domain/       imports only domain/; no DOM, browser, storage, network or native APIs
//   application/  imports only domain/ and application/; same restrictions
//   adapters/     implements application/ports.js; never imports use cases, bootstrap/ or any screen
//   bootstrap/    may import anything except screens
//   screens       (app/, life/, chat/, ui/ … everything else) never import adapters/ or
//                 bootstrap/: they reach use cases through application/services.js
//                 (app.js, the entry point, is the one module that starts bootstrap)
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../src/meowfee/static/js");
const LAYERS = ["domain", "application", "adapters", "bootstrap"];
const INFRA = ["core", "vendor"];   // shared plumbing (api, store, socket…) adapters may use

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name.endsWith(".js")) out.push(p);
  }
  return out;
}
const files = walk(ROOT);
const rel = (p) => relative(ROOT, p).split(sep).join("/");
const top = (r) => r.split("/")[0].replace(/\.js$/, "");   // "core.js" (the barrel) counts as core/
const layerOf = (r) => (LAYERS.includes(top(r)) ? top(r) : INFRA.includes(top(r)) ? "infra" : "screens");

/** Code without comments (comments may mention window, fetch… in prose). */
function code(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}
/**
 * Every module a file imports: static, re-export, dynamic, new URL(…, import.meta.url), and
 * JSDoc type imports ({import("../x.js").T}: a type dependency is still a dependency).
 * With `types: false`, only modules that load at run time.
 */
function importsOf(file, { types = true } = {}) {
  const raw = readFileSync(file, "utf8"), src = code(raw);
  const specs = new Set();
  for (const re of [/\bfrom\s*["']([^"']+)["']/g, /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g, /^\s*import\s*["']([^"']+)["']/gm, /new URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url/g]) {
    for (const m of src.matchAll(re)) specs.add(m[1]);
  }
  if (types) for (const m of raw.matchAll(/\{[^}\n]*?import\(\s*["']([^"']+)["']\s*\)/g)) specs.add(m[1]);
  return [...specs].filter((s) => s.startsWith(".")).map((s) => rel(resolve(dirname(file), s)));
}

const FORBIDDEN = [
  ["window", /\bwindow\b/], ["document", /\bdocument\b/], ["localStorage", /\blocalStorage\b/], ["sessionStorage", /\bsessionStorage\b/],
  ["indexedDB", /\bindexedDB\b/], ["fetch", /\bfetch\s*\(/], ["XMLHttpRequest", /\bXMLHttpRequest\b/], ["navigator", /\bnavigator\b/],
  ["Capacitor", /\bCapacitor\b/], ["globalThis", /\bglobalThis\b/], ["eval", /\beval\s*\(/], ["new Function", /\bnew\s+Function\b/],
  ["setTimeout", /\bsetTimeout\b/], ["addEventListener", /\baddEventListener\b/],
];
const violations = (pred) => files.flatMap((f) => importsOf(f).filter((to) => pred(rel(f), to)).map((to) => `${rel(f)} → ${to}`));

export const tests = {
  "architecture: the layers exist"() {
    for (const l of LAYERS) assert.ok(files.some((f) => rel(f).startsWith(l + "/")), `no ${l}/ files`);
  },
  "architecture: domain/ imports only domain/"() {
    assert.deepEqual(violations((from, to) => from.startsWith("domain/") && !to.startsWith("domain/")), []);
  },
  "architecture: application/ imports only domain/ and application/"() {
    assert.deepEqual(violations((from, to) => from.startsWith("application/") && !to.startsWith("domain/") && !to.startsWith("application/")), []);
  },
  "architecture: domain/ and application/ use no DOM, browser, storage, network or native API (and no eval)"() {
    const bad = [];
    for (const f of files.filter((f) => /^(domain|application)\//.test(rel(f)))) {
      const src = code(readFileSync(f, "utf8"));
      for (const [name, re] of FORBIDDEN) if (re.test(src)) bad.push(`${rel(f)} uses ${name}`);
    }
    assert.deepEqual(bad, []);
  },
  "architecture: adapters/ implement ports (application/ports.js) but don't call use cases, bootstrap or screens"() {
    assert.deepEqual(violations((from, to) => from.startsWith("adapters/") && ((to.startsWith("application/") && to !== "application/ports.js") || to.startsWith("bootstrap/") || layerOf(to) === "screens")), []);
  },
  "architecture: bootstrap/ doesn't import screens"() {
    assert.deepEqual(violations((from, to) => from.startsWith("bootstrap/") && layerOf(to) === "screens"), []);
  },
  "architecture: screens never import adapters/ or bootstrap/ (only app.js starts bootstrap)"() {
    assert.deepEqual(violations((from, to) => layerOf(from) === "screens" && from !== "app.js" && (to.startsWith("adapters/") || to.startsWith("bootstrap/"))), []);
    assert.deepEqual(violations((from, to) => from === "app.js" && to.startsWith("adapters/")), []);
  },
  "architecture: core/ (infrastructure) never imports use cases, adapters or bootstrap"() {
    assert.deepEqual(violations((from, to) => layerOf(from) === "infra" && (to.startsWith("application/") || to.startsWith("bootstrap/") || to.startsWith("adapters/"))), []);
  },
  "architecture: every import resolves to a file"() {
    const missing = files.flatMap((f) => importsOf(f, { types: false }).filter((to) => !to.startsWith("..") && !files.some((x) => rel(x) === to)).map((to) => `${rel(f)} → ${to}`));
    assert.deepEqual(missing, []);
  },
};
