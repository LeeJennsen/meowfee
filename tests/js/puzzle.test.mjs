import assert from "node:assert/strict";
import { L } from "./logic.mjs";

const SD = await import(L + "sudoku.js");
const G = await import(L + "g2048.js");
const MS = await import(L + "mines.js");
const Q = await import(L + "quiz.js");
const { rng } = await import(L + "ai.js");

export const tests = {
  "sudoku: every level has one solution and valid givens"() {
    for (const level of ["easy", "medium", "hard"]) {
      const { puzzle, solution } = SD.generate(level, rng(7));
      assert.equal(SD.countSolutions(puzzle), 1, level);
      assert.ok(SD.isSolved(SD.solve(puzzle), solution));
      assert.equal(SD.conflicts(solution).size, 0);
      puzzle.forEach((v, i) => { if (v) assert.equal(v, solution[i]); });
      const givens = puzzle.filter(Boolean).length;
      assert.ok(givens >= SD.LEVELS[level] && givens <= SD.LEVELS[level] + 8, `${level}: ${givens}`);
    }
  },
  "sudoku: clashes and broken grids"() {
    const g = Array(81).fill(0); g[0] = 5; g[8] = 5;
    assert.deepEqual([...SD.conflicts(g)].sort((a, b) => a - b), [0, 8]);
    assert.equal(SD.countSolutions(g), 0);
    assert.equal(SD.countSolutions(Array(81).fill(0)), 2);   // an empty grid is far from unique
  },
  "2048: merges once per tile"() {
    assert.deepEqual(G.slideLine([2, 2, 2, 2]).line, [4, 4, 0, 0]);
    assert.deepEqual(G.slideLine([4, 4, 8, 0]).line, [8, 8, 0, 0]);
    assert.deepEqual(G.slideLine([2, 0, 2, 4]).line, [4, 4, 0, 0]);
    assert.equal(G.slideLine([2, 2, 2, 2]).score, 8);
    const b = [2, 2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2];
    assert.deepEqual(G.move(b, "right").board.slice(0, 4), [0, 0, 4, 4]);
    assert.deepEqual(G.move(b, "up").board.slice(0, 4), [2, 2, 2, 4]);
    assert.equal(G.move([2, 4, 8, 16, ...Array(12).fill(0)], "left").moved, false);
  },
  "2048: spawning and game over"() {
    const s = G.spawn(Array(16).fill(0), rng(1));
    assert.equal(s.board.filter(Boolean).length, 1);
    assert.ok([2, 4].includes(s.board[s.at]));
    const stuck = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2];
    assert.equal(G.canMove(stuck), false);
    assert.equal(G.canMove([...stuck.slice(0, 15), 0]), true);
    assert.ok(G.hasWon([2048, ...Array(15).fill(0)]));
  },
  "mines: the first click is safe and opens an area"() {
    for (let k = 0; k < 20; k++) {
      let s = MS.create(9, 9, 10);
      s = MS.reveal(s, 40, rng(k));
      assert.equal(s.lost, false);
      assert.equal(s.mines.filter(Boolean).length, 10);
      for (const j of [40, ...MS.neighbours(s, 40)]) assert.equal(s.mines[j], false);
      assert.ok(s.open.filter(Boolean).length > 1);   // a zero cell floods open
      assert.ok(s.open.every((o, i) => !o || !s.mines[i]));
    }
  },
  "mines: flags, chords, losing and winning"() {
    let s = MS.reveal(MS.create(5, 5, 3), 0, rng(3));
    const mine = s.mines.indexOf(true);
    s = MS.toggleFlag(s, mine);
    assert.equal(MS.flagsLeft(s), 2);
    assert.equal(MS.reveal(s, mine), s);            // a flagged cell won't open
    s = MS.toggleFlag(s, mine);
    const lost = MS.reveal(s, mine);
    assert.ok(lost.lost && lost.boom === mine);
    let w = s;
    for (let i = 0; i < 25; i++) if (!w.mines[i]) w = MS.reveal(w, i);
    assert.ok(w.won);
    // chording: flag all mines round a number, then tap it
    let c = MS.reveal(MS.create(5, 5, 3), 0, rng(3));
    const num = c.nums.findIndex((n, i) => n > 0 && c.open[i]);
    if (num >= 0) {
      for (const j of MS.neighbours(c, num)) if (c.mines[j]) c = MS.toggleFlag(c, j);
      const after = MS.chord(c, num);
      assert.ok(MS.neighbours(c, num).every((j) => c.mines[j] || after.open[j]));
    }
  },
  "quiz: both answers resolve a question, ten make a match"() {
    for (const kind of ["scramble", "trivia"]) {
      const G2 = Q.makeQuiz(kind);
      let s = G2.init(2, 0, rng(5));
      assert.equal(s.qs.length, Q.ROUNDS);
      assert.equal(G2.turn(s), null);
      const right = (st) => (kind === "scramble" ? { answer: st.qs[st.i].word.toLowerCase() } : { answer: st.qs[st.i].a });
      s = G2.apply(s, right(s), 0);
      assert.equal(G2.canAct(s, 0), false);
      assert.equal(G2.apply(s, { skip: true }, 0), null);
      s = G2.apply(s, { skip: true }, 1);
      assert.equal(s.i, 1);
      assert.deepEqual(s.pts, [1, 0]);
      assert.deepEqual(s.hist[0].right, [true, false]);
      // order doesn't matter
      const a = G2.apply(G2.apply(s, { skip: true }, 0), right(s), 1), b = G2.apply(G2.apply(s, right(s), 1), { skip: true }, 0);
      assert.deepEqual(a, b);
      while (!G2.result(s)) { s = G2.apply(s, right(s), 0); s = G2.apply(s, right(s), 1); }
      assert.deepEqual(s.pts, [10, 9]);
      assert.equal(G2.result(s).winner, 0);
      assert.equal(G2.apply(s, { skip: true }, 0), null);
    }
  },
  "quiz: bad answers are refused, bots always answer legally"() {
    const T = Q.makeQuiz("trivia");
    const s = T.init(2, 0, rng(2));
    assert.equal(T.apply(s, { answer: 7 }, 0), null);
    assert.equal(T.apply(s, { answer: "1" }, 0), null);
    assert.equal(T.apply(s, { answer: 0 }, 2), null);
    const S = Q.makeQuiz("scramble");
    const ss = S.init(2, 0, rng(2));
    assert.equal(S.apply(ss, { answer: "123" }, 0), null);
    for (const lv of ["easy", "medium", "hard"]) for (let k = 0; k < 30; k++) {
      assert.ok(T.apply(s, T.bot(s, 1, lv), 1), lv);
      assert.ok(S.apply(ss, S.bot(ss, 1, lv), 1), lv);
    }
    let hits = 0;
    for (let k = 0; k < 200; k++) if (T.bot(s, 1, "hard").answer === s.qs[0].a) hits++;
    assert.ok(hits > 160);
    assert.ok(ss.qs.every((q) => q.mix !== q.word && [...q.mix].sort().join() === [...q.word].sort().join()));
  },
};
