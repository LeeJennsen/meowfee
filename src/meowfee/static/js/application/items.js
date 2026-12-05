// application/items — saving, changing and deleting your things (calendar, habits, water,
// notes, …): the use cases every tracker shares. Deleting hands back an undo instead of asking
// "are you sure?" first.
import { services } from "./services.js";

/** @param {{ items: import("./ports.js").ItemRepository, haptics?: import("./ports.js").HapticsPort }} ports */
export function makeItems({ items, haptics }) {
  return {
    load: (kind, force = false) => items.list(kind, { force }),
    cached: (kind) => items.cached(kind),
    add: (kind, data) => items.create(kind, data),
    save: (kind, id, data) => items.update(kind, id, data),
    /** @returns {Promise<{ removed: Object|null, undo: () => Promise<Object|null> }>} */
    async remove(kind, id) {
      const removed = await items.remove(kind, id);
      haptics?.impactLight();
      let used = false;
      return { removed, undo: async () => (used || !removed ? null : ((used = true), items.restore(kind, removed))) };
    },
    restore: (kind, old) => items.restore(kind, old),
  };
}

// The same, as plain functions for screens (wired by bootstrap/main.js).
export const loadItems = (kind, force = false) => services.items.load(kind, force);
export const addItem = (kind, data) => services.items.add(kind, data);
export const saveItem = (kind, id, data) => services.items.save(kind, id, data);
export const restoreItem = (kind, old) => services.items.restore(kind, old);
