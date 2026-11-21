import assert from "node:assert/strict";
import { L } from "./logic.mjs";

const CK = await import(L + "checkers.js");
const RV = await import(L + "reversi.js");
const GO = await import(L + "gomoku.js");
const DB = await import(L + "dots.js");

const sq = (r, c) => r * 8 + c;
const empty = (turn = 0) => ({ b: Array(64).fill(null), turn, quiet: 0 });
const LEVELS = ["easy", "medium", "hard"];

export const tests = {
  "checkers: opening moves, and captures are compulsory"() {
    const s = CK.init(2, 0);
    assert.equal(CK.moves(s).length, 7);
    assert.equal(CK.turn(s), 0);
    const t = empty(0); t.b[sq(5, 2)] = 0; t.b[sq(4, 3)] = 1; t.b[sq(0, 7)] = 1;
    const ms = CK.moves(t);
    assert.deepEqual(ms, [{ path: [sq(5, 2), sq(3, 4)] }]);
    assert.equal(CK.apply(t, { path: [sq(5, 2), sq(4, 1)] }, 0), null);   // must capture
    const n = CK.apply(t, ms[0], 0);
    assert.equal(n.b[sq(4, 3)], null); assert.equal(n.b[sq(3, 4)], 0); assert.equal(n.turn, 1);
    assert.equal(CK.apply(t, ms[0], 1), null);                              // not your turn
  },
  "checkers: multi-jump is one move; crowning ends it"() {
    const t = empty(0); t.b[sq(7, 0)] = 0; t.b[sq(6, 1)] = 1; t.b[sq(4, 3)] = 1; t.b[sq(0, 7)] = 1;
    assert.deepEqual(CK.moves(t), [{ path: [sq(7, 0), sq(5, 2), sq(3, 4)] }]);
    const n = CK.apply(t, { path: [sq(7, 0), sq(5, 2), sq(3, 4)] }, 0);
    assert.equal(n.b.filter((p) => p === 1).length, 1);
    // crowning: man jumps onto the back row and stops, even if a king could jump on
    const c = empty(0); c.b[sq(2, 1)] = 0; c.b[sq(1, 2)] = 1; c.b[sq(1, 4)] = 1; c.b[sq(7, 6)] = 1;
    assert.deepEqual(CK.moves(c), [{ path: [sq(2, 1), sq(0, 3)] }]);
    const k = CK.apply(c, CK.moves(c)[0], 0);
    assert.equal(k.b[sq(0, 3)], 2); assert.equal(k.quiet, 0);
    assert.ok(CK.isKing(k.b[sq(0, 3)]));
  },
  "checkers: no pieces or no moves loses; quiet moves draw"() {
    const t = empty(1); t.b[sq(4, 4)] = 0;
    assert.deepEqual(CK.result(t), { winner: 0 });
    const blocked = empty(1); blocked.b[sq(0, 1)] = 1; blocked.b[sq(1, 0)] = 0; blocked.b[sq(1, 2)] = 0; blocked.b[sq(2, 3)] = 0;
    assert.deepEqual(CK.result(blocked), { winner: 0 });
    const q = empty(0); q.b[sq(4, 4)] = 2; q.b[sq(0, 1)] = 3; q.quiet = CK.QUIET_LIMIT;
    assert.deepEqual(CK.result(q), { winner: null });
  },
  "reversi: flips, auto-pass and the end"() {
    let s = RV.init(2, 0);
    assert.deepEqual(RV.legal(s.b, 0).sort((a, b) => a - b), [19, 26, 37, 44]);
    s = RV.apply(s, 19, 0);
    assert.equal(s.b[27], 0); assert.equal(s.b[19], 0); assert.equal(s.turn, 1);
    assert.equal(RV.apply(s, 0, 1), null);
    // seat 1 has no move: seat 0 goes again
    const b = Array(64).fill(null); b[0] = 0; b[1] = 1; b[63] = 1;
    const p = RV.apply({ b, turn: 0, passed: null, done: false }, 2, 0);
    assert.equal(p.done, true);                      // neither can move
    assert.deepEqual(RV.result(p), { winner: 0 });
    const b2 = Array(64).fill(null); b2[0] = 0; b2[1] = 1; b2[10] = 1; b2[18] = 0; b2[26] = 1;
    const p2 = RV.apply({ b: b2, turn: 0, passed: null, done: false }, 2, 0);
    assert.ok(p2 && !p2.done);
    assert.equal(RV.turn(p2), p2.passed === 1 ? 0 : 1);
  },
  "gomoku: five in a row across and diagonal; six counts"() {
    let s = GO.init(2, 0);
    const play = (i) => { s = GO.apply(s, i, s.turn); assert.ok(s); };
    for (let k = 0; k < 4; k++) { play(16 * k); play(200 + k); }
    assert.equal(GO.result(s), null);
    play(64);
    assert.equal(GO.result(s).winner, 0);
    assert.deepEqual(GO.result(s).line, [0, 16, 32, 48, 64]);
    s = GO.init(2, 0);
    for (const k of [0, 1, 2, 4, 5]) { play(k); play(100 + k * 2); }
    play(3);
    assert.equal(GO.result(s).line.length, 6);
    assert.equal(GO.apply(s, 50, s.turn), null);  // over
  },
  "dots: closing a box scores and goes again"() {
    let s = DB.init(2, 0);
    const [t, b, l, r] = DB.boxEdges(0);
    s = DB.apply(s, t, 0); s = DB.apply(s, b, 1); s = DB.apply(s, l, 0);
    assert.equal(s.turn, 1);
    s = DB.apply(s, r, 1);
    assert.deepEqual(s.score, [0, 1]); assert.equal(s.box[0], 1); assert.equal(s.turn, 1);
    assert.equal(DB.apply(s, r, 1), null);
    while (!DB.result(s)) s = DB.apply(s, DB.moves(s)[0], s.turn);
    assert.equal(s.score[0] + s.score[1], 16);
  },
  "every bot plays legally at every level"() {
    for (const [G, n] of [[CK, 20], [RV, 20], [GO, 20], [DB, 40]]) for (const lv of LEVELS) {
      let s = G.init(2, 1);
      for (let k = 0; k < n && !G.result(s); k++) { const seat = G.turn(s); const m = G.bot(s, seat, lv); const t = G.apply(s, m, seat); assert.ok(t, `${lv} ${JSON.stringify(m)}`); s = t; }
    }
  },
  "bots take an immediate win"() {
    // checkers: capture the last piece
    const c = empty(1); c.b[sq(2, 3)] = 1; c.b[sq(3, 4)] = 0;
    for (const lv of ["medium", "hard"]) assert.deepEqual(CK.bot(c, 1, lv), { path: [sq(2, 3), sq(4, 5)] });
    // gomoku: complete four, at every level
    let g = GO.init(2, 0);
    for (let k = 0; k < 4; k++) { g = GO.apply(g, 112 + k, 0); g = GO.apply(g, k === 3 ? 0 : 140 + k * 3, 1); }
    for (const lv of LEVELS) assert.ok([111, 116].includes(GO.bot(g, 0, lv)));
    // gomoku medium/hard block an open four
    for (const lv of ["medium", "hard"]) assert.ok([111, 116].includes(GO.bot({ ...g, turn: 1 }, 1, lv)));
    // dots: take the box
    let d = DB.init(2, 0);
    const [t, b, l, r] = DB.boxEdges(5);
    d = { ...d, e: d.e.map((x, i) => ([t, b, l].includes(i) ? 1 : x)) };
    for (const lv of ["medium", "hard"]) assert.equal(DB.bot(d, 0, lv), r);
    // reversi: the corner when it wins outright
    const rb = Array(64).fill(null); rb[1] = 1; rb[2] = 0;
    for (const lv of ["medium", "hard"]) assert.equal(RV.bot({ b: rb, turn: 0, passed: null, done: false }, 0, lv), 0);
  },
};
