// life/money/bills — what repeats: bills and subscriptions on one side,
// repeating income on the other, each grouped by whose it is (yours, your
// partner's, shared) so a couple can see at a glance who carries what.
import { h, store, money, fromKey, daysBetween, dateLabel, fail } from "../../core.js";
import { undoToast } from "../../ui/primitives/toast.js";
import { services } from "../../application/services.js";
import { mine } from "../common.js";
import { catInfo, monthlyCost, pct, kpi, pill, fx, takeHomeBase, earnedByMe, toBase, hasRate, isBill } from "./shared.js";
import { setAsideCard } from "./setaside.js";
import { incomeActions, receivedSheet, isHeld } from "./paydays.js";
import { recurringForm } from "./forms.js";
import { card, list as klist, row as krow, empty, disclosure, glyph } from "../../ui/kit.js";

const EVERY = { weekly: "weekly", monthly: "monthly", quarterly: "every 3 months", yearly: "yearly" };
const soonest = (a, b) => (a.next || "").localeCompare(b.next || "");

// Whose a bill is: "ours" (split 50/50), "me" or "partner" (who it's for).
function billOwner(r) {
  if (r.split === "shared") return "ours";
  if (r.split === "for_partner") return mine(r) ? "partner" : "me";
  return mine(r) ? "me" : "partner";
}
const incomeOwner = (r) => (earnedByMe(r) ? "me" : "partner");

export function bills(m, state, draw, ctx) {
  const p = store.partner?.display_name || "Partner";
  const visible = m.recurring.filter((r) => mine(r) || !r.private);
  const live = visible.filter((r) => r.active !== false);
  const stopped = visible.filter((r) => r.active === false && r.type !== "transfer");
  const billList = live.filter(isBill).sort(soonest);
  const incomeList = live.filter((r) => r.type === "income").sort(soonest);

  // Monthly cost per person: a shared bill is half each.
  const cost = { me: 0, partner: 0, ours: 0 };
  for (const r of billList) cost[billOwner(r)] += monthlyCost(r);
  const out = cost.me + cost.partner + cost.ours;
  const myLoad = cost.me + cost.ours / 2, theirLoad = cost.partner + cost.ours / 2;
  const inc = { me: 0, partner: 0 };
  for (const r of incomeList) inc[incomeOwner(r)] += monthlyCost(r);
  // Household take-home: each person's pay (Pay & tax) if set up, else their repeating income.
  const takeHome = (ctx.pay ? takeHomeBase(ctx.pay) : inc.me) + (ctx.partnerPay ? takeHomeBase(ctx.partnerPay) : inc.partner);
  const byCat = {};
  for (const r of billList) byCat[r.cat || "Other"] = (byCat[r.cat || "Other"] || 0) + monthlyCost(r);

  // The server records it for its date, runs its payday transfers and moves
  // it to the next date, once, even if both of you tap at the same moment.
  const postNow = (r) => markPaid(r);

  const row = (r) => {
    const n = r.next ? daysBetween(new Date(), fromKey(r.next)) : null;
    const income = r.type === "income", cur = r.currency || fx.base;
    const acc = m.account.find((a) => a.id === r.account);
    // Automatic ones are added for you, so a passed date is "adding now", not
    // overdue. Income you confirm waits for you ("did it arrive?"), and a
    // delayed one shows when it's now expected.
    const auto = r.auto !== false, held = isHeld(r);
    const when = r.active === false ? "stopped" : n == null ? null
      : held ? `late: expected ${dateLabel(r.hold_until)}${auto ? ", added then" : ""}`
      : income && !auto && n <= 0 ? `payday ${n === 0 ? "today" : dateLabel(r.next)}: did it arrive?`
      : n < 0 ? (auto ? "adding now…" : `overdue since ${dateLabel(r.next)}`)
      : n === 0 ? (auto ? (income ? "payday today, added automatically" : "due today, added automatically") : "due today")
      : `${income ? "next payday" : "next"} ${dateLabel(r.next)}`;
    const sub = [EVERY[r.every], when, acc ? `${income ? "into" : "from"} ${acc.name}` : null, r.cat].filter(Boolean).join(" · ");
    const live = r.active !== false && n != null;
    const action = !mine(r) ? pill("View only", "") : !live ? (auto ? pill("Auto", "") : pill(income ? "Ask first" : "Reminder", "warn"))
      : income && !held ? h("button.btn.small" + (n > 0 ? ".ghost" : ""), { onclick: () => receivedSheet(m, r) }, n > 0 ? "Came early?" : "Arrived?")
      : !income && !auto && n <= 3 ? h("button.btn.small", { onclick: () => postNow(r) }, "Paid")
      : held ? pill("Late", "warn") : auto ? pill("Auto", "") : pill(income ? "Ask first" : "Reminder", "warn");
    const c = catInfo(m, r.cat);
    return krow({
      ...(c.emoji ? { emoji: c.emoji } : { icon: income ? "income" : "bills" }),
      title: r.title, badge: r.private ? glyph("lock", { label: "Private" }) : null, sub,
      value: `${income ? "+" : ""}${money(r.amount, cur)}`, tone: income ? "in" : null,
      valueSub: cur !== fx.base ? (hasRate(cur) ? `≈ ${money(toBase(r.amount, cur))}` : "no rate") : null,
      onclick: () => (income ? incomeActions(m, r) : recurringForm(m, r)),
      trailing: action, cls: r.active === false ? "off" : null,
    });
  };
  // One group inside a card, with its own monthly total.
  const group = (label, tone, list) => (list.length ? [
    h("div.bill-group", h("span.owner-pill." + tone, label), h("small.muted", `${money(list.reduce((t, r) => t + monthlyCost(r), 0))} a month`)),
    klist(list.map(row)),
  ] : null);
  ctx.setAction?.({ label: "Add a bill", onclick: () => recurringForm(m, {}, { type: "expense" }) });

  return h("div.bills",
    h("div.kpis",
      kpi("Bills a month", money(out), { sub: `${money(out * 12)} a year` }),
      store.partner ? kpi("You carry", money(myLoad), { sub: cost.ours ? "your bills + half the shared" : "your bills" }) : null,
      store.partner ? kpi(`${p} carries`, money(theirLoad)) : null,
      kpi("Of take-home", takeHome ? pct(out / takeHome) : "—", { tone: takeHome && out / takeHome > 0.5 ? "out" : "", sub: takeHome ? `of ${money(takeHome)} a month` : "add your pay" }),
      inc.me + inc.partner ? kpi("Repeating income", money(inc.me + inc.partner), { tone: "in", sub: "a month" }) : null),

    card({ title: "Bills & subscriptions", icon: "bills" },
      billList.length ? [
        group("Shared 50/50", "ours", billList.filter((r) => billOwner(r) === "ours")),
        group("Yours", "me", billList.filter((r) => billOwner(r) === "me")),
        store.partner ? group(`${p}'s`, "partner", billList.filter((r) => billOwner(r) === "partner")) : null,
      ] : empty({ icon: "bills", text: "Add rent, utilities, phone, insurance and subscriptions. Automatic ones are added to your transactions when they're due.",
        action: { label: "Add a bill", onclick: () => recurringForm(m, {}, { type: "expense" }) } })),

    card({ title: "Repeating income", icon: "income", action: { label: "Add", icon: "add", onclick: () => recurringForm(m, {}, { type: "income" }) } },
      incomeList.length ? [
        group("Yours", "me", incomeList.filter((r) => incomeOwner(r) === "me")),
        store.partner ? group(`${p}'s`, "partner", incomeList.filter((r) => incomeOwner(r) === "partner")) : null,
      ] : h("p.muted", store.partner ? `Salary, rent you collect, retainers: yours or ${p}'s, paid into whichever account it lands in.` : "Salary, rent you collect, retainers.")),

    setAsideCard(m),

    Object.keys(byCat).length ? card({ title: "Where the fixed money goes", icon: "receipt" },
      klist(Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => krow({ emoji: catInfo(m, c).emoji, title: c, value: money(v), valueSub: pct(v / out) })))) : null,

    stopped.length ? disclosure(`Stopped (${stopped.length})`, { icon: "clock" }, klist(stopped.sort(soonest).map(row))) : null);
}

/**
 * Mark a bill paid (or income received) now, with the 4-second Undo: the server records it
 * and moves it to its next date; Undo removes what it posted and makes it due again.
 * Used by Overview's upcoming bills, Bills & income and Today's briefing.
 */
export async function markPaid(r, { onDone } = {}) {
  try {
    const { transfers: moved, undo } = await services.finance.settleRecurringBill(r.id);
    onDone?.();
    const text = r.type === "income"
      ? `Recorded ${r.title} as received${moved ? `, and ${moved} auto-transfer${moved > 1 ? "s" : ""} made` : ""}`
      : `${r.title}: paid, and moved to its next date`;
    if (await undoToast(text)) { try { await undo(); onDone?.(); } catch (e) { fail(e); } }
    return true;
  } catch (e) { fail(e); return false; }
}
