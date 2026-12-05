// fx/state — how much motion the person wants. Stored per device (and synced to the account
// like other settings) as meowfee.fx = { ambient: "on" | "off", cats: bool }.
//   ambient  on: the quiet holiday layer (snow, blossoms, lantern glow) and small celebrations
//            off: still (also forced when the system or Settings asks for reduced motion)
//   cats     the pets that walk about on screen
// level / d3 / glow are what older code reads: level "gentle" (on) or "off"; d3: the pets' 3D
// models ("lite" at 30 fps on weaker phones and with less motion; "off" only when asked); no glow.
import { devicePrefs } from "../application/prefs.js";

const KEY = "meowfee.fx";
const listeners = new Set();
const weakDevice = () => (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 3;
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduce";

function saved() { try { const s = JSON.parse(devicePrefs.getItem(KEY) || "{}"); return s && typeof s === "object" ? s : {}; } catch { return {}; } }

export function fxGet() {
  const s = saved(), reduced = reducedMotion(), weak = weakDevice();
  const ambient = reduced ? "off" : s.ambient === "off" ? "off" : "on";
  return { ambient, level: ambient === "on" ? "gentle" : "off", cats: s.cats !== false, d3: s.d3 === "off" ? "off" : weak || ambient === "off" ? "lite" : "on", glow: "off", weak, reduced };
}
export function fxSet(patch) {
  try { devicePrefs.setItem(KEY, JSON.stringify({ ...saved(), ...patch })); } catch {}
  apply();
}
export const fxOn = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const fxLevel = () => fxGet().level;
/** The pets' 3D models are on (fully or lighter). */
export const d3On = () => fxGet().d3 !== "off";

export function apply() {
  const s = fxGet();
  document.documentElement.dataset.fx = s.level;
  for (const fn of listeners) fn(s);
}
