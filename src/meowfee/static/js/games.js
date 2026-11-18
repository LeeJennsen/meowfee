// Play: live 2-player games over the socket, plus solo games with a shared leaderboard.
import { h, clear, store, bus, send, toast, fail, sheet, post, loadItems, addItem, burst } from "./core.js";
import { toolIcon } from "./app/icons.js";
import { glyph, empty as kEmpty } from "./ui/kit.js";
import { MEMORY_EMOJI, WOULD_YOU_RATHER, DAILY_QUESTIONS } from "./data.js";
import { uploadPhoto } from "./chat.js";
import { currentRoute } from "./app.js";
import { watchTogether } from "./watch.js";
import { single, us, forMe } from "./app/solo.js";

export const GAMES = [
  { key: "watch", solo: true, icon: "🎬", get name() { return us("Watch & listen together", "Watch & listen"); }, get desc() { return us("YouTube, Spotify and videos, in sync", "YouTube, Spotify and videos"); }, render: watchTogether },
  { key: "ttt", icon: "⭕", name: "Tic-tac-toe", desc: "Live, against each other", render: tictactoe },
  { key: "c4", icon: "🟡", name: "Connect Four", desc: "Live, four in a row wins", render: connect4 },
  { key: "draw", icon: "🎨", name: "Draw together", desc: "One canvas, both of you", render: drawTogether },
  { key: "memory", solo: true, icon: "🃏", name: "Memory match", get desc() { return us("Beat each other's best", "Find the pairs, beat your best"); }, render: memory },
  { key: "wyr", solo: true, icon: "🤔", name: "Would you rather", get desc() { return us("See how alike you are", "Quick, fun dilemmas"); }, render: wouldYouRather },
  { key: "cards", solo: true, icon: "💬", name: "Talk cards", get desc() { return us("Questions for date night", "Questions to think about"); }, render: talkCards },
  { key: "rps", icon: "✊", name: "Rock paper scissors", desc: "Live: pick in secret, reveal together", render: rockPaperScissors },
  { key: "word", icon: "🔤", name: "Guess my word", desc: "Live: one sets a word, the other guesses", render: guessMyWord },
];

export const playRoutes = {
  play: { title: () => "Play", render: hub },
  ...Object.fromEntries(GAMES.map((g) => [`play/${g.key}`, { title: () => g.name, back: "#/play", render: g.render }])),
};

// On your own, the games you can play now come first; the live ones follow,
// marked "for two" (tap one to see how to invite someone), never greyed out.
function hub(view) {
  const card = (g, tag) => h("a.card.game-card", { href: `#/play/${g.key}` },
    h("div.game-i", toolIcon(g.key, g.icon)), h("b", g.name), h("small", g.desc), tag ? h("span.mpill", tag) : null);
  if (single()) {
    view.append(
      h("h2.section-title", "Play now"),
      h("div.grid2", GAMES.filter((g) => g.solo).map((g) => card(g))),
      h("h2.section-title", "For two"),
      h("p.muted", h("small", "Live games, played with someone on their own phone.")),
      h("div.grid2", GAMES.filter((g) => !g.solo).map((g) => card(g, [glyph("users"), "For two"]))));
    return;
  }
  view.append(
    h("div.grid2", GAMES.map((g) => card(g))),
    h("p.center.muted", { style: { marginTop: "16px" } }, h("small", "Live games work when you both have the game open — send an invite and they'll get a tap-to-join.")));
}

// Invites from the partner, wherever you are in the app.
bus.on("ws:game", (m) => {
  if (m.type !== "invite") return;
  const g = GAMES.find((x) => x.key === m.g);
  if (!g || currentRoute() === `play/${g.key}`) return;
  navigator.vibrate?.(80);
  sheet(`${(store.partner?.display_name ?? "your partner")} wants to play ${g.name}`, (close) => h("div.grid2",
    h("button.btn.ghost", { onclick: close }, "Not now"),
    h("button.btn", { onclick: () => { close(); location.hash = `#/play/${g.key}`; } }, "Join")));
});
const invite = (g) => { send({ t: "game", g, type: "invite" }); toast("Invite sent"); };

// ── shared live-board helper ───────────────────────────────────────────────
// Both screens hold the same state; whoever changes it sends the whole thing.
function liveBoard(view, g, fresh, renderBoard) {
  let state = null;
  const status = h("p.center");
  const boardBox = h("div");
  const apply = (s, broadcast) => { state = s; if (broadcast) send({ t: "game", g, type: "state", state }); draw(); };
  const draw = () => { clear(boardBox).append(renderBoard(state, (s) => apply(s, true), status)); };
  view.append(
    h("div.row", { style: { justifyContent: "center", marginBottom: "12px" } },
      h("button.btn.small.ghost", { onclick: () => invite(g) }, glyph("share"), "Invite"),
      h("button.btn.small", { onclick: () => apply(fresh(state), true) }, "New game")),
    status, boardBox);
  apply(fresh(null), false);
  send({ t: "game", g, type: "hello" });
  const off = bus.on("ws:game", (m) => {
    if (m.g !== g) return;
    if (m.type === "state") apply(m.state, false);
    else if (m.type === "hello") send({ t: "game", g, type: "state", state }); // they just opened it: share ours
  });
  return off;
}

// ── tic-tac-toe ────────────────────────────────────────────────────────────
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
function tictactoe(view) {
  return liveBoard(view, "ttt",
    (prev) => { const x = prev ? (prev.x === store.me.id ? store.partner?.id : store.me.id) : store.me.id; return { board: Array(9).fill(null), x, turn: x, score: prev?.score || {} }; },
    (s, update, status) => {
      const mark = (uid) => (uid === s.x ? "❌" : "⭕");
      const win = LINES.find(([a, b, c]) => s.board[a] && s.board[a] === s.board[b] && s.board[a] === s.board[c]);
      const full = s.board.every(Boolean);
      const winner = win ? s.board[win[0]] : null;
      status.textContent = winner ? (winner === store.me.id ? "You win! 🎉" : `${(store.partner?.display_name ?? "your partner")} wins!`)
        : full ? "It's a draw 🤝" : s.turn === store.me.id ? `Your turn (${mark(store.me.id)})` : `${(store.partner?.display_name ?? "your partner")}'s turn…`;
      if (winner === store.me.id && !s.celebrated) { burst("🎉", 10); s.celebrated = true; }
      return h("div",
        h("div.ttt", s.board.map((v, i) => h("button" + (win?.includes(i) ? ".win" : ""), {
          onclick: () => {
            if (v || winner || s.turn !== store.me.id) return;
            const board = [...s.board]; board[i] = store.me.id;
            const w = LINES.find(([a, b, c]) => board[a] && board[a] === board[b] && board[a] === board[c]);
            const score = { ...s.score }; if (w) score[store.me.id] = (score[store.me.id] || 0) + 1;
            update({ ...s, board, turn: store.partner?.id, score, celebrated: false });
          },
        }, v ? mark(v) : ""))),
        h("p.center.muted", `You ${s.score[store.me.id] || 0} – ${s.score[store.partner?.id] || 0} ${(store.partner?.display_name ?? "your partner")}`));
    });
}

// ── connect four ───────────────────────────────────────────────────────────
function c4Winner(b) {
  const at = (r, c) => (r >= 0 && r < 6 && c >= 0 && c < 7 ? b[r * 7 + c] : null);
  for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) {
    const v = at(r, c); if (!v) continue;
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const cells = [0, 1, 2, 3].map((k) => [r + dr * k, c + dc * k]);
      if (cells.every(([rr, cc]) => at(rr, cc) === v)) return { v, cells: cells.map(([rr, cc]) => rr * 7 + cc) };
    }
  }
  return null;
}
function connect4(view) {
  return liveBoard(view, "c4",
    (prev) => { const first = prev ? (prev.first === store.me.id ? store.partner?.id : store.me.id) : store.me.id; return { board: Array(42).fill(null), first, turn: first, score: prev?.score || {} }; },
    (s, update, status) => {
      const w = c4Winner(s.board);
      const full = s.board.every(Boolean);
      const color = (uid) => (uid === s.first ? "🟡" : "⚫");
      status.textContent = w ? (w.v === store.me.id ? "Four in a row — you win! 🎉" : `${(store.partner?.display_name ?? "your partner")} wins!`)
        : full ? "Board full — draw" : s.turn === store.me.id ? `Your turn ${color(store.me.id)}` : `${(store.partner?.display_name ?? "your partner")}'s turn…`;
      const drop = (col) => {
        if (w || s.turn !== store.me.id) return;
        for (let r = 5; r >= 0; r--) {
          if (!s.board[r * 7 + col]) {
            const board = [...s.board]; board[r * 7 + col] = store.me.id;
            const won = c4Winner(board);
            const score = { ...s.score }; if (won) { score[store.me.id] = (score[store.me.id] || 0) + 1; burst("🎉", 10); }
            update({ ...s, board, turn: store.partner?.id, score });
            return;
          }
        }
      };
      return h("div",
        h("div.c4", s.board.map((v, i) => h("button" + (v ? (v === s.first ? ".p1" : ".p2") : "") + (w?.cells.includes(i) ? ".win" : ""), { onclick: () => drop(i % 7), "aria-label": `column ${(i % 7) + 1}` }))),
        h("p.center.muted", `You ${s.score[store.me.id] || 0} – ${s.score[store.partner?.id] || 0} ${(store.partner?.display_name ?? "your partner")}`));
    });
}

// ── draw together ──────────────────────────────────────────────────────────
function drawTogether(view) {
  const canvas = h("canvas.draw-pad", { width: 900, height: 900 });
  const ctx = canvas.getContext("2d");
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 900, 900);
  let color = "#e8577a", size = 8, drawing = false, pts = [];
  const colors = ["#e8577a", "#2b2b2b", "#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ffffff"];
  const stroke = (p, c, s) => { ctx.strokeStyle = c; ctx.lineWidth = s; ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]); for (const q of p.slice(1)) ctx.lineTo(q[0], q[1]); if (p.length === 1) ctx.lineTo(p[0][0] + .1, p[0][1]); ctx.stroke(); };
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) * 900) / r.width, ((e.clientY - r.top) * 900) / r.height]; };
  let lastSent = 0;
  const flush = () => { if (pts.length) { send({ t: "draw", pts, color, size }); pts = pts.slice(-1); } };
  canvas.addEventListener("pointerdown", (e) => { drawing = true; canvas.setPointerCapture(e.pointerId); pts = [pos(e)]; stroke(pts, color, size); });
  canvas.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const p = pos(e); stroke([pts[pts.length - 1], p], color, size); pts.push(p);
    if (Date.now() - lastSent > 50) { lastSent = Date.now(); flush(); }
  });
  const end = () => { if (drawing) { drawing = false; flush(); pts = []; } };
  canvas.addEventListener("pointerup", end); canvas.addEventListener("pointercancel", end);
  const palette = h("div.chips", colors.map((c) => h("button.chip", { style: { background: c, width: "34px", height: "34px", padding: 0, border: "2px solid var(--line)" }, onclick: () => { color = c; } })),
    h("button.chip", { onclick: () => { size = size === 8 ? 20 : size === 20 ? 3 : 8; toast(`Brush ${size}`); } }, glyph("edit"), "Brush size"));
  view.append(
    h("div.row", { style: { justifyContent: "center", marginBottom: "10px" } },
      h("button.btn.small.ghost", { onclick: () => invite("draw") }, glyph("share"), "Invite"),
      h("button.btn.small.ghost", { onclick: () => { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 900, 900); send({ t: "draw", clear: true }); } }, glyph("delete"), "Clear"),
      h("button.btn.small", { onclick: () => canvas.toBlob(async (b) => { try { await uploadPhoto(new File([b], "drawing.jpg", { type: "image/jpeg" }), { caption: "Our drawing 🎨", album: "Drawings", toChat: true }); toast("Saved to photos & chat"); } catch (e) { fail(e); } }, "image/jpeg", .9) }, glyph("download"), "Save")),
    palette, h("div.spacer"), canvas,
    h("p.center.muted", h("small", "Whatever you draw shows up on their screen live.")));
  const off = bus.on("ws:draw", (m) => { if (m.clear) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 900, 900); } else if (m.pts?.length) stroke(m.pts, m.color, m.size); });
  return off;
}

// ── memory ─────────────────────────────────────────────────────────────────
async function memory(view) {
  const scores = await loadItems("score");
  const best = (pred) => scores.filter((s) => s.game === "memory" && pred(s)).sort((a, b) => a.moves - b.moves || a.secs - b.secs)[0];
  const status = h("p.center");
  const board = h("div.memory");
  const top = h("div.grid2",
    h("div.stat", h("b", best((s) => s.user_id === store.me.id)?.moves ?? "—"), h("small", "your best (moves)")),
    store.partner ? h("div.stat", h("b", best((s) => s.user_id !== store.me.id)?.moves ?? "—"), h("small", `${store.partner.display_name}'s best`))
      : h("div.stat", h("b", scores.filter((s) => s.game === "memory" && s.user_id === store.me.id).length), h("small", "games finished")));
  let timer;
  const start = () => {
    clearInterval(timer);
    const deck = [...MEMORY_EMOJI].sort(() => Math.random() - .5).slice(0, 8);
    const cards = [...deck, ...deck].sort(() => Math.random() - .5).map((e) => ({ e, open: false, done: false }));
    let first = null, lock = false, moves = 0, found = 0;
    const t0 = Date.now();
    const tick = () => { status.textContent = `Moves ${moves} · ${Math.floor((Date.now() - t0) / 1000)}s`; };
    timer = setInterval(tick, 1000); tick();
    clear(board);
    cards.forEach((c, i) => {
      const b = h("button", { onclick: async () => {
        if (lock || c.open || c.done) return;
        c.open = true; b.classList.add("open");
        if (first === null) { first = i; return; }
        moves++; tick();
        const a = cards[first], ab = board.children[first];
        if (a.e === c.e) {
          a.done = c.done = true; ab.classList.add("done"); b.classList.add("done"); first = null; found++;
          if (found === 8) {
            clearInterval(timer);
            const secs = Math.floor((Date.now() - t0) / 1000);
            burst("🌟", 12);
            status.textContent = `Done in ${moves} moves, ${secs}s!`;
            try { await addItem("score", { game: "memory", moves, secs }); if (store.partner) post("/api/messages", { kind: "text", body: `🃏 I finished Memory match in ${moves} moves (${secs}s). Beat that!` }).catch(() => {}); } catch (e) { fail(e); }
          }
        } else {
          lock = true;
          setTimeout(() => { a.open = c.open = false; ab.classList.remove("open"); b.classList.remove("open"); first = null; lock = false; }, 700);
        }
      } }, c.e);
      board.append(b);
    });
  };
  view.append(top, h("div.spacer"), status, board, h("div.spacer"), h("div.center", h("button.btn", { onclick: start }, "Shuffle & play")));
  start();
  return () => clearInterval(timer);
}

// ── would you rather ───────────────────────────────────────────────────────
async function wouldYouRather(view) {
  const draw = async () => {
    const answers = (await loadItems("answer")).filter((a) => a.game === "wyr");
    const mineA = new Map(answers.filter((a) => a.user_id === store.me.id).map((a) => [a.q, a]));
    const theirs = new Map(answers.filter((a) => a.user_id !== store.me.id).map((a) => [a.q, a]));
    const both = [...mineA.keys()].filter((q) => theirs.has(q));
    const same = both.filter((q) => mineA.get(q).pick === theirs.get(q).pick).length;
    let i = WOULD_YOU_RATHER.findIndex((_, k) => !mineA.has(k));
    clear(view).append(
      h("div.grid2", store.partner ? h("div.stat", h("b", both.length ? `${Math.round((100 * same) / both.length)}%` : "—"), h("small", "you agree")) : null, h("div.stat", h("b", `${mineA.size}/${WOULD_YOU_RATHER.length}`), h("small", "answered"))),
      h("div.spacer"),
      i < 0 ? kEmpty({ icon: "check", title: "You've answered them all!" }) : (() => {
        const [a, b] = WOULD_YOU_RATHER[i];
        const t = theirs.get(i);
        return h("div.card", h("h2.center", "Would you rather…"),
          h("div.choice", [a, b].map((opt, k) => h("button", { onclick: async () => {
            try { await addItem("answer", { game: "wyr", q: i, pick: k }); if (t) toast(t.pick === k ? `💞 ${(store.partner?.display_name ?? "your partner")} picked the same!` : `😮 ${(store.partner?.display_name ?? "your partner")} picked the other one`); draw(); } catch (e) { fail(e); }
          } }, opt))),
          h("p.center.muted", h("small", t ? `${(store.partner?.display_name ?? "your partner")} already answered this one — pick to see!` : "")));
      })(),
      both.length ? h("div.card", h("h3", "Your answers side by side"), h("ul.list", both.slice(-10).reverse().map((q) => {
        const [a, b] = WOULD_YOU_RATHER[q], m = mineA.get(q).pick, p = theirs.get(q).pick;
        return h("li", h("span", m === p ? "💞" : "🤷"), h("div.grow", h("small", `${a} / ${b}`), h("br"), `You: ${[a, b][m]} · ${(store.partner?.display_name ?? "your partner")}: ${[a, b][p]}`));
      }))) : null);
  };
  await draw();
  return bus.on("items", ({ kind }) => kind === "answer" && draw());
}

// ── talk cards ─────────────────────────────────────────────────────────────
const DEEP = [
  "What's a fear you've never told anyone?", "What do you need more of from me?", "What's something you've changed your mind about?",
  "When do you feel most loved by me?", "What's a dream you've given up on — and would you pick it back up?", "What does home mean to you?",
  "What's a moment you felt really proud of us?", "What's something small I could do every day to make you happier?",
  "What's the hardest thing you've been through, and what got you through it?", "How do you want us to handle disagreements?",
];
const FUN = [
  "If we swapped lives for a day, what would you do first?", "What's the weirdest food combo you secretly love?", "Which celebrity would play you in a movie about us?",
  "What would your superhero name be?", "Describe me in three emojis.", "What's the funniest thing that's happened to us?", "If you were an animal, which one and why?",
];
// On your own: questions to think about (none about "us"); save one to your notes.
function talkCards(view) {
  const decks = store.partner ? { Light: DAILY_QUESTIONS, Deep: DEEP, Fun: FUN } : { Light: forMe(DAILY_QUESTIONS), Fun: forMe(FUN) };
  let deck = "Light", q = "";
  const card = h("div.card.center", { style: { minHeight: "180px", display: "grid", placeItems: "center", fontSize: "1.25rem", fontWeight: 800 } });
  const next = () => { const d = decks[deck]; q = d[Math.floor(Math.random() * d.length)]; card.textContent = q; };
  const chips = h("div.chips", Object.keys(decks).map((k) => h("button.chip" + (k === deck ? ".on" : ""), { onclick: (e) => { deck = k; chips.querySelectorAll(".chip").forEach((c) => c.classList.remove("on")); e.target.classList.add("on"); next(); } }, k)));
  view.append(chips, h("div.spacer"), card,
    h("div.grid2", h("button.btn.ghost", { onclick: () => post("/api/messages", { kind: "text", body: `💬 ${q}` }).then(() => toast(us("Sent to chat", "Saved to your notes"))).catch(fail) }, us("Ask in chat", "Save to notes")), h("button.btn", { onclick: next }, "Next card")));
  next();
}


// ── rock paper scissors (live) ─────────────────────────────────────────────
// Both pick in secret; the picks show only when both are in.
const RPS = { rock: ["✊", "scissors"], paper: ["✋", "rock"], scissors: ["✌️", "paper"] };
function rockPaperScissors(view) {
  return liveBoard(view, "rps",
    (prev) => ({ picks: {}, score: prev?.score || {}, round: (prev?.round || 0) + 1 }),
    (s, update, status) => {
      const me = store.me.id, them = store.partner?.id, p = (store.partner?.display_name ?? "your partner");
      const mine = s.picks[me], theirs = s.picks[them], both = mine && theirs;
      const result = both ? (mine === theirs ? "draw" : RPS[mine][1] === theirs ? "win" : "lose") : null;
      status.textContent = both ? { win: "You win this round! 🎉", lose: `${p} wins this round`, draw: "Same pick: a draw 🤝" }[result]
        : mine ? `Waiting for ${p} to pick…` : theirs ? `${p} has picked: your move` : `Round ${s.round}: pick one`;
      if (result === "win" && !s.celebrated) { burst("🎉", 8); s.celebrated = true; }
      const pick = (k) => {
        if (mine || both) return;
        const picks = { ...s.picks, [me]: k }, score = { ...s.score };
        if (theirs && k !== theirs) { const w = RPS[k][1] === theirs ? me : them; score[w] = (score[w] || 0) + 1; }
        update({ ...s, picks, score, celebrated: false });
      };
      return h("div.rps",
        h("div.rps-reveal", h("div", h("small", "You"), h("b", mine ? RPS[mine][0] : "❔")), h("span", "vs"),
          h("div", h("small", p), h("b", both ? RPS[theirs][0] : theirs ? "✅" : "…"))),
        both ? h("div.center", h("button.btn", { onclick: () => update({ picks: {}, score: s.score, round: s.round + 1 }) }, "Next round"))
          : h("div.rps-picks", Object.entries(RPS).map(([k, [e]]) => h("button" + (mine === k ? ".on" : ""), { onclick: () => pick(k), disabled: !!mine, "aria-label": k }, e))),
        h("p.center.muted", `You ${s.score[me] || 0} – ${s.score[them] || 0} ${p}`));
    });
}

// ── guess my word (live, hangman-style) ────────────────────────────────────
// One of you sets a secret word (+ a hint); the other guesses letters before the
// hearts run out. Roles swap every round.
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const HEARTS = 7;
function guessMyWord(view) {
  return liveBoard(view, "word",
    (prev) => ({ setter: prev ? (prev.setter === store.me.id ? store.partner?.id : store.me.id) : store.me.id, word: "", hint: "", guessed: [], score: prev?.score || {} }),
    (s, update, status) => {
      const me = store.me.id, them = store.partner?.id, p = (store.partner?.display_name ?? "your partner");
      const setting = s.setter === me;
      if (!s.word) {
        status.textContent = setting ? "Choose a secret word for them to guess" : `${p} is choosing a word…`;
        if (!setting) return h("p.center.muted", "⏳");
        const w = h("input", { type: "text", placeholder: "Secret word (letters only)", maxlength: 24, autocomplete: "off", autocapitalize: "characters" });
        const hint = h("input", { type: "text", placeholder: "A hint (optional)", maxlength: 60 });
        return h("form.stack", { onsubmit: (e) => {
          e.preventDefault();
          const word = w.value.toUpperCase().replace(/[^A-Z ]/g, "").trim();
          if (word.replace(/ /g, "").length < 2) { toast("Use at least 2 letters"); return; }
          update({ ...s, word, hint: hint.value.trim(), guessed: [] });
        } }, w, hint, h("button.btn.block", { type: "submit" }, "Start the round"));
      }
      const wrong = s.guessed.filter((l) => !s.word.includes(l)).length;
      const solved = [...s.word].every((c) => c === " " || s.guessed.includes(c));
      const lost = wrong >= HEARTS, over = solved || lost;
      const guesser = setting ? them : me;
      status.textContent = solved ? (setting ? `${p} got it!` : "You got it! 🎉") : lost ? (setting ? `${p} ran out of hearts: you win this round` : "Out of hearts") : setting ? `${p} is guessing…` : "Guess a letter";
      if (solved && !setting && !s.celebrated) { burst("🎉", 10); s.celebrated = true; }
      const guess = (l) => {
        if (setting || over || s.guessed.includes(l)) return;
        const guessed = [...s.guessed, l], score = { ...s.score };
        const nowSolved = [...s.word].every((c) => c === " " || guessed.includes(c));
        const nowLost = guessed.filter((x) => !s.word.includes(x)).length >= HEARTS;
        if (nowSolved) score[guesser] = (score[guesser] || 0) + 1;
        if (nowLost) score[s.setter] = (score[s.setter] || 0) + 1;
        update({ ...s, guessed, score, celebrated: false });
      };
      return h("div.word-game",
        s.hint ? h("p.center", h("small", `Hint: ${s.hint}`)) : null,
        h("div.word-slots", [...s.word].map((c) => h("span" + (c === " " ? ".gap" : ""), c === " " ? "" : (s.guessed.includes(c) || over || setting ? c : "")))),
        h("p.center", "❤️".repeat(HEARTS - Math.min(wrong, HEARTS)) + "🤍".repeat(Math.min(wrong, HEARTS))),
        over ? null : h("div.word-keys", LETTERS.map((l) => h("button" + (s.guessed.includes(l) ? (s.word.includes(l) ? ".hit" : ".miss") : ""),
          { onclick: () => guess(l), disabled: setting || s.guessed.includes(l) }, l))),
        over ? h("div.center", h("button.btn", { onclick: () => update({ setter: s.setter === me ? them : me, word: "", hint: "", guessed: [], score: s.score }) }, "Next round: swap roles")) : null,
        h("p.center.muted", `You ${s.score[me] || 0} – ${s.score[them] || 0} ${p}`));
    });
}
