// fx/presskind — each kind of button gets its own press effect, chosen by what it does:
//   open a screen  → a circle spreads from your finger across the whole screen
//   send           → two rings ripple outward
//   save/add/done  → a green ring with a ✓
//   delete/remove  → a red ring and a little shake
//   close/back     → a ring that shrinks inward
//   toggles/chips  → a jelly bounce
// Event delegation, so every screen gets it. Off when effects are off or motion is reduced.
import { fxGet } from "./state.js";

const label = (el) => `${el.getAttribute("aria-label") || ""} ${el.title || ""} ${el.textContent || ""}`.trim().slice(0, 60);
const DANGER = /\b(delete|remove|sign out|log ?out|suspend|clear|uncouple|leave|discard|block)\b|🗑/i;
const CLOSE = /[✕×]|^‹|\b(close|back|cancel|go back)\b/i;
const SEND = /\b(send|post|share|submit)\b|➤/i;
const SAVE = /\b(save|add|done|create|confirm|ok|apply|join|link up|start)\b|✔|✓/i;

function kindOf(el) {
  const t = label(el);
  if (el.matches(".danger, .btn.bad") || DANGER.test(t)) return "danger";
  if (el.matches(".back") || CLOSE.test(t)) return "close";
  if (el.matches(".send-btn") || SEND.test(t)) return "send";
  const href = el.getAttribute("href") || "";
  if (el.matches("a") && href.startsWith("#/") && href !== location.hash) return "open";
  if (el.matches(".chip, .switch, [aria-pressed], [role=switch], [role=tab]")) return "toggle";
  if (el.matches(".btn:not(.ghost):not(.line)") && SAVE.test(t)) return "save";
  return null;
}

function layer(cls, x, y, size) {
  const s = document.createElement("span");
  s.className = `pk ${cls}`;
  s.setAttribute("aria-hidden", "true");
  Object.assign(s.style, { left: `${x}px`, top: `${y}px`, width: `${size}px`, height: `${size}px` });
  document.body.append(s);
  s.addEventListener("animationend", () => s.remove(), { once: true });
  setTimeout(() => s.remove(), 1200);   // in case the animation never ends
  return s;
}
const restart = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); setTimeout(() => el.classList.remove(cls), 600); };

const EFFECTS = {
  // the reveal is big enough to cover the farthest corner from the finger
  open: (el, x, y) => layer("pk-open", x, y, 2 * Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))),
  send: (el, x, y) => { layer("pk-ring", x, y, 160); setTimeout(() => layer("pk-ring", x, y, 160), 120); },
  save: (el, x, y) => { layer("pk-ring pk-good", x, y, 140); layer("pk-check", x, y, 40).textContent = "✓"; },
  danger: (el, x, y) => { layer("pk-ring pk-bad", x, y, 130); restart(el, "pk-shake"); },
  close: (el, x, y) => layer("pk-implode", x, y, 160),
  toggle: (el) => restart(el, "pk-jelly"),
};

function onClick(e) {
  if (e.button !== 0 || fxGet().level === "off") return;
  const el = e.target.closest("button, a[href], .chip, [role=button], [role=switch], [role=tab]");
  if (!el || el.disabled || el.closest(".cat, .pk")) return;
  const k = kindOf(el);
  if (!k) return;
  // keyboard clicks have no position: use the middle of the control
  const r = el.getBoundingClientRect();
  const x = e.clientX || r.left + r.width / 2, y = e.clientY || r.top + r.height / 2;
  EFFECTS[k](el, x, y);
}

export function initPressKinds() {
  document.addEventListener("click", onClick, true);
}
export { kindOf };
