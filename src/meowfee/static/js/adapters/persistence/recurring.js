// adapters/persistence/recurring — RecurringRepository: settling a bill or payday is done by the
// server in one step (POST /api/finance/recurring/<id>/received), then the lists it touched reload.
import { post, loadItems, bus } from "../../core.js";

/** @returns {import("../../application/ports.js").RecurringRepository} */
export function restRecurring() {
  return {
    async settle(id) {
      const r = await post(`/api/finance/recurring/${id}/received`);
      await Promise.all([loadItems("expense", true), loadItems("recurring", true)]);
      bus.emit("items", { kind: "recurring" });
      bus.emit("items", { kind: "expense" });
      return r;
    },
  };
}
