// games/puzzle — solo puzzles with the shared leaderboard: Sudoku, 2048 and Minesweeper.
// Logic lives in games/logic/{sudoku,g2048,mines}.js. Each render returns its cleanup.
import { h, clear, toast, burst } from "../core.js";
import { play } from "../fx/sound.js";
import { glyph } from "../ui/kit.js";
import { rules } from "./match.js";
import { scoreBoard, saveScore } from "./scores.js";
import * as SD from "./logic/sudoku.js";
import * as G from "./logic/g2048.js";
import * as MS from "./logic/mines.js";
import { devicePrefs } from "../application/prefs.js";

const LV = [["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]];
const clock = (secs) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
const remember = (k, v) => { try { if (v === undefined) return devicePrefs.getItem(k); devicePrefs.setItem(k, v); } catch {} return null; };
const levelChips = (value, onPick) => h("div.chips.pz-levels", { role: "radiogroup", "aria-label": "Level" },
  LV.map(([v, l]) => h("button.chip" + (v === value ? ".on" : ""), { type: "button", role: "radio", "aria-checked": String(v === value), onclick: () => onPick(v) }, l)));
const head = (def, extra) => h("div.pz-head", extra, h("button.btn.small.ghost", { type: "button", onclick: () => rules(def) }, glyph("faq"), "How to play"));

// ── sudoku ─────────────────────────────────────────────────────────────────
const SUDOKU = {
  name: "Sudoku", noBot: true,
  rules: ["Fill every row, column and 3×3 box with the numbers 1 to 9, each exactly once.",
    "Tap a square, then a number. Turn on Notes to pencil in small candidates.",
    "A wrong number shows in red and counts as a mistake: three mistakes and the puzzle is over (you can try it again).",
    "Hint fills in the selected square (or a random one). Your best time per level goes on the leaderboard: hints add 30 seconds each."],
};
export async function sudoku(view) {
  let level = remember("meowfee.sudoku.level") || "easy";
  let timer = 0, onKey = null;
  const root = h("div.pz.sd");
  view.append(root);
  async function start() {
    clearInterval(timer);
    clear(root).append(h("p.center.muted", "Making a puzzle…"));
    await new Promise((r) => setTimeout(r, 30));   // let the message paint
    const { puzzle, solution } = SD.generate(level);
    const vals = [...puzzle], notes = Array(81).fill(0);
    let sel = puzzle.indexOf(0), notesMode = false, mistakes = 0, hints = 0, t0 = Date.now(), done = false;
    const board = h("div.sd-board", { role: "grid", "aria-label": "Sudoku board" });
    const status = h("p.gm-status");
    const top = h("div");
    scoreBoard("sudoku", { better: "low", field: "secs", label: `best (${level})`, fmt: clock, filter: (s) => s.level === level }).then((el) => top.replaceChildren(el));
    const secs = () => Math.floor((Date.now() - t0) / 1000);
    const tick = () => { if (!done) status.textContent = `${clock(secs())} · mistakes ${mistakes}/3${hints ? ` · hints ${hints}` : ""}`; };
    const notesBtn = h("button.btn.small.ghost", { type: "button", "aria-pressed": "false", onclick: () => { notesMode = !notesMode; notesBtn.setAttribute("aria-pressed", String(notesMode)); notesBtn.classList.toggle("on", notesMode); } }, glyph("edit"), "Notes");
    const draw = () => {
      const v = sel >= 0 ? vals[sel] : 0;
      clear(board).append(Array.from({ length: 81 }, (_, i) => {
        const given = puzzle[i] !== 0, wrong = vals[i] && vals[i] !== solution[i];
        const peer = sel >= 0 && SD.PEERS[sel].includes(i);
        const cls = ["sd-c", given ? "given" : "", wrong ? "wrong" : "", i === sel ? "sel" : "", peer ? "peer" : "", v && vals[i] === v ? "same" : "",
          i % 9 === 2 || i % 9 === 5 ? "br" : "", Math.floor(i / 9) === 2 || Math.floor(i / 9) === 5 ? "bb" : ""].filter(Boolean).join(".");
        const content = vals[i] ? String(vals[i]) : notes[i] ? h("span.sd-notes", [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => h("i", notes[i] & (1 << n) ? String(n) : ""))) : "";
        return h(`button.${cls}`, { type: "button", "aria-label": `row ${Math.floor(i / 9) + 1} column ${(i % 9) + 1}${vals[i] ? `: ${vals[i]}` : ""}`, onclick: () => { sel = i; draw(); } }, content);
      }));
    };
    const finish = async (won) => {
      done = true; clearInterval(timer);
      if (!won) { status.textContent = "Three mistakes: this one's over."; play("error"); draw(); return; }
      const total = secs() + hints * 30;
      status.textContent = `Solved in ${clock(secs())}${hints ? ` (+${hints * 30}s for hints)` : ""}! 🎉`;
      burst("🌟", 14);
      const best = await saveScore("sudoku", { secs: total, level, hints, mistakes }, { better: "low", field: "secs", brag: `🔢 New ${level} Sudoku best: ${clock(total)}` });
      if (best) toast("A new personal best!");
      scoreBoard("sudoku", { better: "low", field: "secs", label: `best (${level})`, fmt: clock, filter: (s) => s.level === level }).then((el) => top.replaceChildren(el));
    };
    const enter = (n) => {
      if (done || sel < 0 || puzzle[sel]) return;
      if (n === 0) { vals[sel] = 0; notes[sel] = 0; draw(); return; }
      if (notesMode) { if (!vals[sel]) notes[sel] ^= 1 << n; draw(); return; }
      if (vals[sel] === n) return;
      vals[sel] = n; notes[sel] = 0;
      if (n !== solution[sel]) { mistakes++; play("error"); navigator.vibrate?.(40); tick(); if (mistakes >= 3) { draw(); finish(false); return; } }
      else { play("tap"); for (const j of SD.PEERS[sel]) notes[j] &= ~(1 << n); }
      draw();
      if (SD.isSolved(vals, solution)) finish(true);
    };
    const hint = () => {
      if (done) return;
      let i = sel >= 0 && vals[sel] !== solution[sel] ? sel : -1;
      if (i < 0) { const open = vals.flatMap((v, k) => (v !== solution[k] ? [k] : [])); i = open[Math.floor(Math.random() * open.length)]; }
      if (i === undefined || i < 0) return;
      vals[i] = solution[i]; notes[i] = 0; hints++; sel = i; tick(); draw();
      if (SD.isSolved(vals, solution)) finish(true);
    };
    const pad = h("div.sd-pad", [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => h("button", { type: "button", onclick: () => enter(n) }, String(n))),
      h("button.sd-erase", { type: "button", "aria-label": "Erase", onclick: () => enter(0) }, "⌫"));
    onKey = (e) => {
      if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) return;
      if (/^[1-9]$/.test(e.key)) enter(Number(e.key));
      else if (e.key === "Backspace" || e.key === "Delete" || e.key === "0") enter(0);
      else if (e.key === "n") notesBtn.click();
      else {
        const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -9, ArrowDown: 9 }[e.key];
        if (d && sel >= 0) { e.preventDefault(); sel = (sel + d + 81) % 81; draw(); }
      }
    };
    clear(root).append(
      head(SUDOKU, levelChips(level, (v) => { level = v; remember("meowfee.sudoku.level", v); start(); })),
      top, status, board,
      h("div.sd-tools", notesBtn, h("button.btn.small.ghost", { type: "button", onclick: hint }, glyph("bulb"), "Hint"),
        h("button.btn.small.ghost", { type: "button", onclick: () => { if (done || confirm("Start a new puzzle?")) start(); } }, glyph("repeat"), "New")),
      pad);
    draw(); tick();
    timer = setInterval(tick, 1000);
  }
  const keys = (e) => onKey?.(e);
  document.addEventListener("keydown", keys);
  await start();
  return () => { clearInterval(timer); document.removeEventListener("keydown", keys); };
}

// ── 2048 ───────────────────────────────────────────────────────────────────
const T2048 = {
  name: "2048", noBot: true,
  rules: ["Swipe (or use the arrow keys) to slide every tile. Two tiles with the same number merge into one.",
    "After every move a new 2 or 4 appears. Make a 2048 tile to win, then keep going for a bigger score.",
    "No moves left: game over. Undo takes back your last move (once per move)."],
};
export async function g2048(view) {
  const root = h("div.pz.g48");
  view.append(root);
  const top = h("div");
  const drawTop = () => scoreBoard("g2048", { better: "high", field: "score", label: "best score" }).then((el) => top.replaceChildren(el));
  drawTop();
  let board, score, prev = null, won = false, keepGoing = false, over = false, fresh = -1, merged = [], saved = false;
  const scoreEl = h("b", "0"), msg = h("div.g48-msg");
  const grid = h("div.g48-board", { role: "grid", "aria-label": "2048 board", tabIndex: 0 });
  const save = async () => {
    if (saved || !score) return;
    saved = true;
    const best = await saveScore("g2048", { score, top: Math.max(...board) }, { better: "high", field: "score", brag: `🧩 New 2048 best: ${score} points (top tile ${Math.max(...board)})` });
    if (best) toast("A new personal best!");
    drawTop();
  };
  const newGame = () => { board = G.newBoard(); score = 0; prev = null; won = false; keepGoing = false; over = false; fresh = -1; merged = []; saved = false; draw(); };
  const draw = () => {
    scoreEl.textContent = String(score);
    clear(grid).append(board.map((v, i) => h("div.g48-c" + (v ? `.t${Math.min(v, 4096)}` : "") + (i === fresh ? ".new" : "") + (merged.includes(i) ? ".merged" : ""),
      { role: "gridcell", "aria-label": v ? String(v) : "empty" }, v ? String(v) : "")));
    clear(msg);
    if (over) msg.append(h("p", "No moves left!"), h("button.btn", { type: "button", onclick: newGame }, "Play again"));
    else if (won && !keepGoing) msg.append(h("p", "2048! You did it 🎉"), h("button.btn", { type: "button", onclick: () => { keepGoing = true; draw(); } }, "Keep going"));
    msg.classList.toggle("on", over || (won && !keepGoing));
  };
  const go = (dir) => {
    if (over || (won && !keepGoing)) return;
    const r = G.move(board, dir);
    if (!r.moved) return;
    prev = { board, score };
    const sp = G.spawn(r.board);
    board = sp.board; fresh = sp.at; merged = r.merged; score += r.score;
    play(r.merged.length ? "tap" : "send");
    if (!won && G.hasWon(board)) { won = true; burst("🎉", 14); }
    if (!G.canMove(board)) { over = true; play("error"); save(); }
    draw();
  };
  const onKey = (e) => {
    const d = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", a: "left", d: "right", w: "up", s: "down" }[e.key];
    if (d && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) { e.preventDefault(); go(d); }
  };
  let sx = 0, sy = 0, down = false;
  grid.addEventListener("pointerdown", (e) => { down = true; sx = e.clientX; sy = e.clientY; grid.setPointerCapture?.(e.pointerId); });
  grid.addEventListener("pointerup", (e) => {
    if (!down) return; down = false;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
    go(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up"));
  });
  grid.addEventListener("pointercancel", () => { down = false; });
  document.addEventListener("keydown", onKey);
  root.append(head(T2048, h("div.g48-score", h("small", "Score"), scoreEl)), top,
    h("div.g48-wrap", grid, msg),
    h("div.sd-tools",
      h("button.btn.small.ghost", { type: "button", onclick: () => { if (!prev || over) return; board = prev.board; score = prev.score; prev = null; fresh = -1; merged = []; draw(); } }, glyph("undo"), "Undo"),
      h("button.btn.small.ghost", { type: "button", onclick: () => { if (over || !score || confirm("Start a new game? This score will be saved.")) { save(); newGame(); } } }, glyph("repeat"), "New game")),
    h("p.center.muted", h("small", "Swipe on the board, or use the arrow keys.")));
  newGame();
  return () => document.removeEventListener("keydown", onKey);
}

// ── minesweeper ────────────────────────────────────────────────────────────
const MINES = {
  name: "Minesweeper", noBot: true,
  rules: ["Open every square that isn't a mine. Your first tap is always safe.",
    "A number tells you how many mines touch that square (including diagonals).",
    "Flag a mine with a long press, or turn on Flag mode and tap.",
    "Tap an opened number whose mines are all flagged to open the rest of its neighbours.",
    "Open a mine and it's over. Your best time per level goes on the leaderboard."],
};
export async function mines(view) {
  let level = remember("meowfee.mines.level") || "easy";
  let timer = 0;
  const root = h("div.pz.ms");
  view.append(root);
  function start() {
    clearInterval(timer);
    const L = MS.LEVELS[level];
    let s = MS.create(L.w, L.h, L.n), flagMode = false, t0 = 0, holdT = 0, held = false;
    const top = h("div");
    const drawTop = () => scoreBoard("mines", { better: "low", field: "secs", label: `best (${level})`, fmt: clock, filter: (x) => x.level === level }).then((el) => top.replaceChildren(el));
    drawTop();
    const left = h("b"), time = h("b", "0:00"), face = h("span.ms-face", "🙂");
    const board = h("div.ms-board", { role: "grid", "aria-label": "Minefield", style: { "--cols": String(L.w) } });
    const secs = () => (t0 ? Math.floor((Date.now() - t0) / 1000) : 0);
    const flagBtn = h("button.btn.small.ghost", { type: "button", "aria-pressed": "false", onclick: () => { flagMode = !flagMode; flagBtn.classList.toggle("on", flagMode); flagBtn.setAttribute("aria-pressed", String(flagMode)); } }, "🚩 Flag mode");
    const end = async () => {
      clearInterval(timer);
      if (s.lost) { face.textContent = "😵"; play("error"); navigator.vibrate?.([60, 40, 60]); return; }
      face.textContent = "😎"; burst("🎉", 12);
      const t = secs();
      const best = await saveScore("mines", { secs: t, level }, { better: "low", field: "secs", brag: `💣 New ${level} Minesweeper best: ${clock(t)}` });
      if (best) toast("A new personal best!");
      drawTop();
    };
    const act = (i, flag) => {
      if (s.lost || s.won) return;
      const before = s;
      if (flag) { s = MS.toggleFlag(s, i); if (s !== before) { play("tap"); navigator.vibrate?.(20); } }
      else if (s.open[i]) s = MS.chord(s, i);
      else {
        s = MS.reveal(s, i);
        if (!t0 && s.mines) { t0 = Date.now(); timer = setInterval(() => { time.textContent = clock(secs()); }, 1000); }
        if (s !== before && !s.lost) play("tap");
      }
      draw();
      if (s.lost || s.won) end();
    };
    const draw = () => {
      left.textContent = String(MS.flagsLeft(s));
      clear(board).append(Array.from({ length: L.w * L.h }, (_, i) => {
        const open = s.open[i], mine = s.mines?.[i];
        const showMine = (s.lost && mine) || (open && mine);
        const n = open && !mine ? s.nums[i] : 0;
        const wrongFlag = s.lost && s.flag[i] && !mine;
        const cls = ["ms-c", open ? "open" : "", n ? `n${n}` : "", i === s.boom ? "boom" : "", wrongFlag ? "bad" : ""].filter(Boolean).join(".");
        const text = wrongFlag ? "❌" : s.flag[i] && !open ? "🚩" : showMine ? "💣" : n ? String(n) : "";
        const b = h(`button.${cls}`, { type: "button", "aria-label": open ? (n ? `${n}` : "empty") : s.flag[i] ? "flagged" : "hidden" }, text);
        b.addEventListener("pointerdown", () => { held = false; clearTimeout(holdT); holdT = setTimeout(() => { held = true; act(i, true); }, 420); });
        for (const ev of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(ev, () => clearTimeout(holdT));
        b.addEventListener("click", () => { if (held) { held = false; return; } act(i, flagMode); });
        b.addEventListener("contextmenu", (e) => { e.preventDefault(); if (!held) act(i, true); held = false; });
        return b;
      }));
    };
    clear(root).append(
      head(MINES, levelChips(level, (v) => { level = v; remember("meowfee.mines.level", v); start(); })),
      top,
      h("div.ms-bar", h("span", "💣 ", left), h("button.ms-reset", { type: "button", "aria-label": "New game", onclick: start }, face), h("span", "⏱ ", time)),
      h("div.ms-scroll", board),
      h("div.sd-tools", flagBtn, h("button.btn.small.ghost", { type: "button", onclick: start }, glyph("repeat"), "New game")));
    draw();
  }
  start();
  return () => clearInterval(timer);
}
