// life/money/shared — data loading, currencies and the arithmetic every money screen shares.
import { h, api, store, loadItems, addItem, saveItem, dayKey, fromKey, pad, money, defaultCurrency } from "../../core.js";
import { itemDay, mine } from "../common.js";
import { kicon, glyph } from "../../ui/kit.js";

export const KINDS = ["expense", "budget", "account", "goal", "recurring", "salary", "fincfg", "holding", "itx", "asset", "watch", "envelope", "moneydate"];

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
  ["🐷", "Savings", "savings"], ["📈", "Investment", "savings"], ["↔️", "Transfer", "wants"], ["📦", "Other", "wants"],
];
export const DEFAULT_INCOME = [["💰", "Salary", "income"], ["🎉", "Bonus", "income"], ["💸", "Side income", "income"], ["🏘️", "Rental", "income"],
  ["📈", "Dividends", "income"], ["🏦", "Interest", "income"], ["🎁", "Gift", "income"], ["↩️", "Refund", "income"], ["↔️", "Transfer", "income"], ["📦", "Other income", "income"]];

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

// ── whose is it ────────────────────────────────────────────────────────────
// Accounts, debts, investments and goals each belong to one of three owners:
//   "me"      — mine (private to me, or visible to my partner)
//   "partner" — my partner's, which they chose to let me see
//   "ours"    — shared / joint: both of ours, counted once
// The partner's *private* things never reach this device at all.
export const ownerOf = (x) => (x.joint ? "ours" : mine(x) ? "me" : "partner");
export const sharingOf = (x) => (x.joint ? "joint" : x.private ? "private" : "visible");
// What the Money screens are showing: "all" | "me" | "ours" | "partner".
export const view = { scope: "all" };
export const inView = (x, scope = view.scope) => scope === "all" || ownerOf(x) === scope;
// Mine and joint things can be changed here; the partner's are view-only.
export const canEdit = (x) => mine(x) || !!x.joint;
// Fields to save for a sharing choice ("private" | "visible" | "joint").
export const sharingFields = (choice) => ({ private: choice === "private", joint: choice === "joint" });
// A record touching a shared or visible account must be visible too, or the
// two of you would see different balances. Private only if every linked
// account is private (and `fallback` when nothing is linked).
export function linkPrivate(m, ids, fallback = true) {
  const accs = ids.filter((id) => id != null && id !== "").map((id) => m.account.find((a) => a.id === Number(id))).filter(Boolean);
  if (accs.some((a) => !a.private || a.joint)) return false;
  return accs.length ? true : fallback;
}
// When an account stops being private, the records on it must be visible
// too (only mine can be changed; the partner's were never hidden from it).
export async function revealLinked(m, accountId) {
  let n = 0;
  for (const x of m.expense) {
    if (mine(x) && x.private && (x.account === accountId || x.to_account === accountId)) { await saveItem("expense", x.id, { private: false }).catch(() => {}); n++; }
  }
  for (const t of m.itx || []) {
    if (mine(t) && t.private && t.account === accountId) { await saveItem("itx", t.id, { private: false }).catch(() => {}); n++; }
  }
  return n;
}
// A small badge saying whose something is.
export function ownerPill(x) {
  if (!store.partner) return null;   // on your own, everything is yours: no tag
  const p = store.partner.display_name || "Partner";
  const [text, tone] = x.joint ? ["Ours", "ours"] : mine(x) ? (x.private ? ["Mine", "me"] : [`Mine · ${p} can see`, "me"]) : [`${p}'s`, "partner"];
  return h("span.owner-pill." + tone, mine(x) && x.private && !x.joint ? [glyph("lock"), " "] : null, text);
}
// The "who is it for" choice on a form. Only the owner can change it (the
// server enforces that too); for anyone else it just explains.
export function sharingField(x = {}, fallback = "private") {
  const p = store.partner?.display_name || "your partner";
  if (x.id && !mine(x)) return { type: "section", label: x.joint ? `Shared by both of you` : `Belongs to ${p}` };
  // Adding something while looking at "Ours" starts it as shared.
  if (!x.id && view.scope === "ours") fallback = "joint";
  return { name: "sharing", label: "Who is it for", type: "chips", value: x.id ? sharingOf(x) : fallback,
    options: [["private", "Just me"], ["visible", `Mine, ${p} can see`], ["joint", "Shared (ours)"]] };
}
// Turn the form's choice into fields to save (only when the owner chose).
export const applySharing = (out, d, x = {}) => (d.sharing && (!x.id || mine(x)) ? Object.assign(out, sharingFields(d.sharing)) : out);
export function viewLabel(scope = view.scope) {
  const p = store.partner?.display_name || "Partner";
  return { all: "Everything", me: "Mine", ours: "Ours", partner: `${p}'s` }[scope];
}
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

// Live market rates by default (ECB's daily rates fill gaps and are the
// fallback); your own rates always win. Returns true if any rate moved.
export async function loadFx(cfg, { force = false } = {}) {
  const base = cfg.base_currency || defaultCurrency();
  const live = cfg.fx_live === false ? 0 : 1;
  // Rates move every few minutes at most: don't ask again on every screen change.
  if (!force && fx.base === base && fx.mode === live && Date.now() - (fx.checked || 0) < 60_000) {
    for (const [k, v] of Object.entries(cfg.fx_manual || {})) if (v > 0) fx.rates[k] = v;
    return false;
  }
  fx.base = base; store.baseCurrency = base; fx.mode = live;
  let data = null;
  try { data = await api(`/api/finance/fx?base=${base}&live=${cfg.fx_live === false ? 0 : 1}`); } catch {}
  const before = JSON.stringify(fx.rates);
  fx.rates = { ...(data?.rates || {}), [base]: 1 };
  for (const [k, v] of Object.entries(cfg.fx_manual || {})) if (v > 0) fx.rates[k] = v;
  fx.date = data?.date || null; fx.source = data?.source || ""; fx.stale = !!data?.stale; fx.live = data?.live || 0;
  fx.checked = Date.now();
  return before !== JSON.stringify(fx.rates);
}

// ── live market prices ─────────────────────────────────────────────────────
// Latest quotes by symbol, refreshed about once a minute while Money is open.
export const market = { quotes: {}, checked: 0, on: true };
// Some exchanges quote in minor units: London in pence (GBp), Tel Aviv in agorot (ILA), Johannesburg in cents (ZAc).
const MINOR = { GBp: ["GBP", 100], GBX: ["GBP", 100], ILA: ["ILS", 100], ZAc: ["ZAR", 100] };
export function quotePrice(q, wantCur) {
  if (!q || !(q.price > 0) || q.unknown) return null;
  let p = q.price, cur = q.currency;
  if (MINOR[cur]) { p /= MINOR[cur][1]; cur = MINOR[cur][0]; }
  if (!wantCur || !cur || cur === wantCur) return p;
  const v = convert(p, cur, wantCur);
  return v > 0 ? v : null;
}
// A holding's live price in its own currency, if it has a ticker the market knows.
export function livePrice(hd) {
  if (!hd?.symbol || hd.track === "value") return null;
  return quotePrice(market.quotes[hd.symbol.toUpperCase()], curOf(hd));
}
export async function loadQuotes(symbols) {
  const list = [...new Set(symbols.filter(Boolean).map((x) => x.toUpperCase()))].slice(0, 60);
  if (!list.length) return false;
  // The server caches for a minute; don't ask again sooner for the same prices.
  if (list.every((x) => market.quotes[x] && Date.now() - (market.quotes[x]._at || 0) < 45_000)) return false;
  let data = null;
  try { data = await api(`/api/market/quotes?s=${encodeURIComponent(list.join(","))}`); } catch { return false; }
  market.on = data.on !== false;
  let changed = false;
  for (const [k, q] of Object.entries(data.quotes || {})) {
    if (market.quotes[k]?.price !== q.price) changed = true;
    market.quotes[k] = { ...q, _at: Date.now() };
  }
  market.checked = Date.now();
  return changed;
}

// Official rules per country (cached) and the household's own overrides.
let countriesP = null;
export const countries = () => (countriesP ||= api("/api/finance/countries").catch((e) => { countriesP = null; throw e; }));
export const ruleState = { overrides: {}, defaults: {}, official: {}, feedVersion: 0, catalogue: {} };
// The numbers a calculation uses: rule updates you applied, then your own changes on top.
export const deepMerge = (a, b) => {
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b || {})) out[k] = v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object" && !Array.isArray(out[k]) ? deepMerge(out[k], v) : v;
  return out;
};
export const effectiveOverrides = (country, year) => deepMerge(ruleState.official?.[country]?.[year], ruleState.overrides?.[country]?.[year]);

export async function loadMoney(force = false) {
  const lists = await Promise.all(KINDS.map((k) => loadItems(k, force).catch(() => [])));
  const m = Object.fromEntries(KINDS.map((k, i) => [k, lists[i]]));
  m.cfg = cfgOf(m);
  await loadFx(m.cfg);
  ruleState.overrides = m.cfg.rules || {};
  ruleState.official = m.cfg.rules_official || {};
  ruleState.feedVersion = m.cfg.rules_feed_version || 0;
  try { for (const c of await countries()) { ruleState.defaults[c.code] = c.default_year; ruleState.catalogue[c.code] = c.reliefs || []; } } catch {}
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
  if ("base_currency" in patchData || "fx_manual" in patchData || "fx_live" in patchData) fx.checked = 0; // fetch rates again with the new settings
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
// "Update balance" corrections move a balance but aren't real spending/income.
export const isAdjustment = (x) => (x.tags || []).includes("adjustment");
export const isSpend = (x) => (x.type || "expense") === "expense" && !isAdjustment(x);
export const amt = (x) => toBase(x.amount || 0, x.currency);
// What an expense cost each view, in the base currency. "all" = the whole
// household; "ours" = shared (50/50) spending in full.
export function shareFor(x, scope = view.scope) {
  const a = amt(x);
  if (scope === "all") return a;
  if (scope === "ours") return x.split === "shared" ? a : 0;
  if (scope === "me") return myShare(x);
  // partner
  if (x.split === "shared") return a / 2;
  if (x.split === "for_partner") return mine(x) ? a : 0;
  return mine(x) ? 0 : a;
}
// Who earned a piece of income: the person who recorded it, unless they
// recorded it for their partner (earner "partner", relative to the author).
export const earnedByMe = (x) => (x.earner === "partner" ? !mine(x) : mine(x));
export function earnerName(x) {
  return earnedByMe(x) ? "You" : store.partner?.display_name || "Partner";
}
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
export function txInView(m, x, scope = view.scope) {
  if (scope === "all") return true;
  if (isAdjustment(x) || x.type === "transfer" || x.type === "settle") {
    const acc = m.account.find((a) => a.id === x.account) || m.account.find((a) => a.id === x.to_account);
    if (acc) return inView(acc, scope);
    return scope === "ours" ? x.split === "shared" : scope === "me" ? mine(x) : !mine(x);
  }
  if (x.type === "income") return incomeFor(m, x, scope) > 0 || (scope === "me" ? earnedByMe(x) : scope === "partner" ? !earnedByMe(x) : false);
  if (scope === "ours") return x.split === "shared";
  if (x.split === "shared") return true;
  if (x.split === "for_partner") return scope === "me" ? !mine(x) : mine(x);
  return scope === "me" ? mine(x) : !mine(x);
}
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
// Balance in the account's own currency (optionally as of the end of `until`).
// Money moved into or out of investments from this account counts too.
export function accountBalance(m, acc, until = null) {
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
export function itxCash(t) {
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
export const accountBase = (m, a) => toBase(isLiability(a) ? -debtOwed(m, a) : accountBalance(m, a), curOf(a));

// ── investments ────────────────────────────────────────────────────────────
// [emoji, label, how it's usually tracked]. "units" = units × price (shares,
// ETFs, crypto); "value" = just money in, money out and what it's worth now
// (FD, EPF, a broker / fund-manager account, property).
export const ASSETS = {
  stock: ["📊", "Shares", "units"], etf: ["🧺", "ETF / index fund", "units"], fund: ["🏛️", "Unit trust / mutual fund", "units"],
  managed: ["🤝", "Broker / fund manager / robo account", "value"], fd: ["🏦", "Fixed deposit", "value"],
  pension: ["🧓", "EPF / CPF / pension / ASB", "value"], bond: ["📜", "Bond / sukuk", "value"], reit: ["🏢", "REIT", "units"],
  gold: ["🪙", "Gold", "units"], crypto: ["🪙", "Crypto", "units"], property: ["🏡", "Property", "value"],
  cash: ["💵", "Money market / cash fund", "value"], other: ["📦", "Other", "value"],
};
// Holdings recorded before value tracking existed (buys with units) stay on units.
export const trackOf = (hd, m = null) => hd.track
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
export function position(m, hd, until = null) {
  const today = dayKey(), end = until && until < today ? until : today;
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
  let price = (end === today ? livePrice(hd) : null) ?? (hd.price || 0);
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

export function portfolio(m, until = null, scope = view.scope) {
  const rows = m.holding.filter((hd) => inView(hd, scope) && !hd.archived).map((hd) => ({ hd, p: position(m, hd, until), cur: curOf(hd) }));
  const sum = (f) => rows.reduce((s, r) => s + toBase(f(r.p), r.cur), 0);
  return { rows, value: sum((p) => p.value), cost: sum((p) => p.cost), unrealized: sum((p) => p.unrealized), realized: sum((p) => p.realized),
    income: sum((p) => p.income), fees: sum((p) => p.fees), taxes: sum((p) => p.taxes), annualFee: sum((p) => p.annualFee),
    gain: sum((p) => p.gain), unpriced: [...new Set(rows.filter((r) => !hasRate(r.cur)).map((r) => r.cur))] };
}

// Currencies in use that have no exchange rate: they can't be added into
// totals, so every screen says so instead of quietly counting them as 0.
export function missingRates(m) {
  const used = [
    ...m.account.filter((a) => inView(a) && !a.archived).map(curOf),
    ...m.holding.filter((hd) => inView(hd) && !hd.archived).map(curOf),
    ...(m.asset || []).filter((x) => inView(x) && !x.sold).map(curOf),
    ...m.expense.map(curOf), ...(m.goal || []).map(curOf),
  ];
  return [...new Set(used)].filter((c) => !hasRate(c));
}

// ── things you own (home, car, land, jewellery…) ───────────────────────────
// [emoji, label, typical yearly change %]. Cars lose roughly 15% a year in
// Malaysia; homes and land have tended to gain a few % (they can also fall).
export const ASSET_TYPES = {
  home: ["🏡", "Home / property", 3], car: ["🚗", "Car", -15], motorbike: ["🏍️", "Motorbike", -15], land: ["🌳", "Land", 4],
  jewellery: ["💍", "Jewellery / watches", 0], electronics: ["💻", "Electronics / gadgets", -25], other: ["📦", "Something else", 0],
};
// What it's worth on `at` (its own currency): the latest anchor on or before
// that date — the purchase, or a valuation you entered — grown or shrunk at
// its yearly rate. Zero before it was bought and after it was sold.
export function assetValue(x, at = dayKey()) {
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
export const assetsIn = (m, scope = view.scope) => (m.asset || []).filter((x) => inView(x, scope) && !x.sold);
export const assetsTotal = (m, scope = view.scope, at = dayKey()) =>
  (m.asset || []).filter((x) => inView(x, scope)).reduce((t, x) => t + toBase(assetValue(x, at), curOf(x)), 0);
// Value minus the loan secured on it, and loan-to-value, in the asset's currency.
export function assetEquity(m, x) {
  const value = assetValue(x), loanAcc = x.loan ? m.account.find((a) => a.id === x.loan) : null;
  const owed = loanAcc ? convert(debtOwed(m, loanAcc), curOf(loanAcc), curOf(x)) : 0;
  return { value, owed, equity: value - owed, ltv: value > 0 && owed ? owed / value : null, loan: loanAcc };
}

export function netWorth(m, scope = view.scope) {
  const accs = m.account.filter((a) => inView(a, scope) && !a.archived);
  const assets = accs.filter((a) => !isLiability(a)).reduce((s, a) => s + accountBase(m, a), 0);
  const debts = accs.filter(isLiability).reduce((s, a) => s + accountBase(m, a), 0);
  const invest = portfolio(m, null, scope).value;
  const things = assetsTotal(m, scope);
  return { assets: assets + invest + things, investments: invest, things, debts, net: assets + invest + things + debts, liquid: accs.filter(isLiquid).reduce((s, a) => s + accountBase(m, a), 0) };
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
// Everything about one month for a view ("all" | "me" | "ours" | "partner"),
// in the base currency:
//   spent     — that view's share of every expense (household total for "all")
//   spendOnly — the same, minus money moved into savings categories
//   saved     — savings-category spending + goal transfers + money invested
//   rate      — savings rate: (income − spendOnly) / income
export function monthStats(m, key, scope = view.scope) {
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
  const goalTransfers = inMonth.filter((x) => x.type === "transfer" && x.goal && (goalOf(x) ? inView(goalOf(x), scope) : mine(x) || scope === "all"))
    .reduce((s, x) => s + amt(x), 0);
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
    net: income - spent, byCat, byGroup, rate: income > 0 ? (income - spendOnly) / income : null };
}

// Net worth at the end of a month ("YYYY-MM"), from opening balances plus every
// dated record up to then. Investments use today's prices (no price history).
export function netWorthAt(m, key, scope = view.scope) {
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

/**
 * Spending between two days ("YYYY-MM-DD", both included), counted exactly the way Money
 * counts it: real spending only (no transfers, no balance adjustments), each in its own
 * currency converted to the household's base currency, and each person's share (half of
 * what's shared). Loads the base currency and rates first, so Home and Insights never add
 * up rupiah as ringgit. -> { me, partner, base }
 */
export async function spendBetween(from, to) {
  const [ex, cfgs] = await Promise.all([loadItems("expense"), loadItems("fincfg").catch(() => [])]);
  await loadFx(cfgOf({ fincfg: cfgs }));
  const xs = ex.filter((x) => isSpend(x) && txDay(x) >= from && txDay(x) <= to);
  return { me: xs.reduce((s, x) => s + myShare(x), 0), partner: xs.reduce((s, x) => s + shareFor(x, "partner"), 0), base: fx.base };
}
export async function monthSpend() {
  // My share of everything this month, including my half of what my partner paid.
  const k = dayKey().slice(0, 7);
  return (await spendBetween(`${k}-01`, `${k}-31`)).me;
}

// Average monthly spending over the last `n` complete months (falls back to this month).
export function avgSpend(m, n = 3) {
  const months = lastMonths(n, shiftMonth(monthKey(), -1)).map((k) => monthStats(m, k).spendOnly).filter((v) => v > 0);
  return months.length ? months.reduce((a, b) => a + b, 0) / months.length : monthStats(m, monthKey()).spendOnly;
}

// ── recurring ──────────────────────────────────────────────────────────────
export const PER_MONTH = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };
// Kinds of repeating item: a bill (expense), income, or a transfer that moves
// money between accounts, on its own date or on an income's payday.
export const isBill = (r) => (r.type || "expense") === "expense";
export const isAutoTransfer = (r) => r.type === "transfer";
export const paydayOf = (m, r) => (r.after ? m.recurring.find((x) => x.id === r.after) || null : null);
// A transfer's amount per run, in its currency: fixed, or a share of its payday income.
export function setAsideAmount(m, r) {
  const inc = paydayOf(m, r);
  if (r.percent && inc) return { amount: Math.round((inc.amount || 0) * r.percent) / 100, currency: inc.currency || fx.base };
  return { amount: r.amount || 0, currency: r.currency || fx.base };
}
// When it next runs: on payday transfers, the income's next payday.
export const nextRun = (m, r) => (r.after ? paydayOf(m, r)?.next || null : r.next);
export const isActiveTransfer = (m, r) => isAutoTransfer(r) && r.active !== false && (!r.after || (paydayOf(m, r) && paydayOf(m, r).active !== false));
export function monthlyCost(r, m = null) {
  if (m && isAutoTransfer(r)) {
    const { amount, currency } = setAsideAmount(m, r);
    return toBase(amount, currency) * (PER_MONTH[(paydayOf(m, r) || r).every] || 1);
  }
  return toBase(r.amount || 0, r.currency) * (PER_MONTH[r.every] || 1);
}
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
// Pay is entered in the currency it's paid in, but each country's tax is
// worked out in its own currency: an Indonesian paid RM2,500 by a Singapore
// company is taxed on the rupiah value of RM2,500.
export const TAX_CURRENCY = { MY: "MYR", SG: "SGD", ID: "IDR" };
export const taxCurrencyOf = (s, country = s?.country || "MY") => TAX_CURRENCY[country] || s?.custom?.currency || s?.currency || fx.base;
export const payCurrencyOf = (s, country = s?.country || "MY") => s?.currency || taxCurrencyOf(s, country);
// Units of the tax currency for 1 unit of the pay currency: the fixed rate
// you entered, else today's rate. null = no rate known.
export function payRate(s, country = s?.country || "MY") {
  const from = payCurrencyOf(s, country), to = taxCurrencyOf(s, country);
  if (from === to) return 1;
  if (s?.fx_rate > 0) return s.fx_rate;
  const r = convert(1, from, to);
  return r > 0 ? r : null;
}
const scaled = (v, rate) => Math.round((v || 0) * rate * 100) / 100;
export function payBody(s, country = s?.country || "MY", rate = 1) {
  const year = taxYearOf(s, country);
  return { year, overrides: effectiveOverrides(country, year), lindung: s.lindung !== false, tp1: !!s.tp1,
    basic: scaled(s.basic, rate), allowances: (s.allowances || []).map((a) => ({ ...a, amount: scaled(a.amount, rate) })),
    bonus: scaled(s.bonus, rate), other_income: scaled(s.other_income, rate), age: s.age || 30,
    resident: s.resident !== false, epf_rate: s.epf_rate ?? null, reliefs: s.reliefs || {}, zakat: s.zakat || 0, citizen: s.citizen !== false,
    local_employer: s.employment !== "foreign",
    married: !!s.married, dependents: s.dependents || 0, jkk_rate: s.jkk_rate ?? 0.0024, rebate_rate: s.rebate_rate || 0, rebate_cap: s.rebate_cap || 0,
    custom: country === "XX" ? { ...(s.custom || {}), currency: taxCurrencyOf(s, country) } : s.custom || {} };
}
// The payroll result, in the tax country's currency, plus `pay`: the
// currency you're paid in and the rate used, to show amounts both ways.
export async function payroll(s, country = s?.country || "MY") {
  if (!s) return null;
  const payCur = payCurrencyOf(s, country), taxCur = taxCurrencyOf(s, country);
  const rate = payRate(s, country);
  if (rate == null) throw new Error(`No exchange rate from ${payCur} to ${taxCur}. Add one in Money settings, or enter a fixed rate in your pay.`);
  const body = payBody(s, country, rate);
  const key = country + JSON.stringify(body);
  if (!payCache.has(key)) payCache.set(key, api(`/api/finance/payroll/${country.toLowerCase()}`, { method: "POST", body }).catch((e) => { payCache.delete(key); throw e; }));
  const r = await payCache.get(key);
  return { ...r, pay: { currency: payCur, rate, fixed: payCur !== taxCur && s.fx_rate > 0 } };
}
// Monthly take-home of a payroll result, in the base currency (tax set aside where it isn't withheld).
// Paid in another currency: convert back at the rate the pay was worked out
// with (your fixed rate, if you set one), since that's what lands in the bank.
export const takeHomeBase = (r) => {
  if (!r) return 0;
  const v = r.monthly.net - (r.monthly.tax_reserve || 0);
  return r.pay && r.pay.currency !== r.currency && r.pay.rate > 0 ? toBase(v / r.pay.rate, r.pay.currency) : toBase(v, r.currency);
};

// ── formatting ─────────────────────────────────────────────────────────────
export const pct = (v, d = 0) => (v == null || !isFinite(v) ? "—" : `${(v * 100).toFixed(d)}%`);
export const rm = (v, cur = "MYR") => money(v, cur);
// Long figures (millions, rupiah) get a smaller size so they never spill out of the box.
export const kpi = (label, value, opts = {}) => h("div.kpi" + (opts.tone ? "." + opts.tone : "") + (String(value).length > 15 ? ".xlong" : String(value).length > 10 ? ".long" : ""),
  h("small", label), h("b", value), opts.sub ? h("span", opts.sub) : null);
export const pill = (text, tone = "") => h("span.mpill" + (tone ? "." + tone : ""), text);
// Icons (app/icons.js names) for the built-in kinds, so they follow the icon style.
export const ASSET_ICON = { stock: "trending", etf: "trending", fund: "report", managed: "briefcase", fd: "bank", pension: "coins", bond: "doc",
  reit: "home", gold: "coins", crypto: "coins", property: "home", cash: "wallet", other: "sparkle" };
export const assetIcon = (asset) => ASSET_ICON[asset] || "trending";
/** The icon node for an investment kind (its emoji in the "Classic emoji" style). */
export const assetLead = (asset) => kicon(assetIcon(asset), { emoji: ASSETS[asset]?.[0] });
// Same mapping as typeicons.js (account types).
export const ACCOUNT_ICON = { bank: "bank", cash: "coins", ewallet: "wallet", investment: "trending", retirement: "clock", property: "home", card: "creditcard", loan: "receipt", other: "grid" };
export const accountIcon = (type) => ACCOUNT_ICON[type] || "bank";
export const currencySelect = (value, opts = {}) => h("select", { name: opts.name || "currency", "aria-label": "Currency" },
  CURRENCIES.map((c) => h("option", { value: c, selected: (value || fx.base) === c }, c + (c === fx.base ? " (base)" : ""))));
export const currencyOptions = () => CURRENCIES.map((c) => [c, c + (c === fx.base ? " (base)" : "")]);

// ── tax reliefs from spending (Malaysia) ───────────────────────────────────
// Reliefs you claim with receipts, and words on a transaction that suggest one.
// Only suggestions: you confirm each, since eligibility depends on the details.
export const RELIEF_HINTS = [
  ["sports", /\bGYM\b|FITNESS|DECATHLON|SPORT|BADMINTON|FUTSAL|SWIM|MARATHON|\bRUN\b|YOGA|PILATES|TENNIS|GOLF|CYCLING|CLIMB/i],
  ["lifestyle", /POPULAR BOOK|\bMPH\b|KINOKUNIYA|BOOK|KINDLE|NEWSPAPER|MAGAZINE|APPLE STORE|SAMSUNG|\bDELL\b|LENOVO|\bASUS\b|ACER|HUAWEI|XIAOMI|SENHENG|HARVEY NORMAN|MACHINES|LAPTOP|TABLET|SMARTPHONE|UNIFI|TIME FIBRE|TIME DOTCOM|MAXIS FIBRE|HOME FIBRE|BROADBAND|COURSERA|UDEMY/i],
  ["medical_dental", /DENTAL|DENTIST|PERGIGIAN/i],
  ["medical_vaccine", /VACCIN|VAKSIN/i],
  ["medical_checkup", /CHECK-?UP|HEALTH SCREEN|PATHLAB|BLOOD TEST|MEDICAL EXAM|PSYCHOLOG|COUNSEL/i],
  ["childcare", /TADIKA|TASKA|KINDERGARTEN|CHILDCARE|CHILD CARE|DAYCARE|NURSERY|PRESCHOOL/i],
  ["sspn", /\bSSPN\b|PTPTN/i],
  ["prs", /\bPRS\b|PRIVATE RETIREMENT/i],
  ["breastfeeding", /BREAST ?PUMP|BREASTFEED/i],
];
export function suggestRelief(x) {
  if ((x.type || "expense") !== "expense" || x.relief) return null;
  const text = `${x.title || ""} ${x.note || ""}`;
  for (const [key, re] of RELIEF_HINTS) if (re.test(text)) return key;
  if (x.cat === "Education" && /COURSE|KURSUS|CERTIF|DIPLOMA|DEGREE|MASTER|UNIVERSIT|COLLEGE|KOLEJ/i.test(text)) return "education_self";
  return null;
}
// The tax year a transaction falls in, as Malaysia counts it (YA2026 = 2026).
export const yearOfTax = (key) => (key ? Number(String(key).replace(/\D/g, "").slice(0, 4)) || new Date().getFullYear() : new Date().getFullYear());
