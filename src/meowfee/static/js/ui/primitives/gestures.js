// ui/primitives/gestures — the decisions behind swipes (pure, so they're tested without a browser).

/** Should a drag down that ended here close the sheet? dy in px, velocity in px/ms, the sheet's height. */
export function dragCloses(dy, velocity, height) {
  if (velocity > 0.5 && dy > 24) return true;
  return dy > Math.min(height * 0.3, 220);
}
