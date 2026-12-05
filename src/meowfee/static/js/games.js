// Play: every game in one place. Two-player games run on games/match.js (vs a bot at
// three levels, on one phone, or live with your partner or any friend); solo games keep a
// shared leaderboard (games/scores.js). Game logic lives in games/logic/* as pure functions.
import { h, clear, store, bus, toast, fail, sheet, burst, pageScope, warmLater } from "./core.js";
import { toolIcon } from "./ui/primitives/icons.js";
import { glyph, empty as kEmpty } from "./ui/kit.js";
import { MEMORY_EMOJI, WOULD_YOU_RATHER, DAILY_QUESTIONS } from "./data.js";
import { uploadPhoto } from "./chat/media.js";
import { currentRoute } from "./app.js";
import { us, forMe } from "./app/solo.js";
// The two-player engine loads with the first game you open (M once loaded).
let M = null;
const matchMod = () => import("./games/match.js").then((m) => (M = m));
warmLater(new URL("./games/match.js", import.meta.url));   // loaded at startup before: kept in the offline copy
import { scoreBoard, saveScore } from "./games/scores.js";
import * as MEM from "./games/logic/memory.js";
import { addItem, loadItems } from "./ui/items.js";
import { post, sendLive as send } from "./application/remote.js";
import { sessionPrefs } from "./application/prefs.js";
import { navigate } from "./ui/shell/history.js";

// Categories, in the order the hub shows them.
export const CATS = [["board", "Board"], ["word", "Word"], ["puzzle", "Puzzle"], ["party", "Party & quick"]];

// modes: what each game offers — "bot" (vs a bot), "duo" (partner/friend live), "solo" (on your own)
// A game's code loads when it's opened; if you've left meanwhile (slow connection) it isn't started.
const match = (load) => async (view, params) => {
  const s = pageScope();
  const [mm, def] = await Promise.all([matchMod(), load()]);
  if (s?.ended) return;
  return mm.runMatch(view, def, params);
};
const classic = (k) => match(() => import("./games/classic.js").then((m) => m[k]));
const fromBoard = (k) => match(() => import("./games/board.js").then((m) => m[k]));
const fromFamily = (k) => match(() => import("./games/family.js").then((m) => m[k]));
const fromQuiz = (k) => match(() => import("./games/quiz.js").then((m) => m[k]));
const solo = (k) => async (view, params) => {
  const s = pageScope();
  const m = await import("./games/puzzle.js");
  if (s?.ended) return;
  return m[k](view, params);
};

export const GAMES = [
  // ── board ──
  { key: "ttt", cat: "board", icon: "⭕", name: "Tic-tac-toe", desc: "Three in a row", modes: ["bot", "duo"], render: classic("ttt") },
  { key: "c4", cat: "board", icon: "🟡", name: "Connect Four", desc: "Drop discs, four in a row", modes: ["bot", "duo"], render: classic("c4") },
  { key: "chess", cat: "board", icon: "♟️", name: "Chess", desc: "The full game, with a bot to learn on", modes: ["bot", "duo"], render: match(() => import("./games/chess.js").then((m) => m.chess)) },
  { key: "checkers", cat: "board", icon: "⛀", name: "Checkers", desc: "Jump, capture, crown a king", modes: ["bot", "duo"], render: fromBoard("checkers") },
  { key: "reversi", cat: "board", icon: "⚫", name: "Reversi", desc: "Flip discs, own the board", modes: ["bot", "duo"], render: fromBoard("reversi") },
  { key: "gomoku", cat: "board", icon: "⚪", name: "Five in a row", desc: "Gomoku on a big board", modes: ["bot", "duo"], render: fromBoard("gomoku") },
  { key: "dots", cat: "board", icon: "🔲", name: "Dots and boxes", desc: "Close a box, go again", modes: ["bot", "duo"], render: fromBoard("dots") },
  { key: "congkak", cat: "board", icon: "🫘", name: "Congkak", desc: "Mancala, the Malaysian way", modes: ["bot", "duo"], render: fromFamily("congkak") },
  { key: "battleship", cat: "board", icon: "🚢", name: "Sea battle", desc: "Hide your fleet, sink theirs", modes: ["bot", "duo"], render: fromFamily("battleship") },
  { key: "snakes", cat: "board", icon: "🐍", name: "Snakes and ladders", desc: "Roll, climb, slide", modes: ["bot", "duo"], render: fromFamily("snakes") },
  { key: "ludo", cat: "board", icon: "🎲", name: "Ludo", desc: "Race your four tokens home (2–4)", modes: ["bot", "duo"], render: fromFamily("ludo") },
  // ── word ──
  { key: "word", cat: "word", icon: "🔤", name: "Guess my word", desc: "Hangman: one sets a word", modes: ["bot", "duo"], render: classic("word") },
  { key: "scramble", cat: "word", icon: "🔀", name: "Word scramble", desc: "Unscramble faster than them", modes: ["bot", "duo"], render: fromQuiz("scramble") },
  // ── puzzle ──
  { key: "memory", cat: "puzzle", icon: "🃏", name: "Memory match", get desc() { return us("Find pairs, beat each other's best", "Find the pairs, beat your best"); }, modes: ["solo", "bot", "duo"], render: match(() => Promise.resolve(memoryDef)) },
  { key: "sudoku", cat: "puzzle", icon: "🔢", name: "Sudoku", desc: "Three levels, with notes", modes: ["solo"], render: solo("sudoku") },
  { key: "g2048", cat: "puzzle", icon: "🧩", name: "2048", desc: "Slide and merge the tiles", modes: ["solo"], render: solo("g2048") },
  { key: "mines", cat: "puzzle", icon: "💣", name: "Minesweeper", desc: "Clear the field, flag the mines", modes: ["solo"], render: solo("mines") },
  // ── party & quick ──
  { key: "rps", cat: "party", icon: "✊", name: "Rock paper scissors", desc: "Best of five, pick in secret", modes: ["bot", "duo"], render: classic("rps") },
  { key: "trivia", cat: "party", icon: "❓", name: "Trivia quiz", desc: "Head-to-head questions", modes: ["bot", "duo"], render: fromQuiz("trivia") },
  { key: "draw", cat: "party", icon: "🎨", name: "Draw together", desc: "One canvas, live", modes: ["solo", "duo"], render: drawTogether },
  { key: "wyr", cat: "party", icon: "🤔", name: "Would you rather", get desc() { return us("See how alike you are", "Quick, fun dilemmas"); }, modes: ["solo"], render: wouldYouRather },
  { key: "cards", cat: "party", icon: "💬", name: "Talk cards", get desc() { return us("Questions for date night", "Questions to think about"); }, modes: ["solo"], render: talkCards },
];
// Everything can be played on your own now (bots, puzzles), so nothing is locked for one.
for (const g of GAMES) g.solo = true;

export const playRoutes = {
  play: { title: () => "Play", render: hub },
  ...Object.fromEntries(GAMES.map((g) => [`play/${g.key}`, { title: () => g.name, back: "#/play", render: g.render }])),
};

// ── the hub ────────────────────────────────────────────────────────────────
const HUB_KEY = "meowfee.play.cat";
const MODE_TAGS = { bot: ["sparkle", "vs bot"], duo: ["users", null], solo: ["user", "solo"] };
function hub(view) {
  let cat = (() => { try { return sessionPrefs.getItem(HUB_KEY) || "all"; } catch { return "all"; } })();
  let q = "";
  const duoTag = store.partner ? `with ${store.partner.display_name} or a friend` : "with a friend";
  const card = (g) => h("a.card.game-card", { href: `#/play/${g.key}` },
    h("div.game-i", toolIcon(g.key, g.icon)), h("b", g.name), h("small", g.desc),
    h("span.game-modes", g.modes.map((m) => h("span.mpill", { title: m === "duo" ? duoTag : MODE_TAGS[m][1] }, glyph(MODE_TAGS[m][0]), m === "duo" ? (store.partner ? "together" : "friends") : MODE_TAGS[m][1]))));
  const search = h("input.game-search", { type: "search", placeholder: "Search games", "aria-label": "Search games", autocomplete: "off",
    oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw(); } });
  const chips = h("div.chips.game-cats", { role: "tablist" });
  const list = h("div");
  const drawChips = () => clear(chips).append([["all", "All"], ...CATS].map(([k, l]) => h("button.chip" + (k === cat ? ".on" : ""), {
    type: "button", role: "tab", "aria-selected": String(k === cat),
    onclick: () => { cat = k; try { sessionPrefs.setItem(HUB_KEY, k); } catch {} drawChips(); draw(); } }, l)));
  const draw = () => {
    clear(list);
    const hits = GAMES.filter((g) => !q || `${g.name} ${g.desc} ${g.key}`.toLowerCase().includes(q));
    const cats = q ? CATS : CATS.filter(([k]) => cat === "all" || k === cat);
    for (const [k, l] of cats) {
      const gs = hits.filter((g) => g.cat === k);
      if (!gs.length) continue;
      list.append(h("h2.section-title", l), h("div.grid2.game-grid", gs.map(card)));
    }
    if (!list.children.length) list.append(kEmpty({ icon: "search", title: "No game by that name" }));
  };
  view.append(
    h("div.game-top", search),
    chips, list,
    h("p.center.muted", { style: { marginTop: "16px" } }, h("small", "Every two-player game has a bot (easy, medium, hard). Live games: invite ", us("your partner or ", ""), "any friend and they get a tap-to-join wherever they are in meowfee.")));
  drawChips(); draw();
}

// ── invites, wherever you are in the app ───────────────────────────────────
bus.on("ws:game", (m) => {
  if (m.type !== "invite") return;
  const g = GAMES.find((x) => x.key === m.g);
  if (!g) return;
  if (m.gid) {
    // a friend (the server checked you're friends and stamped who it's from)
    const who = m.peer?.name || "A friend";
    navigator.vibrate?.(80);
    sheet(`${who} wants to play ${g.name}`, (close) => h("div.grid2",
      h("button.btn.ghost", { type: "button", onclick: () => { send({ t: "game", g: g.key, gid: m.gid, type: "decline" }); close(); } }, "Not now"),
      h("button.btn", { type: "button", onclick: () => { close(); matchMod().then((mm) => { mm.acceptFriendMatch({ gid: m.gid, g: g.key, peer: m.peer }); navigate(`#/play/${g.key}/f/${m.gid}`); }).catch(fail); } }, "Join")));
    return;
  }
  // your partner: skip it if you're already in this game with them
  if (M?.activeMatch?.g === g.key && M.activeMatch.mode === "partner") return;   // (no engine loaded: no game on)
  if (currentRoute() === `play/${g.key}` && g.key === "draw") return;
  navigator.vibrate?.(80);
  sheet(`${(store.partner?.display_name ?? "your partner")} wants to play ${g.name}`, (close) => h("div.grid2",
    h("button.btn.ghost", { type: "button", onclick: close }, "Not now"),
    h("button.btn", { type: "button", onclick: () => { close(); navigate(g.key === "draw" ? "#/play/draw" : `#/play/${g.key}/p`); } }, "Join")));
});

// ── memory: solo time trial + a duel (vs bot / partner / friend) ───────────
const memoryDef = {
  key: "memory", name: "Memory match", icon: "🃏",
  rules: ["Turn over two cards. A pair stays yours and you go again.", "No pair: the turn passes (the two cards stay face up until the next flip, so watch closely).", "Most pairs when the board is clear wins.", "On your own: find all 8 pairs in as few moves as you can."],
  init: (n, first) => MEM.init(n, first, MEMORY_EMOJI), turn: MEM.turn, apply: MEM.apply, result: MEM.result, bot: MEM.bot,
  botDelay: (s) => (s.open.length === 1 ? 700 : 900),
  solo: { label: "On my own", sub: us("Beat your best: and each other's", "Find the pairs, beat your best"), render: memorySolo },
  view(s, ctx) {
    return h("div",
      h("p.center.muted", `${ctx.nameOf(0)} ${s.pairs[0]} – ${s.pairs[1]} ${ctx.nameOf(1)} pairs`),
      M.grid(4, 16, (i) => {   // (the engine is loaded: a match is drawing this)
        const up = MEM.faceUp(s, i), mine = s.owner[i];
        return { text: up ? s.cards[i] : "", cls: ["mem", up ? "open" : "", mine !== null ? `done own${mine}` : ""].join(" "),
          label: up ? s.cards[i] : `card ${i + 1}`, disabled: !ctx.canMove || mine !== null || (s.open.length === 1 && s.open[0] === i), onclick: () => ctx.move(i) };
      }, "mem-g"));
  },
};

async function memorySolo(view) {
  const top = h("div");
  const status = h("p.center");
  const board = h("div.memory");
  const drawTop = async () => clear(top).append(await scoreBoard("memory", { better: "low", field: "moves", label: "best (moves)" }));
  await drawTop();
  let timer;
  const start = () => {
    clearInterval(timer);
    const deck = [...MEMORY_EMOJI].sort(() => Math.random() - .5).slice(0, 8);
    const cards = [...deck, ...deck].sort(() => Math.random() - .5).map((e) => ({ e, open: false, done: false }));
    let first = null, lock = false, moves = 0, found = 0, t0 = 0;
    const secs = () => (t0 ? Math.floor((Date.now() - t0) / 1000) : 0);
    const tick = () => { status.textContent = `Moves ${moves} · ${secs()}s`; };
    tick();
    clear(board);
    cards.forEach((c, i) => {
      const b = h("button", { type: "button", "aria-label": `card ${i + 1}`, onclick: async () => {
        if (lock || c.open || c.done) return;
        if (!t0) { t0 = Date.now(); timer = setInterval(tick, 1000); }   // the clock starts at the first card
        c.open = true; b.classList.add("open"); b.textContent = c.e;
        if (first === null) { first = i; return; }
        moves++; tick();
        const a = cards[first], ab = board.children[first];
        if (a.e === c.e) {
          a.done = c.done = true; ab.classList.add("done"); b.classList.add("done"); first = null; found++;
          if (found === 8) {
            clearInterval(timer);
            const s = secs();
            burst("🌟", 12);
            status.textContent = `Done in ${moves} moves, ${s}s!`;
            const best = await saveScore("memory", { moves, secs: s }, { better: "low", field: "moves", brag: `🃏 New best in Memory match: ${moves} moves (${s}s). Beat that!` });
            if (best) toast("A new personal best!");
            drawTop();
          }
        } else {
          lock = true;
          setTimeout(() => { a.open = c.open = false; ab.classList.remove("open"); b.classList.remove("open"); ab.textContent = ""; b.textContent = ""; first = null; lock = false; }, 750);
        }
      } });
      board.append(b);
    });
  };
  view.append(top, h("div.spacer"), status, board, h("div.spacer"), h("div.center", h("button.btn", { type: "button", onclick: start }, glyph("repeat"), "Shuffle & play")));
  start();
  return () => clearInterval(timer);
}

// ── draw together (on your own, with your partner, or with a friend) ───────
function drawTogether(view, params = []) {
  const canvas = h("canvas.draw-pad", { width: 900, height: 900 });
  const ctx = canvas.getContext("2d");
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  const wipe = () => { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 900, 900); };
  wipe();
  let color = "#e8577a", size = 8, drawing = false, pts = [];
  let friend = null;   // { gid, peer } while drawing with a friend
  const colors = ["#e8577a", "#2b2b2b", "#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ffffff"];
  const stroke = (p, c, s) => {
    if (!Array.isArray(p) || !p.length) return;
    ctx.strokeStyle = /^#[0-9a-f]{6}$/i.test(c) ? c : "#2b2b2b"; ctx.lineWidth = Math.max(1, Math.min(40, Number(s) || 8));
    ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]); for (const q of p.slice(1)) ctx.lineTo(q[0], q[1]); if (p.length === 1) ctx.lineTo(p[0][0] + .1, p[0][1]); ctx.stroke();
  };
  const out = (msg) => {
    if (friend) send({ t: "game", g: "draw", gid: friend.gid, type: "draw", ...msg });
    else if (store.partner) send({ t: "draw", ...msg });
  };
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [Math.round(((e.clientX - r.left) * 900) / r.width), Math.round(((e.clientY - r.top) * 900) / r.height)]; };
  let lastSent = 0;
  const flush = () => { if (pts.length) { out({ pts, color, size }); pts = pts.slice(-1); } };
  canvas.addEventListener("pointerdown", (e) => { drawing = true; canvas.setPointerCapture(e.pointerId); pts = [pos(e)]; stroke(pts, color, size); });
  canvas.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const p = pos(e); stroke([pts[pts.length - 1], p], color, size); pts.push(p);
    if (Date.now() - lastSent > 50) { lastSent = Date.now(); flush(); }
  });
  const end = () => { if (drawing) { drawing = false; flush(); pts = []; } };
  canvas.addEventListener("pointerup", end); canvas.addEventListener("pointercancel", end);
  const sizeLabel = h("span", "Brush");
  const palette = h("div.chips", colors.map((c) => h("button.chip.swatch", { type: "button", "aria-label": `colour ${c}`, style: { background: c }, onclick: (e) => { color = c; palette.querySelectorAll(".swatch").forEach((x) => x.classList.toggle("on", x === e.currentTarget)); } })),
    h("button.chip", { type: "button", onclick: () => { size = size === 8 ? 20 : size === 20 ? 3 : 8; sizeLabel.textContent = `Brush ${size}`; } }, glyph("edit"), sizeLabel));
  palette.querySelector(".swatch")?.classList.add("on");
  const who = h("p.center.muted", h("small", ""));
  const setWho = () => { who.firstChild.textContent = friend ? `Drawing live with ${friend.peer?.name || "your friend"}.` : store.partner ? `Whatever you draw shows up on ${store.partner.display_name}'s screen live.` : "Draw on your own, or invite a friend to draw with you."; };
  setWho();
  const inviteFriend = async () => {
    const f = await (await matchMod()).pickFriend("Draw with a friend");
    if (!f) return;
    friend = { gid: null, peer: f };
    send({ t: "game", g: "draw", type: "invite", to: f.id });
    toast(`Invite sent to ${f.name}`); setWho();
  };
  view.append(
    h("div.row", { style: { justifyContent: "center", marginBottom: "10px", flexWrap: "wrap", gap: "8px" } },
      store.partner ? h("button.btn.small.ghost", { type: "button", onclick: () => { send({ t: "game", g: "draw", type: "invite" }); toast("Invite sent"); } }, glyph("heart"), "Invite") : null,
      h("button.btn.small.ghost", { type: "button", onclick: inviteFriend }, glyph("friends"), "Friend"),
      h("button.btn.small.ghost", { type: "button", onclick: () => { wipe(); out({ clear: true }); } }, glyph("delete"), "Clear"),
      h("button.btn.small", { type: "button", onclick: () => canvas.toBlob(async (b) => { try { await uploadPhoto(new File([b], "drawing.jpg", { type: "image/jpeg" }), { caption: "Our drawing 🎨", album: "Drawings", toChat: !!store.partner }); toast("Saved to photos"); } catch (e) { fail(e); } }, "image/jpeg", .9) }, glyph("download"), "Save")),
    palette, h("div.spacer"), canvas, who);
  const onStroke = (m) => { if (m.clear) wipe(); else if (m.pts?.length) stroke(m.pts, m.color, m.size); };
  const offs = [
    bus.on("ws:draw", (m) => { if (!friend) onStroke(m); }),
    bus.on("ws:game", (m) => {
      if (m.g !== "draw") return;
      if (m.type === "invited" && friend && !friend.gid && m.to === friend.peer.id) { friend.gid = m.gid; return; }
      if (m.type === "unavailable" && friend && m.to === friend.peer.id) { toast(`Can't invite ${friend.peer.name} right now`); friend = null; setWho(); return; }
      if (!m.gid) return;
      if (friend && m.gid === friend.gid && m.from === friend.peer.id) {
        if (m.type === "draw") onStroke(m);
        else if (m.type === "hello") toast(`${friend.peer.name} joined`);
        else if (m.type === "decline") toast(`${friend.peer.name} can't draw right now`);
        else if (m.type === "bye") toast(`${friend.peer.name} left`);
      }
    }),
  ];
  // opened from a friend's invite: draw with them
  if (params[0] === "f" && params[1]) {
    friend = { gid: params[1], peer: null };
    const off = bus.on("ws:game", (m) => { if (m.gid === params[1] && m.peer && !friend.peer) { friend.peer = m.peer; setWho(); off(); } });
    offs.push(off);
    send({ t: "game", g: "draw", gid: params[1], type: "hello" });
  }
  return () => { if (friend?.gid) send({ t: "game", g: "draw", gid: friend.gid, type: "bye" }); offs.forEach((f) => f()); };
}

// ── would you rather ───────────────────────────────────────────────────────
async function wouldYouRather(view) {
  const draw = async () => {
    const answers = (await loadItems("answer")).filter((a) => a.game === "wyr");
    const mineA = new Map(answers.filter((a) => a.user_id === store.me.id).map((a) => [a.q, a]));
    const theirs = new Map(answers.filter((a) => a.user_id !== store.me.id).map((a) => [a.q, a]));
    const both = [...mineA.keys()].filter((q) => theirs.has(q));
    const same = both.filter((q) => mineA.get(q).pick === theirs.get(q).pick).length;
    const i = WOULD_YOU_RATHER.findIndex((_, k) => !mineA.has(k));
    clear(view).append(
      h("div.grid2", store.partner ? h("div.stat", h("b", both.length ? `${Math.round((100 * same) / both.length)}%` : "—"), h("small", "you agree")) : null, h("div.stat", h("b", `${mineA.size}/${WOULD_YOU_RATHER.length}`), h("small", "answered"))),
      h("div.spacer"),
      i < 0 ? kEmpty({ icon: "check", title: "You've answered them all!" }) : (() => {
        const [a, b] = WOULD_YOU_RATHER[i];
        const t = theirs.get(i);
        return h("div.card", h("h2.center", "Would you rather…"),
          h("div.choice", [a, b].map((opt, k) => h("button", { type: "button", onclick: async () => {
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
  const next = () => { const d = decks[deck]; let n = q; while (d.length > 1 && n === q) n = d[Math.floor(Math.random() * d.length)]; q = n; card.textContent = q; };
  const chips = h("div.chips", Object.keys(decks).map((k) => h("button.chip" + (k === deck ? ".on" : ""), { type: "button", onclick: (e) => { deck = k; chips.querySelectorAll(".chip").forEach((c) => c.classList.remove("on")); e.currentTarget.classList.add("on"); next(); } }, k)));
  view.append(chips, h("div.spacer"), card,
    h("div.grid2", h("button.btn.ghost", { type: "button", onclick: () => post("/api/messages", { kind: "text", body: `💬 ${q}` }).then(() => toast(us("Sent to chat", "Saved to your notes"))).catch(fail) }, us("Ask in chat", "Save to notes")), h("button.btn", { type: "button", onclick: next }, "Next card")));
  next();
}
