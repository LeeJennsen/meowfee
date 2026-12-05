// core/events

// ── events ─────────────────────────────────────────────────────────────────
export const handlers = {};
export const bus = {
  on(evt, fn) { (handlers[evt] ||= new Set()).add(fn); return () => handlers[evt].delete(fn); },
  emit(evt, data) { for (const fn of handlers[evt] || []) { try { fn(data); } catch (e) { console.error(e); } } },
};
/** Calls fn soon, once per burst (several changes in a row run it once). */
export function debounce(fn, ms = 400) {
  let t = 0;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
