// domain/finance/forecast — where the money is heading: every expected movement in the next
// weeks (paydays, early, late or waiting to be confirmed; bills; auto-transfers), each
// account's balance day by day, low-balance warnings, the inputs of "safe to spend", and
// what you usually spend a day. Pure: built on the finance engine and the same live context.
import { addDays, fromKey, daysBetween, endOfMonth as endOfMonthD } from "../dates.js";
import { addPeriod as addPeriodR } from "./recurring.js";

/**
 * @param {ReturnType<typeof import("./engine.js").makeFinanceEngine>} engine
 * @param {import("./engine.js").FinanceContext} ctx
 */
export function makeForecast(engine, ctx) {
  const { isLiability, ownerOf, inView, canEdit, isLiquid, curOf, hasRate, convert, toBase, cfgOf, categories, catInfo, txDay, isAdjustment, isSpend, amt, shareFor, earnedByMe, txInView, myShare, balance, accountBalance, itxCash, accountBase, trackOf, position, xirr, portfolio, missingRates, assetValue, assetsIn, assetsTotal, assetEquity, netWorth, loanPayment, flatToEIR, monthsBetween, addMonths, loanStatus, cardPayoff, debtPayments, debtExtras, debtSchedule, debtOwed, goalSaved, futureValue, neededMonthly, monthKey, shiftMonth, lastMonths, monthStats, netWorthAt, avgSpend, PER_MONTH, isBill, isAutoTransfer, paydayOf, setAsideAmount, nextRun, isActiveTransfer, monthlyCost, addPeriod } = engine;
  const HORIZON = 60;
  // The next date in a schedule, keeping the day of the month (31st -> 30th -> 31st).
  const step = (key, every, anchor) => addPeriodR(key, every, anchor);
  // Dates a repeating item happens on from today to `end`. Anything already due
  // (waiting to be confirmed, delayed, or about to post) is expected today, or
  // on the day it was delayed to.
  function occurrences(r, today, end) {
    if (!r.next || r.active === false) return [];
    const anchor = Number(r.anchor_day) || fromKey(r.next).getDate();
    const out = [];
    let k = r.next, guard = 0;
    const hold = r.hold_until && r.hold_until > today ? r.hold_until : null;
    while (k <= end && guard++ < 120) {
      if (r.until && k > r.until) break;
      let when = k < today ? today : k;
      if (hold && out.length === 0) when = hold > when ? hold : when;
      if (when <= end) out.push(when);
      k = step(k, r.every || "monthly", anchor);
    }
    return out;
  }

  // Every expected movement in the next `days` days, in each account's own currency.
  function events(m, days = HORIZON) {
    const today = ctx.today(), end = addDays(ctx.today(), days);
    const visible = m.recurring.filter((r) => ctx.mine(r) || !r.private);
    const out = [];
    for (const r of visible) {
      if (r.type === "transfer") {
        const inc = r.after ? paydayOf(m, r) : null;
        if (r.after && (!inc || inc.active === false)) continue;
        const dates = r.after ? occurrences(inc, today, end).filter((d) => (!r.until || d <= r.until) && (!r.since || d >= r.since)) : occurrences(r, today, end);
        const { amount, currency } = setAsideAmount(m, r);
        if (r.active === false) continue;
        for (const d of dates) out.push({ date: d, kind: "transfer", title: r.title, amount, currency, from: r.account, to: r.to_account, r });
      } else {
        for (const d of occurrences(r, today, end)) {
          out.push({ date: d, kind: r.type === "income" ? "income" : "bill", title: r.title, amount: r.amount || 0, currency: r.currency || ctx.fx.base,
            from: r.type === "income" ? null : r.account, to: r.type === "income" ? r.account : null, r, waiting: r.type === "income" && r.auto === false });
        }
      }
    }
    // Same day: money arrives before it goes out (salary first, then its set-asides).
    const order = { income: 0, transfer: 1, bill: 2 };
    return out.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
  }

  // Each account's balance day by day (own currency), with its lowest point.
  function projections(m, days = HORIZON) {
    const evs = events(m, days), today = ctx.today();
    const accs = m.account.filter((a) => !a.archived && inView(a) && !isLiability(a) && isLiquid(a));
    return accs.map((a) => {
      const cur = curOf(a);
      let bal = accountBalance(m, a);
      const start = bal, pts = [[today, bal]];
      const moves = [];
      for (const e of evs) {
        let delta = 0;
        if (e.to === a.id) delta += convert(e.amount, e.currency, cur);
        if (e.from === a.id) delta -= convert(e.amount, e.currency, cur);
        if (!delta) continue;
        bal += delta;
        pts.push([e.date, bal]);
        moves.push({ ...e, delta, after: bal });
      }
      const low = pts.reduce((lo, p) => (p[1] < lo[1] ? p : lo), pts[0]);
      return { a, cur, start, end: bal, pts, moves, low: { date: low[0], balance: low[1] } };
    });
  }

  // Worries worth flagging: an account going below zero (or below your buffer) before money comes in.
  function lowBalanceWarnings(m, within = 21) {
    const buffer = cfgOf(m).low_balance ?? 100, today = ctx.today(), limit = addDays(ctx.today(), within);
    const out = [];
    for (const p of projections(m)) {
      const first = p.pts.find(([d, b]) => d <= limit && b < convert(buffer, ctx.fx.base, p.cur));
      if (!first) continue;
      const below0 = p.pts.find(([d, b]) => d <= limit && b < 0);
      const hit = below0 || first;
      const nextIn = p.moves.find((x) => x.delta > 0 && x.date > hit[0]);
      out.push({ a: p.a, cur: p.cur, date: hit[0], balance: hit[1], negative: !!below0, today: hit[0] === today, payday: nextIn?.date || null, payTitle: nextIn?.title || "" });
    }
    return out;
  }

  // ── safe to spend ──────────────────────────────────────────────────────────
  // For a view (me / ours / partner / all): spendable money now, minus bills and
  // money set aside before the next payday, divided by the days left.
  function safeToSpendInputs(m, scope = ctx.scope(), extra = 0) {
    const today = ctx.today();
    // Money set aside isn't spendable: accounts a goal counts, or that an auto-transfer fills.
    const setAside = new Set([...m.goal.filter((g) => !g.done).flatMap((g) => g.accounts || []),
      ...m.recurring.filter((r) => r.type === "transfer" && r.active !== false && r.to_account).map((r) => r.to_account)]);
    const spendable = m.account.filter((a) => !a.archived && isLiquid(a) && !isLiability(a) && inView(a, scope) && !setAside.has(a.id));
    const ids = new Set(spendable.map((a) => a.id));
    const evs = events(m, 62);
    // Next payday for the people in this view.
    const incomeIn = (e) => e.kind === "income" && (scope === "all" || (scope === "ours" ? ids.has(e.to) : scope === "me" ? earnedByMe(e.r) : !earnedByMe(e.r)));
    const pay = evs.find(incomeIn);
    const endOfMonth = endOfMonthD(ctx.today());
    const until = pay ? pay.date : endOfMonth;
    const days = Math.max(1, daysBetween(today, until) + (pay ? 0 : 1));
    const balance = spendable.reduce((t, a) => t + toBase(accountBalance(m, a), curOf(a)), 0);
    let committed = 0;
    const lines = [];
    for (const e of evs) {
      if (e.date >= until) break;
      let out = 0;
      if (e.kind === "bill") {
        const ownBill = e.from != null ? ids.has(e.from) : scope === "all" || (scope === "me" ? ctx.mine(e.r) : scope === "partner" ? !ctx.mine(e.r) : e.r.split === "shared");
        if (ownBill) out = toBase(e.amount, e.currency) * (e.from == null && e.r.split === "shared" && (scope === "me" || scope === "partner") ? 0.5 : 1);
      } else if (e.kind === "transfer" && ids.has(e.from) && !ids.has(e.to)) out = toBase(e.amount, e.currency);
      else if (e.kind === "income" && ids.has(e.to) && e.date < until) out = -toBase(e.amount, e.currency); // other money arriving before payday
      if (out) { committed += out; lines.push({ ...e, base: out }); }
    }
    // Card balances will be paid from this money: they're already spent.
    const cards = m.account.filter((a) => !a.archived && a.type === "card" && inView(a, scope));
    for (const a of cards) {
      const owed = toBase(debtOwed(m, a), curOf(a));
      if (owed > 0.005) { committed += owed; lines.push({ title: `${a.name} balance to pay`, date: today, base: owed, kind: "card" }); }
    }
    // Today's spending at its real cash cost, from these accounts and cards
    // (the whole bill, even if half of it is your partner's to settle up).
    const cashIds = new Set([...ids, ...cards.map((a) => a.id)]);
    const spentToday = m.expense.filter((x) => isSpend(x) && txDay(x) === today && cashIds.has(x.account)).reduce((t, x) => t + amt(x), 0);
    const buffer = cfgOf(m).safe_buffer || 0;
    const free = balance - committed - buffer - extra;
    const daily = free / days;
    const dailyStart = (free + spentToday) / days;
    // Budget pace inputs ride along: the application layer picks the pace (getSafeToSpend).
    const budget = budgetInputs(m, scope, today);
    return { balance, committed, buffer, extra, free, days, daily, dailyStart, spentToday, leftToday: dailyStart - spentToday, until, pay, lines, accounts: spendable, cards, budget };
  }

  // Budget pace inputs: the month's category budgets, what's been spent in those categories,
  // and repeating bills in them still to come. null when no budget is set.
  function budgetInputs(m, scope, today) {
    const cats = new Set(m.budget.map((b) => b.cat));
    const total = m.budget.reduce((t, b) => t + (b.amount || 0), 0);
    if (!(total > 0)) return null;
    const st = monthStats(m, monthKey(fromKey(ctx.today())), scope);
    // (money moved into a pot linked to a budgeted category counts as that budget used)
    const spentToDate = [...cats].reduce((t, c) => t + ((st.byBudget || st.byCat)[c] || 0), 0);
    const potCat = new Map((m.goal || []).filter((g) => g.budget_cat && cats.has(g.budget_cat) && inView(g, scope)).map((g) => [g.id, g.budget_cat]));
    const spentToday = m.expense.filter((x) => isSpend(x) && txDay(x) === today && cats.has(x.cat || "Other")).reduce((t, x) => t + shareFor(x, scope), 0)
      + st.inMonth.filter((x) => x.type === "transfer" && potCat.has(x.goal) && txDay(x) === today).reduce((t, x) => t + amt(x), 0);
    const bills = m.recurring.filter((r) => isBill(r) && r.active !== false && cats.has(r.cat || "Other") && inView(r, scope))
      .map((r) => ({ type: "expense", amount: toBase(r.amount || 0, r.currency), every: r.every, next: r.next, until: r.until, active: true }));
    return { total, spentToDate, spentToday, bills };
  }

  // What you usually spend a day on day-to-day things (last 60 days, at real
  // cash cost, leaving out bills that repeat and money moved between accounts).
  function usualDaily(m, scope = ctx.scope()) {
    const since = addDays(ctx.today(), -60), today = ctx.today();
    const accs = new Set(m.account.filter((a) => !a.archived && (isLiquid(a) || a.type === "card") && inView(a, scope)).map((a) => a.id));
    const list = m.expense.filter((x) => isSpend(x) && !x.recurring && txDay(x) >= since && txDay(x) < today && accs.has(x.account));
    if (!list.length) return null;
    const first = list.reduce((d, x) => (txDay(x) < d ? txDay(x) : d), today);
    const days = Math.max(14, daysBetween(first, today));
    return list.reduce((t, x) => t + amt(x), 0) / days;
  }

  return { HORIZON, events, projections, lowBalanceWarnings, safeToSpendInputs, usualDaily };
}
