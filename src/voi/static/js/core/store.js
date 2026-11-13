// core/store
import { bus } from "./events.js";
import { api, del, patch, post } from "./api.js";
import { toast, fail } from "./ui.js";

// ── store ──────────────────────────────────────────────────────────────────
export const store = {
  me: null, partner: null, couple: null, sharing: null,
  live: { me: {}, partner: null },
  items: {},       // kind -> array (newest first)
  unread: 0,
};
export const myId = () => store.me?.id;
export const nameOf = (uid) => uid === myId() ? "You" : (store.partner?.display_name || "Partner");
export const initial = (u) => (u?.display_name || "?").trim()[0]?.toUpperCase() || "?";

export async function loadItems(kind, force = false) {
  if (!force && store.items[kind]) return store.items[kind];
  store.items[kind] = await api(`/api/items/${kind}`);
  return store.items[kind];
}
// Insert or replace by id. Every path that adds an item to a cached list goes
// through here: the live socket often delivers our own new item *before* the
// HTTP response does, and both must end up as one entry.
export function upsertItem(kind, item) {
  const list = (store.items[kind] ||= []);
  const i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) list[i] = item;
  else list.unshift(item);
}
export async function addItem(kind, data) {
  const item = await post(`/api/items/${kind}`, data);
  upsertItem(kind, item);
  bus.emit("items", { kind });
  return item;
}
export async function saveItem(kind, id, data) {
  const item = await patch(`/api/items/${kind}/${id}`, data);
  const list = store.items[kind] || [];
  const i = list.findIndex((x) => x.id === id);
  if (i >= 0) list[i] = item;
  bus.emit("items", { kind });
  return item;
}
// Deleting offers Undo for a few seconds, which re-creates the item as it was.
// Photos can't come back (their file is gone), so they don't offer it.
export async function removeItem(kind, id, { undo = kind !== "photo" } = {}) {
  const old = (store.items[kind] || []).find((x) => x.id === id);
  await del(`/api/items/${kind}/${id}`);
  store.items[kind] = (store.items[kind] || []).filter((x) => x.id !== id);
  bus.emit("items", { kind });
  if (undo && old) toast("Deleted", { action: { label: "Undo", fn: () => restoreItem(kind, old).catch(fail) } });
}
export function restoreItem(kind, old) {
  const { id, user_id, kind: _k, updated_at, ...data } = old;
  return addItem(kind, data);
}
// Apply an item change pushed by the partner.
export function applyRemoteItem({ kind, action, item, id }) {
  // Many changes at once (a statement import): fetch the list again.
  if (action === "reload") {
    if (store.items[kind]) loadItems(kind, true).then(() => bus.emit("items", { kind, remote: true })).catch(() => {});
    return;
  }
  const list = store.items[kind];
  if (!list) { bus.emit("items", { kind, remote: true }); return; }
  if ((action === "create" || action === "update") && item) upsertItem(kind, item);
  else if (action === "update" || action === "delete") store.items[kind] = list.filter((x) => x.id !== (item?.id ?? id));
  bus.emit("items", { kind, remote: true });
}
