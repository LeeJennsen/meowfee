// ui/shell/history — the one place that moves between pages and owns browser history.
//
// Pages:   navigate("#/finance/tx") pushes; navigate(url, { replace: true }) swaps the entry;
//          back() steps back. Nothing else calls location.hash = …, history.pushState/back().
// Layers:  the phone's back button/gesture closes the top layer (a sheet, the photo viewer,
//          a chat's search bar, a reply being written…) instead of leaving the page. Each open
//          layer adds one history entry (backLayer); Back pops it and closes only that layer.
const stack = [];
let seq = 0, swallow = 0;

/** Register a layer. `close` runs when Back is pressed. Returns `release()`, to call
 *  when the layer is closed some other way (its own button, a tap outside). */
export function backLayer(close) {
  const entry = { id: ++seq, close, done: false };
  stack.push(entry);
  try { history.pushState({ ...(history.state || {}), meowfeeLayer: entry.id }, ""); } catch {}
  return function release() {
    if (entry.done) return;
    entry.done = true;
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
    // Drop our history entry, but only if we're still on it. Checked a tick later: a
    // link inside the layer may be navigating right now, and going back would undo it.
    setTimeout(() => { if (history.state?.meowfeeLayer === entry.id) { swallow++; history.back(); } }, 0);
  };
}
/** How many layers are open (sheets, viewers…). */
export const openLayers = () => stack.length;

addEventListener("popstate", () => {
  if (swallow) { swallow--; return; }
  const top = stack.pop();
  if (top && !top.done) { top.done = true; try { top.close(); } catch (e) { console.error(e); } return; }
  // Landed on the Back entry of a layer that is long gone (the menu or a sheet you left by
  // tapping a link in it): it is the same page as the entry under it, so step over it.
  // Without this, Back from a game you opened from the menu reopened the game before it.
  const id = history.state?.meowfeeLayer;
  if (id && !stack.some((e) => e.id === id)) history.back();
});

// Moving to another page: layers of the old page no longer exist.
addEventListener("hashchange", () => { for (const e of stack) e.done = true; stack.length = 0; });

/**
 * Go to a page. `replace` swaps the current entry (redirects, lateral moves) instead of
 * adding one. `state` rides along on the new entry (ui/kit keeps where its ‹ goes there).
 * Going to the page you're on does nothing (no double render, no extra history entry).
 * When a sheet is still closing it owns the top history entry for a moment: we go after it,
 * or its pop would undo the move.
 */
export function navigate(to, { replace = false, state } = {}) {
  const url = String(to || "");
  if (!url || url === location.hash) return;
  const run = () => {
    if (state === undefined) {
      if (replace) location.replace(url.startsWith("#") ? url : `#${url}`); else location.hash = url;
      return;
    }
    const old = location.href;
    if (replace) history.replaceState(state, "", url); else history.pushState(state, "", url);
    dispatchEvent(new HashChangeEvent("hashchange", { oldURL: old, newURL: location.href }));
  };
  if (history.state?.meowfeeLayer && !stack.some((e) => e.id === history.state.meowfeeLayer && !e.done)) {
    let done = false;
    const once = () => { if (done) return; done = true; removeEventListener("popstate", once); setTimeout(run, 0); };
    addEventListener("popstate", once);
    setTimeout(once, 350);
  } else run();
}
/** Step back one entry (the top layer if one is open, else the page before). */
export function back() { history.back(); }
/** Rewrite the address without moving (a redirect already drawn, a search query). */
export function setAddress(url, state = history.state) { history.replaceState(state, "", url); }
