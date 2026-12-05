// adapters/native/security — SecurityPort: tells the app when it goes to the background (so
// balances can be masked before the task switcher takes its picture) and whether the app lock
// is on (app/lock.js keeps the PIN; this only reads its state).

/** @returns {import("../../application/ports.js").SecurityPort} */
export function browserSecurity() {
  return {
    onBackground(fn) {
      const vis = () => fn(document.visibilityState === "hidden");
      const hide = () => fn(true);
      document.addEventListener("visibilitychange", vis);
      addEventListener("pagehide", hide);
      return () => { document.removeEventListener("visibilitychange", vis); removeEventListener("pagehide", hide); };
    },
    isLocked: () => !!document.querySelector(".lock"),
  };
}
