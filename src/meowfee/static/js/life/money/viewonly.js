// life/money/viewonly — the partner's money, shown but never changed.
// Their accounts, transactions and plans open here: details only, no Edit,
// Delete, Archive, balance adjustment or Auto-Sync controls. The server
// refuses changes too (services/items.py); this keeps the screens honest.
import { h, store, sheet, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import { ACCOUNT_TYPES, canEdit, fmt, curOf, accountBalance, ownerPill } from "./shared.js";

const partnerName = () => store.partner?.display_name || "your partner";

/** A transaction or repeating item: only its author may change it. */
export const partnersTx = (x) => !!x?.id && !mine(x);
/** An account, goal, pot or holding: mine or joint ones can be changed. */
export const partnersThing = (x) => !!x?.id && !canEdit(x);

const accName = (m, id) => {
  const a = id != null ? m.account.find((x) => x.id === id) : null;
  return a ? `${a.emoji || ACCOUNT_TYPES[a.type]?.[0] || ""} ${a.name}`.trim() : null;
};

/**
 * @param {string} title
 * @param {Object} x the item
 * @param {Array<[string, any]>} rows label / value pairs (empty values are skipped)
 */
export function viewOnlySheet(title, x, rows) {
  return sheet(title, () => h("div.stack.view-only", { "data-view-only": "1" },
    h("div.row", ownerPill(x)),
    h("ul.list", rows.filter(([, v]) => v != null && v !== "").map(([k, v]) => h("li.row.between", h("span.muted", k), h("b.num", String(v))))),
    h("small.muted", `View only: it's ${partnerName()}'s to change.`)));
}

export function viewTransaction(m, x) {
  const kind = { income: "Income", transfer: "Transfer", settle: "Settle up" }[x.type] || "Spending";
  return viewOnlySheet(x.title || x.cat || kind, x, [
    ["Type", kind],
    ["Amount", fmt(x.amount, x.currency)],
    ["Date", x.date ? dateLabel(x.date) : null],
    ["Category", x.cat],
    [x.type === "transfer" ? "From" : "Account", accName(m, x.account)],
    ["To", x.type === "transfer" ? accName(m, x.to_account) : null],
  ]);
}

export function viewRecurring(m, r) {
  return viewOnlySheet(r.title, r, [
    ["Amount", fmt(r.amount, r.currency)],
    ["Repeats", r.every],
    ["Next", r.next ? dateLabel(r.next) : null],
    ["Account", accName(m, r.account)],
    ["To", accName(m, r.to_account)],
  ]);
}

export function viewAccount(m, a) {
  return viewOnlySheet(a.name, a, [
    ["Type", ACCOUNT_TYPES[a.type]?.[1] || a.type],
    ["Balance", fmt(accountBalance(m, a), curOf(a))],
    ["Bank", a.institution],
    ["Status", a.archived ? "Archived" : null],
  ]);
}

export function viewGoal(m, g) {
  return viewOnlySheet(g.title, g, [
    ["Target", fmt(g.target, curOf(g))],
    ["By", g.deadline ? dateLabel(g.deadline) : null],
  ]);
}

export function viewEnvelope(m, e) {
  return viewOnlySheet(e.name, e, [["Monthly", e.monthly ? fmt(e.monthly, curOf(e)) : null]]);
}
