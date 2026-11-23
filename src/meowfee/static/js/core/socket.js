// core/socket
import { bus } from "./events.js";
import { socketUrl } from "./native.js";

// ── live socket ────────────────────────────────────────────────────────────
// Messages that change no stored data (typing, calls, locations, drawing, game moves, read
// marks…): they don't empty core/api's cache.
const EPHEMERAL = new Set(["typing", "rtc", "live", "maploc", "mapshare", "draw", "game", "shutter", "pong", "delivered", "read", "room", "open"]);
export let sock = null, sockTimer = null, backoff = 1000, queue = [];
export function connect() {
  if (sock && sock.readyState <= 1) return;
  sock = new WebSocket(socketUrl("/ws"));   // this server, or meowfee's in the app (core/native)
  sock.onopen = () => {
    backoff = 1000;
    bus.emit("socket", true);
    for (const m of queue.splice(0)) sock.send(JSON.stringify(m));
  };
  sock.onmessage = (e) => {
    try {
      const m = JSON.parse(e.data);
      if (!EPHEMERAL.has(m.t)) bus.emit("api:stale");   // data changed somewhere: cached answers are old
      bus.emit("ws:" + m.t, m);
    } catch {}
  };
  sock.onclose = (e) => {
    bus.emit("socket", false);
    if (e.code === 4401) return bus.emit("signedout");
    clearTimeout(sockTimer);
    sockTimer = setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 20000);
  };
}
export function send(msg, { queueIfDown = false } = {}) {
  if (sock?.readyState === 1) sock.send(JSON.stringify(msg));
  else if (queueIfDown) queue.push(msg);
}
export function disconnect() { clearTimeout(sockTimer); if (sock) { sock.onclose = null; sock.close(); } sock = null; }
setInterval(() => send({ t: "ping" }), 25000);
