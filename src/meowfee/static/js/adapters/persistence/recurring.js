// adapters/persistence/recurring — RecurringRepository: settling a bill or payday is done by the
// server in one step (POST /api/finance/recurring/<id>/received), then the lists it touched reload.
// Undoing it (the 4-second Undo) removes what it posted and puts the schedule back as it was.
import { post, patch, del, loadItems, store, bus } from "../../core.js";

/** @returns {import("../../application/ports.js").RecurringRepository} */
const SCHEDULE = ["next", "anchor_day", "last_posted", "hold_until", "active"];
async function reload() {
  await Promise.all([loadItems("expense", true), loadItems("recurring", true)]);
  bus.emit("items", { kind: "recurring" });
  bus.emit("items", { kind: "expense" });
}

export function restRecurring() {
  return {
    async settle(id) {
      const before = { ...((store.items.recurring || []).find((x) => x.id === id) || {}) };
      const r = await post(`/api/finance/recurring/${id}/received`);
      await reload();
      // What the schedule was (the fields settling moves), for unsettle().
      const was = Object.fromEntries(SCHEDULE.map((k) => [k, before[k] ?? (k === "active" ? true : null)]));
      return { ...r, was };
    },
    async unsettle(id, was, postedIds = []) {
      await Promise.all(postedIds.map((p) => del(`/api/items/expense/${p}`).catch(() => {})));
      await patch(`/api/items/recurring/${id}`, was);
      await reload();
    },
  };
}
