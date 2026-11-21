// games/logic/mines — Minesweeper. The mines are laid on the first reveal, never on or
// next to that cell. Pure: every function returns a new state.
export const LEVELS = { easy: { w: 9, h: 9, n: 10 }, medium: { w: 12, h: 12, n: 24 }, hard: { w: 16, h: 16, n: 40 } };

export const create = (w, h, n) => ({ w, h, n, mines: null, nums: null, open: Array(w * h).fill(false), flag: Array(w * h).fill(false), lost: false, won: false, boom: -1 });

export function neighbours(s, i) {
  const x = i % s.w, y = Math.floor(i / s.w), out = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < s.w && ny < s.h) out.push(ny * s.w + nx);
  }
  return out;
}

/** Lay the mines, keeping `safe` and its neighbours clear. */
export function lay(s, safe, r = Math.random) {
  const keep = new Set([safe, ...neighbours(s, safe)]);
  let spots = [...Array(s.w * s.h).keys()].filter((i) => !keep.has(i));
  if (spots.length < s.n) spots = [...Array(s.w * s.h).keys()].filter((i) => i !== safe);   // tiny boards
  const mines = Array(s.w * s.h).fill(false);
  for (let k = 0; k < s.n && spots.length; k++) { const j = Math.floor(r() * spots.length); mines[spots[j]] = true; spots.splice(j, 1); }
  const nums = mines.map((_, i) => neighbours(s, i).filter((j) => mines[j]).length);
  return { ...s, mines, nums };
}

const finish = (s) => {
  const won = !s.lost && s.open.every((o, i) => o || s.mines[i]);
  return won ? { ...s, won: true, flag: s.mines.slice() } : s;
};

/** Reveal a cell (laying the mines first if needed); empty cells open their area. */
export function reveal(s, i, r = Math.random) {
  if (s.lost || s.won || s.flag[i] || s.open[i]) return s;
  if (!s.mines) s = lay(s, i, r);
  const open = [...s.open];
  if (s.mines[i]) { open[i] = true; return { ...s, open, lost: true, boom: i }; }
  const stack = [i];
  while (stack.length) {
    const c = stack.pop();
    if (open[c] || s.flag[c]) continue;
    open[c] = true;
    if (s.nums[c] === 0) for (const j of neighbours(s, c)) if (!open[j] && !s.mines[j]) stack.push(j);
  }
  return finish({ ...s, open });
}

export function toggleFlag(s, i) {
  if (s.lost || s.won || s.open[i]) return s;
  const flag = [...s.flag]; flag[i] = !flag[i];
  return { ...s, flag };
}

/** Tap an open number whose flags are all placed: open the rest of its neighbours. */
export function chord(s, i) {
  if (!s.mines || !s.open[i] || !s.nums[i] || s.lost || s.won) return s;
  const around = neighbours(s, i);
  if (around.filter((j) => s.flag[j]).length !== s.nums[i]) return s;
  for (const j of around) if (!s.flag[j] && !s.open[j]) { s = reveal(s, j); if (s.lost) return s; }
  return s;
}
export const flagsLeft = (s) => s.n - s.flag.filter(Boolean).length;
