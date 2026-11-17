// core/effects
import { h } from "./dom.js";
import { burstAt, confetti } from "../fx/particles.js";
import { play } from "../fx/sound.js";

// ── effects ───
// Hearts/emoji floating up the screen.
export function burst(emoji, n = 12) {
  play("success");
  for (let i = 0; i < n; i++) {
    const b = h("div.burst", emoji);
    b.style.left = `${10 + Math.random() * 80}vw`;
    b.style.top = `${60 + Math.random() * 30}vh`;
    b.style.animationDelay = `${Math.random() * .5}s`;
    document.body.append(b);
    setTimeout(() => b.remove(), 2600);
  }
  burstAt(innerWidth / 2, innerHeight * 0.55, { kind: "mix", n: 26, power: 1.1, size: 15 });
  if (n >= 8) confetti(70);
  navigator.vibrate?.([60, 40, 60]);
}

export function notify(title, body) {
  if (document.visibilityState === "visible" || !("Notification" in window) || Notification.permission !== "granted") return;
  navigator.serviceWorker?.ready.then((r) => r.showNotification(title, { body, icon: "/static/icon.svg", badge: "/static/icon.svg", tag: "Meowfee" }))
    .catch(() => new Notification(title, { body }));
}
