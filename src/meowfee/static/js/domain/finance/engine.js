// domain/finance/engine — Finance's arithmetic: whose things are, currencies, balances,
// shares between partners, investments, things you own, net worth, loans and debts, goals,
// month statistics and repeating items. Pure: the live state it needs (exchange rates, who
// "I" am, today, the view being shown, live market prices) is handed in, so the same inputs
// always give the same answers and tests can run it without a browser.
//
// Amounts here are decimals in each record's own currency (as the server stores them),
// converted with ctx.fx.rates; totals are rounded to the minor unit where they were before.
// New code that needs exact sums uses domain/money.js (whole minor units).
import { dayKey, fromKey, addMonths as addMonthsD } from "../dates.js";
import { addPeriod as addPeriodD } from "./recurring.js";
import { ACCOUNT_TYPES, ASSETS, DEFAULT_CATS, DEFAULT_INCOME } from "./catalog.js";
import { potBudgetSpend, withPotSpend } from "./budget.js";

/**
 * @typedef {{ fx: { base: string, rates: Object<string, number> }, mine: (x: Object) => boolean,
 *   today: () => string, scope: () => "all"|"me"|"ours"|"partner", livePrice?: (holding: Object) => number|null }} FinanceContext
 *   fx is read live (the same object as rates update); scope is the default view.
 */

/** Money settings everyone starts with (one shared document per household). */
export const CFG_DEFAULTS = { categories: [], fields: [], plan: "50/30/20", plan_custom: {}, emergency_months: 6, inflation: 0.025,
  base_currency: null, fx_manual: {}, fx_markup: 0.02, fee_watch: [], rules: {},
  default_return: 5, salary_growth: 3, card_rate: 18 };

const pad = (n) => String(n).padStart(2, "0");
const itemDay = (x) => x.day || dayKey(new Date((x.created_at || 0) * 1000));

/** @param {FinanceContext} ctx */
export function makeFinanceEngine(ctx) {
  ctx = { livePrice: () => null, ...ctx };
  const isLiability = (a) => ACCOUNT_TYPES[a.type]?.[2] === "liability";

  // ── whose is it ────────────────────────────────────────────────────────────
  // Accounts, debts, investments and goals each belong to one of three owners:
  //   "me"      — mine (private to me, or visible to my partner)
  //   "partner" — my partner's, which they chose to let me see
  //   "ours"    — shared / joint: both of ours, counted once
  // The partner's *private* things never reach this device at all.
  const ownerOf = (x) => (x.joint ? "ours" : ctx.mine(x) ? "me" : "partner");

  const inView = (x, scope = ctx.scope()) => scope === "all" || ownerOf(x) === scope;
  // Mine and joint things can be changed here; the partner's are view-only.
  const canEdit = (x) => ctx.mine(x) || !!x.joint;

  const isLiquid = (a) => !!ACCOUNT_TYPES[a.type]?.[3];

  const curOf = (x) => x?.currency || ctx.fx.base;
  const hasRate = (cur) => !cur || cur === ctx.fx.base || ctx.fx.rates[cur] > 0;
  function convert(amount, from, to = ctx.fx.base) {
    from ||= ctx.fx.base; to ||= ctx.fx.base;
    if (!amount || from === to) return amount || 0;
    const rf = ctx.fx.rates[from], rt = ctx.fx.rates[to];
    if (!(rf > 0) || !(rt > 0)) return 0; // no rate: leave it out of totals (the screen says so)
    return (amount / rf) * rt;
  }
  const toBase = (amount, cur) => convert(amount, cur, ctx.fx.base);

  // ── settings (one shared document) ─────────────────────────────────────────
  function cfgOf(m) {
    const doc = [...(m.fincfg || [])].sort((a, b) => a.created_at - b.created_at)[0];
    return { ...CFG_DEFAULTS, ...(doc || {}) };
  }

  // ── categories ─────────────────────────────────────────────────────────────
  function categories(m, type = "expense") {
    const custom = (m.cfg.categories || []).filter((c) => (type === "income" ? c.group === "income" : c.group !== "income"));
    const base = type === "income" ? DEFAULT_INCOME : DEFAULT_CATS;
    const hidden = new Set((m.cfg.categories || []).filter((c) => c.hidden).map((c) => c.name));
    const out = base.filter(([, n]) => !hidden.has(n)).map(([emoji, name, group]) => {
      const o = custom.find((c) => c.name === name);
      return { emoji: o?.emoji || emoji, name, group: o?.group || group };
    });
    for (const c of custom) if (!c.hidden && !out.some((x) => x.name === c.name)) out.push({ emoji: c.emoji || "🏷️", name: c.name, group: c.group || "wants" });
    return out;
  }
  function catInfo(m, name) {
    return [...categories(m, "expense"), ...categories(m, "income")].find((c) => c.name === name) || { emoji: "📦", name: name || "Other", group: "wants" };
  }


  // ── shares & balances (all in the base currency unless noted) ──────────────
  const txDay = (x) => x.date || itemDay(x);
  // "Update balance" corrections move a balance but aren't real spending/income.
  const isAdjustment = (x) => (x.tags || []).includes("adjustment");
  const isSpend = (x) => (x.type || "expense") === "expense" && !isAdjustment(x);
  const amt = (x) => toBase(x.amount || 0, x.currency);
  // What an expense cost each view, in the base currency. "all" = the whole
  // household; "ours" = shared (50/50) spending in full.
  function shareFor(x, scope = ctx.scope()) {
    const a = amt(x);
    if (scope === "all") return a;
    if (scope === "ours") return x.split === "shared" ? a : 0;
    if (scope === "me") return myShare(x);
    // partner
    if (x.split === "shared") return a / 2;
    if (x.split === "for_partner") return ctx.mine(x) ? a : 0;
    return ctx.mine(x) ? 0 : a;
  }
  // Who earned a piece of income: the person who recorded it, unless they
  // recorded it for their partner (earner "partner", relative to the author).
  const earnedByMe = (x) => (x.earner === "partner" ? !ctx.mine(x) : ctx.mine(x));

  // Income per view: "ours" is income paid into a joint account.
  function incomeFor(m, x, scope) {
    if (scope === "all") return amt(x);
    if (scope === "ours") return m.account.some((a) => a.id === x.account && a.joint) ? amt(x) : 0;
    if (scope === "me") return earnedByMe(x) ? amt(x) : 0;
    return earnedByMe(x) ? 0 : amt(x);
  }
  // Does a transaction belong in a view? Spending: if that view has a share of
  // it. Income: whoever received it (or "ours" via a joint account). Transfers
  // and settle-ups: the account they touch, else who recorded them.
  function txInView(m, x, scope = ctx.scope()) {
    if (scope === "all") return true;
    if (isAdjustment(x) || x.type === "transfer" || x.type === "settle") {
      const acc = m.account.find((a) => a.id === x.account) || m.account.find((a) => a.id === x.to_account);
      if (acc) return inView(acc, scope);
      return scope === "ours" ? x.split === "shared" : scope === "me" ? ctx.mine(x) : !ctx.mine(x);
    }
    if (x.type === "income") return incomeFor(m, x, scope) > 0 || (scope === "me" ? earnedByMe(x) : scope === "partner" ? !earnedByMe(x) : false);
    if (scope === "ours") return x.split === "shared";
    if (x.split === "shared") return true;
    if (x.split === "for_partner") return scope === "me" ? !ctx.mine(x) : ctx.mine(x);
    return scope === "me" ? ctx.mine(x) : !ctx.mine(x);
  }
  // What an expense cost *me*, in the base currency.
  function myShare(x) {
    const a = amt(x);
    if (x.split === "shared") return a / 2;
    if (x.split === "for_partner") return ctx.mine(x) ? 0 : a;
    return ctx.mine(x) ? a : 0;
  }
  // Positive = partner owes me (base currency).
  function balance(list) {
    let b = 0;
    for (const x of list) {
      const a = amt(x), sign = ctx.mine(x) ? 1 : -1;
      if (x.type === "settle") {
        const payerIsMe = ctx.mine(x) ? x.payer !== "partner" : x.payer === "partner";
        b += payerIsMe ? a : -a;
      } else if (x.type === "income" || x.type === "transfer") continue;
      else if (x.split === "shared") b += sign * a / 2;
      else if (x.split === "for_partner") b += sign * a;
    }
    return Math.round(b * 100) / 100;
  }
  // Balance in the account's own currency (optionally as of the end of `until`).
  // Money moved into or out of investments from this account counts too.
  function accountBalance(m, acc, until = null) {
    const ac = curOf(acc);
    let b = acc.opening || 0;
    for (const x of m.expense) {
      if (until && txDay(x) > until) continue;
      const a = convert(x.amount || 0, curOf(x), ac);
      if (x.account === acc.id) b += x.type === "income" ? a : x.type === "settle" ? 0 : -a;
      if (x.type === "transfer" && x.to_account === acc.id) b += a;
    }
    for (const t of m.itx || []) {
      if (t.account !== acc.id || (until && t.date > until)) continue;
      const hd = (m.holding || []).find((x) => x.id === t.holding);
      b += convert(itxCash(t), curOf(hd), ac);
    }
    return Math.round(b * 100) / 100;
  }
  // Cash an investment record moves in/out of the account it's linked to
  // (negative = money left the account), in the holding's currency.
  function itxCash(t) {
    const f = t.fees || 0, tx = t.tax || 0;
    switch (t.type) {
      case "buy": return -((t.units || 0) * (t.price || 0) + f + tx);
      case "sell": return (t.units || 0) * (t.price || 0) - f - tx;
      case "deposit": return -((t.amount || 0) + f);
      case "withdraw": return (t.amount || 0) - f - tx;
      case "dividend": case "interest": return (t.amount || 0) - f - tx;
      default: return 0;
    }
  }
  const accountBase = (m, a) => toBase(isLiability(a) ? -debtOwed(m, a) : accountBalance(m, a), curOf(a));

  // Holdings recorded before value tracking existed (buys with units) stay on units.
  const trackOf = (hd, m = null) => hd.track
    || (m && (m.itx || []).some((t) => t.holding === hd.id && (t.type === "buy" || t.type === "sell") && t.units > 0) ? "units" : null)
    || ASSETS[hd.asset]?.[2] || "units";
  const YEAR = 365.25 * 864e5;
  const yearsBetween = (a, b) => Math.max(0, (fromKey(b) - fromKey(a)) / YEAR);

  // Regular contributions (e.g. EPF from every payslip) as dated deposits, on the
  // 15th of each month from `monthly_since` up to `until`.
  function autoDeposits(hd, until) {
    if (!(hd.monthly > 0) || !hd.monthly_since) return [];
    const out = [];
    const [y, mo] = hd.monthly_since.split("-").map(Number);
    for (let i = 0; i < 1200; i++) {
      const d = dayKey(new Date(y, mo - 1 + i, 15));
      if (d < hd.monthly_since) continue;
      if (d > until) break;
      out.push({ type: "deposit", date: d, amount: hd.monthly, auto: true, created_at: 0 });
    }
    return out;
  }

  // Everything about one holding, in its own currency, as of `until` (default today).
  function position(m, hd, until = null) {
    const today = ctx.today(), end = until && until < today ? until : today;
    const own = (m.itx || []).filter((t) => t.holding === hd.id && t.date <= end);
    const track = trackOf(hd, m);
    const txs = [...own, ...(track === "value" ? autoDeposits(hd, end) : [])]
      .sort((a, b) => a.date.localeCompare(b.date) || (a.created_at || 0) - (b.created_at || 0));
    let units = 0, cost = 0, realized = 0, income = 0, fees = 0, taxes = 0, invested = 0, deposited = 0, withdrawn = 0;
    const flows = []; // for XIRR: money out (−) and in (+)

    if (track === "value") {
      // Value grows at `rate` (FD interest, EPF dividend) between events, up to maturity.
      let value = 0, last = txs[0]?.date || end;
      const grow = (to) => {
        if (hd.rate > 0 && value > 0) {
          const stop = hd.maturity && hd.maturity < to ? hd.maturity : to;
          if (stop > last) value *= 1 + (hd.rate / 100) * yearsBetween(last, stop);
        }
        last = to > last ? to : last;
      };
      for (const t of txs) {
        grow(t.date);
        const a = t.amount || 0, f = t.fees || 0, tx = t.tax || 0;
        fees += f; taxes += tx;
        if (t.type === "deposit") { value += a; deposited += a + f; invested += a + f; flows.push([t.date, -(a + f)]); }
        else if (t.type === "withdraw") { value -= a; withdrawn += a - f - tx; flows.push([t.date, a - f - tx]); }
        else if (t.type === "value") value = a;
        else if (t.type === "dividend" || t.type === "interest") {
          if (t.account) { income += a - f - tx; flows.push([t.date, a - f - tx]); } // paid out
          else value += a - f - tx; // credited into it (EPF dividend, FD interest)
        } else if (t.type === "fee") { fees += a; value -= a; }
        else if (t.type === "tax") { taxes += a; value -= a; }
        else if (t.type === "buy") { const c = (t.units || 0) * (t.price || 0) + f + tx; value += c - f - tx; deposited += c; invested += c; flows.push([t.date, -c]); }
        else if (t.type === "sell") { const p = (t.units || 0) * (t.price || 0) - f - tx; value -= p + f + tx; withdrawn += p; flows.push([t.date, p]); }
      }
      grow(end);
      value = Math.max(0, value);
      cost = Math.max(0, deposited - withdrawn);
      const gain = value + withdrawn - deposited + income;
      if (value > 0) flows.push([end, value]);
      return { track, txs, units: 0, cost, value, price: 0, unrealized: gain - income, realized: 0, income, fees, taxes, invested,
        deposited, withdrawn, gain, annualFee: value * (hd.fee_rate || 0) / 100, xirr: xirr(flows) };
    }

    for (const t of txs) {
      const f = t.fees || 0, tx = t.tax || 0;
      fees += f; taxes += tx;
      if (t.type === "buy") { const c = t.units * t.price + f + tx; units += t.units; cost += c; invested += c; deposited += c; flows.push([t.date, -c]); }
      else if (t.type === "sell" && units > 0) {
        const avg = cost / units, sold = Math.min(t.units, units), proceeds = sold * t.price - f - tx;
        realized += proceeds - avg * sold; cost -= avg * sold; units -= sold; withdrawn += proceeds; flows.push([t.date, proceeds]);
      } else if (t.type === "dividend" || t.type === "interest") { const net = (t.amount || 0) - tx - f; income += net; flows.push([t.date, net]); }
      else if (t.type === "fee") { fees += t.amount || 0; flows.push([t.date, -(t.amount || 0)]); }
      else if (t.type === "tax") { taxes += t.amount || 0; flows.push([t.date, -(t.amount || 0)]); }
      else if (t.type === "split" && t.ratio) units *= t.ratio;
    }
    // No market price: a deposit/bond earns its rate on the cost; otherwise value at cost.
    // Today's value uses the live market price when there is one.
    let price = (end === today ? ctx.livePrice(hd) : null) ?? (hd.price || 0);
    if (!price && units > 0) {
      price = cost / units;
      if (hd.rate > 0 && txs.length) price *= 1 + (hd.rate / 100) * yearsBetween(txs[0].date, hd.maturity && hd.maturity < end ? hd.maturity : end);
    }
    const value = units * price;
    const unrealized = value - cost;
    if (value > 0) flows.push([end, value]);
    return { track, txs, units, cost, value, price, unrealized, realized, income, fees, taxes, invested, deposited, withdrawn,
      gain: unrealized + realized + income, annualFee: value * (hd.fee_rate || 0) / 100, xirr: xirr(flows) };
  }

  // Money-weighted annual return from dated cash flows (Newton's method).
  function xirr(flows) {
    if (flows.length < 2 || !flows.some(([, v]) => v < 0) || !flows.some(([, v]) => v > 0)) return null;
    const t0 = fromKey(flows[0][0]);
    const yrs = flows.map(([d]) => (fromKey(d) - t0) / (365.25 * 864e5));
    if (yrs[yrs.length - 1] < 0.08) return null; // under a month: not meaningful yet
    let r = 0.08;
    for (let i = 0; i < 60; i++) {
      let f = 0, df = 0;
      flows.forEach(([, v], j) => { const d = (1 + r) ** yrs[j]; f += v / d; df -= (yrs[j] * v) / (d * (1 + r)); });
      if (Math.abs(df) < 1e-12) break;
      const next = r - f / df;
      if (!isFinite(next) || next <= -0.999) return null;
      if (Math.abs(next - r) < 1e-7) return next;
      r = next;
    }
    return isFinite(r) ? r : null;
  }

  function portfolio(m, until = null, scope = ctx.scope()) {
    const rows = m.holding.filter((hd) => inView(hd, scope) && !hd.archived).map((hd) => ({ hd, p: position(m, hd, until), cur: curOf(hd) }));
    const sum = (f) => rows.reduce((s, r) => s + toBase(f(r.p), r.cur), 0);
    return { rows, value: sum((p) => p.value), cost: sum((p) => p.cost), unrealized: sum((p) => p.unrealized), realized: sum((p) => p.realized),
      income: sum((p) => p.income), fees: sum((p) => p.fees), taxes: sum((p) => p.taxes), annualFee: sum((p) => p.annualFee),
      gain: sum((p) => p.gain), unpriced: [...new Set(rows.filter((r) => !hasRate(r.cur)).map((r) => r.cur))] };
  }

  // Currencies in use that have no exchange rate: they can't be added into
  // totals, so every screen says so instead of quietly counting them as 0.
  function missingRates(m) {
    const used = [
      ...m.account.filter((a) => inView(a) && !a.archived).map(curOf),
      ...m.holding.filter((hd) => inView(hd) && !hd.archived).map(curOf),
      ...(m.asset || []).filter((x) => inView(x) && !x.sold).map(curOf),
      ...m.expense.map(curOf), ...(m.goal || []).map(curOf),
    ];
    return [...new Set(used)].filter((c) => !hasRate(c));
  }


  // What it's worth on `at` (its own currency): the latest anchor on or before
  // that date — the purchase, or a valuation you entered — grown or shrunk at
  // its yearly rate. Zero before it was bought and after it was sold.
  function assetValue(x, at = ctx.today()) {
    if (x.sold && (!x.sold_date || x.sold_date <= at)) return 0;
    const anchors = [];
    if (x.purchase_price > 0 && x.purchase_date) anchors.push([x.purchase_date, x.purchase_price]);
    if (x.value != null && x.value_date) anchors.push([x.value_date, x.value]);
    if (!anchors.length) return x.value ?? x.purchase_price ?? 0; // no dates: just what was entered
    const past = anchors.filter(([d]) => d <= at).sort((a, b) => a[0].localeCompare(b[0]));
    if (!past.length) return 0; // not owned yet then
    const [d, v] = past[past.length - 1];
    return Math.max(0, v * (1 + (x.rate || 0) / 100) ** yearsBetween(d, at));
  }
  const assetsIn = (m, scope = ctx.scope()) => (m.asset || []).filter((x) => inView(x, scope) && !x.sold);
  const assetsTotal = (m, scope = ctx.scope(), at = ctx.today()) =>
    (m.asset || []).filter((x) => inView(x, scope)).reduce((t, x) => t + toBase(assetValue(x, at), curOf(x)), 0);
  // Value minus the loan secured on it, and loan-to-value, in the asset's currency.
  function assetEquity(m, x) {
    const value = assetValue(x), loanAcc = x.loan ? m.account.find((a) => a.id === x.loan) : null;
    const owed = loanAcc ? convert(debtOwed(m, loanAcc), curOf(loanAcc), curOf(x)) : 0;
    return { value, owed, equity: value - owed, ltv: value > 0 && owed ? owed / value : null, loan: loanAcc };
  }

  function netWorth(m, scope = ctx.scope()) {
    const accs = m.account.filter((a) => inView(a, scope) && !a.archived);
    const assets = accs.filter((a) => !isLiability(a)).reduce((s, a) => s + accountBase(m, a), 0);
    const debts = accs.filter(isLiability).reduce((s, a) => s + accountBase(m, a), 0);
    const invest = portfolio(m, null, scope).value;
    const things = assetsTotal(m, scope);
    return { assets: assets + invest + things, investments: invest, things, debts, net: assets + invest + things + debts, liquid: accs.filter(isLiquid).reduce((s, a) => s + accountBase(m, a), 0) };
  }

  // ── loans ──────────────────────────────────────────────────────────────────
  // Monthly payment on a reducing-balance loan (EIR).
  function loanPayment(principal, annual, months) {
    const r = annual / 100 / 12;
    return months <= 0 ? principal : r ? (principal * r) / (1 - (1 + r) ** -months) : principal / months;
  }
  // The EIR that a flat-rate loan really costs (monthly IRR × 12), in %.
  function flatToEIR(flat, years) {
    const n = Math.round(years * 12), pmt = (1 + (flat / 100) * years) / n;
    let lo = 0, hi = 1;
    for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2; (loanPayment(1, mid * 1200, n) > pmt ? (hi = mid) : (lo = mid)); }
    return lo * 1200;
  }
  const monthsBetween = (a, b) => (fromKey(b).getFullYear() - fromKey(a).getFullYear()) * 12 + fromKey(b).getMonth() - fromKey(a).getMonth();
  const addMonths = (key, n) => addMonthsD(key, n);   // clamps to the month end (31 Jan + 1 → 28 Feb)

  // Where a loan stands today from its terms: principal, rate, tenure, start date and method.
  //   reducing: interest on what's still owed (all loans; Malaysian hire purchase since 1 June 2026)
  //   flat:     legacy hire purchase: interest on the original amount, Rule of 78 on early settlement
  // `extra`: prepayments on top of the instalments (in the loan's currency).
  function loanStatus(a, today = ctx.today(), extra = 0) {
    const P = a.principal || 0, n = a.tenure || 0, rate = a.rate || 0;
    if (!P || !n || !a.start) return null;
    const paid = Math.max(0, Math.min(n, monthsBetween(a.start, today)));
    const left = n - paid;
    if ((a.method || "reducing") === "flat") {
      const interest = P * rate / 100 * (n / 12), pmt = a.installment || (P + interest) / n;
      const rem = Math.max(0, left * pmt - extra);
      // Rule of 78 rebate of unearned interest if settled now (Hire-Purchase Act formula).
      const rebate = interest * (left * (left + 1)) / (n * (n + 1));
      return { method: "flat", payment: pmt, paid, left: pmt ? Math.ceil(rem / pmt) : left, outstanding: rem, settle: Math.max(0, rem - rebate), interestLeft: rebate, totalInterest: interest,
        eir: flatToEIR(rate, n / 12), payoff: addMonths(a.start, n) };
    }
    const pmt = a.installment || loanPayment(P, rate, n), r = rate / 1200;
    let bal = P, interestPaid = 0;
    for (let i = 0; i < paid && bal > 0; i++) { const it = bal * r; interestPaid += it; bal = Math.max(0, bal + it - pmt); }
    bal = Math.max(0, bal - extra);
    let b = bal, months = 0, interestLeft = 0;
    while (b > 0.01 && months < 1200) { const it = b * r; interestLeft += it; b = Math.max(0, b + it - pmt); months++; }
    return { method: "reducing", payment: pmt, paid, left: months, outstanding: bal, settle: bal * (1 + (a.lock_in && today <= a.lock_in ? (a.penalty || 0) / 100 : 0)),
      interestLeft, interestPaid, totalInterest: interestPaid + interestLeft, eir: rate, payoff: addMonths(today, months) };
  }
  // Credit card: months and interest to clear `bal` paying `pct` of the balance (min `floor`) or a fixed amount.
  function cardPayoff(bal, rate, { pct = 0.05, floor = 50, fixed = 0 } = {}) {
    let months = 0, interest = 0;
    const r = rate / 1200;
    while (bal > 0.01 && months < 1200) {
      const it = bal * r; interest += it; bal += it;
      const pay = Math.min(bal, fixed || Math.max(floor, bal * pct));
      if (pay <= it && !fixed) return { months: Infinity, interest: Infinity };
      bal -= pay; months++;
    }
    return { months, interest };
  }
  // Payments made to a debt (transfers into it), newest first, in the debt's currency.
  function debtPayments(m, a) {
    const ac = curOf(a);
    return m.expense.filter((x) => x.type === "transfer" && x.to_account === a.id)
      .map((x) => ({ ...x, value: convert(x.amount || 0, curOf(x), ac) }))
      .sort((x, y) => txDay(y).localeCompare(txDay(x)) || (y.created_at || 0) - (x.created_at || 0));
  }
  // Schedule-based loans: only payments marked "extra" change the balance (the
  // regular instalments are already in the schedule).
  const debtExtras = (m, a) => debtPayments(m, a).filter((x) => x.extra).reduce((s, x) => s + x.value, 0);
  const debtSchedule = (m, a) => (a.balance_from === "schedule" ? loanStatus(a, ctx.today(), debtExtras(m, a)) : null);
  // A debt's balance owed today (positive): from its schedule if you chose that,
  // else what you said you owe minus the payments you've recorded.
  function debtOwed(m, a) {
    const st = debtSchedule(m, a);
    return st ? st.outstanding : Math.max(0, -accountBalance(m, a));
  }

  // ── goals ──────────────────────────────────────────────────────────────────
  // What's set aside for a goal, in the goal's currency.
  function goalSaved(m, g) {
    const gc = curOf(g);
    let s = g.saved || 0;
    for (const x of m.expense) if (x.goal === g.id) s += (x.type === "income" ? -1 : 1) * convert(x.amount || 0, curOf(x), gc);
    for (const id of g.accounts || []) { const a = m.account.find((x) => x.id === id); if (a) s += convert(accountBalance(m, a), curOf(a), gc); }
    for (const id of g.holdings || []) { const hd = m.holding.find((x) => x.id === id); if (hd) s += convert(position(m, hd).value, curOf(hd), gc); }
    return s;
  }
  // Future value of `pv` now plus `pmt` each month for `months` at `annual` % a year.
  function futureValue(pv, pmt, annual, months) {
    const r = annual / 100 / 12;
    if (!r) return pv + pmt * months;
    return pv * (1 + r) ** months + pmt * (((1 + r) ** months - 1) / r);
  }
  // Monthly amount needed to grow `pv` into `target` in `months`.
  function neededMonthly(target, pv, annual, months) {
    if (months <= 0) return Math.max(0, target - pv);
    const r = annual / 100 / 12;
    const left = target - pv * (1 + r) ** months;
    if (left <= 0) return 0;
    return r ? (left * r) / ((1 + r) ** months - 1) : left / months;
  }

  // ── months ─────────────────────────────────────────────────────────────────
  const monthKey = (d = fromKey(ctx.today())) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

  function shiftMonth(key, n) { const [y, mo] = key.split("-").map(Number); return monthKey(new Date(y, mo - 1 + n, 1)); }

  function lastMonths(n, end = monthKey()) { return Array.from({ length: n }, (_, i) => shiftMonth(end, i - n + 1)); }

  // Everything the screens need about one month, from my point of view, in the base currency.
  //   spent     — my share of every expense
  //   spendOnly — the same, minus money moved into savings/investment categories
  //   saved     — savings-category spending + transfers into goals
  //   rate      — savings rate: (income − spendOnly) / income
  // Everything about one month for a view ("all" | "me" | "ours" | "partner"),
  // in the base currency:
  //   spent     — that view's share of every expense (household total for "all")
  //   spendOnly — the same, minus money moved into savings categories
  //   saved     — savings-category spending + goal transfers + money invested
  //   rate      — savings rate: (income − spendOnly) / income
  function monthStats(m, key, scope = ctx.scope()) {
    const inMonth = m.expense.filter((x) => txDay(x).startsWith(key));
    const spendTx = inMonth.filter(isSpend);
    const income = inMonth.filter((x) => x.type === "income" && !isAdjustment(x)).reduce((s, x) => s + incomeFor(m, x, scope), 0);
    const byCat = {}, byGroup = { needs: 0, wants: 0, savings: 0 };
    let spent = 0, together = 0;
    for (const x of spendTx) {
      const c = x.cat || "Other", share = shareFor(x, scope), g = catInfo(m, c).group;
      if (share) byCat[c] = (byCat[c] || 0) + share;
      byGroup[g === "savings" ? "savings" : g === "needs" ? "needs" : "wants"] += share;
      spent += share; together += amt(x);
    }
    const goalOf = (x) => m.goal.find((g) => g.id === x.goal);
    const potMoves = inMonth.filter((x) => x.type === "transfer" && x.goal && (goalOf(x) ? inView(goalOf(x), scope) : ctx.mine(x) || scope === "all"));
    const goalTransfers = potMoves.reduce((s, x) => s + amt(x), 0);
    // What budgets are measured against: spending, plus money moved into pots linked to a category.
    const potSpend = potBudgetSpend(potMoves.map((x) => ({ goal: x.goal, amount: amt(x) })), m.goal || []);
    const byBudget = withPotSpend(byCat, potSpend);
    // Money put into (or taken out of) investments this month, and what they paid out.
    let invested = 0, investIncome = 0;
    for (const t of m.itx || []) {
      if (!t.date.startsWith(key)) continue;
      const hd = m.holding.find((x) => x.id === t.holding);
      if (!hd || !inView(hd, scope)) continue;
      const cur = curOf(hd), f = t.fees || 0, tx = t.tax || 0;
      if (t.type === "buy") invested += toBase((t.units || 0) * (t.price || 0) + f + tx, cur);
      else if (t.type === "deposit") invested += toBase((t.amount || 0) + f, cur);
      else if (t.type === "sell") invested -= toBase((t.units || 0) * (t.price || 0) - f - tx, cur);
      else if (t.type === "withdraw") invested -= toBase((t.amount || 0) - f - tx, cur);
      else if ((t.type === "dividend" || t.type === "interest") && t.account) investIncome += toBase((t.amount || 0) - f - tx, cur);
    }
    // Repayments: money moved into a card or loan account.
    const debtPaid = inMonth.filter((x) => x.type === "transfer" && m.account.some((a) => a.id === x.to_account && isLiability(a) && inView(a, scope)))
      .reduce((s, x) => s + amt(x), 0);
    const spendOnly = spent - byGroup.savings;
    byGroup.savings += goalTransfers + Math.max(0, invested);
    return { key, inMonth, income, spent, spendOnly, together, saved: byGroup.savings, invested, investIncome, debtPaid,
      net: income - spent, byCat, byBudget, potSpend, byGroup, rate: income > 0 ? (income - spendOnly) / income : null };
  }

  // Net worth at the end of a month ("YYYY-MM"), from opening balances plus every
  // dated record up to then. Investments use today's prices (no price history).
  function netWorthAt(m, key, scope = ctx.scope()) {
    const [y, mo] = key.split("-").map(Number);
    const end = dayKey(new Date(y, mo, 0));
    // Opening balances count from the start (we don't know what they were before).
    const accs = m.account.filter((a) => inView(a, scope) && !a.archived);
    let cash = 0, debts = 0;
    for (const a of accs) {
      if (isLiability(a)) {
        const st = a.balance_from === "schedule" ? loanStatus(a, end, debtPayments(m, a).filter((x) => x.extra && txDay(x) <= end).reduce((t, x) => t + x.value, 0)) : null;
        debts += toBase(st ? st.outstanding : Math.max(0, -accountBalance(m, a, end)), curOf(a));
      } else cash += toBase(accountBalance(m, a, end), curOf(a));
    }
    const invest = portfolio(m, end, scope).value;
    const things = assetsTotal(m, scope, end);
    return { key, cash, invest, things, debts, net: cash + invest + things - debts };
  }

  // Average monthly spending over the last `n` complete months (falls back to this month).
  function avgSpend(m, n = 3) {
    const months = lastMonths(n, shiftMonth(monthKey(), -1)).map((k) => monthStats(m, k).spendOnly).filter((v) => v > 0);
    return months.length ? months.reduce((a, b) => a + b, 0) / months.length : monthStats(m, monthKey()).spendOnly;
  }

  // ── recurring ──────────────────────────────────────────────────────────────
  const PER_MONTH = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };
  // Kinds of repeating item: a bill (expense), income, or a transfer that moves
  // money between accounts, on its own date or on an income's payday.
  const isBill = (r) => (r.type || "expense") === "expense";
  const isAutoTransfer = (r) => r.type === "transfer";
  const paydayOf = (m, r) => (r.after ? m.recurring.find((x) => x.id === r.after) || null : null);
  // A transfer's amount per run, in its currency: fixed, or a share of its payday income.
  function setAsideAmount(m, r) {
    const inc = paydayOf(m, r);
    if (r.percent && inc) return { amount: Math.round((inc.amount || 0) * r.percent) / 100, currency: inc.currency || ctx.fx.base };
    return { amount: r.amount || 0, currency: r.currency || ctx.fx.base };
  }
  // When it next runs: on payday transfers, the income's next payday.
  const nextRun = (m, r) => (r.after ? paydayOf(m, r)?.next || null : r.next);
  const isActiveTransfer = (m, r) => isAutoTransfer(r) && r.active !== false && (!r.after || (paydayOf(m, r) && paydayOf(m, r).active !== false));
  function monthlyCost(r, m = null) {
    if (m && isAutoTransfer(r)) {
      const { amount, currency } = setAsideAmount(m, r);
      return toBase(amount, currency) * (PER_MONTH[(paydayOf(m, r) || r).every] || 1);
    }
    return toBase(r.amount || 0, r.currency) * (PER_MONTH[r.every] || 1);
  }
  const addPeriod = (key, every) => addPeriodD(key, every);

  return { isLiability, ownerOf, inView, canEdit, isLiquid, curOf, hasRate, convert, toBase, cfgOf, categories, catInfo, txDay, isAdjustment, isSpend, amt, shareFor, earnedByMe, txInView, myShare, balance, accountBalance, itxCash, accountBase, trackOf, position, xirr, portfolio, missingRates, assetValue, assetsIn, assetsTotal, assetEquity, netWorth, loanPayment, flatToEIR, monthsBetween, addMonths, loanStatus, cardPayoff, debtPayments, debtExtras, debtSchedule, debtOwed, goalSaved, futureValue, neededMonthly, monthKey, shiftMonth, lastMonths, monthStats, netWorthAt, avgSpend, PER_MONTH, isBill, isAutoTransfer, paydayOf, setAsideAmount, nextRun, isActiveTransfer, monthlyCost, addPeriod };
}
