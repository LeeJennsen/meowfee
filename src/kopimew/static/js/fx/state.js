// fx/state — how much motion the person wants. Stored per device.
//   full: everything (3D café, ambient particles, finger trail, cats)
//   gentle: tap feedback and cats, no idle loops or ambient particles
//   off: no motion at all (also forced when the system asks for reduced motion)
const KEY = "kopimew.fx";
const listeners = new Set();

export function fxGet() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch {}
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Not chosen yet: the full café, except on low-powered phones, which start on
  // "gentle" (pets and tap effects, no 3D café or drifting particles) to stay smooth.
  const weak = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 3;
  return { level: reduced ? "off" : s.level || (weak ? "gentle" : "full"), cats: s.cats !== false };
}
export function fxSet(patch) {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch {}
  s = { ...s, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
  apply();
}
export const fxOn = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const fxLevel = () => fxGet().level;

export function apply() {
  const s = fxGet();
  document.documentElement.dataset.fx = s.level;
  for (const fn of listeners) fn(s);
}
