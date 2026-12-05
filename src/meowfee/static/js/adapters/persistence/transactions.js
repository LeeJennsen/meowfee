// adapters/persistence/transactions — TransactionRepository over the server's `expense` items
// (/api/items/expense) and the shared in-memory cache (core/store.js).
//
// Items are turned into Money-based Transactions in ./mapping.js. Updates send only the fields
// that changed, so an amount nobody edited is never rewritten (no rounding of old data).
import { api, post, patch, del, store, upsertItem, loadItems, bus } from "../../core.js";
import { toEntity, toItem } from "./mapping.js";
import { enqueue } from "./outbox.js";

const KIND = "expense";

/** @param {{ baseCurrency: () => string }} opts @returns {import("../../application/ports.js").TransactionRepository} */
export function restTransactions({ baseCurrency }) {
  const entity = (item) => toEntity(item, baseCurrency());
  const cached = (id) => (store.items[KIND] || []).find((x) => x.id === id);
  const changed = () => bus.emit("items", { kind: KIND });
  return {
    async create(t) {
      const data = toItem(t);
      try {
        const item = await post(`/api/items/${KIND}`, data);
        upsertItem(KIND, item);
        changed();
        return entity(item);
      } catch (e) {
        if (!e?.offline) throw e;
        return entity(enqueue(KIND, data));   // saved on this phone; goes out when back online
      }
    },
    async update(id, changes) {
      const item = await patch(`/api/items/${KIND}/${id}`, toItem(changes));
      upsertItem(KIND, item);
      changed();
      return entity(item);
    },
    async remove(id) {
      const old = cached(id) || await api(`/api/items/${KIND}`).then((l) => l.find((x) => x.id === id));
      await del(`/api/items/${KIND}/${id}`);
      store.items[KIND] = (store.items[KIND] || []).filter((x) => x.id !== id);
      changed();
      return old ? entity(old) : null;
    },
    async restore(t) {
      const { id, ...rest } = t;
      return this.create({ ...rest, ref: undefined, pending: undefined });
    },
    async list() { return (await loadItems(KIND)).map(entity); },
  };
}
