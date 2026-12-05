// application/finance/settleRecurringBill — "Mark paid" / "It arrived": the server records the
// transaction for its date, runs any payday transfers and moves the bill to its next date,
// exactly once even if both partners tap at the same moment.

/**
 * @param {{ recurring: import("../ports.js").RecurringRepository, haptics?: import("../ports.js").HapticsPort }} ports
 */
export function makeSettleRecurringBill({ recurring, haptics }) {
  /** @returns {Promise<{ posted: any[], transfers: number }>} */
  return async function settleRecurringBill(id) {
    const { posted = [] } = await recurring.settle(id);
    haptics?.notifySuccess();
    return { posted, transfers: posted.filter((x) => x.type === "transfer").length };
  };
}
