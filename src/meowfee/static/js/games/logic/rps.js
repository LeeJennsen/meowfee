// games/logic/rps — rock paper scissors, first to `target` round wins (best of 5 by default).
// Both pick at once (turn() is null); a round resolves when both picks are in. Pure.
export const BEATS = { rock: "scissors", paper: "rock", scissors: "paper" };
export const KEYS = Object.keys(BEATS);
export const TARGET = 3;
export const init = () => ({ picks: [null, null], rounds: [], wins: [0, 0] });
export const turn = () => null;
export const canAct = (s, seat) => !result(s) && s.picks[seat] === null;
export function apply(s, pick, seat) {
  if (!KEYS.includes(pick) || !canAct(s, seat)) return null;
  const picks = [...s.picks]; picks[seat] = pick;
  if (picks[0] === null || picks[1] === null) return { ...s, picks };
  const w = picks[0] === picks[1] ? null : BEATS[picks[0]] === picks[1] ? 0 : 1;
  const wins = [...s.wins]; if (w !== null) wins[w]++;
  return { picks: [null, null], rounds: [...s.rounds, { picks, winner: w }], wins };
}
export const result = (s) => (s.wins[0] >= TARGET ? { winner: 0 } : s.wins[1] >= TARGET ? { winner: 1 } : null);

// What beats `k`.
const counter = (k) => KEYS.find((x) => BEATS[x] === k);
/**
 * Easy picks at random. Medium counters your most frequent pick. Hard looks for patterns:
 * what you picked after your last pick (a first-order Markov guess), what you did after
 * winning/losing (people repeat after a win and switch after a loss), and counters it.
 * The bot never peeks: it only uses finished rounds.
 */
export function bot(s, seat, level, rand = Math.random) {
  const opp = 1 - seat;
  const hist = s.rounds.map((r) => r.picks[opp]);
  if (level === "easy" || hist.length < 2) return KEYS[Math.floor(rand() * 3)];
  const freq = (list) => { const c = { rock: 0, paper: 0, scissors: 0 }; for (const k of list) c[k]++; return c; };
  const top = (c) => KEYS.reduce((a, b) => (c[b] > c[a] ? b : a), KEYS[Math.floor(rand() * 3)]);
  if (level === "medium") return rand() < 0.25 ? KEYS[Math.floor(rand() * 3)] : counter(top(freq(hist.slice(-6))));
  const last = hist[hist.length - 1];
  const after = []; for (let i = 1; i < hist.length; i++) if (hist[i - 1] === last) after.push(hist[i]);
  const lastRound = s.rounds[s.rounds.length - 1];
  let guess;
  if (after.length >= 2) guess = top(freq(after));
  else if (lastRound.winner === opp) guess = last;                 // won: likely to repeat
  else if (lastRound.winner === seat) guess = counter(lastRound.picks[seat]); // lost: likely to switch to what beats us
  else guess = top(freq(hist));
  return rand() < 0.1 ? KEYS[Math.floor(rand() * 3)] : counter(guess);
}
