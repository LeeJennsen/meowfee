import assert from "node:assert/strict";
import { L } from "./logic.mjs";

const T = await import(L + "ttt.js");
const C = await import(L + "c4.js");
const R = await import(L + "rps.js");
const W = await import(L + "hangman.js");
const M = await import(L + "memory.js");

const play = (G, s, moves) => moves.reduce((st, mv) => { const seat = G.turn(st); const n = G.apply(st, mv, seat); assert.ok(n, `illegal ${JSON.stringify(mv)}`); return n; }, s);

export const tests = {
  "ttt: rows, draws and illegal moves"() {
    let s = play(T, T.init(2, 0), [0, 3, 1, 4, 2]);
    assert.deepEqual(T.result(s), { winner: 0, line: [0, 1, 2] });
    assert.equal(T.turn(s), null);
    assert.equal(T.apply(T.init(2, 0), 0, 1), null);       // not your turn
    s = play(T, T.init(2, 0), [0, 1, 2, 4, 3, 5, 7, 6, 8]);
    assert.deepEqual(T.result(s), { winner: null });
  },
  "ttt: the hard bot never loses and takes a win"() {
    // bot (seat 1) must block 0-1-_ and must win when it can
    let s = play(T, T.init(2, 0), [0, 4, 1]);
    assert.equal(T.bot(s, 1, "hard"), 2);
    s = { b: [0, 0, null, 1, 1, null, 0, null, null], turn: 1 };
    assert.equal(T.bot(s, 1, "hard"), 5);
    // hard vs hard is always a draw
    for (let k = 0; k < 3; k++) { let g = T.init(2, k % 2); while (!T.result(g)) g = T.apply(g, T.bot(g, g.turn, "hard"), g.turn); assert.equal(T.result(g).winner, null); }
  },
  "c4: gravity, wins, full columns"() {
    let s = play(C, C.init(2, 0), [0, 1, 0, 1, 0, 1, 0]);
    assert.equal(C.result(s).winner, 0);
    s = play(C, C.init(2, 0), [3, 3, 3, 3, 3, 3]);
    assert.equal(C.apply(s, 3, s.turn), null);
    assert.equal(s.b[3], 1);   // top cell filled last
    // diagonal
    s = play(C, C.init(2, 0), [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]);
    assert.equal(C.result(s).winner, 0);
  },
  "c4: the bot wins or blocks four"() {
    let s = play(C, C.init(2, 0), [0, 6, 0, 6, 0]);
    assert.equal(C.bot(s, 1, "medium"), 0);     // block
    s = play(C, C.init(2, 0), [0, 6, 1, 6, 2, 6]);
    assert.equal(C.bot(s, 0, "hard"), 3);       // win
  },
  "rps: simultaneous picks, first to three"() {
    let s = R.init();
    assert.equal(R.turn(s), null);
    s = R.apply(s, "rock", 1);
    assert.equal(R.apply(s, "paper", 1), null);  // already picked
    s = R.apply(s, "scissors", 0);
    assert.deepEqual(s.wins, [0, 1]);
    for (let i = 0; i < 2; i++) { s = R.apply(s, "paper", 0); s = R.apply(s, "rock", 1); }
    assert.equal(R.result(s), null);
    s = R.apply(s, "paper", 0); s = R.apply(s, "rock", 1);
    assert.equal(R.result(s).winner, 0);
    // order doesn't matter: both phones end up the same
    const a = R.apply(R.apply(R.init(), "rock", 0), "paper", 1), b = R.apply(R.apply(R.init(), "paper", 1), "rock", 0);
    assert.deepEqual(a, b);
  },
  "rps: the hard bot punishes a habit"() {
    let s = R.init();
    for (let i = 0; i < 2; i++) { s = R.apply(s, "rock", 0); s = R.apply(s, "rock", 1); }
    let wins = 0;
    for (let i = 0; i < 20; i++) if (R.bot(s, 1, "hard") === "paper") wins++;
    assert.ok(wins >= 15);
  },
  "hangman: set, guess, swap, win"() {
    let s = W.init(2, 0);
    assert.equal(W.turn(s), 0);
    assert.equal(W.apply(s, { set: "a" }, 0), null);
    s = W.apply(s, { set: "cat!", hint: "meow" }, 0);
    assert.equal(s.word, "CAT");
    for (const l of "CAT") s = W.apply(s, { guess: l }, 1);
    assert.deepEqual(s.wins, [0, 1]);
    assert.equal(W.turn(s), 0);
    s = W.apply(s, { next: true }, 0);
    assert.equal(s.setter, 1);
    s = W.apply(s, { set: "zz" }, 1);
    for (const l of "ABCDEFG") s = W.apply(s, { guess: l }, 0);
    assert.deepEqual(s.wins, [0, 2]);
    const b = W.bot(W.init(2, 1), 1, "hard");
    assert.ok(b.set && b.hint);
  },
  "memory: pairs go again, misses pass"() {
    const s0 = { cards: ["a", "b", "a", "b"], owner: [null, null, null, null], open: [], turn: 0, pairs: [0, 0], seen: [] };
    let s = M.apply(M.apply(s0, 0, 0), 2, 0);
    assert.equal(s.turn, 0); assert.deepEqual(s.pairs, [1, 0]);
    s = M.apply(M.apply(s, 1, 0), 0, 0);
    assert.equal(s, null);                       // already taken
    s = M.apply(M.apply(s0, 0, 0), 1, 0);
    assert.equal(s.turn, 1);
    const first = M.bot(s, 1, "hard");
    assert.ok([2, 3].includes(first));           // nothing known pairs up: try a new card
    s = M.apply(s, first, 1);
    assert.equal(M.bot(s, 1, "hard"), first === 2 ? 0 : 1);   // …then remembers its twin
  },
};
