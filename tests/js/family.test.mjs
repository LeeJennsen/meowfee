import assert from "node:assert/strict";
import { L } from "./logic.mjs";

const B = await import(L + "battleship.js");
const K = await import(L + "congkak.js");
const S = await import(L + "snakes.js");
const D = await import(L + "ludo.js");
const LEVELS = ["easy", "medium", "hard"];

const FLEET = [{ r: 0, c: 0, len: 4, dir: "h" }, { r: 2, c: 0, len: 3, dir: "v" }, { r: 2, c: 2, len: 3, dir: "h" }, { r: 7, c: 6, len: 2, dir: "h" }, { r: 5, c: 7, len: 2, dir: "v" }];

// Play bots against each other until the game ends; every move must be legal.
function botGame(G, s, levels, cap = 5000) {
  let k = 0;
  while (!G.result(s)) {
    assert.ok(k++ < cap, "game did not end");
    const seats = G.turn(s) !== null ? [G.turn(s)] : [0, 1].filter((i) => G.canAct(s, i));
    const seat = seats[0];
    const mv = G.bot(s, seat, levels[seat % levels.length]);
    const n = G.apply(s, mv, seat);
    assert.ok(n, `illegal bot move ${JSON.stringify(mv)}`);
    s = n;
  }
  return s;
}

export const tests = {
  "battleship: placement is validated"() {
    let s = B.init(2, 0);
    assert.equal(B.turn(s), null);
    assert.ok(B.canAct(s, 0) && B.canAct(s, 1));
    assert.equal(B.apply(s, { place: FLEET.slice(0, 4) }, 0), null);                       // missing a ship
    assert.equal(B.apply(s, { place: [...FLEET.slice(0, 4), { r: 0, c: 1, len: 2, dir: "h" }] }, 0), null); // overlap
    assert.equal(B.apply(s, { place: [...FLEET.slice(0, 4), { r: 7, c: 7, len: 2, dir: "h" }] }, 0), null); // off the board
    assert.equal(B.apply(s, { place: [...FLEET.slice(0, 4), { r: 7, c: 0, len: 3, dir: "h" }] }, 0), null); // wrong lengths
    s = B.apply(s, { place: FLEET }, 0);
    assert.ok(s && !B.canAct(s, 0) && B.canAct(s, 1));
    assert.equal(B.apply(s, { place: FLEET }, 0), null);
    assert.equal(B.apply(s, { shot: 0 }, 0), null);           // not until both have placed
    for (let k = 0; k < 20; k++) assert.ok(B.validFleet(B.randomFleet()));
  },
  "battleship: hits fire again, misses pass, sinking all wins"() {
    let s = B.apply(B.apply(B.init(2, 0), { place: FLEET }, 0), { place: FLEET }, 1);
    assert.equal(B.turn(s), 0);
    s = B.apply(s, { shot: 0 }, 0);
    assert.equal(s.turn, 0); assert.ok(s.lastShot.hit);
    assert.equal(B.apply(s, { shot: 0 }, 0), null);           // already shot
    s = B.apply(s, { shot: 60 }, 0);
    assert.equal(s.turn, 1); assert.ok(!s.lastShot.hit);
    s = B.apply(s, { shot: 60 }, 1);
    for (const i of [1, 2]) s = B.apply(s, { shot: i }, 0);
    s = B.apply(s, { shot: 3 }, 0);
    assert.equal(s.lastShot.sunk, 4);
    for (const sh of FLEET) for (const i of B.cellsOf(sh)) { const n = B.apply(s, { shot: i }, 0); if (n) s = n; }
    assert.equal(B.result(s).winner, 0);
  },
  "battleship: the bot follows up a hit, and every level finishes"() {
    let s = B.apply(B.apply(B.init(2, 1), { place: FLEET }, 0), { place: FLEET }, 1);
    s = B.apply(s, { shot: 9 }, 1);    // (1,1): a miss next to nothing
    s = B.apply(s, { shot: 9 }, 0);    // a miss: hand back
    s = B.apply(s, { shot: 0 }, 1);    // hit the 4-ship at (0,0)
    for (let k = 0; k < 10; k++) { const mv = B.bot(s, 1, "medium"); assert.ok([1, 8].includes(mv.shot)); }
    s = B.apply(s, { shot: 1 }, 1);
    for (let k = 0; k < 10; k++) assert.equal(B.bot(s, 1, "hard").shot, 2);
    for (const a of LEVELS) for (const b of LEVELS) botGame(B, B.init(2, 0), [a, b]);
  },
  "battleship: the hard bot beats the easy one most of the time"() {
    let hard = 0;
    for (let k = 0; k < 12; k++) if (B.result(botGame(B, B.init(2, k % 2), ["hard", "easy"])).winner === 0) hard++;
    assert.ok(hard >= 8, `hard won ${hard}/12`);
  },
  "congkak: sowing skips the other store and relays"() {
    let s = K.init(2, 0);
    assert.equal(s.b.reduce((a, b) => a + b, 0), 98);
    // house 0: 7 seeds land in 1..7, the last in your store: go again
    let n = K.apply(s, 0, 0);
    assert.equal(n.b[7], 1); assert.equal(n.turn, 0); assert.ok(n.last.extra);
    assert.equal(K.apply(n, 0, 0), null);                      // empty house
    assert.equal(K.apply(s, 0, 1), null);                      // not your turn
    // the opponent's store is skipped
    const b = Array(16).fill(0); b[6] = 12; b[10] = 1;
    n = K.apply({ b, turn: 0, over: false, last: null }, 6, 0);
    assert.equal(n.b[15], 0);
    assert.equal(n.b.reduce((x, y) => x + y, 0), 13);
    // relay: last seed in a full house picks it up
    n = K.apply(s, 1, 0);
    assert.ok(n.last.relays >= 1);
    assert.equal(n.b.reduce((x, y) => x + y, 0), 98);
  },
  "congkak: captures and the end of the game"() {
    const b = Array(16).fill(0); b[0] = 1; b[13] = 5; b[9] = 2;
    // house 0 → lands in empty house 1 (own side): captures it and the opposite (13)
    let n = K.apply({ b, turn: 0, over: false, last: null }, 0, 0);
    assert.equal(n.b[7], 6); assert.equal(n.b[13], 0); assert.equal(n.last.captured, 6);
    assert.ok(!n.over); assert.equal(n.turn, 1);
    // seat 1 sows 9 → 10, 11 (empty, own side: captures 1); then seat 0 has nothing: game over
    n = K.apply(n, 1, 1);
    assert.ok(n.over); assert.equal(n.b[15], 2); assert.equal(n.b[7], 6);
    assert.equal(K.result(n).winner, 0);
    for (const a of LEVELS) for (const c of LEVELS) {
      const end = botGame(K, K.init(2, 0), [a, c]);
      assert.equal(end.b[7] + end.b[15], 98);
    }
  },
  "snakes: ladders, snakes, bounce and win"() {
    let s = S.init(2, 0);
    s = S.apply(s, { roll: 1 }, 0);
    assert.equal(s.pos[0], 38); assert.equal(s.event.kind, "ladder");
    assert.equal(S.apply(s, { roll: 7 }, 1), null);
    assert.equal(S.apply(s, { roll: 2 }, 0), null);
    s = { pos: [10, 13], turn: 1, sixes: 0, event: null };
    s = S.apply(s, { roll: 3 }, 1);
    assert.equal(s.pos[1], 6); assert.equal(s.event.kind, "snake");
    s = { pos: [97, 0], turn: 0, sixes: 0, event: null };
    s = S.apply(s, { roll: 5 }, 0);                // 102 → bounces to 98 → snake to 78
    assert.equal(s.event.kind, "snake"); assert.equal(s.event.landed, 98); assert.equal(s.pos[0], 78);
    s = { pos: [97, 0], turn: 0, sixes: 0, event: null };
    s = S.apply(s, { roll: 3 }, 0);
    assert.equal(S.result(s).winner, 0);
    // sixes roll again, three at most
    s = S.init(3, 0);
    s = S.apply(s, { roll: 6 }, 0); assert.equal(s.turn, 0);
    s = S.apply(s, { roll: 6 }, 0); assert.equal(s.turn, 0);
    s = S.apply(s, { roll: 6 }, 0); assert.equal(s.turn, 1);
    assert.deepEqual(S.cellOf(1), { r: 9, c: 0 }); assert.deepEqual(S.cellOf(11), { r: 8, c: 9 }); assert.equal(S.squareAt(0, 0), 100);
    for (const lv of LEVELS) botGame(S, S.init(4, 0), [lv]);
  },
  "ludo: leave base on a 6, capture, safe squares, exact finish"() {
    let s = D.init(2, 0);
    let n = D.apply(s, { roll: 3 }, 0);
    assert.equal(n.turn, 1); assert.equal(n.event.kind, "stuck");   // nothing can move
    n = D.apply(s, { roll: 6 }, 0);
    assert.equal(n.phase, "move");
    assert.equal(D.apply(n, { token: 9 }, 0), null);
    n = D.apply(n, { token: 0 }, 0);
    assert.equal(n.tokens[0][0], 0); assert.equal(n.turn, 0);         // a 6 rolls again
    // capture: green token on track square 5 (green progress 44), red lands there
    s = { ...D.init(2, 0), tokens: [[2, -1, -1, -1], [44, -1, -1, -1]] };
    assert.equal(D.square(1, 44), 5);
    n = D.apply(D.apply(s, { roll: 3 }, 0), { token: 0 }, 0);
    assert.equal(n.tokens[1][0], -1); assert.equal(n.turn, 0); assert.equal(n.event.captured, 1);
    // safe square: a star (8) protects
    s = { ...D.init(2, 0), tokens: [[5, -1, -1, -1], [47, -1, -1, -1]] };
    assert.equal(D.square(1, 47), 8);
    n = D.apply(D.apply(s, { roll: 3 }, 0), { token: 0 }, 0);
    assert.equal(n.tokens[1][0], 47); assert.equal(n.turn, 1);
    // exact finish
    s = { ...D.init(2, 0), tokens: [[54, 56, 56, 56], [-1, -1, -1, -1]] };
    n = D.apply(s, { roll: 3 }, 0);
    assert.equal(n.event.kind, "stuck");
    n = D.apply(s, { roll: 2 }, 0);
    n = D.apply(n, { token: 0 }, 0);
    assert.equal(D.result(n).winner, 0);
    // three sixes lose the turn
    s = { ...D.init(2, 0), tokens: [[10, -1, -1, -1], [-1, -1, -1, -1]], sixes: 2 };
    n = D.apply(s, { roll: 6 }, 0);
    assert.equal(n.turn, 1); assert.equal(n.event.kind, "three-sixes");
    assert.equal(D.TRACK_CELLS.length, 52);
    assert.equal(new Set(D.TRACK_CELLS.map(String)).size, 52);
  },
  "ludo: bots play 2–4 player games to the end"() {
    for (const lv of LEVELS) for (const n of [2, 3, 4]) botGame(D, D.init(n, 0), [lv, "medium", "hard", "easy"], 20000);
    let hard = 0;
    for (let k = 0; k < 10; k++) if (D.result(botGame(D, D.init(2, k % 2), ["hard", "easy"], 20000)).winner === 0) hard++;
    assert.ok(hard >= 5, `hard won ${hard}/10`);
  },
};
