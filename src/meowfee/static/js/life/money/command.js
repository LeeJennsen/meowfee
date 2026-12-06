// life/money/command — Finance's Overview, built to answer four questions in two seconds:
// what do I have, what's safe to spend today, what's due, and how do I log or move money.
//   · ‹ month ▾ › (tap the month for the Month & Year picker)
//   · total balance and net worth; Income · Spent · Budget Left · Net Savings for the month
//   · budget vs. actual per category (tap one for those transactions in Activity)
//   · available balance (tap the eye to hide amounts; they also hide while the app is in the
//     background), wallet pills with live balances (tap one to see just that wallet)
//   · savings pots: ring-fenced money (goals), apart from what's spendable
//   · Expense | Income | Transfer | Insights
//   · safe to spend today and the month's budget pulse
//   · bills in the next 7 days, each with Mark paid
//   · the latest transactions (of the chosen wallet)
import { h, store, dayKey } from "../../core.js";
import { markPaid } from "./bills.js";
import { services } from "../../application/services.js";
import { devicePrefs } from "../../application/prefs.js";
import { WALLET_TYPES } from "../../application/finance/model.js";
import { icon } from "../../ui/primitives/icons.js";

import { accountBalance, curOf, toBase, fx, inView, view, isLiability, goalSaved, monthStats, monthKey, netWorth } from "./shared.js";
import { monthSwitch } from "../../ui/kit.js";
import { showCategory } from "./ledger.js";
import { syncPill } from "./syncpill.js";
import { safeToSpend } from "./forecast.js";
import { transactionSheet } from "./txsheet.js";
import { ledgerList } from "./ledger.js";

const MASK_KEY = "meowfee.money.masked";
export const amountsHidden = () => { try { return devicePrefs.getItem(MASK_KEY) === "1"; } catch { return false; } };
const setHidden = (on) => { try { devicePrefs.setItem(MASK_KEY, on ? "1" : "0"); } catch {} };

/** The numbers the command header needs, from the finance engine, for one view (scope). */
function inputs(m, state) {
  const scope = view.scope;
  const wallets = m.account.filter((a) => !a.archived && WALLET_TYPES.includes(a.type) && inView(a, scope))
    .sort((a, b) => WALLET_TYPES.indexOf(a.type) - WALLET_TYPES.indexOf(b.type) || a.name.localeCompare(b.name))
    .map((a) => {
      const bal = accountBalance(m, a);
      return { id: a.id, name: a.name, type: a.type, currency: curOf(a), balance: bal, baseBalance: toBase(bal, curOf(a)), liability: isLiability(a) };
    });
  const pots = (m.goal || []).filter((g) => !g.done && inView(g, scope))
    .map((g) => ({ id: g.id, name: g.title || g.name || "Goal", saved: goalSaved(m, g), target: g.target || null, currency: curOf(g) }));
  const s = safeToSpend(m, scope, 0, { masked: amountsHidden() });   // the eye hides the pace too
  const budgetTotal = (m.budget || []).reduce((t, b) => t + (b.amount || 0), 0);
  const st = monthStats(m, monthKey(), scope);
  const budgeted = new Set((m.budget || []).map((b) => b.cat));
  const spent = [...budgeted].reduce((t, c) => t + (st.byBudget[c] || 0), 0);   // (linked pots count too)
  return {
    currency: fx.base, today: dayKey(), masked: amountsHidden(), wallet: state.wallet ?? null, wallets, pots,
    pace: s.accounts.length || s.budget ? s.pace : null,
    budget: budgetTotal > 0 ? { total: budgetTotal, spent } : null,
    recurring: m.recurring.filter((r) => (r.type || "expense") === "expense" && r.active !== false && (mineOrVisible(r))),
  };
}
const mineOrVisible = (r) => r.user_id === store.me?.id || !r.private;

/** The month's figures for the chosen wallet (or all wallets), as decimals for GetMonthOverview. */
function monthInputs(m, state, c) {
  const w = state.wallet ?? null, month = state.month || monthKey();
  // One wallet: only its own movements count towards the month.
  const mm = w == null ? m : { ...m, expense: m.expense.filter((x) => x.account === w || x.to_account === w) };
  const st = monthStats(mm, month, view.scope);
  const nw = w == null ? netWorth(m, view.scope) : null;
  const chosen = w == null ? null : c.wallets.find((x) => x.id === w);
  return {
    currency: fx.base, month, today: dayKey(), masked: amountsHidden(),
    balance: chosen ? (chosen.liability ? -Math.abs(chosen.baseBalance) : chosen.baseBalance)
      : c.wallets.reduce((t, x) => t + (x.liability ? -Math.abs(x.baseBalance) : x.baseBalance), 0),
    netWorth: nw ? nw.net : null, income: st.income, spent: st.spent,
    // Budget vs. Actual measures each budget against spending plus money moved into pots linked to it.
    budgets: (m.budget || []).map((b) => ({ cat: b.cat, amount: b.amount || 0 })), byCat: st.byBudget,
  };
}

export async function commandCenter(m, state, draw, ctx) {
  state.month ||= monthKey();
  const inp = inputs(m, state);
  const c = services.finance.getFinancialCommandCenter(inp);
  const o = services.finance.getMonthOverview(monthInputs(m, state, inp));
  const thisMonth = state.month === monthKey();
  const open = (mode) => transactionSheet(m, { mode, wallet: state.wallet ?? null, onDone: draw });
  ctx.setAction?.({ label: "Add", onclick: () => open("expense") });
  const masked = amountsHidden();
  const hero = h("section.cmd-hero",
    h("div.cmd-hero-top", h("small", state.wallet == null ? "Total balance" : c.hero.label),
      h("button.icon-btn.cmd-eye", { type: "button", "aria-pressed": String(masked), "aria-label": masked ? "Show amounts" : "Hide amounts",
        title: masked ? "Show amounts" : "Hide amounts", onclick: () => { setHidden(!masked); draw(); } }, icon(masked ? "eye-off" : "eye"))),
    h("div.hero-num", { "data-sensitive": "" }, c.hero.text),
    h("small.muted", c.hero.sub),
    o.netWorth ? h("div.cmd-networth", h("small.muted", "Net worth"), h("b", { "data-sensitive": "" }, o.netWorth),
      h("button.btn.small.ghost", { type: "button", onclick: () => ctx.go("wealth") }, "Wealth")) : null);
  const mt = o.metrics;
  const metric = (k, x, extra) => h("div.cmd-metric.cmd-" + k + (x.tone ? ".t-" + x.tone : ""),
    h("small", x.label), h("b", { "data-sensitive": "" }, x.text), extra || (x.sub ? h("small.muted", { "data-sensitive": "" }, x.sub) : null));
  const summary = h("section.card.cmd-month", { "aria-label": "This month" },
    h("div.cmd-grid",
      metric("income", mt.income), metric("spent", mt.spent), metric("left", mt.left),
      metric("net", mt.net, mt.net.rate ? h("span.mpill.cmd-rate.t-" + mt.net.tone, `Savings rate ${mt.net.rate}`) : null)),
    // The safe-to-spend card below already paces the budget; this one only stands in without it.
    o.pace && !(thisMonth && (c.pace || c.pulse)) ? h("div.cmd-safe",
      h("div.row.between", h("small.muted", "Safe to spend"), h("b", { "data-sensitive": "" }, o.pace.text)),
      h("div.bar.cmd-bar." + o.pace.tone, { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(o.pace.ratio * 100)), "aria-label": "Budget used" },
        h("i", { style: { width: `${Math.round(o.pace.ratio * 100)}%` } }))) : null);
  const bva = h("section.card.cmd-bva",
    h("div.row.between", h("h3", "Budget vs. Actual"), h("button.btn.small.ghost", { type: "button", onclick: () => ctx.go("plan") }, o.hasBudget ? "Edit budgets" : "Set budgets")),
    o.budget.length ? h("ul.cmd-bva-list", o.budget.map((b) => h("li",
      h("button.cmd-bva-row.t-" + b.tone, { type: "button", "aria-label": `${b.category}: ${b.spent}${b.budget ? ` of ${b.budget}` : ""}. Show these transactions`,
        onclick: () => { showCategory(state, b.category, state.month); ctx.go("tx"); } },
        h("span.row.between", h("b", b.category), h("span", { "data-sensitive": "" }, b.budget ? `${b.spent} / ${b.budget}` : b.spent)),
        b.ratio != null ? h("span.bar.cmd-bva-bar", h("i", { style: { width: `${Math.max(2, Math.round(b.ratio * 100))}%` } })) : null,
        h("span.row.between", h("small.muted", { "data-sensitive": "" }, b.note), b.pct != null ? h("small.cmd-bva-pct", `${b.pct}%`) : null)))))
      : h("p.muted", "Nothing spent this month yet."));
  const wallets = h("div.pills.cmd-wallets", { role: "radiogroup", "aria-label": "Wallets" },
    c.pills.map((p) => h("button.pill.cmd-wallet" + (p.on ? ".on" : ""), { type: "button", role: "radio", "aria-checked": String(p.on),
      onclick: () => { state.wallet = p.id; draw(); } }, h("span", p.name), h("b", { "data-sensitive": "" }, p.text))));
  const pots = c.pots.length ? h("section.cmd-pots",
    h("div.row.between", h("h2.section-title", "Savings pots"), h("button.btn.small.ghost", { type: "button", onclick: () => ctx.go("goals") }, "All")),
    h("div.cmd-strip", c.pots.map((p) => h("button.cmd-pot", { type: "button", onclick: () => ctx.go("goals") },
      h("span.cmd-pot-name", p.name), h("b", { "data-sensitive": "" }, p.text), p.of ? h("small.muted", { "data-sensitive": "" }, p.of) : null,
      p.ratio != null ? h("span.bar", h("i", { style: { width: `${Math.round(p.ratio * 100)}%` } })) : null)))) : null;
  const actions = h("div.cmd-actions", c.actions.map(([k, label, ic]) => h("button.cmd-act", { type: "button",
    onclick: () => (k === "insights" ? ctx.go("insights") : open(k)) }, h("span.cmd-act-i", icon(ic)), h("span", label))));
  const pulse = c.pace || c.pulse ? h("section.card.cmd-pulse" + (c.pace ? "." + c.pace.tone : ""),
    c.pace ? h("div.cmd-pace",
      h("div", h("small.muted", "Safe to spend today"), h("div.cmd-pace-n", { "data-sensitive": "" }, c.pace.daily, h("small", " a day"))),
      h("div.cmd-pace-left", h("small.muted", "Left today"), h("b", { "data-sensitive": "" }, c.pace.leftToday))) : null,
    c.pulse ? [h("div.bar.cmd-bar." + c.pulse.tone, { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(c.pulse.ratio * 100)), "aria-label": "Budget used" },
      h("i", { style: { width: `${Math.round(c.pulse.ratio * 100)}%` } })),
      h("small.muted", { "data-sensitive": "" }, `Budget: ${c.pulse.text}`)] : null,
    c.pace?.period ? h("small.muted", c.pace.period) : null) : null;
  const bills = c.bills.length ? h("section.cmd-bills",
    h("div.row.between", h("h2.section-title", "Bills in the next 7 days"), h("button.btn.small.ghost", { type: "button", onclick: () => ctx.go("bills") }, "All")),
    h("div.cmd-strip", c.bills.map((b) => h("div.cmd-bill" + (b.overdue ? ".overdue" : ""),
      h("span.cmd-bill-t", b.title), h("small", b.when), h("b", { "data-sensitive": "" }, b.amount),
      m.recurring.find((r) => r.id === b.id)?.user_id !== store.me?.id ? h("small.muted", "View only") : h("button.btn.small.ghost", { type: "button", onclick: async (e) => {
        e.currentTarget.disabled = true;
        const btn = e.currentTarget;
        if (!(await markPaid({ id: b.id, title: b.title, type: "expense" }, { onDone: draw }))) btn.disabled = false;
      } }, "Mark paid"))))) : null;
  const recent = await ledgerList(m, { wallet: state.wallet ?? null, recentDays: 3, onChange: draw });
  return h("div.cmd",
    h("div.cmd-top", monthSwitch(state.month, (k) => { state.month = k; draw(); }), syncPill(m, ctx)),
    wallets, hero, summary, thisMonth ? pulse : null, bva, bills, actions, pots,
    h("section.cmd-recent", h("div.row.between", h("h2.section-title", "Latest"), h("button.btn.small.ghost", { type: "button", onclick: () => ctx.go("tx") }, "All activity")), recent));
}
