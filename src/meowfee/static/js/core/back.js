// core/back — the phone's back button/gesture closes the top layer (a sheet, the
// photo viewer, the menu drawer, a chat panel, a reply being written…) instead of
// leaving the page. Each open layer adds one history entry; Back pops it.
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
