// Architecture fitness check: the hexagonal layers under static/js only depend inwards.
//
//   domain/       imports only domain/; no DOM, browser, storage, network or native APIs
//   application/  imports only domain/ and application/; same restrictions
//   adapters/     implements application/ports.js; never imports use cases, bootstrap/ or any screen
//   bootstrap/    may import anything except screens
//   screens       (app/, life/, chat/, ui/ … everything else) never import adapters/ or
//                 bootstrap/: they reach use cases through application/services.js
//                 (app.js, the entry point, is the one module that starts bootstrap), and never
//                 import domain/ directly either: application/ is their way in
//   screens (all of them) never call the server, write items, touch device storage or call a
//                 Capacitor plugin themselves: application/remote.js, ui/items.js,
//                 application/prefs.js, services.device.* (adapters/native)
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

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
  "architecture: screens reach domain/ only through application/"() {
    assert.deepEqual(violations((from, to) => layerOf(from) === "screens" && to.startsWith("domain/")), []);
  },
  "architecture: no screen does I/O of its own (server, item writes, storage, fetch, native plugins) — no exceptions"() {
    const IO = new Set(["api", "post", "patch", "del", "addItem", "saveItem", "removeItem", "restoreItem", "loadItems", "send"]);
    const bad = [];
    for (const f of files) {
      const r = rel(f);
      if (layerOf(r) !== "screens") continue;   // every screen: Today, Finance, Life, Together, Play, the shell
      const raw = readFileSync(f, "utf8"), src = code(raw);
      for (const m of raw.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
        const to = rel(resolve(dirname(f), m[2]));
        if (!["core.js", "core/api.js", "core/store.js"].includes(to)) continue;
        for (const n of m[1].split(",").map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) if (IO.has(n)) bad.push(`${r} imports ${n} from ${to}`);
      }
      for (const [name, re] of [["localStorage", /\blocalStorage\b/], ["sessionStorage", /\bsessionStorage\b/], ["indexedDB", /\bindexedDB\b/], ["fetch", /(?<![\w.])fetch\s*\(/], ["XMLHttpRequest", /\bXMLHttpRequest\b/], ["a Capacitor plugin", /(?<![\w.])plugin\s*\(/]]) {
        if (re.test(src)) bad.push(`${r} uses ${name}`);
      }
    }
    assert.deepEqual(bad, []);
  },
  "architecture: core/ (infrastructure) never imports use cases, adapters or bootstrap"() {
    assert.deepEqual(violations((from, to) => layerOf(from) === "infra" && (to.startsWith("application/") || to.startsWith("bootstrap/") || to.startsWith("adapters/"))), []);
  },
  "architecture: every module parses and links as an ES module (duplicate names, imports of names that don't exist)"() {
    // Parse only, never run: one child process with vm.SourceTextModule over every file.
    const list = files.filter((f) => !rel(f).startsWith("vendor/") && rel(f) !== "bootstrap/theme-boot.js");
    // Then link them all (still without running): every named import must exist in the module it names.
    const script = `const vm = require("node:vm"), fs = require("node:fs"), path = require("node:path"); const bad = [], mods = new Map();
      const ctx = vm.createContext({});
      const get = (f) => { if (!mods.has(f)) mods.set(f, new vm.SourceTextModule(fs.readFileSync(f, "utf8"), { identifier: f, context: ctx })); return mods.get(f); };
      const external = () => new vm.SyntheticModule([], () => {}, { context: ctx });
      (async () => {
        for (const f of JSON.parse(process.argv[1])) { try { get(f); } catch (e) { bad.push(f + ": " + e.message); } }
        for (const f of JSON.parse(process.argv[1])) {
          if (!mods.has(f) || mods.get(f).status !== "unlinked") continue;   // linked already as a dependency
          try { await mods.get(f).link((spec, ref) => (spec.startsWith(".") ? get(path.resolve(path.dirname(ref.identifier), spec)) : external())); }
          catch (e) { bad.push(f + ": " + e.message); }
        }
        process.stdout.write(JSON.stringify([...new Set(bad)]));
      })();`;
    const out = execFileSync(process.execPath, ["--experimental-vm-modules", "--no-warnings", "-e", script, JSON.stringify(list)], { encoding: "utf8", maxBuffer: 1 << 24 });
    assert.deepEqual(JSON.parse(out).map((x) => x.replace(ROOT + sep, "")), []);
  },
  "architecture: a module never uses a name it only re-exports (export { X } from … makes no local X)"() {
    // The "CURRENCIES is not defined" crash: shared.js passed CURRENCIES on with `export { … } from`
    // and also used it itself, which throws a ReferenceError only when that line runs.
    const bad = [];
    for (const f of files.filter((x) => !rel(x).startsWith("vendor/"))) {
      const src = code(readFileSync(f, "utf8"));
      const reexported = new Set();
      for (const m of src.matchAll(/\bexport\s*\{([^}]*)\}\s*from\s*["'][^"']+["']/g))
        for (const part of m[1].split(",")) { const name = part.trim().split(/\s+as\s+/)[0].trim(); if (name && name !== "default") reexported.add(name); }
      if (!reexported.size) continue;
      const local = new Set();
      for (const m of src.matchAll(/\bimport\s*\{([^}]*)\}\s*from/g)) for (const p of m[1].split(",")) { const n = p.trim().split(/\s+as\s+/).pop().trim(); if (n) local.add(n); }
      for (const m of src.matchAll(/\bimport\s+(?:\*\s+as\s+)?([\w$]+)\s*(?:,|from)/g)) local.add(m[1]);
      for (const m of src.matchAll(/\b(?:const|let|var|function\*?|class)\s+([\w$]+)/g)) local.add(m[1]);
      const body = src.replace(/\bexport\s*\{[^}]*\}\s*from\s*["'][^"']+["'];?/g, "").replace(/\bimport\s*\{[^}]*\}\s*from\s*["'][^"']+["'];?/g, "")
        .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""');
      for (const name of reexported) {
        if (local.has(name)) continue;
        if (new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$]|\\s*:(?!:))`).test(body)) bad.push(`${rel(f)} uses ${name} without importing it`);
      }
    }
    assert.deepEqual(bad, []);
  },
  "architecture: every import resolves to a file"() {
    const missing = files.flatMap((f) => importsOf(f, { types: false }).filter((to) => !to.startsWith("..") && !files.some((x) => rel(x) === to)).map((to) => `${rel(f)} → ${to}`));
    assert.deepEqual(missing, []);
  },
  "architecture: only ui/shell/history moves between pages (screens never touch history or the address)"() {
    // One navigation controller: navigate()/back()/backLayer() in ui/shell/history.js. The native
    // adapters (push notifications, the Android back button) are the platform's edge and may too.
    const bad = [];
    for (const f of files) {
      const r = rel(f);
      if (r === "ui/shell/history.js" || r.startsWith("adapters/")) continue;
      const src = code(readFileSync(f, "utf8"));
      for (const [name, re] of [["location.hash =", /(?<![\w.])location\.hash\s*=(?!=)/], ["location.replace(", /\blocation\.replace\(/],
        ["history.pushState/replaceState/back/go", /\bhistory\.(pushState|replaceState|back|go)\(/]]) if (re.test(src)) bad.push(`${r} uses ${name}`);
    }
    assert.deepEqual(bad, []);
  },
};
