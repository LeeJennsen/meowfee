// ui/items — the item use cases for screens, with the one piece of UI they need: deleting shows
// "Deleted · Undo" for a few seconds (photos can't come back, their file is gone).
import { toast, fail } from "../core/ui.js";
import { services } from "../application/services.js";

export { loadItems, addItem, saveItem, restoreItem } from "../application/items.js";

export async function removeItem(kind, id, { undo = kind !== "photo" } = {}) {
  const r = await services.items.remove(kind, id);
  if (undo && r.removed) toast("Deleted", { action: { label: "Undo", fn: () => r.undo().catch(fail) } });
  return r;
}
