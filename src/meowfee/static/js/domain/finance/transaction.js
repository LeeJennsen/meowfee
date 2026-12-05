// domain/finance/transaction — the rules a money movement has to follow before it's saved.
import { isDayKey } from "../dates.js";
import { minorUnits } from "../money.js";

export const TYPES = ["expense", "income", "transfer", "settle"];
export const SPLITS = ["mine", "shared", "for_partner"];
const MAX_CENTS = 1e13 * 100;   // the server's limit (room for rupiah and dong)

export class TransactionError extends Error {
  constructor(message, field) { super(message); this.field = field; }
}

/**
 * Throws TransactionError (with the field to highlight) when something's wrong.
 * @param {Object} t  a transaction as described in application/ports.js
 */
export function validateTransaction(t) {
  if (!TYPES.includes(t.type)) throw new TransactionError("Pick expense, income or transfer", "type");
  if (!t.amount || !Number.isSafeInteger(t.amount.cents)) throw new TransactionError("Add the amount", "amount");
  if (t.amount.cents <= 0) throw new TransactionError("The amount has to be more than zero", "amount");
  if (t.amount.cents > MAX_CENTS * 10 ** (minorUnits(t.amount.currency) - 2)) throw new TransactionError("That amount is too large", "amount");
  if (!/^[A-Z]{3}$/.test(t.amount.currency || "")) throw new TransactionError("Pick a currency", "currency");
  if (!isDayKey(t.date)) throw new TransactionError("Pick a date", "date");
  // A transfer moves money from one wallet to another; one side may be outside Meowfee
  // (cash handed over, an account you don't track), but not both.
  if (t.type === "transfer") {
    if (t.wallet == null && t.toWallet == null) throw new TransactionError("Pick where the money goes", "toWallet");
    if (t.wallet != null && t.wallet === t.toWallet) throw new TransactionError("Pick two different wallets", "toWallet");
  }
  if (t.split != null && !SPLITS.includes(t.split)) throw new TransactionError("Pick who it's for", "split");
  if (t.title != null && String(t.title).length > 200) throw new TransactionError("Keep the note under 200 characters", "title");
  if ((t.tags || []).length > 10) throw new TransactionError("At most 10 tags", "tags");
  return t;
}

/** Swap a transfer's direction (the ⇄ button in the sheet). */
export const swapWallets = (t) => ({ ...t, wallet: t.toWallet ?? null, toWallet: t.wallet ?? null });
