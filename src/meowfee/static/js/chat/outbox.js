// chat/outbox — messages written while offline (or while the server is
// unreachable) wait here and are sent when the connection returns. Each has a
// client id, so a retry can never create a second copy on the server.
import { bus } from "../core.js";
import { notesMode } from "./thread.js";
import { post } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";

const KEY = "meowfee.chat.outbox";
let items = load();
const listeners = new Set();

function load() { try { return JSON.parse(devicePrefs.getItem(KEY)) || []; } catch { return []; } }
function save() { try { devicePrefs.setItem(KEY, JSON.stringify(items.filter((x) => !x.blob))); } catch {} listeners.forEach((f) => f()); }
export const pending = () => items;
export const onOutbox = (f) => { listeners.add(f); return () => listeners.delete(f); };
export const newId = () => (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^a-zA-Z0-9]/g, "").slice(0, 24);

// Send a message body ({kind, body, meta, reply_to}); shows as pending until the server confirms.
export async function queue(payload) {
  // Written in your Notes: stays a note to yourself, whichever tab is open when it's sent.
  if (notesMode()) payload = { ...payload, meta: { ...(payload.meta || {}), note: true } };
  const item = { ...payload, client_id: payload.client_id || newId(), created_at: Date.now() / 1000, status: "sending" };
  items.push(item); save();
  await attempt(item);
  return item;
}

async function attempt(item) {
  item.status = "sending"; save();
  try {
    const { status, error, ...body } = item;
    delete body.created_at;
    const msg = await post("/api/messages", body);
    items = items.filter((x) => x.client_id !== item.client_id); save();
    bus.emit("outbox:sent", msg);
  } catch (e) {
    // No connection or server trouble: keep it and retry later. A 4xx is a real refusal.
    item.status = !e.status || e.status >= 500 ? "waiting" : "failed";
    item.error = e.message;
    save();
  }
}

export function retryAll() { for (const it of items.filter((x) => x.status !== "sending" && x.status !== "failed")) attempt(it); }
export function retry(clientId) { const it = items.find((x) => x.client_id === clientId); if (it) attempt(it); }
export function discard(clientId) { items = items.filter((x) => x.client_id !== clientId); save(); }
export function confirm(msg) { if (msg.client_id && items.some((x) => x.client_id === msg.client_id)) { items = items.filter((x) => x.client_id !== msg.client_id); save(); } }

addEventListener("online", retryAll);
bus.on("socket", (up) => up && retryAll());
