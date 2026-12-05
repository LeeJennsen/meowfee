// games/scores — the shared leaderboard for solo games: your best, your partner's best
// (scores are "score" items, so a partner sees them), and your recent results.
import { h, store } from "../core.js";
import { addItem, loadItems } from "../ui/items.js";
import { post } from "../application/remote.js";

/**
 * best(game, { better: "high" | "low", field = "score" }) -> { mine, theirs, count }
 * A score item looks like { game, score?, moves?, secs?, level?, … }.
 */
export async function bests(game, { better = "high", field = "score", filter = () => true } = {}) {
  let all = [];
  try { all = (await loadItems("score")).filter((s) => s.game === game && s.vs !== "bot" && typeof s[field] === "number" && filter(s)); } catch {}
  const cmp = better === "high" ? (a, b) => b[field] - a[field] : (a, b) => a[field] - b[field] || (a.secs ?? 0) - (b.secs ?? 0);
  const mine = all.filter((s) => s.user_id === store.me?.id).sort(cmp);
  const theirs = all.filter((s) => s.user_id !== store.me?.id).sort(cmp);
  return { mine: mine[0] || null, theirs: theirs[0] || null, count: mine.length };
}

/** Two tiles: your best and your partner's best (or how many games you've finished). */
export async function scoreBoard(game, { better = "high", field = "score", label = "best", fmt = (v) => String(v), filter } = {}) {
  const b = await bests(game, { better, field, filter });
  return h("div.grid2.gm-best",
    h("div.stat", h("b", b.mine ? fmt(b.mine[field], b.mine) : "—"), h("small", `your ${label}`)),
    store.partner ? h("div.stat", h("b", b.theirs ? fmt(b.theirs[field], b.theirs) : "—"), h("small", `${store.partner.display_name}'s ${label}`))
      : h("div.stat", h("b", String(b.count)), h("small", "games finished")));
}

/** Save a finished solo game; tell the partner in chat when it's a new personal best. */
export async function saveScore(game, data, { better = "high", field = "score", brag } = {}) {
  const before = await bests(game, { better, field });
  try { await addItem("score", { game, ...data }); } catch { return false; }
  const v = data[field], old = before.mine?.[field];
  const record = old === undefined || (better === "high" ? v > old : v < old);
  if (record && brag && store.partner) post("/api/messages", { kind: "text", body: brag }).catch(() => {});
  return record;
}
