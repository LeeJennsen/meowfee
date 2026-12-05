// application/finance/transactions — the use cases for money movements:
// RecordTransaction, TransferBetweenWallets and UpdateOrDeleteTransaction (with undo).
// Each is made once in bootstrap/main.js with its ports, then called by the screens.
import { validateTransaction, TransactionError } from "../../domain/finance/transaction.js";
import { evalReceipt, CalcError } from "../../domain/calc/receipt.js";
import { fromDecimal } from "../../domain/money.js";

export { TransactionError };

/**
 * The amount from what was typed: a plain number, or a receipt sum ("18.90 + 2.50 =").
 * Already-Money amounts pass through.
 */
function amountOf(input, currency) {
  if (input && typeof input === "object" && "cents" in input) return input;
  if (typeof input === "number") return fromDecimal(input, currency);
  try { return evalReceipt(String(input ?? ""), currency); } catch (e) {
    if (e instanceof CalcError) throw new TransactionError(e.message, "amount");
    throw e;
  }
}

/** A validated Transaction from what a form or the numpad sheet gives. */
function build(input, today, ref) {
  const type = input.type || "expense";
  return validateTransaction({
    type,
    amount: amountOf(input.amount, input.currency),
    date: input.date || today,
    wallet: input.wallet ?? null,
    toWallet: type === "transfer" ? input.toWallet ?? null : null,
    category: input.category || (type === "income" ? "Other income" : type === "expense" ? "Other" : null),
    title: input.title?.trim() || null,
    split: type === "expense" ? input.split || "mine" : "mine",
    tags: input.tags || [],
    ...(ref ? { ref } : {}),
    extra: input.extra || {},
  });
}

/**
 * @param {{ transactions: import("../ports.js").TransactionRepository, clock: import("../ports.js").ClockPort,
 *   ids: import("../ports.js").IdGeneratorPort, haptics?: import("../ports.js").HapticsPort }} ports
 */
export function makeRecordTransaction({ transactions, clock, ids, haptics }) {
  /**
   * @param {{ type?: string, amount: any, currency: string, date?: string, wallet?: any, toWallet?: any,
   *   category?: string, title?: string, split?: string, tags?: string[], extra?: Object }} input
   * @returns {Promise<import("../ports.js").Transaction>}
   */
  return async function recordTransaction(input) {
    const t = build(input, clock.today(), input.ref || ids.newId());   // one save = one item, however often it's retried
    const saved = await transactions.create(t);
    haptics?.notifySuccess();
    return saved;
  };
}

/** A transfer between two of your wallets (or settling up with your partner: settle: true). */
export function makeTransferBetweenWallets(ports) {
  const record = makeRecordTransaction(ports);
  return ({ from, to, amount, currency, date, title, settle = false, extra }) =>
    record({ type: settle ? "settle" : "transfer", wallet: from, toWallet: settle ? null : to, amount, currency, date, title, extra });
}

/**
 * Edit only what changed; delete at once with an Undo (no "are you sure?" box).
 * @param {{ transactions: import("../ports.js").TransactionRepository, haptics?: import("../ports.js").HapticsPort }} ports
 */
export function makeUpdateOrDeleteTransaction({ transactions, haptics }) {
  return {
    /** Save a whole edited transaction (the full form), checked by the same rules as a new one. */
    async edit(id, input, today) {
      const { extra, ...t } = build(input, today);
      return transactions.update(id, { ...t, extra });
    },
    /** @param {Partial<import("../ports.js").Transaction> & { amountText?: string }} changes */
    async update(current, changes) {
      const next = { ...current, ...changes };
      if (changes.amountText != null) next.amount = amountOf(changes.amountText, (changes.amount || current.amount).currency);
      delete next.amountText;
      validateTransaction(next);
      const diff = {};
      for (const k of Object.keys(next)) if (JSON.stringify(next[k]) !== JSON.stringify(current[k])) diff[k] = next[k];
      if (!Object.keys(diff).length) return current;
      return transactions.update(current.id, diff);
    },
    /** @returns {Promise<{ removed: any, undo: () => Promise<any> }>} */
    async remove(id) {
      const removed = await transactions.remove(id);
      haptics?.impactMedium();
      let undone = false;
      return {
        removed,
        undo: async () => {
          if (undone || !removed) return null;
          undone = true;
          return transactions.restore(removed);
        },
      };
    },
  };
}
