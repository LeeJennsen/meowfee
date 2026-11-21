import assert from "node:assert/strict";
import { L } from "./logic.mjs";

const C = await import(L + "chess.js");
const sq = C.sqIndex;
const mv = (a, b, promo) => ({ from: sq(a), to: sq(b), ...(promo ? { promo } : {}) });
const play = (s, list) => list.reduce((st, [a, b, p]) => { const n = C.apply(st, mv(a, b, p), C.turn(st)); assert.ok(n, `illegal ${a}${b}`); return n; }, s);

export const tests = {
  "chess: perft from the start"() {
    const p = C.internal(C.init(2, 0));
    assert.equal(C.perft(p, 1), 20);
    assert.equal(C.perft(p, 2), 400);
    assert.equal(C.perft(p, 3), 8902);
  },
  "chess: perft kiwipete and an en passant/promotion position"() {
    const k = C.fromFen("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1");
    assert.equal(C.perft(C.internal(k), 1), 48);
    assert.equal(C.perft(C.internal(k), 2), 2039);
    const p3 = C.fromFen("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1");
    assert.equal(C.perft(C.internal(p3), 3), 2812);
    const p4 = C.fromFen("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1");
    assert.equal(C.perft(C.internal(p4), 2), 264);
  },
  "chess: seats and colours"() {
    const s = C.init(2, 1);
    assert.equal(s.white, 1);
    assert.equal(C.turn(s), 1);
    assert.equal(C.apply(s, mv("e2", "e4"), 0), null);   // not your move
    assert.ok(C.apply(s, mv("e2", "e4"), 1));
    assert.equal(C.apply(s, mv("e2", "e5"), 1), null);   // not a legal move
  },
  "chess: fool's mate"() {
    const s = play(C.init(2, 0), [["f2", "f3"], ["e7", "e5"], ["g2", "g4"], ["d8", "h4"]]);
    assert.deepEqual(C.result(s), { winner: 1, reason: "checkmate" });
    assert.equal(C.turn(s), null);
    assert.equal(s.moves[3], "Qh4#");
  },
  "chess: stalemate"() {
    const s = C.apply(C.fromFen("7k/5Q2/6K1/8/8/8/8/8 w - - 0 1"), mv("f7", "f6"), 0);
    assert.ok(s && !C.result(s));               // Kg8 is still there
    const st = C.apply(C.fromFen("k7/8/1Q6/8/8/8/8/7K w - - 0 1"), mv("b6", "c7"), 0);
    assert.equal(C.result(st).winner, null);
    assert.equal(C.result(st).reason, "stalemate");
  },
  "chess: castling, and losing the right"() {
    let s = play(C.init(2, 0), [["e2", "e4"], ["e7", "e5"], ["g1", "f3"], ["b8", "c6"], ["f1", "c4"], ["g8", "f6"]]);
    const c = C.apply(s, mv("e1", "g1"), 0);
    assert.ok(c);
    assert.equal(C.pieceAt(c, sq("g1")), "K"); assert.equal(C.pieceAt(c, sq("f1")), "R");
    assert.equal(c.moves.at(-1), "O-O");
    s = play(s, [["e1", "e2"], ["a7", "a6"], ["e2", "e1"], ["a6", "a5"]]);
    assert.equal(C.apply(s, mv("e1", "g1"), 0), null);   // the king has moved
    // never through check
    const t = C.fromFen("4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1");
    assert.equal(C.apply(t, mv("e1", "g1"), 0), null);
  },
  "chess: en passant"() {
    const s = play(C.init(2, 0), [["e2", "e4"], ["a7", "a6"], ["e4", "e5"], ["d7", "d5"]]);
    const n = C.apply(s, mv("e5", "d6"), 0);
    assert.ok(n);
    assert.equal(C.pieceAt(n, sq("d5")), null);
    assert.equal(n.last.captured, "p");
    assert.equal(n.moves.at(-1), "exd6");
  },
  "chess: promotion"() {
    const s = C.fromFen("8/P6k/8/8/8/8/8/K7 w - - 0 1");
    assert.equal(C.pieceAt(C.apply(s, mv("a7", "a8"), 0), sq("a8")), "Q");   // queen by default
    const n = C.apply(s, mv("a7", "a8", "n"), 0);
    assert.equal(C.pieceAt(n, sq("a8")), "N");
    assert.equal(n.moves.at(-1), "a8=N");
  },
  "chess: draws by material and repetition"() {
    const s = C.apply(C.fromFen("k7/8/8/8/8/8/1r6/KN6 w - - 0 1"), mv("b1", "d2"), 0);
    assert.ok(s && !C.result(s));
    const kk = C.apply(C.fromFen("k7/8/8/8/8/8/1r6/K7 w - - 0 1"), mv("a1", "b2"), 0);
    assert.equal(C.result(kk).reason, "insufficient");
    let r = C.init(2, 0);
    for (let i = 0; i < 2; i++) r = play(r, [["g1", "f3"], ["g8", "f6"], ["f3", "g1"], ["f6", "g8"]]);
    assert.equal(C.result(r).reason, "repetition");
  },
  "chess: the bot plays legal moves and finds mate in one"() {
    let s = C.init(2, 0);
    for (const level of ["easy", "medium", "hard"]) {
      const m = C.bot(s, C.turn(s), level, { budget: 400 });
      const n = C.apply(s, m, C.turn(s));
      assert.ok(n, `${level} played an illegal move`);
      s = n;
    }
    const mate = C.fromFen("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");
    assert.deepEqual(C.bot(mate, 0, "hard", { budget: 400 }), mv("a1", "a8"));
    // and takes a free queen on medium
    const q = C.fromFen("4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1");
    assert.deepEqual(C.bot(q, 0, "medium"), mv("d1", "d5"));
  },
};
