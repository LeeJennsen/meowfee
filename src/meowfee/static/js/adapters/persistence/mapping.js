// adapters/persistence/mapping — server `expense` items ↔ domain Transactions.
// The one place decimals become Money and back: the server keeps decimal amounts (unchanged,
// no data migration); the domain works in whole minor units. No imports from core/, so node
// tests can run it.
import { fromDecimal, toDecimal } from "../../domain/money.js";

const tsDay = (ts) => { const d = new Date(ts * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const RESERVED = new Set(["id", "user_id", "kind", "private", "created_at", "updated_at", "pending"]);
const MODELED = new Set(["type", "amount", "currency", "date", "account", "to_account", "cat", "title", "split", "tags", "client_ref"]);

/** Server item → Transaction. Fields the domain doesn't model ride along in `extra`. */
export function toEntity(item, baseCurrency) {
  const extra = {};
  for (const [k, v] of Object.entries(item)) if (!RESERVED.has(k) && !MODELED.has(k)) extra[k] = v;
  if (item.private != null) extra.private = item.private;
  return {
    id: item.id,
    type: item.type || "expense",
    amount: fromDecimal(item.amount || 0, item.currency || baseCurrency),
    date: item.date || (item.created_at ? tsDay(item.created_at) : null),
    wallet: item.account ?? null,
    toWallet: item.to_account ?? null,
    category: item.cat ?? null,
    title: item.title ?? null,
    split: item.split ?? null,
    tags: item.tags || [],
    ref: item.client_ref,
    pending: !!item.pending,
    extra,
  };
}

const FIELD = { wallet: "account", toWallet: "to_account", category: "cat", ref: "client_ref" };
/** Transaction (or some of its fields) → the server's fields. */
export function toItem(t) {
  const out = {};
  for (const [k, v] of Object.entries(t)) {
    if (k === "id" || k === "pending") continue;
    if (k === "extra") { Object.assign(out, v || {}); continue; }
    if (k === "amount") { out.amount = toDecimal(v); out.currency = v.currency; continue; }
    out[FIELD[k] || k] = v;
  }
  if (out.to_account === null && out.type !== "transfer") delete out.to_account;
  return out;
}
