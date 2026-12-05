// ui/shell/nav — where the top bar's ‹ goes (pure: no DOM, so tests/js can run it).
//
// ‹ used to be plain history.back(). Switching from one game to another through the menu
// left the old game behind it in history (plus the menu's own Back entry), so leaving any
// game took you to the previous one (often Checkers) instead of Play. Now:
//   came from the parent, or some other place (pet games, chat…)  → history.back()
//   came from a sibling (another game / tool with the same parent) → straight up to the parent
//   came from nowhere (a link, a reload)                           → up to the parent

/** The route key of a hash ("#/play/ttt/f/9" → "play/ttt"), as the router resolves it. */
export function routeKey(routes, hash) {
  const home = routes.today ? "today" : "home";
  const parts = (String(hash || "").replace(/^#\/?/, "") || home).split("/");
  if (parts.length > 1 && routes[`${parts[0]}/${parts[1]}`]) return `${parts[0]}/${parts[1]}`;
  return routes[parts[0]] ? parts[0] : home;
}

/** null: go back in history; a hash: go up to it (replacing the page you're on). */
export function upTarget(routes, here, from) {
  const hk = routeKey(routes, here), r = routes[hk];
  if (!r?.back) return null;
  if (!from) return r.back;
  const fk = routeKey(routes, from);
  if (fk === hk) return null;                         // another section of the same tool
  if (routes[fk]?.back === r.back) return r.back;     // a sibling: don't bounce between them
  return null;
}
