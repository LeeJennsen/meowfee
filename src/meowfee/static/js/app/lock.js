// app/lock — an optional PIN that covers the app when it opens or comes back
// from the background. It keeps a glance at your phone private; it is not
// encryption, and the server still trusts your session as normal.
import { h, toast } from "../core.js";
import { devicePrefs } from "../application/prefs.js";

const KEY = "meowfee.lock";
const MAX_TRIES = 5, COOLDOWN_S = 30;
let hiddenAt = 0, shown = false;

function cfg() { try { return JSON.parse(devicePrefs.getItem(KEY)) || null; } catch { return null; } }
export const lockSupported = () => !!globalThis.crypto?.subtle;
export const lockEnabled = () => !!cfg()?.hash;
export const lockAfter = () => cfg()?.after ?? 60;

async function digest(salt, pin) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${pin}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function setPin(pin, after = 60) {
  const salt = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");
  devicePrefs.setItem(KEY, JSON.stringify({ salt, hash: await digest(salt, pin), after }));
}
export function setLockAfter(after) { const c = cfg(); if (c) devicePrefs.setItem(KEY, JSON.stringify({ ...c, after })); }
export function clearPin() { try { devicePrefs.removeItem(KEY); } catch {} }
export async function checkPin(pin) { const c = cfg(); return !!c && (await digest(c.salt, pin)) === c.hash; }

// Show the lock screen; resolves when unlocked.
export function showLock({ onForgot } = {}) {
  if (!lockEnabled() || shown) return Promise.resolve();
  shown = true;
  return new Promise((resolve) => {
    let entry = "", tries = 0, until = 0;
    const dots = h("div.lock-dots", { "aria-live": "polite" });
    const msg = h("p.lock-msg", "Enter your PIN");
    const paint = () => dots.replaceChildren(...Array.from({ length: 4 }, (_, i) => h("i" + (i < entry.length ? ".on" : ""))));
    const press = async (k) => {
      if (Date.now() < until) return;
      if (k === "⌫") entry = entry.slice(0, -1);
      else if (entry.length < 4) entry += k;
      paint();
      if (entry.length < 4) return;
      if (await checkPin(entry)) { shown = false; el.classList.add("out"); setTimeout(() => el.remove(), 350); document.removeEventListener("keydown", onKey); resolve(); return; }
      tries++; entry = "";
      el.querySelector(".lock-card").classList.remove("shake"); void el.offsetWidth; el.querySelector(".lock-card").classList.add("shake");
      if (tries >= MAX_TRIES) {
        until = Date.now() + COOLDOWN_S * 1000; tries = 0;
        msg.textContent = `Too many tries. Wait ${COOLDOWN_S} seconds.`;
        setTimeout(() => { msg.textContent = "Enter your PIN"; }, COOLDOWN_S * 1000);
      } else msg.textContent = `Wrong PIN. ${MAX_TRIES - tries} ${MAX_TRIES - tries === 1 ? "try" : "tries"} left.`;
      paint();
    };
    const onKey = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === "Backspace") press("⌫"); };
    document.addEventListener("keydown", onKey);
    const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"];
    const el = h("div.lock", { role: "dialog", "aria-modal": "true", "aria-label": "Meowfee is locked" },
      h("div.lock-card",
        h("div.lock-cat", "🐱"), h("h2", "Meowfee is locked"), msg, dots,
        h("div.keypad", keys.map((k) => k ? h("button", { type: "button", onclick: () => press(k), "aria-label": k === "⌫" ? "Delete" : k }, k) : h("span"))),
        onForgot ? h("button.btn.ghost.small", { onclick: () => { shown = false; el.remove(); document.removeEventListener("keydown", onKey); clearPin(); toast("PIN removed. Sign in again."); onForgot(); } }, "Forgot PIN? Sign out") : null));
    paint();
    document.body.append(el);
  });
}

// Lock again after the app has been in the background long enough.
export function watchLock(opts) {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && lockEnabled() && (Date.now() - hiddenAt) / 1000 >= lockAfter()) showLock(opts);
  });
}
