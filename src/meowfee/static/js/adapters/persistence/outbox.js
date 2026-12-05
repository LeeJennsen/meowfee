// adapters/persistence/outbox — item saves made while the server can't be reached wait here
// (on this device) and go out when the connection is back. Each carries a client_ref, and the
// server returns the existing item for a ref it has already seen, so a retry never makes a copy.
// (Chat has its own outbox, chat/outbox.js, for messages.)
import { post, bus, upsertItem, store } from "../../core.js";

const KEY = "meowfee.outbox";
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const save = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch {} };
export const tempId = (ref) => `tmp:${ref}`;
// Answers that mean "this save will never be accepted" (anything else is worth retrying).
const REFUSED = new Set([400, 404, 409, 413, 422]);

/** Waiting saves: [{ kind, data, ref, at }]. */
export const pendingSaves = () => load();

/** Queue a create; the item shows at once (marked pending) and is sent when back online. */
export function enqueue(kind, data, now = Date.now()) {
  const list = load();
  if (!list.some((x) => x.ref === data.client_ref)) list.push({ kind, data, ref: data.client_ref, at: now });
  save(list);
  const shown = { ...data, id: tempId(data.client_ref), kind, pending: true, created_at: now / 1000, updated_at: now / 1000 };
  upsertItem(kind, shown);
  bus.emit("items", { kind });
  return shown;
}

let flushing = null;
/** Send everything waiting, in order. Stops at the first save that still can't get through. */
export function flush() {
  return (flushing ||= (async () => {
    try {
      for (const job of load()) {
        let item;
        try { item = await post(`/api/items/${job.kind}`, job.data); } catch (e) {
          // Offline, signed out, rate-limited or a server hiccup: keep it and try again later.
          if (!REFUSED.has(e?.status)) return;
          // The server refused this save itself (no longer valid): drop it rather than retry forever, and say so.
          bus.emit("outbox:rejected", { kind: job.kind, message: e?.message });
        }
        save(load().filter((x) => x.ref !== job.ref));
        const list = store.items[job.kind];
        if (list) store.items[job.kind] = list.filter((x) => x.id !== tempId(job.ref));
        if (item) upsertItem(job.kind, item);
        bus.emit("items", { kind: job.kind });
      }
    } finally { flushing = null; }
  })());
}

let started = false;
/** Retry when the connection comes back, and once now. Call after sign-in. */
export function startOutbox() {
  if (started) return;
  started = true;
  addEventListener("online", () => flush().catch(() => {}));
  bus.on("net", (up) => { if (up && load().length) flush().catch(() => {}); });
  if (load().length) flush().catch(() => {});
}
