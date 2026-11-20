// fx/state — how much motion and light the person wants. Stored per device (and
// synced to the account like other settings).
//   level  full: everything (3D café, ambient particles, finger trail, cats)
//          gentle: tap feedback and cats, no idle loops or ambient particles
//          off: no motion at all (also forced when the system asks for reduced motion)
//   d3     on: 3D page and sheet transitions, 3D particles, the 3D pet
//          lite: the same, lighter (fewer particles, 30 fps pet, simpler transitions)
//          off: flat
//   glow   off | soft (halos in the theme's colours) | neon (bright outlines and glowing text)
const KEY = "meowfee.fx";
const listeners = new Set();

const weakDevice = () => (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 3;

export function fxGet() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch {}
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const weak = weakDevice();
  // Not chosen yet: the full café, except on low-powered phones, which start on
  // "gentle" (pets and tap effects, no 3D café or drifting particles) to stay smooth.
  const level = reduced ? "off" : s.level || (weak ? "gentle" : "full");
  // 3D follows motion: none when motion is off; a lighter version on weak phones unless chosen.
  const d3 = level === "off" ? "off" : s.d3 === "off" ? "off" : s.d3 === "on" ? "on" : s.d3 === "lite" || weak || level === "gentle" ? "lite" : "on";
  const glow = ["off", "soft", "neon"].includes(s.glow) ? s.glow : "soft";
  return { level, cats: s.cats !== false, d3, glow, weak };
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
/** 3D is on (fully or lighter). */
export const d3On = () => fxGet().d3 !== "off";

export function apply() {
  const s = fxGet();
  const root = document.documentElement;
  root.dataset.fx = s.level;
  root.dataset.d3 = s.d3;
  root.dataset.glow = s.glow;
  for (const fn of listeners) fn(s);
}
