// Settings migrations: versioned, snapshot first, nothing lost, safe to run twice.
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const P = await js("domain/prefs/migrations.js");
const { makeMigratePrefs } = await js("application/settings/migratePrefs.js");
const { localSettings } = await js("adapters/persistence/settings.js");

/** A localStorage stand-in. */
function memoryStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), dump: () => Object.fromEntries(m) };
}
const clock = { now: () => 1_765_000_000_000, today: () => "2026-12-05", hour: () => 9 };
const OLD = {
  "voi.lang": "ms", "voi.currency": "MYR", "meowfee.currency": "SGD",          // the newer name wins
  "meowfee.side.open": JSON.stringify(["life", "pet", "finance"]),
  "meowfee.theme": JSON.stringify({ theme: "sakura", mode: "light", look: "cafe", icons: "emoji", size: "l" }),
  "meowfee.fx": JSON.stringify({ level: "gentle", d3: "on", glow: "neon", cats: false }), "other.app.key": "untouched",
};

export const tests = {
  "prefs v1: voi.* names move over, old sidebar groups are rewritten"() {
    const { prefs, ran } = P.migrate(OLD, P.MIGRATIONS.filter((m) => m.to === 1));
    assert.equal(ran.length, 1);
    assert.equal(prefs["meowfee.lang"], "ms");
    assert.equal(prefs["meowfee.currency"], "SGD");
    assert.ok(!Object.keys(prefs).some((k) => k.startsWith("voi.")));
    assert.deepEqual(JSON.parse(prefs["meowfee.side.open"]), ["wellbeing", "plans", "play", "finance"]);
    assert.equal(prefs[P.VERSION_KEY], "1");
  },
  "prefs: running again changes nothing (idempotent)"() {
    const once = P.migrate(OLD).prefs;
    const twice = P.migrate(once);
    assert.deepEqual(twice.prefs, once);
    assert.deepEqual(twice.ran, []);
    for (const m of P.MIGRATIONS) assert.deepEqual(m.run(m.run(OLD)), m.run(OLD), `step ${m.to}`);
  },
  "prefs v2 (Milestone 3): one look, light or dark; effects become the ambient switch; Life replaces Wellbeing and Plans"() {
    const { prefs, from, to, ran } = P.migrate(OLD);
    assert.equal(from, 0); assert.equal(to, 2); assert.equal(ran.length, 2);
    assert.deepEqual(JSON.parse(prefs["meowfee.theme"]), { size: "l", mode: "light" });   // sakura, café, emoji icons gone; text size kept
    assert.deepEqual(JSON.parse(prefs["meowfee.fx"]), { ambient: "on", cats: false });
    assert.deepEqual(JSON.parse(prefs["meowfee.side.open"]), ["play", "finance", "life"]);
    const v2 = P.MIGRATIONS.find((m) => m.to === 2);
    const night = v2.run({ "meowfee.theme": JSON.stringify({ theme: "mocha-night", font: "playful" }), "meowfee.fx": JSON.stringify({ level: "off" }) });
    assert.deepEqual(JSON.parse(night["meowfee.theme"]), { mode: "dark" });
    assert.deepEqual(JSON.parse(night["meowfee.fx"]), { ambient: "off", cats: true });
    assert.deepEqual(JSON.parse(v2.run({ "meowfee.theme": JSON.stringify({ mode: "dark", font: "readable" }) })["meowfee.theme"]), { mode: "dark", font: "readable" });
    assert.deepEqual(JSON.parse(v2.run({ "meowfee.fx": "full" })["meowfee.fx"]), { ambient: "on", cats: true });   // an older plain value
  },
  "migratePrefs: snapshot first, then migrate; other apps' keys untouched"() {
    const storage = memoryStorage(OLD);
    const r = makeMigratePrefs({ settings: localSettings(storage), clock })();
    assert.equal(r.to, 2);
    const after = storage.dump();
    const snap = JSON.parse(after["meowfee.backup.v0"]);
    assert.equal(snap.version, 0);
    for (const [k, v] of Object.entries(OLD)) if (k !== "other.app.key") assert.equal(snap.prefs[k], v, k);   // every old value kept
    assert.equal(after["other.app.key"], "untouched");
    assert.equal(after["meowfee.lang"], "ms");
    assert.ok(!("voi.lang" in after));
    // second start: nothing to do, no new snapshot
    assert.deepEqual(makeMigratePrefs({ settings: localSettings(storage), clock })().ran, []);
    assert.deepEqual(Object.keys(storage.dump()).filter((k) => k.startsWith("meowfee.backup.")), ["meowfee.backup.v0"]);
  },
  "migratePrefs: a failing step leaves every setting as it was (the snapshot is still there)"() {
    const storage = memoryStorage(OLD);
    const boom = [{ to: 1, name: "broken", run() { throw new Error("nope"); } }];
    const errors = [];
    const r = makeMigratePrefs({ settings: localSettings(storage), clock, logger: { info() {}, error: (e) => errors.push(e) } }, boom)();
    assert.ok(r.error); assert.deepEqual(errors, ["prefs.migrate.failed"]);
    const after = storage.dump();
    for (const [k, v] of Object.entries(OLD)) assert.equal(after[k], v, k);
    assert.ok(after["meowfee.backup.v0"]);
  },
  "migratePrefs: keeps only the newest two snapshots, and never folds snapshots into snapshots"() {
    const storage = memoryStorage({ "meowfee.backup.v0": "{}", "meowfee.backup.v1": "{}", "meowfee.prefs.version": "2", "meowfee.lang": "en" });
    const steps = [{ to: 3, name: "x", run: (p) => ({ ...p, "meowfee.lang": "id" }) }];
    makeMigratePrefs({ settings: localSettings(storage), clock }, steps)();
    const keys = Object.keys(storage.dump()).filter((k) => k.startsWith("meowfee.backup.")).sort();
    assert.deepEqual(keys, ["meowfee.backup.v1", "meowfee.backup.v2"]);
    assert.ok(!Object.keys(JSON.parse(storage.dump()["meowfee.backup.v2"]).prefs).some((k) => k.startsWith("meowfee.backup.")));
    assert.equal(storage.dump()["meowfee.lang"], "id");
  },
  "prefs: the offline outbox survives a settings rewrite"() {
    const storage = memoryStorage({ "meowfee.outbox": "[1]", "meowfee.lang": "en" });
    localSettings(storage).writeAll({ "meowfee.lang": "ms" });
    assert.equal(storage.dump()["meowfee.outbox"], "[1]");
  },
};
