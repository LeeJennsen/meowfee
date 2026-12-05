// life/money/shared — data loading, currencies and the arithmetic every money screen shares.
import { h, store, dayKey, money, defaultCurrency } from "../../core.js";
import { mine } from "../common.js";
import { kicon, glyph } from "../../ui/kit.js";
import { makeFinanceEngine, CFG_DEFAULTS, ASSETS, CURRENCIES } from "../../application/finance/model.js";
import { addItem, loadItems, saveItem } from "../../ui/items.js";
import { api } from "../../application/remote.js";
export { CURRENCIES, MANUAL_ONLY, DEFAULT_CATS, DEFAULT_INCOME, FEE_TYPES, ACCOUNT_TYPES, ASSETS, ASSET_TYPES } from "../../application/finance/model.js";

export const KINDS = ["expense", "budget", "account", "goal", "recurring", "salary", "fincfg", "holding", "itx", "asset", "watch", "envelope", "moneydate"];

export const sharingOf = (x) => (x.joint ? "joint" : x.private ? "private" : "visible");
// What the Money screens are showing: "all" | "me" | "ours" | "partner".
export const view = { scope: "all" };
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

// ── currencies ─────────────────────────────────────────────────────────────
// fx.rates[X] = units of X per 1 unit of the base currency.
export const fx = { base: "USD", rates: { USD: 1 }, date: null, source: "", stale: false };
// The arithmetic lives in domain/finance/engine.js; these are its live inputs.
export const financeContext = { fx, mine: (x) => mine(x), today: () => dayKey(), scope: () => view.scope, livePrice: (hd) => livePrice(hd) };
export const engine = makeFinanceEngine(financeContext);
export const { isLiability, ownerOf, inView, canEdit, isLiquid, curOf, hasRate, convert, toBase, cfgOf, categories, catInfo, txDay, isAdjustment, isSpend, amt, shareFor, earnedByMe, txInView, myShare, balance, accountBalance, itxCash, accountBase, trackOf, position, xirr, portfolio, missingRates, assetValue, assetsIn, assetsTotal, assetEquity, netWorth, loanPayment, flatToEIR, monthsBetween, addMonths, loanStatus, cardPayoff, debtPayments, debtExtras, debtSchedule, debtOwed, goalSaved, futureValue, neededMonthly, monthKey, shiftMonth, lastMonths, monthStats, netWorthAt, avgSpend, PER_MONTH, isBill, isAutoTransfer, paydayOf, setAsideAmount, nextRun, isActiveTransfer, monthlyCost, addPeriod } = engine;
export const baseCur = () => fx.base;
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

export async function saveCfg(m, patchData) {
  if ("base_currency" in patchData || "fx_manual" in patchData || "fx_live" in patchData) fx.checked = 0; // fetch rates again with the new settings
  const doc = [...(m.fincfg || [])].sort((a, b) => a.created_at - b.created_at)[0];
  return doc ? saveItem("fincfg", doc.id, patchData) : addItem("fincfg", { ...CFG_DEFAULTS, base_currency: fx.base, ...patchData });
}

export function earnerName(x) {
  return earnedByMe(x) ? "You" : store.partner?.display_name || "Partner";
}

export const monthLabel = (key, opts = { month: "long", year: "numeric" }) => { const [y, mo] = key.split("-").map(Number); return new Date(y, mo - 1).toLocaleDateString([], opts); };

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
