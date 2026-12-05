// ui/items — the item use cases for screens, with the one piece of UI they need: deleting shows
// "Deleted · Undo" for 4 seconds (photos can't come back, their file is gone).
import { fail } from "../core/ui.js";
import { undoToast } from "./primitives/toast.js";
import { services } from "../application/services.js";

export { loadItems, addItem, saveItem, restoreItem } from "../application/items.js";

export async function removeItem(kind, id, { undo = kind !== "photo" } = {}) {
  const r = await services.items.remove(kind, id);
  if (undo && r.removed) undoToast("Deleted", () => r.undo().catch(fail));   // 4 seconds, then it's gone
  return r;
}
