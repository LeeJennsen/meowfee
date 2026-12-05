// application/finance/settleRecurringBill — "Mark paid" / "It arrived": the server records the
// transaction for its date, runs any payday transfers and moves the bill to its next date,
// exactly once even if both partners tap at the same moment. It can be undone (4-second Undo).

/**
 * @param {{ recurring: import("../ports.js").RecurringRepository, haptics?: import("../ports.js").HapticsPort }} ports
 */
export function makeSettleRecurringBill({ recurring, haptics }) {
  /** @returns {Promise<{ posted: any[], transfers: number, undo: () => Promise<void> }>} */
  return async function settleRecurringBill(id) {
    const { posted = [], was = null } = await recurring.settle(id);
    haptics?.notifySuccess();
    const ids = posted.map((x) => x.id).filter((x) => x != null);
    return {
      posted, transfers: posted.filter((x) => x.type === "transfer").length,
      // Undo (the toast's button): what was posted goes, and the bill is due again as before.
      undo: () => (was ? recurring.unsettle(id, was, ids) : Promise.resolve()),
    };
  };
}
