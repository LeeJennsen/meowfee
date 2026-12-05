// life/money/rows — a transaction as a list row (for a goal's or a debt's own list), and how a
// transaction repeats.
import { money } from "../../core.js";
import { who } from "../common.js";
import { catInfo, fx, toBase, hasRate, isLiability, earnedByMe, earnerName } from "./shared.js";
import { monthSwitch, row } from "../../ui/kit.js";
import { mine } from "../common.js";

/** ‹ month › for Money pages (state.month). */
export function monthNav(state, draw) {
  return monthSwitch(state.month, (k) => { state.month = k; draw(); });
}

// Income shows whose it is, and who added it when that's someone else.
const incomeWho = (x) => {
  if (x.type !== "income" || earnedByMe(x) === mine(x)) return who(x);
  const e = earnerName(x);
  return `${e === "You" ? "Yours" : e + "'s"}, added by ${who(x)}`;
};
const EVERY_LABEL = { weekly: "weekly", monthly: "monthly", quarterly: "every 3 months", yearly: "yearly" };
// "Auto-transfer on Salary payday", "monthly": how a transaction repeats.
export function repeatLabel(m, x) {
  if (!x.recurring) return null;
  const r = m.recurring.find((y) => y.id === x.recurring);
  if (!r) return "repeating";
  if (r.type === "transfer") {
    const inc = r.after ? m.recurring.find((y) => y.id === r.after) : null;
    return `Auto-transfer${inc ? ` on ${inc.title} payday` : r.every ? `, ${EVERY_LABEL[r.every] || r.every}` : ""}${r.active === false ? " (stopped)" : ""}`;
  }
  return r.active === false ? "stopped repeating" : EVERY_LABEL[r.every] || "repeats";
}
/** One transaction as a list row (category emoji, title, details, amount). */
export function txRow(m, x, onClick) {
  const c = catInfo(m, x.cat), acc = m.account.find((a) => a.id === x.account);
  const sign = x.type === "income" ? "+" : x.type === "transfer" ? "" : "−";
  const to = x.type === "transfer" ? m.account.find((a) => a.id === x.to_account) : null;
  const goal = x.goal ? m.goal.find((g) => g.id === x.goal) : null;
  const where = x.type === "transfer" ? `${acc?.name || "outside Meowfee"} → ${to?.name || "outside Meowfee"}${to && isLiability(to) ? " (repayment)" : ""}` : acc?.name;
  const meta = [incomeWho(x), x.type === "transfer" ? null : x.split === "shared" ? "50/50" : x.split === "for_partner" ? "for partner" : null,
    where, goal ? `Goal: ${goal.title}` : null, repeatLabel(m, x), ...(x.tags || []).map((t) => "#" + t), x.private ? "private" : null,
    x.captured ? "⚡ auto" : null].filter(Boolean).join(" · ");
  return row({
    cls: "tx" + (x.recurring ? " rep" : ""),
    ...(x.type === "transfer" ? { icon: "swap" } : { emoji: c.emoji }),
    title: x.title || x.cat || "Transfer", sub: meta,
    value: sign + money(x.amount, x.currency || fx.base), tone: x.type === "income" ? "in" : x.type === "transfer" ? "muted" : null,
    valueSub: x.currency && x.currency !== fx.base ? (hasRate(x.currency) ? `≈ ${money(toBase(x.amount, x.currency))}` : "no rate") : null,
    onclick: onClick,
  });
}
