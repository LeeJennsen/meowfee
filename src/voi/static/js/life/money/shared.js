// life/money/shared — data loading, currencies and the arithmetic every money screen shares.
import { h, api, store, loadItems, addItem, saveItem, dayKey, fromKey, pad, money, defaultCurrency } from "../../core.js";
import { itemDay, mine } from "../common.js";

export const KINDS = ["expense", "budget", "account", "goal", "recurring", "salary", "fincfg", "holding", "itx"];

// Currencies people here are likely to use. The ECB publishes rates for all but
// the ones marked manual; those need a rate entered in Money settings.
export const CURRENCIES = ["MYR", "SGD", "IDR", "USD", "EUR", "GBP", "AUD", "NZD", "JPY", "CNY", "HKD", "KRW", "THB", "PHP", "INR", "CAD", "CHF",
  "VND", "TWD", "AED", "SAR", "BND"];
export const MANUAL_ONLY = new Set(["VND", "TWD", "AED", "SAR", "BND"]);

// [emoji, name, group]  group: needs | wants | savings | income
export const DEFAULT_CATS = [
  ["🛒", "Groceries", "needs"], ["🏠", "Rent", "needs"], ["💡", "Bills", "needs"], ["🚌", "Transport", "needs"],
  ["💊", "Health", "needs"], ["🛡️", "Insurance", "needs"], ["🏦", "Loan", "needs"], ["📚", "Education", "needs"], ["🧸", "Kids", "needs"],
  ["🧾", "Fees & charges", "needs"], ["🏛️", "Tax", "needs"],
  ["🍔", "Food", "wants"], ["🎬", "Fun", "wants"], ["🛍️", "Shopping", "wants"], ["✈️", "Travel", "wants"], ["🎁", "Gifts", "wants"],
  ["💕", "Dates", "wants"], ["📱", "Subscriptions", "wants"], ["🤲", "Charity & zakat", "wants"], ["👨‍👩‍👧", "Family support", "needs"],
  ["🐷", "Savings", "savings"], ["📈", "Investment", "savings"], ["📦", "Other", "wants"],
];
export const DEFAULT_INCOME = [["💰", "Salary", "income"], ["🎉", "Bonus", "income"], ["💸", "Side income", "income"], ["🏘️", "Rental", "income"],
  ["📈", "Dividends", "income"], ["🏦", "Interest", "income"], ["🎁", "Gift", "income"], ["↩️", "Refund", "income"], ["📦", "Other income", "income"]];

export const FEE_TYPES = [
  ["bank", "Bank / account fee"], ["card", "Card annual fee"], ["sst", "Service tax / GST / VAT on fees"], ["fx", "Currency conversion"],
  ["transfer", "Transfer / remittance fee"], ["atm", "ATM / cash withdrawal"], ["late", "Late payment / penalty"], ["interest", "Interest charged"],
  ["cash_advance", "Cash advance fee"], ["platform", "Platform / brokerage fee"], ["sales_charge", "Sales charge / load"], ["mgmt", "Management fee"],
  ["stamp", "Stamp duty"], ["legal", "Legal / notary fee"], ["processing", "Loan processing / early settlement"], ["other", "Other"],
];

export const ACCOUNT_TYPES = {
  bank: ["🏦", "Bank account", "asset", true], cash: ["💵", "Cash", "asset", true], ewallet: ["📲", "E-wallet", "asset", true],
  investment: ["📈", "Investment account", "asset", false], retirement: ["🧓", "Pension (EPF / CPF / BPJS)", "asset", false], property: ["🏡", "Property", "asset", false],
  card: ["💳", "Credit card", "liability", false], loan: ["🧾", "Loan", "liability", false], other: ["📦", "Other", "asset", false],
};
export const isLiability = (a) => ACCOUNT_TYPES[a.type]?.[2] === "liability";
export const isLiquid = (a) => !!ACCOUNT_TYPES[a.type]?.[3];

// ── currencies ─────────────────────────────────────────────────────────────
// fx.rates[X] = units of X per 1 unit of the base currency.
export const fx = { base: "USD", rates: { USD: 1 }, date: null, source: "", stale: false };
export const baseCur = () => fx.base;
export const curOf = (x) => x?.currency || fx.base;
export const hasRate = (cur) => !cur || cur === fx.base || fx.rates[cur] > 0;
export function convert(amount, from, to = fx.base) {
  from ||= fx.base; to ||= fx.base;
  if (!amount || from === to) return amount || 0;
  const rf = fx.rates[from], rt = fx.rates[to];
  if (!(rf > 0) || !(rt > 0)) return 0; // no rate: leave it out of totals (the screen says so)
  return (amount / rf) * rt;
}
export const toBase = (amount, cur) => convert(amount, cur, fx.base);
// An amount in its own currency, with the base-currency value when they differ.
export function fmt(amount, cur) {
  cur ||= fx.base;
  if (cur === fx.base) return money(amount, cur);
  return hasRate(cur) ? `${money(amount, cur)} ≈ ${money(toBase(amount, cur), fx.base)}` : `${money(amount, cur)} (no rate)`;
}

async function loadFx(cfg) {
  const base = cfg.base_currency || defaultCurrency();
  fx.base = base; store.baseCurrency = base;
  let data = null;
  try { data = await api(`/api/finance/fx?base=${base}`); } catch {}
  fx.rates = { ...(data?.rates || {}), [base]: 1 };
  for (const [k, v] of Object.entries(cfg.fx_manual || {})) if (v > 0) fx.rates[k] = v;
  fx.date = data?.date || null; fx.source = data?.source || ""; fx.stale = !!data?.stale;
}

// Official rules per country (cached) and the household's own overrides.
let countriesP = null;
export const countries = () => (countriesP ||= api("/api/finance/countries").catch((e) => { countriesP = null; throw e; }));
export const ruleState = { overrides: {}, defaults: {} };

export async function loadMoney(force = false) {
  const lists = await Promise.all(KINDS.map((k) => loadItems(k, force).catch(() => [])));
  const m = Object.fromEntries(KINDS.map((k, i) => [k, lists[i]]));
  m.cfg = cfgOf(m);
  await loadFx(m.cfg);
  ruleState.overrides = m.cfg.rules || {};
  try { for (const c of await countries()) ruleState.defaults[c.code] = c.default_year; } catch {}
  return m;
}

// ── settings (one shared document) ─────────────────────────────────────────
const CFG_DEFAULTS = { categories: [], fields: [], plan: "50/30/20", plan_custom: {}, emergency_months: 6, inflation: 0.025,
  base_currency: null, fx_manual: {}, fx_markup: 0.02, fee_watch: [], rules: {},
  default_return: 5, salary_growth: 3, card_rate: 18 };
export function cfgOf(m) {
  const doc = [...(m.fincfg || [])].sort((a, b) => a.created_at - b.created_at)[0];
  return { ...CFG_DEFAULTS, ...(doc || {}) };
}
export async function saveCfg(m, patchData) {
  const doc = [...(m.fincfg || [])].sort((a, b) => a.created_at - b.created_at)[0];
  return doc ? saveItem("fincfg", doc.id, patchData) : addItem("fincfg", { ...CFG_DEFAULTS, base_currency: fx.base, ...patchData });
}

// ── categories ─────────────────────────────────────────────────────────────
export function categories(m, type = "expense") {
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
export function catInfo(m, name) {
  return [...categories(m, "expense"), ...categories(m, "income")].find((c) => c.name === name) || { emoji: "📦", name: name || "Other", group: "wants" };
}

// ── shares & balances (all in the base currency unless noted) ──────────────
export const txDay = (x) => x.date || itemDay(x);
export const isSpend = (x) => (x.type || "expense") === "expense";
export const amt = (x) => toBase(x.amount || 0, x.currency);
// What an expense cost *me*, in the base currency.
export function myShare(x) {
  const a = amt(x);
  if (x.split === "shared") return a / 2;
  if (x.split === "for_partner") return mine(x) ? 0 : a;
  return mine(x) ? a : 0;
}
// Positive = partner owes me (base currency).
export function balance(list) {
  let b = 0;
  for (const x of list) {
    const a = amt(x), sign = mine(x) ? 1 : -1;
    if (x.type === "settle") {
      const payerIsMe = mine(x) ? x.payer !== "partner" : x.payer === "partner";
      b += payerIsMe ? a : -a;
    } else if (x.type === "income" || x.type === "transfer") continue;
    else if (x.split === "shared") b += sign * a / 2;
    else if (x.split === "for_partner") b += sign * a;
  }
  return Math.round(b * 100) / 100;
}
// Balance in the account's own currency.
export function accountBalance(m, acc) {
  const ac = curOf(acc);
  let b = acc.opening || 0;
  for (const x of m.expense) {
    const a = convert(x.amount || 0, curOf(x), ac);
    if (x.account === acc.id) b += x.type === "income" ? a : x.type === "settle" ? 0 : -a;
    if (x.type === "transfer" && x.to_account === acc.id) b += a;
  }
  return Math.round(b * 100) / 100;
}
export const accountBase = (m, a) => toBase(isLiability(a) ? -debtOwed(m, a) : accountBalance(m, a), curOf(a));

// ── investments ────────────────────────────────────────────────────────────
// Everything about one holding, in its own currency.
export function position(m, hd) {
  const txs = m.itx.filter((t) => t.holding === hd.id).sort((a, b) => a.date.localeCompare(b.date) || a.created_at - b.created_at);
  let units = 0, cost = 0, realized = 0, income = 0, fees = 0, taxes = 0, invested = 0;
  const flows = []; // for XIRR: money out (−) and in (+)
  for (const t of txs) {
    const f = t.fees || 0, tx = t.tax || 0;
    fees += f; taxes += tx;
    if (t.type === "buy") { const c = t.units * t.price + f + tx; units += t.units; cost += c; invested += c; flows.push([t.date, -c]); }
    else if (t.type === "sell" && units > 0) {
      const avg = cost / units, sold = Math.min(t.units, units), proceeds = sold * t.price - f - tx;
      realized += proceeds - avg * sold; cost -= avg * sold; units -= sold; flows.push([t.date, proceeds]);
    } else if (t.type === "dividend" || t.type === "interest") { const net = (t.amount || 0) - tx - f; income += net; flows.push([t.date, net]); }
    else if (t.type === "fee") { fees += t.amount || 0; flows.push([t.date, -(t.amount || 0)]); }
    else if (t.type === "tax") { taxes += t.amount || 0; flows.push([t.date, -(t.amount || 0)]); }
    else if (t.type === "split" && t.ratio) units *= t.ratio;
  }
  // Fixed deposits / bonds without a market price: principal plus interest accrued so far.
  let price = hd.price || 0;
  if (!price && hd.rate && units > 0 && txs.length) {
    const years = Math.max(0, (Date.now() - fromKey(txs[0].date)) / (365.25 * 864e5));
    const end = hd.maturity ? Math.min(years, (fromKey(hd.maturity) - fromKey(txs[0].date)) / (365.25 * 864e5)) : years;
    price = (cost / units) * (1 + (hd.rate / 100) * end);
  }
  const value = units * price;
  const unrealized = value - cost;
  if (value > 0) flows.push([dayKey(), value]);
  return { txs, units, cost, value, price, unrealized, realized, income, fees, taxes, invested,
    gain: unrealized + realized + income, annualFee: value * (hd.fee_rate || 0) / 100, xirr: xirr(flows) };
}

// Money-weighted annual return from dated cash flows (Newton's method).
export function xirr(flows) {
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

export function portfolio(m) {
  const rows = m.holding.filter((hd) => mine(hd) && !hd.archived).map((hd) => ({ hd, p: position(m, hd), cur: curOf(hd) }));
  const sum = (f) => rows.reduce((s, r) => s + toBase(f(r.p), r.cur), 0);
  return { rows, value: sum((p) => p.value), cost: sum((p) => p.cost), unrealized: sum((p) => p.unrealized), realized: sum((p) => p.realized),
    income: sum((p) => p.income), fees: sum((p) => p.fees), taxes: sum((p) => p.taxes), annualFee: sum((p) => p.annualFee) };
}

export function netWorth(m) {
  const accs = m.account.filter((a) => mine(a) && !a.archived);
  const assets = accs.filter((a) => !isLiability(a)).reduce((s, a) => s + accountBase(m, a), 0);
  const debts = accs.filter(isLiability).reduce((s, a) => s + accountBase(m, a), 0);
  const invest = portfolio(m).value;
  return { assets: assets + invest, investments: invest, debts, net: assets + invest + debts, liquid: accs.filter(isLiquid).reduce((s, a) => s + accountBase(m, a), 0) };
}

// ── loans ──────────────────────────────────────────────────────────────────
// Monthly payment on a reducing-balance loan (EIR).
export function loanPayment(principal, annual, months) {
  const r = annual / 100 / 12;
  return months <= 0 ? principal : r ? (principal * r) / (1 - (1 + r) ** -months) : principal / months;
}
// The EIR that a flat-rate loan really costs (monthly IRR × 12), in %.
export function flatToEIR(flat, years) {
  const n = Math.round(years * 12), pmt = (1 + (flat / 100) * years) / n;
  let lo = 0, hi = 1;
  for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2; (loanPayment(1, mid * 1200, n) > pmt ? (hi = mid) : (lo = mid)); }
  return lo * 1200;
}
export const monthsBetween = (a, b) => (fromKey(b).getFullYear() - fromKey(a).getFullYear()) * 12 + fromKey(b).getMonth() - fromKey(a).getMonth();
export const addMonths = (key, n) => { const d = fromKey(key); d.setMonth(d.getMonth() + n); return dayKey(d); };

// Where a loan stands today from its terms: principal, rate, tenure, start date and method.
//   reducing: interest on what's still owed (all loans; Malaysian hire purchase since 1 June 2026)
//   flat:     legacy hire purchase: interest on the original amount, Rule of 78 on early settlement
// `extra`: prepayments on top of the instalments (in the loan's currency).
export function loanStatus(a, today = dayKey(), extra = 0) {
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
export function cardPayoff(bal, rate, { pct = 0.05, floor = 50, fixed = 0 } = {}) {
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
export function debtPayments(m, a) {
  const ac = curOf(a);
  return m.expense.filter((x) => x.type === "transfer" && x.to_account === a.id)
    .map((x) => ({ ...x, value: convert(x.amount || 0, curOf(x), ac) }))
    .sort((x, y) => txDay(y).localeCompare(txDay(x)) || (y.created_at || 0) - (x.created_at || 0));
}
// Schedule-based loans: only payments marked "extra" change the balance (the
// regular instalments are already in the schedule).
export const debtExtras = (m, a) => debtPayments(m, a).filter((x) => x.extra).reduce((s, x) => s + x.value, 0);
export const debtSchedule = (m, a) => (a.balance_from === "schedule" ? loanStatus(a, dayKey(), debtExtras(m, a)) : null);
// A debt's balance owed today (positive): from its schedule if you chose that,
// else what you said you owe minus the payments you've recorded.
export function debtOwed(m, a) {
  const st = debtSchedule(m, a);
  return st ? st.outstanding : Math.max(0, -accountBalance(m, a));
}

// ── goals ──────────────────────────────────────────────────────────────────
// What's set aside for a goal, in the goal's currency.
export function goalSaved(m, g) {
  const gc = curOf(g);
  let s = g.saved || 0;
  for (const x of m.expense) if (x.goal === g.id) s += (x.type === "income" ? -1 : 1) * convert(x.amount || 0, curOf(x), gc);
  for (const id of g.accounts || []) { const a = m.account.find((x) => x.id === id); if (a) s += convert(accountBalance(m, a), curOf(a), gc); }
  for (const id of g.holdings || []) { const hd = m.holding.find((x) => x.id === id); if (hd) s += convert(position(m, hd).value, curOf(hd), gc); }
  return s;
}
// Future value of `pv` now plus `pmt` each month for `months` at `annual` % a year.
export function futureValue(pv, pmt, annual, months) {
  const r = annual / 100 / 12;
  if (!r) return pv + pmt * months;
  return pv * (1 + r) ** months + pmt * (((1 + r) ** months - 1) / r);
}
// Monthly amount needed to grow `pv` into `target` in `months`.
export function neededMonthly(target, pv, annual, months) {
  if (months <= 0) return Math.max(0, target - pv);
  const r = annual / 100 / 12;
  const left = target - pv * (1 + r) ** months;
  if (left <= 0) return 0;
  return r ? (left * r) / ((1 + r) ** months - 1) : left / months;
}

// ── months ─────────────────────────────────────────────────────────────────
export const monthKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export function shiftMonth(key, n) { const [y, mo] = key.split("-").map(Number); return monthKey(new Date(y, mo - 1 + n, 1)); }
export const monthLabel = (key, opts = { month: "long", year: "numeric" }) => { const [y, mo] = key.split("-").map(Number); return new Date(y, mo - 1).toLocaleDateString([], opts); };
export function lastMonths(n, end = monthKey()) { return Array.from({ length: n }, (_, i) => shiftMonth(end, i - n + 1)); }

// Everything the screens need about one month, from my point of view, in the base currency.
//   spent     — my share of every expense
//   spendOnly — the same, minus money moved into savings/investment categories
//   saved     — savings-category spending + transfers into goals
//   rate      — savings rate: (income − spendOnly) / income
export function monthStats(m, key) {
  const inMonth = m.expense.filter((x) => txDay(x).startsWith(key));
  const spendTx = inMonth.filter(isSpend);
  const income = inMonth.filter((x) => x.type === "income" && mine(x)).reduce((s, x) => s + amt(x), 0);
  const byCat = {}, byGroup = { needs: 0, wants: 0, savings: 0 };
  let spent = 0, together = 0;
  for (const x of spendTx) {
    const c = x.cat || "Other", share = myShare(x), g = catInfo(m, c).group;
    byCat[c] = (byCat[c] || 0) + amt(x);
    byGroup[g === "savings" ? "savings" : g === "needs" ? "needs" : "wants"] += share;
    spent += share; together += amt(x);
  }
  const goalTransfers = inMonth.filter((x) => x.type === "transfer" && x.goal && mine(x)).reduce((s, x) => s + amt(x), 0);
  const spendOnly = spent - byGroup.savings;
  byGroup.savings += goalTransfers;
  return { key, inMonth, income, spent, spendOnly, together, saved: byGroup.savings, net: income - spent, byCat, byGroup,
    rate: income > 0 ? (income - spendOnly) / income : null };
}

export async function monthSpend() {
  const ex = await loadItems("expense");
  const k = dayKey().slice(0, 7);
  return ex.filter((x) => isSpend(x) && mine(x) && txDay(x).startsWith(k)).reduce((s, x) => s + myShare(x), 0);
}

// Average monthly spending over the last `n` complete months (falls back to this month).
export function avgSpend(m, n = 3) {
  const months = lastMonths(n, shiftMonth(monthKey(), -1)).map((k) => monthStats(m, k).spendOnly).filter((v) => v > 0);
  return months.length ? months.reduce((a, b) => a + b, 0) / months.length : monthStats(m, monthKey()).spendOnly;
}

// ── recurring ──────────────────────────────────────────────────────────────
export const PER_MONTH = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };
export const monthlyCost = (r) => toBase(r.amount || 0, r.currency) * (PER_MONTH[r.every] || 1);
export function addPeriod(key, every) {
  const d = fromKey(key);
  if (every === "weekly") d.setDate(d.getDate() + 7);
  else d.setMonth(d.getMonth() + ({ monthly: 1, quarterly: 3, yearly: 12 }[every] || 1));
  return dayKey(d);
}

// ── salary ─────────────────────────────────────────────────────────────────
export const mySalary = (m) => m.salary.find((s) => s.user_id === store.me.id);
export const partnerSalary = (m) => m.salary.find((s) => s.user_id !== store.me.id);
const payCache = new Map();
export const taxYearOf = (s, country = s?.country || "MY") => s?.tax_year || ruleState.defaults[country] || null;
export function payBody(s, country = s?.country || "MY") {
  const year = taxYearOf(s, country);
  return { year, overrides: ruleState.overrides?.[country]?.[year] || {}, lindung: s.lindung !== false, tp1: !!s.tp1, basic: s.basic || 0, allowances: s.allowances || [], bonus: s.bonus || 0, other_income: s.other_income || 0, age: s.age || 30,
    resident: s.resident !== false, epf_rate: s.epf_rate ?? null, reliefs: s.reliefs || {}, zakat: s.zakat || 0, citizen: s.citizen !== false,
    married: !!s.married, dependents: s.dependents || 0, jkk_rate: s.jkk_rate ?? 0.0024, rebate_rate: s.rebate_rate || 0, rebate_cap: s.rebate_cap || 0,
    custom: s.custom || {} };
}
export async function payroll(s, country = s?.country || "MY") {
  if (!s) return null;
  const body = payBody(s, country);
  const key = country + JSON.stringify(body);
  if (!payCache.has(key)) payCache.set(key, api(`/api/finance/payroll/${country.toLowerCase()}`, { method: "POST", body }).catch((e) => { payCache.delete(key); throw e; }));
  return payCache.get(key);
}
// Monthly take-home of a payroll result, in the base currency (tax set aside where it isn't withheld).
export const takeHomeBase = (r) => (r ? toBase(r.monthly.net - (r.monthly.tax_reserve || 0), r.currency) : 0);

// ── formatting ─────────────────────────────────────────────────────────────
export const pct = (v, d = 0) => (v == null || !isFinite(v) ? "—" : `${(v * 100).toFixed(d)}%`);
export const rm = (v, cur = "MYR") => money(v, cur);
// Long figures (millions, rupiah) get a smaller size so they never spill out of the box.
export const kpi = (label, value, opts = {}) => h("div.kpi" + (opts.tone ? "." + opts.tone : "") + (String(value).length > 15 ? ".xlong" : String(value).length > 10 ? ".long" : ""),
  h("small", label), h("b", value), opts.sub ? h("span", opts.sub) : null);
export const pill = (text, tone = "") => h("span.mpill" + (tone ? "." + tone : ""), text);
export const currencySelect = (value, opts = {}) => h("select", { name: opts.name || "currency", "aria-label": "Currency" },
  CURRENCIES.map((c) => h("option", { value: c, selected: (value || fx.base) === c }, c + (c === fx.base ? " (base)" : ""))));
export const currencyOptions = () => CURRENCIES.map((c) => [c, c + (c === fx.base ? " (base)" : "")]);
