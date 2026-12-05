// Milestone 3: the numpad's keys, shortcuts, the sheet's swipe, the holiday layer, and design
// fitness checks on the real stylesheets (contrast, no banned decoration, one icon stroke).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { js } from "./layers.mjs";

const { numpadKey } = await js("domain/calc/receiptInput.js");
const { keyAction } = await js("ui/shell/keys.js");
const { dragCloses } = await js("ui/primitives/gestures.js");
const { densityFor, KIND_OF } = await js("ui/ambient.js");
const CSS = new URL("../../src/meowfee/static/css/", import.meta.url);
const css = (f) => readFileSync(new URL(f, CSS), "utf8");
const type = (keys, opts) => keys.reduce((e, k) => numpadKey(e, k, opts), "");

// WCAG relative luminance and contrast of two #rrggbb colours.
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function tokens(block) {
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
}

export const tests = {
  "numpad: well-formed sums as you type"() {
    assert.equal(type(["1", "8", ".", "9", "0", "+", "2", ".", "5"]), "18.90+2.5");
    assert.equal(type(["1", "8", ".", "9", "0", "+", "2", ".", "5", "="]), "21.4");
    assert.equal(type(["5", "+", "×"]), "5×");                          // a new operator replaces the last
    assert.equal(type(["+", "5"]), "5");                                // no leading operator
    assert.equal(type(["1", ".", ".", "5"]), "1.5");                    // one decimal point per number
    assert.equal(type(["1", ".", "2", "3", "4"]), "1.23");             // at most the currency's minor digits
    assert.equal(type(["1", ".", "2"], { currency: "JPY" }), "12");     // no decimals in yen
    assert.equal(type([".", "5"]), "0.5");
    assert.equal(type(["0", "5"]), "5");
    assert.equal(type(["1", "2", "⌫"]), "1");
    assert.equal(type(["1", "2", "C"]), "");
    assert.equal(type(["4", "5", "÷", "3", "="]), "15");
    assert.equal(type(["2", "÷", "0", "="]), "2÷0");                     // nothing sensible: left as typed
  },
  "shortcuts: 1–5, Ctrl/⌘+K, /, N and + — never while typing or in a sheet"() {
    assert.deepEqual(keyAction({ key: "3" }), { tab: 2 });
    assert.deepEqual(keyAction({ key: "k", metaKey: true }), { search: true });
    assert.deepEqual(keyAction({ key: "K", ctrlKey: true }, { typing: true }), { search: true });   // works from a field too
    assert.deepEqual(keyAction({ key: "/" }), { search: true });
    assert.deepEqual(keyAction({ key: "n" }), { quickAdd: true });
    assert.deepEqual(keyAction({ key: "+" }), { quickAdd: true });
    assert.equal(keyAction({ key: "3" }, { typing: true }), null);
    assert.equal(keyAction({ key: "n" }, { sheetOpen: true }), null);
    assert.equal(keyAction({ key: "6" }), null);
    assert.equal(keyAction({ key: "3", altKey: true }), null);
  },
  "sheet: a flick or a long drag dismisses, a nudge springs back"() {
    assert.equal(dragCloses(40, 0.9, 600), true);      // fast flick
    assert.equal(dragCloses(200, 0.1, 600), true);     // dragged past ~30%
    assert.equal(dragCloses(60, 0.2, 600), false);     // a nudge
    assert.equal(dragCloses(10, 2, 600), false);       // a twitch, however fast
  },
  "ambient: every holiday has a drift; density stays low"() {
    for (const id of ["christmas", "cny", "raya", "deepavali", "midautumn", "valentine", "halloween", "birthday", "anniversary", "merdeka"]) assert.ok(KIND_OF[id], id);
    assert.equal(densityFor(390, 844), 8);
    assert.equal(densityFor(2560, 1440), 28);
    assert.equal(densityFor(2560, 1440, { weak: true }), 14);
    assert.equal(densityFor(100, 100), 6);
  },
  "design: text meets WCAG AA in Kinari and Evening Kissaten"() {
    const t = css("tokens.css");
    const light = tokens(t.slice(0, t.indexOf(':root[data-mode="dark"]')));
    const dark = { ...light, ...tokens(t.slice(t.indexOf(':root[data-mode="dark"]'), t.indexOf("/* ── More contrast"))) };
    for (const [name, th] of [["light", light], ["dark", dark]]) {
      for (const bg of ["--bg-canvas", "--bg-surface", "--bg-subtle"]) {
        assert.ok(contrast(th["--ink-primary"], th[bg]) >= 12, `${name} ink on ${bg}`);
        assert.ok(contrast(th["--ink-secondary"], th[bg]) >= 4.5, `${name} secondary on ${bg}: ${contrast(th["--ink-secondary"], th[bg]).toFixed(2)}`);
      }
      for (const a of ["--accent-brand", "--accent-positive", "--accent-danger"]) assert.ok(contrast(th[a], th["--bg-surface"]) >= 4.5, `${name} ${a}`);
      assert.ok(contrast(th["--on-accent"], th["--accent-brand"]) >= 4.5, `${name} text on the brand button`);
    }
    assert.equal(light["--bg-canvas"].toUpperCase(), "#F6F3EC");
    assert.equal(dark["--bg-canvas"].toUpperCase(), "#181512");     // walnut, never black
  },
  "design: every z-index is a layer of the ladder in tokens.css (no raw numbers)"() {
    const bad = [];
    for (const f of readdirSync(CSS).filter((x) => x.endsWith(".css") && x !== "tokens.css")) {
      const src = css(f).replace(/\/\*[\s\S]*?\*\//g, "");
      for (const m of src.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        for (const z of m[2].matchAll(/z-index:\s*([^;}]+)/g)) if (!/^(var|calc)\(\s*(var\()?--z-/.test(z[1].trim()) && z[1].trim() !== "auto") bad.push(`${f}: ${m[1].trim()} z-index ${z[1].trim()}`);
      }
    }
    assert.deepEqual(bad, []);
    const t = css("tokens.css");
    const z = Object.fromEntries([...t.matchAll(/--z-([a-z-]+):\s*(-?\d+)/g)].map((m) => [m[1], Number(m[2])]));
    // the order the screen depends on
    const ladder = ["base", "sticky-header", "bottom-nav", "fab", "holiday-ambient", "sheet-backdrop", "sheet", "modal", "toast", "lock-screen"];
    for (let i = 1; i < ladder.length; i++) assert.ok(z[ladder[i]] > z[ladder[i - 1]], `${ladder[i]} above ${ladder[i - 1]}`);
    assert.deepEqual([z["bottom-nav"], z.fab, z["holiday-ambient"], z.sheet, z.modal, z.toast, z["lock-screen"]], [30, 35, 40, 60, 70, 80, 100]);
  },
  "design: !important only for utilities ([hidden], .hidden, screen-reader-only) and switching motion off"() {
    const bad = [];
    for (const f of readdirSync(CSS).filter((x) => x.endsWith(".css"))) {
      const src = css(f).replace(/\/\*[\s\S]*?\*\//g, "");
      for (const m of src.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        if (!/!important/.test(m[2])) continue;
        const sel = m[1].trim(), body = m[2];
        const utility = /^(\.hidden|\[hidden\]|\.ved \[hidden\]|\.f-sr)$/.test(sel);
        const motion = [...body.matchAll(/([a-z-]+):[^;]*!important/g)].every((d) => /^(animation|transition|animation-duration|animation-iteration-count|transition-duration|scroll-behavior)$/.test(d[1]));
        if (!utility && !motion) bad.push(`${f}: ${sel}`);
      }
    }
    assert.deepEqual(bad, []);
  },
  "design: no banned decoration outside the game boards"() {
    const files = readdirSync(CSS).filter((f) => f.endsWith(".css"));
    assert.deepEqual(files.sort(), ["ambient.css", "features.css", "games.css", "primitives.css", "shell.css", "tokens.css"]);
    const bad = [];
    for (const f of files.filter((x) => x !== "games.css")) {
      const src = css(f).replace(/\/\*[\s\S]*?\*\//g, "");
      for (const m of src.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        const [sel, body] = [m[1].trim(), m[2]];
        if (/box-shadow:(?!\s*(none|var\(--shadow-float\)))/.test(body)) bad.push(`${f}: shadow on ${sel}`);
        if (/backdrop-filter|text-shadow/.test(body)) bad.push(`${f}: glass/text-shadow on ${sel}`);
        if (/background[^:;]*:[^;]*(linear|radial)-gradient/.test(body) && f !== "ambient.css") bad.push(`${f}: gradient on ${sel}`);
        if (f !== "tokens.css" && f !== "ambient.css" && /#[0-9a-fA-F]{3,8}\b/.test(body) && !/\.theme-|theme-dot/.test(sel)) bad.push(`${f}: hard-coded colour on ${sel}`);
        if (/content:\s*"[^"]*[\u{1F300}-\u{1FAFF}☀-➿]/u.test(body)) bad.push(`${f}: emoji decoration on ${sel}`);
      }
    }
    assert.deepEqual(bad, []);
  },
  "design: every stylesheet is well-formed (balanced braces, brackets and quotes per rule)"() {
    // One unclosed "(" makes the browser drop every rule after it, silently.
    const bad = [];
    for (const f of readdirSync(CSS).filter((x) => x.endsWith(".css"))) {
      const src = css(f).replace(/\/\*[\s\S]*?\*\//g, "");
      let depth = 0;
      for (const ch of src) { if (ch === "{") depth++; else if (ch === "}") depth--; if (depth < 0) break; }
      if (depth !== 0) bad.push(`${f}: braces off by ${depth}`);
      for (const m of src.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        const text = m[1] + m[2];
        let p = 0, q = null;
        for (const ch of text) { if (q) { if (ch === q) q = null; continue; } if (ch === '"' || ch === "'") q = ch; else if (ch === "(") p++; else if (ch === ")") p--; }
        if (p !== 0 || q) bad.push(`${f}: ${m[1].trim().slice(0, 60)}`);
      }
    }
    assert.deepEqual(bad, []);
  },
  "design: one icon set, 1.6px strokes, round caps"() {
    const src = readFileSync(new URL("../../src/meowfee/static/js/ui/primitives/icons.js", import.meta.url), "utf8");
    const widths = [...src.matchAll(/stroke-width="([\d.]+)"/g)].map((m) => m[1]).filter((w) => Number(w) < 2.2);   // dots drawn as 2.4+ stay
    assert.deepEqual([...new Set(widths)], ["1.6"]);
    assert.ok(/stroke-linecap="round" stroke-linejoin="round"/.test(src));
    const js = (p) => readdirSync(new URL(`../../src/meowfee/static/js/${p}`, import.meta.url));
    assert.ok(!js("app").includes("icons.js") && !js("pet").includes("icons.js"), "the old icon sets are gone");
  },
};
