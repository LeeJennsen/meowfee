// fx/keep — keep one live element per key across redraws (no DOM access of its own).
// A page that rebuilds its header on every action gets the same pet element (and its 3D canvas)
// back instead of a new one, so the pet never drops to its 2D drawing in between.

/** keep(key, make, update): the kept element if its 3D pet is still alive (after update(el)),
 *  else a fresh one from make(), kept only if it got a 3D pet (el._p3). */
export function makeKeeper() {
  const kept = new Map();
  const keep = (key, make, update) => {
    const el = kept.get(key);
    if (el && el._p3?.alive?.()) { update?.(el); return el; }
    const fresh = make();
    if (fresh?._p3) kept.set(key, fresh); else kept.delete(key);
    return fresh;
  };
  keep.size = () => kept.size;
  return keep;
}
