// life/money/debts — every loan and card: what's owed, what it really costs,
// when it ends, when the next payment is due, what settling early would take,
// and the fastest way out.
import { h, money, sheet, formSheet, toast, fail, dayKey, fromKey, bars, confirmBox, store } from "../../core.js";
import { mine } from "../common.js";
import {
  assetEquity,
  inView,
  view,
  viewLabel,
  canEdit,
  ownerPill,
  sharingField,
  applySharing,
  linkPrivate,
  revealLinked,
  isLiability,
  isLiquid,
  curOf,
  fx,
  toBase,
  loanStatus,
  debtSchedule,
  debtPayments,
  cardPayoff,
  debtOwed,
  accountBalance,
  takeHomeBase,
  netWorth,
  pct,
  kpi,
  pill,
  currencyOptions,
  ACCOUNT_TYPES,
  txDay,
} from "./shared.js";
import { accountForm, adjustBalance } from "./forms.js";
import { partnersThing, viewAccount } from "./viewonly.js";
import { assetSheet } from "./assets.js";
import { simulate } from "./calc.js";
import { card, list as klist, row, empty, disclosure, kicon } from "../../ui/kit.js";
import { addItem, saveItem } from "../../ui/items.js";

// Each kind's icon (the kind's emoji is what the "Classic emoji" style shows).
const LOAN_ICON = { home: "home", car: "chain", personal: "briefcase", education: "doc", card: "creditcard", bnpl: "creditcard", family: "users", business: "briefcase", other: "receipt" };
/** row() icon options for a kind of debt. */
export const loanLead = (kind) => ({ lead: kicon(LOAN_ICON[kind] || "receipt", { emoji: LOAN_KINDS[kind]?.[0] || "🧾" }) });

export const LOAN_KINDS = {
  home: ["🏡", "Home loan / mortgage"], car: ["🚗", "Car loan / hire purchase"], personal: ["💼", "Personal loan"], education: ["🎓", "Education loan (PTPTN etc.)"],
  card: ["💳", "Credit card"], bnpl: ["🛍️", "Buy now, pay later"], family: ["👪", "Owed to family / friends"], business: ["🏪", "Business loan"], other: ["🧾", "Other"],
};
const NAME_HINT = { home: "Maybank home loan", car: "Myvi hire purchase", personal: "CIMB personal loan", education: "PTPTN", card: "Maybank Visa", bnpl: "Atome / Shopee PayLater", family: "Borrowed from Mum", business: "SME loan", other: "Loan" };
export const kindOf = (a) => a.loan_kind || (a.type === "card" ? "card" : "other");
const isCardLike = (k) => k === "card" || k === "bnpl";
export const fmtMonths = (n) => (n == null ? "—" : !isFinite(n) ? "never" : n >= 12 ? `${Math.floor(n / 12)}y ${n % 12}m` : `${n}m`);
const monthAhead = (n) => dayKey(new Date(new Date().getFullYear(), new Date().getMonth() + n, 1));

// The next due date for a debt paid on `day` each month (clamped to the month's length).
export function nextDue(day, from = new Date()) {
  if (!day) return null;
  const at = (y, mo) => new Date(y, mo, Math.min(day, new Date(y, mo + 1, 0).getDate()));
  let d = at(from.getFullYear(), from.getMonth());
  const today = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  if (d < today) d = at(from.getFullYear(), from.getMonth() + 1);
  return { date: dayKey(d), days: Math.round((d - today) / 86400e3) };
}

// Everything shown about one debt, in its own currency.
export function debtInfo(m, a) {
  const kind = kindOf(a), cur = curOf(a), owed = debtOwed(m, a);
  const st = debtSchedule(m, a);                    // only when the balance follows the loan terms
  const terms = st || loanStatus(a);                 // the terms, if given, for the instalment and EIR
  const rate = terms?.eir ?? a.rate ?? 0;
  let payment = a.installment || terms?.payment || 0, monthsLeft = null, interestLeft = null, payoff = null, minPay = null;
  if (isCardLike(kind)) {
    minPay = Math.min(owed, Math.max(a.min_floor ?? 50, owed * ((a.min_pct ?? 5) / 100)));
    payment = Math.min(owed, a.installment || minPay);
    const run = cardPayoff(owed, a.rate || 0, a.installment && a.installment > minPay ? { fixed: a.installment } : { pct: (a.min_pct ?? 5) / 100, floor: a.min_floor ?? 50 });
    monthsLeft = run.months; interestLeft = run.interest;
  } else if (st) {
    monthsLeft = st.left; interestLeft = st.interestLeft; payoff = st.payoff;
    if (st.method === "reducing" && st.outstanding > 0) {
      const run = cardPayoff(st.outstanding, rate, { fixed: payment });
      monthsLeft = run.months; interestLeft = run.interest;
    }
  } else if (payment && owed) {
    const run = cardPayoff(owed, terms?.method === "flat" ? 0 : rate, { fixed: payment });
    monthsLeft = run.months; interestLeft = run.interest;
  }
  if (!payoff && monthsLeft != null && isFinite(monthsLeft)) payoff = monthAhead(monthsLeft);
  const due = nextDue(a.due_day);
  const payments = debtPayments(m, a);
  const thisMonth = dayKey().slice(0, 7);
  const paidThisMonth = payments.filter((x) => txDay(x).startsWith(thisMonth)).reduce((s, x) => s + x.value, 0);
  return { a, kind, cur, owed, rate, payment, minPay, monthsLeft, interestLeft, payoff, st, terms, due, payments, paidThisMonth,
    settle: st ? st.settle : owed, yearlyInterest: owed * rate / 100 };
}

export function debts(m, state, draw, ctx) {
  const all = m.account.filter((a) => inView(a) && isLiability(a)).map((a) => debtInfo(m, a));
  const list = all.filter((d) => !d.a.archived && (d.owed > 0.005 || d.st));
  const done = all.filter((d) => d.a.archived || (d.owed <= 0.005 && !d.st));
  const s = debtSummary(m, ctx);
  state.extra ??= 0;
  const dsrTone = s.dsr == null ? "" : s.dsr > 0.6 ? "out" : s.dsr > 0.4 ? "" : "in";
  const dueSoon = list.filter((d) => d.due && d.due.days <= 7 && d.paidThisMonth < d.payment - 0.01).sort((x, y) => x.due.days - y.due.days);
  ctx.setAction?.({ label: "Add a debt", onclick: () => debtForm(m) });
  return h("div",
    card({ cls: "networth" },
      h("small", `Owed · ${viewLabel()} (${fx.base})`), h("div.net", money(s.owed)),
      h("div.kpis",
        kpi("Monthly repayments", money(s.monthly)),
        kpi("Debt service ratio", s.dsr == null ? (view.scope === "partner" ? "Pay not shared" : "Add your pay") : pct(s.dsr), { tone: dsrTone, sub: s.gross ? `${pct(s.monthly / s.gross)} of gross` : "repayments ÷ take-home" }),
        kpi("Interest a year", money(s.yearlyInterest), { tone: s.yearlyInterest ? "out" : "" }),
        kpi("Average rate", s.owed ? `${s.avgRate.toFixed(2)}%` : "—"),
        kpi("Debt-free by", s.freeOn ? fromKey(s.freeOn).toLocaleDateString([], { month: "short", year: "numeric" }) : "—"),
        kpi("Paid this month", money(s.paidThisMonth), { tone: "in" })),
      s.dsr != null ? h("small.muted", { style: { display: "block" } }, s.dsr > 0.6 ? "Over 60% of take-home goes to debt. Many lenders stop approving new loans around 60–70%, and there's little room for emergencies."
        : s.dsr > 0.4 ? "Between 40% and 60% of take-home goes to debt: manageable, but avoid taking on more." : "Under 40% of take-home goes to debt: comfortable for most lenders.") : null),
    dueSoon.length ? card({ tone: "warn", title: "Payments due this week", icon: "clock" }, klist(dueSoon.map((d) =>
      row({ title: d.a.name, sub: d.due.days === 0 ? "Due today" : d.due.days === 1 ? "Due tomorrow" : `Due in ${d.due.days} days`,
        trailing: h("button.btn.small", { onclick: () => payDebt(m, d) }, `Pay ${money(d.payment - d.paidThisMonth, d.cur)}`) })))) : null,

    list.length ? list.sort((x, y) => y.rate - x.rate).map((d) => debtCard(m, d)) : card({}, empty({ icon: "chain",
      text: { partner: `${store.partner?.display_name || "Your partner"} hasn't shared any debts with you.`, ours: "No shared debts. Mark a loan as 💞 Shared to see it here." }[view.scope]
        || "No debts yet. Add your home loan, car loan, PTPTN, credit cards, BNPL or money borrowed from family: what you owe now, the rate and what you pay each month.",
      action: view.scope === "partner" ? null : { label: "Add a debt", onclick: () => debtForm(m) } })),

    list.length > 1 ? strategyCard(list, state, draw) : null,
    s.liquid > 0 && list.some((d) => isCardLike(d.kind) && d.owed > 0) ? card({ title: "Cash vs card debt", icon: "bulb", cls: "tips" },
      h("p.muted", `You have ${money(s.liquid)} in cash and bank. Card interest (often 15–18% a year in Malaysia, 25%+ in Singapore) is far more than savings earn, so clearing card balances from savings, while keeping an emergency buffer, usually saves money.`)) : null,
    done.length ? card({ title: "Paid off", icon: "check" }, klist(done.map((d) => row({ ...(d.a.emoji ? { emoji: d.a.emoji } : loanLead(d.kind)), title: d.a.name,
      sub: d.payments[0] ? `Last payment ${fromKey(txDay(d.payments[0])).toLocaleDateString()}` : "Cleared", chevron: true, onclick: () => debtForm(m, d.a) })))) : null,
    disclosure("Good to know", { icon: "info" }, h("ul.list.small-list",
      h("li", "Record each payment with “Record a payment” and the balance goes down. For loans that follow their schedule, the monthly instalment is counted automatically; record only extra payments."),
      h("li", "🇲🇾 Car loans signed from 1 June 2026 use reducing balance and EIR (Hire-Purchase (Amendment) Act 2026). Fixed-rate EIR is capped at 17% (up to 5 years) or 16% (longer). Older contracts stay flat-rate with Rule of 78."),
      h("li", "🇲🇾 Credit cards: minimum payment is 5% of the balance; interest is tiered 15% / 17% / 18% depending on your repayment record (BNM guidelines)."),
      h("li", "Home loans often charge 2–3% for settling during the lock-in period. Add the lock-in date and penalty to see it in the settlement figure."),
      h("li", "Pay the highest-interest debt first (avalanche) to pay the least interest overall."))),
  );
}

// Totals across every open debt, in the base currency (used by Debts and Overview).
export function debtSummary(m, ctx, scope = view.scope) {
  const list = m.account.filter((a) => inView(a, scope) && !a.archived && isLiability(a)).map((a) => debtInfo(m, a)).filter((d) => d.owed > 0.005);
  const B = (v, c) => toBase(v, c);
  const owed = list.reduce((t, d) => t + B(d.owed, d.cur), 0);
  const monthly = list.reduce((t, d) => t + B(d.payment, d.cur), 0);
  const yearlyInterest = list.reduce((t, d) => t + B(d.yearlyInterest, d.cur), 0);
  const avgRate = owed ? list.reduce((t, d) => t + B(d.owed, d.cur) * d.rate, 0) / owed : 0;
  // Repayments against the matching pay: mine, my partner's, or both of ours.
  const pays = ctx?.paysFor ? ctx.paysFor(scope) : [ctx?.pay].filter(Boolean);
  const net = pays.reduce((t, p) => t + takeHomeBase(p), 0), gross = pays.reduce((t, p) => t + toBase(p.monthly.gross, p.currency), 0);
  const payoffs = list.map((d) => d.payoff);
  const freeOn = payoffs.length && payoffs.every(Boolean) ? payoffs.sort().pop() : null;
  const paidThisMonth = m.account.filter((a) => inView(a, scope) && isLiability(a)).map((a) => debtInfo(m, a)).reduce((t, d) => t + B(d.paidThisMonth, d.cur), 0);
  return { list, owed, monthly, yearlyInterest, avgRate, dsr: net ? monthly / net : null, gross, freeOn, paidThisMonth, liquid: netWorth(m, scope).liquid,
    nextDue: list.filter((d) => d.due).sort((x, y) => x.due.days - y.due.days)[0] || null };
}

function debtCard(m, d) {
  const { a, cur, st } = d, M = (v) => money(v, cur);
  const [icon, label] = LOAN_KINDS[d.kind] || LOAN_KINDS.other;
  const original = a.principal || (a.opening ? Math.abs(a.opening) : 0);
  const progress = isCardLike(d.kind) ? (a.credit_limit ? Math.min(1, d.owed / a.credit_limit) : null) : original ? Math.max(0, Math.min(1, 1 - d.owed / original)) : null;
  const legacy = st?.method === "flat";
  const missing = !d.payment ? "Add what you pay each month to see when it's paid off." : !a.rate && d.kind !== "family" ? "Add the interest rate to see what it really costs." : null;
  return card({ cls: "debt" },
    h("div.row", h("span.k-lead", a.emoji ? h("span.k-emoji", a.emoji) : kicon(LOAN_ICON[d.kind] || "receipt", { emoji: icon })), h("div.grow", h("b", a.name), " ", ownerPill(a), h("br"), h("small.muted", [label, a.institution, st ? "follows loan terms" : null].filter(Boolean).join(" · "))),
      d.rate >= 15 ? pill(`${d.rate.toFixed(1)}%`, "bad") : d.rate ? pill(`${d.rate.toFixed(2)}%`, "") : pill(d.kind === "family" ? "0%" : "No rate", d.kind === "family" ? "" : "warn")),
    h("div.kpis",
      kpi("Owe now", M(d.owed), { sub: cur !== fx.base ? `≈ ${money(toBase(d.owed, cur))}` : "" }),
      kpi(isCardLike(d.kind) ? "Paying" : "Monthly", d.payment ? M(d.payment) : "—", { sub: isCardLike(d.kind) && !a.installment ? `minimum (${a.min_pct ?? 5}%)` : d.due ? `due ${d.due.days === 0 ? "today" : d.due.days === 1 ? "tomorrow" : `in ${d.due.days} days`}` : "" }),
      kpi("Paid off in", d.monthsLeft == null ? "—" : fmtMonths(d.monthsLeft), { tone: d.monthsLeft != null && !isFinite(d.monthsLeft) ? "out" : "", sub: d.payoff ? fromKey(d.payoff).toLocaleDateString([], { month: "short", year: "numeric" }) : "" }),
      kpi("Interest still to pay", d.interestLeft == null ? "—" : isFinite(d.interestLeft) ? M(d.interestLeft) : "Never paid off", { tone: "out" })),
    progress != null ? h("div.progress" + (isCardLike(d.kind) ? (progress > 0.8 ? ".bad" : "") : ".good"), h("i", { style: { width: `${progress * 100}%` } })) : null,
    progress != null ? h("small.muted", isCardLike(d.kind) ? `${pct(progress)} of your ${M(a.credit_limit)} limit used` : `${pct(progress)} of ${M(original)} repaid`) : null,
    d.paidThisMonth > 0 ? h("small.good-text", { style: { display: "block" } }, `✓ Paid ${M(d.paidThisMonth)} this month`) : null,
    ...(m.asset || []).filter((x) => x.loan === a.id && !x.sold).map((x) => {
      const eq = assetEquity(m, x), XM = (v) => money(v, curOf(x));
      return h("button.secured", { onclick: () => assetSheet(m, x) },
        h("span", `${x.name} is worth ${XM(eq.value)}`),
        h("b" + (eq.equity >= 0 ? ".good-text" : ".bad-text"), `equity ${XM(eq.equity)}${eq.ltv != null ? ` · ${pct(eq.ltv)} owed` : ""}`));
    }),
    missing ? h("p.warn-text", missing) : null,
    legacy ? h("p.warn-text", `Flat rate ${a.rate}% = ${st.eir.toFixed(2)}% real (EIR). Settling today costs about ${M(st.settle)} after the Rule of 78 rebate of ${M(st.interestLeft)} unearned interest.`) : null,
    !legacy && st && a.lock_in && dayKey() <= a.lock_in ? h("p.warn-text", `In lock-in until ${fromKey(a.lock_in).toLocaleDateString()}: settling now costs about ${M(st.settle)} including the ${a.penalty || 0}% penalty.`) : null,
    isCardLike(d.kind) && d.owed > 0 ? cardCompare(d) : null,
    d.payments.length ? disclosure(`Payments (${d.payments.length})`, { icon: "clock" }, h("ul.list.small-list", d.payments.slice(0, 12).map((x) =>
      h("li", h("div.grow", fromKey(txDay(x)).toLocaleDateString(), x.extra ? " · extra" : ""), h("b", M(x.value)))))) : null,
    canEdit(a) ? h("div.row.wrap", { style: { marginTop: "10px" } },
      h("button.btn.small", { onclick: () => payDebt(m, d) }, "Record a payment"),
      h("button.btn.small.ghost", { onclick: () => debtForm(m, a) }, "Edit"),
      !st ? h("button.btn.small.ghost", { onclick: () => adjustBalance(m, a) }, "Update what I owe") : null,
      st ? h("button.btn.small.ghost", { onclick: () => scheduleSheet(a, st) }, "Schedule") : null)
      : h("div.row.wrap", { style: { marginTop: "10px" } }, h("small.muted", "View only: it's theirs to update."),
        st ? h("button.btn.small.ghost", { onclick: () => scheduleSheet(a, st) }, "Schedule") : null));
}

// One form for every kind of debt: what you owe now, the rate, what you pay
// and when; the loan's original terms are optional extras.
export function debtForm(m, a = {}, kind = null) {
  if (partnersThing(a)) return viewAccount(m, a);
  kind ||= kindOf(a.id ? a : { loan_kind: "personal" });
  const card = isCardLike(kind), owedNow = a.id ? debtOwed(m, a) : "";
  const fields = [
    { name: "loan_kind", label: "What kind of debt", type: "chips", value: kind, options: Object.entries(LOAN_KINDS).map(([k, [e, l]]) => [k, `${e} ${l.split(" (")[0]}`]),
      onPick: (v) => { if (v !== kind) { ref.close?.(); debtForm(m, a, v); } } },
    { name: "name", label: "Name", value: a.name || "", required: true, placeholder: NAME_HINT[kind] },
    { name: "owed", label: card ? "Balance owed now" : "How much you owe now", type: "number", value: owedNow === "" ? "" : Math.round(owedNow * 100) / 100, required: true, inputmode: "decimal", min: 0,
      hint: a.balance_from === "schedule" ? "This loan follows its terms, so this is worked out for you." : "Check your latest statement or the bank app." },
    { name: "currency", label: "Currency", type: "select", value: a.currency || fx.base, options: currencyOptions() },
    { name: "institution", label: kind === "family" ? "Who you owe" : "Bank / lender", value: a.institution || "", placeholder: kind === "family" ? "Mum" : "Maybank, CIMB, PTPTN…" },
    { name: "rate", label: card ? "Interest % a year (cards: usually 15–18%)" : kind === "family" ? "Interest % a year (0 if none)" : "Interest % a year", type: "number", value: a.rate ?? "", step: "0.01", inputmode: "decimal" },
    { name: "installment", label: card ? "What you pay a month (blank = the minimum)" : "What you pay a month", type: "number", value: a.installment ?? "", inputmode: "decimal",
      hint: card ? "" : "Leave blank if you add the loan terms below and want it worked out." },
    { name: "due_day", label: "Due on day of the month", type: "number", value: a.due_day ?? "", min: 1, max: 31, inputmode: "numeric", hint: "For reminders here and on the Overview." },
  ];
  if (card) fields.push(
    { name: "cards", label: "Card ending (last 4 digits)", value: (a.cards || []).join(", "), placeholder: "1234", inputmode: "numeric",
      hint: "So this card's alerts are added here automatically (Accounts → Automatic transactions)." },
    { name: "credit_limit", label: "Credit limit", type: "number", value: a.credit_limit ?? "" },
    { name: "min_pct", label: "Minimum payment % of balance", type: "number", value: a.min_pct ?? 5, step: "0.5", hint: "5% in Malaysia (BNM)." },
    { name: "min_floor", label: "Minimum payment at least", type: "number", value: a.min_floor ?? 50 });
  else fields.push(
    { type: "section", label: "Loan terms (optional: exact payoff date, settlement, schedule)" },
    { name: "principal", label: "Amount originally borrowed", type: "number", value: a.principal ?? "" },
    { name: "tenure", label: "Tenure (months)", type: "number", value: a.tenure ?? "", hint: "9 years = 108 months, 35 years = 420." },
    { name: "start", label: "First instalment date", type: "date", value: a.start || "" },
    { name: "method", label: "How interest is charged", type: "select", value: a.method || "reducing", options: [["reducing", "Reducing balance (EIR): most loans, and car loans from 1 June 2026"], ["flat", "Flat rate, Rule of 78: car loans signed before June 2026"]] },
    ...(kind === "home" ? [{ name: "lock_in", label: "Lock-in ends", type: "date", value: a.lock_in || "" }, { name: "penalty", label: "Early settlement penalty during lock-in (%)", type: "number", value: a.penalty ?? "", step: "0.1" }] : []),
    { name: "balance_from", label: "Balance", type: "select", value: a.balance_from || "transactions", options: [["transactions", "What I owe now, minus payments I record"], ["schedule", "Follow the loan terms (instalments counted automatically)"]] });
  fields.push(sharingField(a, "private"), { name: "emoji", label: "Icon (optional)", value: a.emoji || "" });
  const ref = {};
  ref.close = formSheet(a.id ? `Edit ${a.name}` : "Add a debt", fields, async (d) => {
    const TEXT = ["name", "institution", "emoji"];
    const out = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v === "" || v == null ? (TEXT.includes(k) ? "" : null) : v]));
    if ("cards" in out) out.cards = [...new Set(String(out.cards || "").match(/\d{4}(?!\d)/g) || [])].slice(0, 8);
    const owed = Math.abs(Number(out.owed) || 0);
    delete out.owed;
    out.type = card ? "card" : "loan";
    out.loan_kind = kind;
    delete out.sharing;
    if (!a.id) out.private = true;
    applySharing(out, d, a);
    if (out.balance_from === "schedule" && !(out.principal && out.tenure && out.start)) { out.balance_from = "transactions"; toast("Add amount borrowed, tenure and first instalment date to follow the schedule. Using what you owe now."); }
    if (out.method === "reducing" && kind === "car" && out.rate > (out.tenure > 60 ? 16 : 17)) toast("Above the Malaysian EIR cap for fixed-rate hire purchase: check the rate");
    if (a.id) {
      // Keep the recorded payments: set the opening so that opening + payments = what you owe now.
      if ((out.balance_from || "transactions") !== "schedule") {
        const movements = accountBalance(m, a) - (a.opening || 0); // payments in, card spending out
        out.opening = Math.round((-owed - movements) * 100) / 100;
      }
      await saveItem("account", a.id, out);
      if (a.private && out.private === false) {
        const n = await revealLinked(m, a.id);
        if (n) toast(`Shared. Its ${n} payment${n > 1 ? "s are" : " is"} now visible to both of you.`);
      }
    } else {
      await addItem("account", { ...out, opening: -owed, archived: false });
    }
    toast(a.id ? "Saved" : "Debt added");
  }, { submit: a.id ? "Save" : "Add debt", extra: a.id ? (_, close) => h("div.row.wrap", { style: { marginBottom: "10px" } },
    h("button.btn.small.line", { type: "button", onclick: async () => { close(); await saveItem("account", a.id, { archived: !a.archived }).catch(fail); toast(a.archived ? "Moved back to your debts" : "Marked as paid off 🎉"); } }, a.archived ? "Not paid off yet" : "Mark as paid off"),
    h("button.btn.small.line", { type: "button", onclick: () => { close(); accountForm(m, a); } }, "Account settings / delete")) : null });
}

// Record a payment: a transfer from one of your accounts (or from outside Meowfee) into the debt.
export function payDebt(m, d) {
  const { a, cur } = d;
  // Pay from my own or a joint account.
  const sources = m.account.filter((x) => canEdit(x) && !x.archived && !isLiability(x));
  const due = d.payment ? Math.max(0, Math.round((d.payment - d.paidThisMonth) * 100) / 100) : "";
  const fields = [
    { name: "amount", label: `Amount (${cur})`, type: "number", value: due || (d.payment ? Math.round(d.payment * 100) / 100 : ""), required: true, inputmode: "decimal", min: 0 },
    { name: "date", label: "Paid on", type: "date", value: dayKey() },
    { name: "account", label: "Paid from", type: "select", value: sources.find(isLiquid)?.id ?? "", options: [["", "Not tracked in Meowfee"], ...sources.map((x) => [x.id, `${x.emoji || ACCOUNT_TYPES[x.type]?.[0] || ""} ${x.name}`])] },
  ];
  if (d.st) fields.push({ name: "extra", label: "Extra payment on top of the monthly instalment", type: "checkbox", value: false,
    hint: "This loan follows its terms, so monthly instalments are already counted. Tick this for prepayments that cut the balance." });
  formSheet(`Pay ${a.name}`, fields, async (v) => {
    if (!(v.amount > 0)) return toast("Enter the amount you paid");
    if (d.st && !v.extra) {
      const ok = await confirmBox("Record this as a regular instalment? It's kept in the history, but the balance already follows the schedule. Tick “Extra payment” to reduce the balance.", { ok: "Record it" });
      if (!ok) return;
    }
    await addItem("expense", { type: "transfer", amount: v.amount, currency: cur, account: v.account ? Number(v.account) : null, to_account: a.id,
      title: `Payment: ${a.name}`, cat: "Debt", date: v.date, extra: !!v.extra, private: linkPrivate(m, [v.account, a.id]) });
    const left = Math.max(0, d.owed - (d.st && !v.extra ? 0 : v.amount));
    toast(left <= 0.005 ? `${a.name} is paid off! 🎉` : `Payment recorded. ${money(left, cur)} left.`);
  }, { submit: "Record payment" });
}

function cardCompare(d) {
  const M = (v) => money(v, d.cur);
  const min = cardPayoff(d.owed, d.rate, { pct: (d.a.min_pct ?? 5) / 100, floor: d.a.min_floor ?? 50 });
  const fixed = Math.max(d.payment * 2, d.owed / 12);
  const fast = cardPayoff(d.owed, d.rate, { fixed });
  return h("small.muted", { style: { display: "block" } },
    `Minimum payments only: ${fmtMonths(min.months)} and ${isFinite(min.interest) ? M(min.interest) : "endless"} in interest. Paying ${M(fixed)} a month: ${fmtMonths(fast.months)} and ${M(fast.interest)}.`);
}

function strategyCard(list, state, draw) {
  const debtsIn = list.filter((d) => d.owed > 0).map((d) => ({ name: d.a.name, bal: toBase(d.owed, d.cur), rate: d.rate, min: toBase(d.payment || d.owed * 0.05, d.cur) }));
  const av = simulate(debtsIn.map((x) => ({ ...x })), state.extra, "avalanche"), sn = simulate(debtsIn.map((x) => ({ ...x })), state.extra, "snowball");
  const base = simulate(debtsIn.map((x) => ({ ...x })), 0, "avalanche");
  const extra = h("input", { type: "number", min: 0, value: state.extra });
  extra.addEventListener("change", () => { state.extra = Number(extra.value) || 0; draw(); });
  return card({ title: "Fastest way out", icon: "trending" },
    h("label.field", h("span", `Extra you could pay each month (${fx.base})`), extra),
    h("div.kpis",
      kpi("Highest rate first", fmtMonths(av.months), { sub: `${money(av.interest)} interest`, tone: "in" }),
      kpi("Smallest balance first", fmtMonths(sn.months), { sub: `${money(sn.interest)} interest` }),
      state.extra ? kpi("Extra saves you", money(base.interest - av.interest), { sub: `and ${fmtMonths(base.months - av.months)} sooner`, tone: "in" }) : null),
    h("small.muted", "Order: " + [...debtsIn].sort((x, y) => y.rate - x.rate).map((x) => `${x.name} (${x.rate.toFixed(1)}%)`).join(" → ")));
}

export const loanForm = (m, a) => debtForm(m, a);

function scheduleSheet(a, st) {
  const cur = curOf(a), M = (v) => money(v, cur);
  sheet(`${a.name}: schedule`, () => {
    const rows = [];
    const n = a.tenure, r = (a.rate || 0) / 1200;
    if (st.method === "flat") {
      const interest = a.principal * (a.rate / 100) * (n / 12);
      for (let y = 1; y <= Math.ceil(n / 12); y++) {
        const from = (y - 1) * 12, to = Math.min(n, y * 12);
        // Rule of 78: interest earned in month k ∝ (n − k + 1)
        let it = 0; for (let k = from + 1; k <= to; k++) it += interest * (n - k + 1) / (n * (n + 1) / 2);
        rows.push({ y, interest: it, principal: st.payment * (to - from) - it });
      }
    } else {
      let bal = a.principal;
      for (let y = 1; bal > 0.01 && y <= 60; y++) {
        let it = 0, pr = 0;
        for (let k = 0; k < 12 && bal > 0.01; k++) { const i = bal * r; const p = Math.min(bal, st.payment - i); it += i; pr += p; bal -= p; }
        rows.push({ y, interest: it, principal: pr, bal });
      }
    }
    return h("div.stack",
      h("div.kpis", kpi("Monthly", M(st.payment)), kpi("Total interest", M(st.totalInterest)), kpi("Real rate (EIR)", `${st.eir.toFixed(2)}%`), kpi("Ends", fromKey(st.payoff).toLocaleDateString([], { month: "short", year: "numeric" }))),
      bars(rows.slice(0, 15).map((x) => ({ label: `Y${x.y}`, a: Math.round(x.principal), b: Math.round(x.interest) })), { fmt: (v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v) }),
      h("div.legend", h("span", h("i", { style: { background: "var(--me)" } }), "Principal"), h("span", h("i", { style: { background: "var(--you)" } }), "Interest")),
      h("table.slip.report", h("tr.head", h("td", "Year"), h("td", "Principal"), h("td", "Interest"), st.method === "flat" ? null : h("td", "Left")),
        rows.map((x) => h("tr", h("td", x.y), h("td", M(x.principal)), h("td", M(x.interest)), st.method === "flat" ? null : h("td", M(x.bal))))),
      st.method === "flat" ? h("small.muted", "Rule of 78 front-loads interest: early years are mostly interest, which is why settling early saves less than you'd expect.") : null);
  });
}

