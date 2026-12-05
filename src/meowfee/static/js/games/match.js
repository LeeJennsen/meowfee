// games/match — one framework for every turn-based game: play it against a bot (easy,
// medium, hard), pass one phone around, or play live with your partner or any friend.
//
// A game is a plain definition; its logic stays in pure functions (games/logic/*.js):
//
//   {
//     key, name,
//     rules: ["…", …],                 // shown under "How to play"
//     minSeats: 2, maxSeats: 2,          // ludo goes up to 4 (bots / one phone)
//     init(n, first) -> state            // a fresh game for n seats, `first` moves first
//     turn(state) -> seat | null         // whose move; null while everyone acts at once
//     canAct?(state, seat) -> bool       // simultaneous phases (default: turn === seat)
//     apply(state, move, seat) -> state | null   // pure and deterministic; null = illegal.
//                                        // Anything random (dice) travels inside the move.
//     result(state) -> null | { winner: seat | null, text? }   // null winner = a draw
//     bot(state, seat, level) -> move    // level: "easy" | "medium" | "hard"
//     view(state, ctx) -> Element        // ctx: see draw() below
//     secret?: true                      // hides the board between turns on one phone
//     botDelay?: ms, solo?: { label, render(view) -> cleanup }   // an extra "on my own" mode
//   }
//
// Live play sends moves, not boards: {t:"game", g, type:"move", seq, move, seat}. A peer that
// opens the game late (or misses something) says "hello" and gets the whole match back
// ("sync"). Friend matches carry the server's gid; the server passes their messages only
// between the two players (services/games.py). Partner matches use the partner relay.
import { h, clear, store, bus, toast, sheet, burst } from "../core.js";
import { play } from "../fx/sound.js";
import { glyph } from "../ui/kit.js";
import { toolIcon } from "../ui/primitives/icons.js";
import { addItem, loadItems } from "../ui/items.js";
import { api, sendLive as send } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";

export const LEVELS = [["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]];
const LEVEL_KEY = "meowfee.games.level";
const getLevel = () => { try { return devicePrefs.getItem(LEVEL_KEY) || "medium"; } catch { return "medium"; } };
const setLevel = (v) => { try { devicePrefs.setItem(LEVEL_KEY, v); } catch {} };
const partnerName = () => store.partner?.display_name || "your partner";

// The match on screen right now (the invite listener uses it to stay out of the way).
export let activeMatch = null;
// A friend invite that was just accepted, waiting for its game page to open.
let pending = null;
export const acceptFriendMatch = (m) => { pending = m; };

// ── friends you can invite ─────────────────────────────────────────────────
let friendsCache = null;
export async function myFriends(force = false) {
  if (!friendsCache || force) friendsCache = api("/api/social/friends").then((r) => r.friends || []).catch(() => []);
  return friendsCache;
}
/** Pick a friend in a sheet. Resolves with {id, name} or null. */
export function pickFriend(title = "Play with a friend") {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    sheet(title, (close) => {
      const box = h("div.gm-friends", h("p.muted.center", "Loading your friends…"));
      myFriends(true).then((fr) => {
        clear(box);
        if (!fr.length) {
          box.append(h("p.muted.center", "No friends yet. Add someone by their username in Friends, then invite them here."),
            h("a.btn.ghost.block", { href: "#/friends", onclick: () => { finish(null); close(); } }, "Open Friends"));
          return;
        }
        box.append(h("ul.gm-friend-list", fr.map((f) => h("li", h("button.gm-friend", { type: "button", onclick: () => { finish({ id: f.id, name: f.name }); close(); } },
          f.avatar ? h("img", { src: f.avatar, alt: "" }) : h("span.gm-av", (f.name || "?")[0].toUpperCase()),
          h("span.grow", h("b", f.name), h("small.muted", `@${f.username}`)), glyph("chevron"))))));
      });
      return box;
    }, { onClose: () => finish(null) });
  });
}

// ── records against the bot (saved as "score" items: your partner sees them too) ──
async function botRecord(key) {
  try {
    const all = (await loadItems("score")).filter((s) => s.game === key && s.vs === "bot");
    const mine = all.filter((s) => s.user_id === store.me?.id);
    const by = (lv) => { const r = mine.filter((s) => s.level === lv); return [r.filter((s) => s.result === "win").length, r.filter((s) => s.result === "loss").length, r.filter((s) => s.result === "draw").length]; };
    return { easy: by("easy"), medium: by("medium"), hard: by("hard") };
  } catch { return null; }
}
const saveBotResult = (key, level, result) => addItem("score", { game: key, vs: "bot", level, result }).catch(() => {});

// ── the match ──────────────────────────────────────────────────────────────
/**
 * Show a game: first the ways to play it, then the match. `params` comes from the route:
 * ["f", gid] opens an accepted friend invite, ["p"] joins the partner straight away.
 */
export function runMatch(view, def, params = []) {
  const minSeats = def.minSeats || 2, maxSeats = def.maxSeats || 2;
  const box = h("div.gm");
  view.append(box);
  let m = null;            // the match: { mode, level, gid, peer, env, mySeat, ... }
  let botTimer = 0, offs = [], soloCleanup = null, alive = true;

  const cleanupMatch = () => {
    clearTimeout(botTimer);
    if (m && (m.mode === "partner" || m.mode === "friend")) net({ type: "bye" });
    if (typeof soloCleanup === "function") { try { soloCleanup(); } catch {} }
    soloCleanup = null;
    m = null; activeMatch = null;
  };

  // ── sending ──
  const net = (msg) => {
    if (!m) return;
    if (m.mode === "friend") { if (m.gid) send({ t: "game", g: def.key, gid: m.gid, ...msg }); }
    else if (m.mode === "partner") send({ t: "game", g: def.key, ...msg });
  };

  // ── envelope: everything both sides share ──
  const freshEnv = (n, first, seats, round = 1, score = null) => ({
    round, seq: 0, first, seats, score: score || Array(n + 1).fill(0), // last slot: draws
    state: def.init(n, first), last: null,
  });

  // ── the mode picker ──
  function picker() {
    cleanupMatch();
    clear(box);
    let level = getLevel(), bots = 1, locals = 2;
    const lv = h("div.gm-levels", { role: "radiogroup", "aria-label": "Bot level" });
    const drawLevels = () => clear(lv).append(LEVELS.map(([v, l]) => h("button.chip" + (v === level ? ".on" : ""), { type: "button", role: "radio", "aria-checked": String(v === level), onclick: () => { level = v; setLevel(v); drawLevels(); } }, l)));
    drawLevels();
    const counter = (label, get, set, lo, hi) => {
      const out = h("b", String(get()));
      return h("div.gm-count", h("span", label),
        h("button.chip", { type: "button", "aria-label": `Fewer ${label}`, onclick: () => { set(Math.max(lo, get() - 1)); out.textContent = String(get()); } }, "−"), out,
        h("button.chip", { type: "button", "aria-label": `More ${label}`, onclick: () => { set(Math.min(hi, get() + 1)); out.textContent = String(get()); } }, "+"));
    };
    const rec = h("small.muted.gm-record");
    if (!def.noBot) botRecord(def.key).then((r) => {
      if (!r) return;
      const t = LEVELS.map(([v, l]) => (r[v][0] + r[v][1] + r[v][2] ? `${l} ${r[v][0]}–${r[v][1]}${r[v][2] ? `–${r[v][2]}` : ""}` : null)).filter(Boolean);
      rec.textContent = t.length ? `Your record vs bot (won–lost): ${t.join(" · ")}` : "";
    });
    const option = (icon, title, sub, onclick, extra) => h("div.gm-mode",
      h("button.gm-mode-b", { type: "button", onclick }, h("span.gm-mode-i", glyph(icon)), h("span.grow", h("b", title), h("small", sub)), glyph("chevron")), extra);
    box.append(
      h("div.gm-head", h("div.gm-head-i", toolIcon(def.key, def.icon)), h("div.grow", h("h2", def.name), def.tagline ? h("small.muted", def.tagline) : null),
        h("button.btn.small.ghost", { type: "button", onclick: () => rules(def) }, glyph("faq"), "How to play")),
      def.solo ? option("user", def.solo.label || "On my own", def.solo.sub || "Beat your best", () => startSolo()) : null,
      def.noBot ? null : option("sparkle", "Play vs bot", maxSeats > 2 ? "Pick a level and how many bots" : "Pick a level and play now", () => start("bot", { level, n: 1 + bots }),
        h("div.gm-mode-x", lv, maxSeats > 2 ? counter("bots", () => bots, (v) => { bots = v; }, 1, maxSeats - 1) : null, rec)),
      def.noLocal ? null : option("users", "Same phone", maxSeats > 2 ? "Take turns on this phone" : "Pass the phone between turns", () => start("local", { n: locals }),
        maxSeats > 2 ? h("div.gm-mode-x", counter("players", () => locals, (v) => { locals = v; }, minSeats, maxSeats)) : null),
      store.partner ? option("heart", `With ${partnerName()}`, "Live, each on your own phone", () => start("partner", { inviting: true })) : null,
      option("friends", "With a friend", "Invite any of your friends to play live", inviteFriend),
    );
  }

  async function inviteFriend() {
    const f = await pickFriend();
    if (!f || !alive) return;
    start("friend", { peer: f, inviting: true });
    send({ t: "game", g: def.key, type: "invite", to: f.id });
  }

  function startSolo() {
    cleanupMatch();
    clear(box);
    const inner = h("div");
    box.append(h("div.gm-bar", h("button.btn.small.ghost", { type: "button", onclick: picker }, glyph("back"), "Ways to play"),
      h("button.btn.small.ghost", { type: "button", onclick: () => rules(def) }, glyph("faq"), "How to play")), inner);
    soloCleanup = def.solo.render(inner);
    if (soloCleanup?.then) soloCleanup.then((c) => { soloCleanup = c; });
  }

  // ── starting a match ──
  function start(mode, { level, n = 2, peer, gid, inviting } = {}) {
    cleanupMatch();
    const me = store.me?.id;
    m = { mode, level: level || "medium", gid: gid || null, peer: peer || null, connected: false, waiting: !!inviting, over: false, recorded: false };
    if (mode === "partner") m.peer = { id: store.partner?.id, name: partnerName() };
    let seats;
    if (mode === "bot") seats = Array.from({ length: n }, (_, i) => (i === 0 ? { kind: "me" } : { kind: "bot" }));
    else if (mode === "local") seats = Array.from({ length: n }, () => ({ kind: "me" }));
    else {
      // live: the same seat order on both phones (the inviter first; for partners the lower id)
      const a = mode === "friend" ? (inviting ? me : m.peer.id) : Math.min(me, m.peer.id);
      const b = a === me ? m.peer.id : me;
      seats = [{ kind: "uid", uid: a }, { kind: "uid", uid: b }];
      n = 2;
    }
    m.env = freshEnv(n, 0, seats);
    activeMatch = { g: def.key, mode, gid: m.gid };
    draw();
    if (mode === "partner") { net({ type: "hello" }); if (inviting) send({ t: "game", g: def.key, type: "invite" }); }
    if (mode === "friend" && m.gid) net({ type: "hello" });
    kickBot();
  }

  const mySeat = () => {
    if (!m) return 0;
    if (m.mode === "local") { const t = def.turn(m.env.state); return t ?? firstActing() ?? 0; }
    if (m.mode === "bot") return 0;
    return m.env.seats.findIndex((s) => s.uid === store.me?.id);
  };
  const firstActing = () => m.env.seats.findIndex((_, i) => canAct(m.env.state, i) && m.env.seats[i].kind !== "bot");
  const canAct = (s, seat) => (def.canAct ? def.canAct(s, seat) : def.turn(s) === seat);
  const nameOf = (seat) => {
    const s = m.env.seats[seat];
    if (!s) return "?";
    if (m.mode === "bot") return seat === 0 ? "You" : (m.env.seats.length > 2 ? `Bot ${seat}` : `Bot (${LEVELS.find((l) => l[0] === m.level)[1]})`);
    if (m.mode === "local") return def.seatName ? def.seatName(seat) : `Player ${seat + 1}`;
    return s.uid === store.me?.id ? "You" : (m.peer?.name || "Them");
  };

  // ── moves ──
  function doMove(move, seat, { remote = false } = {}) {
    if (!m || def.result(m.env.state)) return false;
    if (!canAct(m.env.state, seat)) return false;
    const next = def.apply(m.env.state, move, seat);
    if (!next) { if (!remote) play("error"); return false; }
    const seq = m.env.seq;
    m.env = { ...m.env, state: next, seq: seq + 1, last: { seat, move } };
    if (!remote && (m.mode === "partner" || m.mode === "friend")) net({ type: "move", seq, move, seat });
    const mine = m.env.seats[seat]?.kind === "me" || m.env.seats[seat]?.uid === store.me?.id;
    play(mine ? "tap" : "receive");
    navigator.vibrate?.(mine ? 8 : 25);
    afterChange();
    return true;
  }

  function afterChange() {
    const r = def.result(m.env.state);
    if (r && !m.over) {
      m.over = true;
      const score = [...m.env.score];
      if (r.winner == null) score[score.length - 1]++; else score[r.winner]++;
      m.env = { ...m.env, score };
      const me = mySeat();
      if (m.mode === "local" || r.winner == null) { if (r.winner != null) burst("🎉", 10); else play("send"); }
      else if (r.winner === me) burst("🎉", 12);
      else play("error");
      if (m.mode === "bot" && !m.recorded) { m.recorded = true; saveBotResult(def.key, m.level, r.winner == null ? "draw" : r.winner === 0 ? "win" : "loss"); }
    }
    draw();
    kickBot();
  }

  function kickBot() {
    clearTimeout(botTimer);
    if (!m || m.mode !== "bot" || def.result(m.env.state)) return;
    const s = m.env.state;
    const seat = m.env.seats.findIndex((x, i) => x.kind === "bot" && canAct(s, i));
    if (seat < 0) return;
    const delay = def.botDelay ?? 550;
    botTimer = setTimeout(() => {
      if (!m || m.env.state !== s) return;
      let mv;
      try { mv = def.bot(s, seat, m.level); } catch (e) { console.error(e); return; }
      if (mv === undefined || mv === null || !doMove(mv, seat)) console.warn("bot had no move", def.key, mv);
    }, typeof delay === "function" ? delay(s, seat) : delay);
  }

  function rematch() {
    if (!m) return;
    const n = m.env.seats.length;
    const first = (m.env.first + 1) % n;
    m.env = { ...freshEnv(n, first, m.env.seats, m.env.round + 1, m.env.score), seq: m.env.seq + 1 };
    net({ type: "rematch", env: m.env });
    m.over = false; m.recorded = false; m.curtain = null;
    draw(); kickBot();
  }

  // ── live messages ──
  const fromPeer = (msg) => {
    if (!m || msg.g !== def.key) return false;
    if (m.mode === "friend") return !!m.gid && msg.gid === m.gid && msg.from === m.peer?.id;
    if (m.mode === "partner") return !msg.gid && msg.from === store.partner?.id;
    return false;
  };
  // A match from the other phone: only ever between the two of you, and only a newer one.
  const valid = (env) => !!env && Array.isArray(env.seats) && env.seats.length === 2 && !!env.state && Array.isArray(env.score)
    && env.seats.map((x) => x.uid).sort().join() === [store.me?.id, m.peer?.id].sort().join();
  const take = (env) => { m.env = env; m.over = !!def.result(env.state); m.recorded = m.over; m.curtain = null; clearTimeout(botTimer); };
  const adopt = (env, from) => {
    if (!valid(env)) return false;
    const mine = m.env;
    const newer = env.round > mine.round || (env.round === mine.round && (env.seq > mine.seq || (env.seq === mine.seq && from < store.me?.id)));
    if (newer) take(env);
    return newer;
  };
  offs.push(bus.on("ws:game", (msg) => {
    if (!m) return;
    if (m.mode === "friend" && !m.gid && msg.type === "invited" && msg.g === def.key && msg.to === m.peer?.id) {
      m.gid = msg.gid; activeMatch = { g: def.key, mode: "friend", gid: m.gid };
      if (!msg.online) toast(`${m.peer.name} isn't in meowfee right now: they'll see the invite when they open it`);
      draw(); return;
    }
    if (m.mode === "friend" && msg.type === "unavailable" && msg.to === m.peer?.id && msg.g === def.key) {
      toast(msg.reason === "busy" ? "Too many invites for now. Try again in a bit." : `Can't invite ${m.peer.name} right now`);
      picker(); return;
    }
    if (m.mode === "friend" && msg.type === "ended" && msg.gid === m.gid) { toast("This game has ended"); picker(); return; }
    if (!fromPeer(msg)) return;
    if (msg.type === "hello") {
      const was = m.connected;
      m.connected = true; m.waiting = false;
      net({ type: "sync", env: m.env });
      if (!was) toast(`${m.peer?.name || "They"} joined`);
      draw();
    } else if (msg.type === "sync") {
      m.connected = true; m.waiting = false;
      // theirs is newer: take it; ours is: send it back so both phones hold the same match
      if (!adopt(msg.env, msg.from) && valid(msg.env)) net({ type: "sync", env: m.env });
      draw();
    } else if (msg.type === "move") {
      m.connected = true; m.waiting = false;
      const seat = m.env.seats.findIndex((s) => s.uid === msg.from);   // the server says who sent it
      if (seat < 0) return;
      if (msg.seq !== m.env.seq && !(def.turn(m.env.state) === null && canAct(m.env.state, seat))) { net({ type: "hello" }); return; }
      if (!doMove(msg.move, seat, { remote: true })) net({ type: "hello" });   // out of step: ask for the match
    } else if (msg.type === "rematch") {
      // a new round from them; if you both pressed Rematch at once, the lower id's round wins
      const env = msg.env;
      if (valid(env) && (env.round > m.env.round || (env.round === m.env.round && msg.from < store.me?.id))) { take(env); draw(); }
    } else if (msg.type === "bye") {
      m.connected = false;
      toast(`${m.peer?.name || "They"} left the game`);
      draw();
    } else if (msg.type === "decline") {
      toast(`${m.peer?.name || "They"} can't play right now`);
      m.declined = true; draw();
    }
  }));

  // ── drawing ──
  const status = h("p.gm-status", { "aria-live": "polite" });
  function draw() {
    if (!m || !alive) return;
    clear(box);
    const env = m.env, s = env.state, r = def.result(s);
    const me = mySeat();
    const turn = def.turn(s);
    const live = m.mode === "partner" || m.mode === "friend";
    const myTurn = !r && (m.mode === "local" ? (turn != null || firstActing() >= 0) : canAct(s, me));
    // status line
    let text;
    if (r) text = r.text || (r.winner == null ? "It's a draw 🤝" : m.mode === "local" ? `${nameOf(r.winner)} wins! 🎉` : r.winner === me ? "You win! 🎉" : `${nameOf(r.winner)} wins`);
    else if (live && m.waiting) text = m.declined ? `${m.peer?.name} can't play right now` : `Waiting for ${m.peer?.name} to join…`;
    else if (def.statusText) text = def.statusText(s, { me, mode: m.mode, nameOf });
    if (!text) text = turn == null ? (myTurn ? "Your move" : `Waiting for ${others(me)}…`)
      : m.mode === "local" ? `${nameOf(turn)}'s turn` : turn === me ? "Your turn" : `${nameOf(turn)}'s turn…`;
    status.textContent = text;
    status.className = "gm-status" + (r ? (r.winner == null ? " draw" : r.winner === me || m.mode === "local" ? " win" : " lose") : myTurn ? " mine" : "");
    // score
    const n = env.seats.length;
    const scoreRow = h("div.gm-score", env.seats.map((_, i) => h("span.gm-sc" + (turn === i && !r ? ".on" : ""), def.seatBadge ? def.seatBadge(i) : null, h("small", nameOf(i)), h("b", String(env.score[i])))),
      env.score[n] ? h("span.gm-sc", h("small", "Draws"), h("b", String(env.score[n]))) : null);
    // the board
    const ctx = {
      me, mode: m.mode, level: m.level, n,
      canMove: myTurn,
      move: (mv) => doMove(mv, m.mode === "local" ? (def.turn(m.env.state) ?? firstActing()) : me),
      moveAs: (mv, seat) => (m.mode === "local" ? doMove(mv, seat) : false),
      nameOf, last: env.last, over: !!r, result: r, redraw: draw, round: env.round,
    };
    let board;
    // one phone, secret game: hide the board while it's handed to the next player
    const who = m.mode === "local" ? (def.turn(s) ?? firstActing()) : -1;
    const hideForPass = m.mode === "local" && def.secret && !r && env.last && env.last.seat !== who && m.curtain !== `${env.seq}`;
    if (hideForPass) {
      board = h("div.gm-curtain", h("p", `Pass the phone to ${nameOf(who)}`), h("button.btn", { type: "button", onclick: () => { m.curtain = `${env.seq}`; draw(); } }, "I'm ready"));
    } else {
      try { board = def.view(s, ctx); } catch (e) { console.error(e); board = h("p.muted", "This board couldn't be drawn."); }
    }
    box.append(
      h("div.gm-bar",
        h("button.btn.small.ghost", { type: "button", onclick: () => { if (!r && live && m.connected && !confirm("Leave this game?")) return; picker(); } }, glyph("back"), "Ways to play"),
        h("span.gm-mode-tag", m.mode === "bot" ? `vs bot · ${LEVELS.find((l) => l[0] === m.level)[1]}` : m.mode === "local" ? "Same phone" : live ? (m.connected ? `Live with ${m.peer?.name}` : `With ${m.peer?.name}`) : ""),
        h("button.btn.small.ghost", { type: "button", onclick: () => rules(def), "aria-label": "How to play" }, glyph("faq"))),
      scoreRow, status, h("div.gm-board", board),
      h("div.gm-actions",
        r ? h("button.btn", { type: "button", onclick: () => rematch() }, glyph("repeat"), "Rematch") : null,
        !r && !live && env.seq > 0 ? h("button.btn.small.ghost", { type: "button", onclick: () => { if (confirm("Start over? This game won't count.")) { m.over = true; rematch(); } } }, "Restart") : null,
        live && !m.connected && !r ? h("button.btn.small.ghost", { type: "button", onclick: reinvite }, glyph("share"), "Invite again") : null));
  }
  const others = (me) => m.env.seats.map((_, i) => i).filter((i) => i !== me).map(nameOf).join(", ");
  function reinvite() {
    if (!m) return;
    if (m.mode === "partner") { send({ t: "game", g: def.key, type: "invite" }); toast("Invite sent"); }
    else if (m.mode === "friend" && m.peer) { m.gid = null; m.waiting = true; m.declined = false; send({ t: "game", g: def.key, type: "invite", to: m.peer.id }); toast("Invite sent"); }
  }

  // ── open ──
  if (params[0] === "f" && params[1]) {
    const gid = params[1];
    const p = pending && pending.gid === gid && pending.peer?.id ? pending : null;
    pending = null;
    if (p) start("friend", { gid, peer: p.peer });
    else {
      // opened without the invite in hand (a reload): the server tells us who it's with
      // when they answer our hello
      const off = bus.on("ws:game", (msg) => {
        if (!alive || m || msg.gid !== gid || msg.g !== def.key || !msg.peer?.id) return;
        off(); start("friend", { gid, peer: msg.peer });
        if (msg.type === "sync") adopt(msg.env, msg.from), draw();
      });
      offs.push(off);
      send({ t: "game", g: def.key, gid, type: "hello" });
      clear(box).append(h("p.center.muted", "Joining the game…"),
        h("div.center", h("button.btn.small.ghost", { type: "button", onclick: () => { off(); picker(); } }, "Other ways to play")));
    }
  } else if (params[0] === "p" && store.partner) start("partner", {});
  else picker();

  return () => { alive = false; cleanupMatch(); offs.forEach((f) => f()); };
}

// ── how to play ────────────────────────────────────────────────────────────
export function rules(def) {
  sheet(`How to play ${def.name}`, () => h("div.gm-rules",
    h("ul", (def.rules || []).map((r) => h("li", r))),
    def.noBot ? null : h("p.muted", h("small", "Bot levels: Easy makes mistakes, Medium plays sensibly, Hard looks ahead and plays to win."))));
}

// ── shared bits for boards ─────────────────────────────────────────────────
/** A grid of buttons. cell(i) -> { text|node, cls, label, disabled, onclick } */
export function grid(cols, count, cell, cls = "") {
  return h(`div.gm-grid${cls ? "." + cls : ""}`, { style: { "--cols": String(cols) } },
    Array.from({ length: count }, (_, i) => {
      const c = cell(i) || {};
      return h(`button.gm-cell${c.cls ? "." + c.cls.split(" ").filter(Boolean).join(".") : ""}`,
        { type: "button", "aria-label": c.label || `cell ${i + 1}`, disabled: !!c.disabled, onclick: c.onclick }, c.node ?? c.text ?? "");
    }));
}
