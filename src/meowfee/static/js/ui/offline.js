// ui/offline — a quiet bar under the top bar while the connection is gone: what's on screen is
// what was saved, and changes send when you're back. It never blocks anything. It shows when
// the browser says it's offline or a request can't reach the server (core/api emits "net"),
// and goes when the connection or a request comes back.
import { h, bus } from "../core.js";
import { api } from "../application/remote.js";

let bar = null, down = false, retry = 0;
function paint() {
  if (down && !bar) {
    bar = h("div.offline-bar", { role: "status", "aria-live": "polite" },
      h("span", "You're offline. You're seeing what was saved; changes send when you're back."),
      h("button.btn.small.ghost", { type: "button", onclick: check }, "Try again"));
    document.body.append(bar);
    requestAnimationFrame(() => bar?.classList.add("on"));
  } else if (!down && bar) {
    const b = bar; bar = null;
    b.classList.remove("on");
    b.addEventListener("transitionend", () => b.remove(), { once: true });
    setTimeout(() => b.remove(), 400);   // (no transition with effects off)
  }
}
function set(isDown) {
  if (down === isDown) return;
  down = isDown;
  clearInterval(retry); retry = 0;
  if (down) retry = setInterval(check, 15000);   // look again now and then, only while offline
  paint();
}
function check() { api("/api/version", { quiet: true, fresh: true }).catch(() => {}); }

export function initOffline() {
  addEventListener("offline", () => set(true));
  addEventListener("online", () => { set(false); check(); });
  bus.on("net", (up) => set(!up));
  if (navigator.onLine === false) set(true);
}
