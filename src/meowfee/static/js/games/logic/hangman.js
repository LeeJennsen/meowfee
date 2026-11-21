// games/logic/hangman — "Guess my word": one sets a secret word (and a hint), the other
// guesses letters before the hearts run out. Roles swap every round; first to 3 rounds wins
// the match. With a bot, the bot sets words from a list or guesses like a person would. Pure.
export const HEARTS = 7;
export const TARGET = 3;
export const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
// Letter frequency in English words, most common first (how a sensible guesser goes).
const FREQ = "EAIRTONSLCUDPMHGBFYWKVXZJQ";

export const clean = (w) => String(w || "").toUpperCase().replace(/[^A-Z ]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
export const init = (n, first = 0) => ({ setter: first, word: "", hint: "", guessed: [], wins: [0, 0], round: 1, log: [] });
const solved = (s) => !!s.word && [...s.word].every((c) => c === " " || s.guessed.includes(c));
export const wrong = (s) => s.guessed.filter((l) => !s.word.includes(l)).length;
export const roundOver = (s) => !!s.word && (solved(s) || wrong(s) >= HEARTS);
export const result = (s) => (s.wins[0] >= TARGET ? { winner: 0 } : s.wins[1] >= TARGET ? { winner: 1 } : null);
export function turn(s) {
  if (result(s)) return null;
  if (!s.word) return s.setter;
  if (roundOver(s)) return s.setter;      // the setter starts the next round
  return 1 - s.setter;
}
// moves: {set: word, hint} | {guess: "A"} | {next: true}
export function apply(s, mv, seat) {
  if (!mv || seat !== turn(s)) return null;
  if (!s.word && mv.set !== undefined) {
    const word = clean(mv.set);
    if (word.replace(/ /g, "").length < 2) return null;
    return { ...s, word, hint: String(mv.hint || "").slice(0, 60), guessed: [] };
  }
  if (s.word && !roundOver(s) && mv.guess) {
    const l = String(mv.guess).toUpperCase();
    if (!LETTERS.includes(l) || s.guessed.includes(l)) return null;
    const n = { ...s, guessed: [...s.guessed, l] };
    if (roundOver(n)) {
      const guesser = 1 - s.setter, w = solved(n) ? guesser : s.setter;
      const wins = [...n.wins]; wins[w]++;
      return { ...n, wins, log: [...s.log, { word: s.word, winner: w }] };
    }
    return n;
  }
  if (roundOver(s) && mv.next) return { ...s, setter: 1 - s.setter, word: "", hint: "", guessed: [], round: s.round + 1 };
  return null;
}
export const BOT_WORDS = {
  easy: [["CAT", "Says meow"], ["SUN", "Up in the sky"], ["FISH", "Lives in water"], ["CAKE", "Birthday treat"], ["BOOK", "You read it"], ["TREE", "Has leaves"], ["MILK", "White drink"], ["STAR", "Twinkles at night"], ["RAIN", "Falls from clouds"], ["BALL", "Kick it"]],
  medium: [["COFFEE", "Morning drink"], ["GARDEN", "Flowers grow here"], ["PICNIC", "Lunch on a blanket"], ["RAINBOW", "After the rain"], ["PENGUIN", "Bird that can't fly"], ["DURIAN", "King of fruits"], ["LANTERN", "Glows at a festival"], ["BICYCLE", "Two wheels"], ["MANGO", "Sweet yellow fruit"], ["KITTEN", "Small cat"]],
  hard: [["JUKEBOX", "Plays songs for coins"], ["ZEPHYR", "A gentle wind"], ["RHYTHM", "The beat of music"], ["SPHINX", "Riddle-asking statue"], ["QUIZZICAL", "Puzzled look"], ["OXYGEN", "You breathe it"], ["JIGSAW", "Puzzle of pieces"], ["WALTZ", "A dance in three"], ["BUZZWORD", "Trendy term"], ["KAYAK", "Paddle boat"]],
};
export function bot(s, seat, level, rand = Math.random) {
  if (!s.word) { const list = BOT_WORDS[level] || BOT_WORDS.medium; const [w, hint] = list[Math.floor(rand() * list.length)]; return { set: w, hint }; }
  if (roundOver(s)) return { next: true };
  const left = LETTERS.filter((l) => !s.guessed.includes(l));
  if (level === "easy" && rand() < 0.6) return { guess: left[Math.floor(rand() * left.length)] };
  if (level === "hard") {
    // knows the shape of the word: guesses from words in its list that still fit
    const pattern = [...s.word].map((c) => (c === " " ? " " : s.guessed.includes(c) ? c : "?")).join("");
    const all = Object.values(BOT_WORDS).flat().map(([w]) => w);
    const fits = all.filter((w) => w.length === pattern.length && [...w].every((c, i) => pattern[i] === "?" ? !s.guessed.includes(c) : pattern[i] === c));
    const counts = {};
    for (const w of fits) for (const c of new Set(w)) if (!s.guessed.includes(c)) counts[c] = (counts[c] || 0) + 1;
    const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    if (best) return { guess: best };
  }
  return { guess: [...FREQ].find((l) => left.includes(l)) };
}
