// Visiting friends' pets (domain/pets/visit) and keeping the 3D pet's element across redraws (fx/keep).
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const V = await js("domain/pets/visit.js");
const K = await js("fx/keep.js");

const L = [
  { user_id: 7, owner: "zoe", relation: "friend" },
  { user_id: 3, owner: "Bob", relation: "partner" },
  { user_id: 9, owner: "Amy", relation: "friend" },
  { user_id: 9, owner: "Amy", relation: "friend" },
];
const live3D = () => { let alive = true; return { el: { _p3: { alive: () => alive } }, kill: () => { alive = false; } }; };

export const tests = {
  "visit: partner first, then friends by name, each once"() {
    assert.deepEqual(V.visitOrder(L).map((x) => x.user_id), [3, 9, 7]);
    assert.deepEqual(V.visitOrder([]), []);
    assert.deepEqual(V.visitOrder(undefined), []);
  },
  "visit: a link opens that friend's pet, anything else the first"() {
    const o = V.visitOrder(L);
    assert.equal(V.pickVisit(o, "7").user_id, 7);
    assert.equal(V.pickVisit(o, 42).user_id, 3);
    assert.equal(V.pickVisit(o, undefined).user_id, 3);
    assert.equal(V.pickVisit([], 1), null);
  },
  "visit: only a partner's pet can have yours over to stay; moods read as words"() {
    assert.equal(V.canSendOver({ user_id: 3, owner: "B", relation: "partner" }), true);
    assert.equal(V.canSendOver({ user_id: 7, owner: "Z", relation: "friend" }), false);
    assert.equal(V.canSendOver(null), false);
    assert.match(V.moodWord("low"), /Needs love/);
    assert.equal(V.moodWord("sparkly"), "sparkly");
  },
  "3D host: a redraw gets the same live element back, updated, not a new canvas"() {
    const keep = K.makeKeeper();
    let made = 0, updated = 0;
    const a = live3D();
    const make = () => { made++; return a.el; };
    const first = keep("head", make, () => updated++);
    const again = keep("head", () => { made++; return live3D().el; }, () => updated++);
    assert.equal(first, again);
    assert.equal(made, 1);
    assert.equal(updated, 1);
  },
  "3D host: once its 3D pet is gone (or there never was one), a fresh element is made"() {
    const keep = K.makeKeeper();
    const a = live3D();
    keep("k", () => a.el);
    a.kill();
    const b = live3D();
    assert.equal(keep("k", () => b.el), b.el);
    const flat = {};   // no WebGL: nothing to keep
    assert.equal(keep("flat", () => flat), flat);
    assert.notEqual(keep("flat", () => ({})), flat);
    assert.equal(keep.size(), 1);
  },
};
