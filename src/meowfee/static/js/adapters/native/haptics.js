// adapters/native/haptics — HapticsPort: Capacitor Haptics in the Android app, a short vibration
// in a browser that has one, nothing on a desktop. Never throws.
import { plugin } from "../../core/native.js";

/** @returns {import("../../application/ports.js").HapticsPort} */
export function nativeHaptics() {
  const cap = plugin("Haptics");
  // Browsers refuse (and log) vibration before the person has tapped the page; don't try then.
  const buzz = (ms) => { try { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(ms); } catch {} };
  const run = (fn, fallback) => { if (cap) fn(cap).catch(() => {}); else fallback(); };
  return {
    impactLight: () => run((h) => h.impact({ style: "LIGHT" }), () => buzz(8)),
    impactMedium: () => run((h) => h.impact({ style: "MEDIUM" }), () => buzz(15)),
    notifySuccess: () => run((h) => h.notification({ type: "SUCCESS" }), () => buzz([10, 40, 10])),
  };
}
