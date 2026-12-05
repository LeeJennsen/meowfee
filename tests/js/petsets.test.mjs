// Pet outfit sets and limited holiday sets (domain/pets/sets).
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const S = await js("domain/pets/sets.js");
const PRICES = { acc: { crown: 120, santahat: 60, tophat: 60 }, outfit: { gown: 110, wintercozy: 90, tuxedo: 100 } };
const SETS = { royal: { name: "Royal", acc: "crown", outfit: "gown" }, gent: { name: "Gent", acc: "tophat", outfit: "tuxedo" },
  xmas: { name: "Winter", acc: "santahat", outfit: "wintercozy", season: ["christmas", "newyear"] } };
const ctx = (owned = [], on = []) => ({ price: (c, k) => PRICES[c][k] ?? null, owns: (c, k) => owned.includes(`${c}:${k}`), on });

export const tests = {
  "sets: the whole set at 15% off; pieces you own come off the price"() {
    const a = S.setStatus("royal", SETS.royal, ctx());
    assert.deepEqual([a.cost, a.full, a.owned, a.available, a.limited], [196, 196, false, true, false]);
    const b = S.setStatus("gent", SETS.gent, ctx(["acc:tophat"]));
    assert.deepEqual([b.cost, b.full, b.owned], [85, 136, false]);
    const c = S.setStatus("gent", SETS.gent, ctx(["acc:tophat", "outfit:tuxedo"]));
    assert.deepEqual([c.cost, c.owned, c.available], [0, true, false]);
  },
  "holiday sets: on sale only in their season, listed first then; kept once yours"() {
    assert.equal(S.setStatus("xmas", SETS.xmas, ctx([], ["christmas"])).available, true);
    const off = S.setStatus("xmas", SETS.xmas, ctx([], ["cny"]));
    assert.deepEqual([off.limited, off.inSeason, off.available, off.show], [true, false, false, false]);
    assert.equal(S.setStatus("xmas", SETS.xmas, ctx(["acc:santahat", "outfit:wintercozy"], [])).show, true);   // in the wardrobe
    assert.deepEqual(S.listSets(SETS, ctx([], new Set(["newyear"]))).map((s) => s.key), ["xmas", "gent", "royal"]);
    assert.deepEqual(S.listSets(SETS, ctx([], [])).map((s) => s.key), ["gent", "royal"]);
  },
  "sets: trying both pieces on finds their set"() {
    assert.equal(S.setFor(SETS, "tophat", "tuxedo"), "gent");
    assert.equal(S.setFor(SETS, "crown", "tuxedo"), null);
  },
};
