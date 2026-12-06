// life/money — the Money tool, on the standard tool page (ui/kit.js): five tabs and no More:
//   Overview · Activity · Plan · Wealth · Auto-Sync
// Every other section belongs to one of them (`parent`): its tab stays lit, a ‹ crumb goes
// back, and each tab lists its sections one tap away. Each section keeps its own URL
// (#/finance/<key>), so Back and old links from Home, search and notifications keep working.
import { transactionSheet } from "./txsheet.js";
import { h, bus, store, dayKey, scope, pageScope, lazy } from "../../core.js";
import { mine } from "../common.js";
import {
  loadMoney,
  mySalary,
  payroll,
  monthKey,
  monthLabel,
  missingRates,
  view,
  loadFx,
  loadQuotes,
  livePrice,
  canEdit,
  cfgOf,
} from "./shared.js";
import { toolPage, sectionKey, setToolBase, go as kitGo, keep, banner, segmented, fab, card, list, row } from "../../ui/kit.js";
import { syncPill } from "./syncpill.js";
const autoSync = lazy(new URL("./sync.js", import.meta.url), "autoSync");
import { cashflow } from "./forecast.js";
import { moneyDate, moneyDateDue } from "./moneydate.js";
import { commandCenter } from "./command.js";
import { ledger } from "./ledger.js";
import { insights } from "./insights.js";

import { plan } from "./plan.js";
import { investments } from "./invest.js";
import { debts } from "./debts.js";
import { settingsSheet } from "./forms.js";
import { loadItems, saveItem } from "../../ui/items.js";
import { api, post } from "../../application/remote.js";
import { devicePrefs } from "../../application/prefs.js";
// Sections whose code loads the first time they're opened. Overview and Activity (the usual
// first views) and what they use (forecast, plan, debts, investments) load with Money.
let liveBoard = null;   // the market board's module, once opened (to stop its refresh)
const live = lazy(() => import("./live.js").then((m) => (liveBoard = m)), "live", new URL("./live.js", import.meta.url));
const stopLiveBoard = () => liveBoard?.stopLiveBoard();
const envelopes = lazy(new URL("./envelopes.js", import.meta.url), "envelopes");
const garden = lazy(new URL("./garden.js", import.meta.url), "garden");
const salary = lazy(new URL("./salary.js", import.meta.url), "salary");
const goals = lazy(new URL("./goals.js", import.meta.url), "goals");
const accounts = lazy(new URL("./accounts.js", import.meta.url), "accounts");
const bills = lazy(new URL("./bills.js", import.meta.url), "bills");
const reports = lazy(new URL("./reports.js", import.meta.url), "reports");
const fees = lazy(new URL("./fees.js", import.meta.url), "fees");
const calculators = lazy(new URL("./calc.js", import.meta.url), "calculators");
const coach = async (m, state, draw, ctx) => (await import("./coach.js")).checkinCard(ctx).then((c) => c || h("p.muted", "Your weekly check-in appears here once there's a week of spending."));

// Every section of Money. The five tabs first; the rest name the tab they live under.
// Keys are the URLs (#/finance/<key>): keep them stable.
const P = "plan", W = "wealth", S = "sync";
let settingsOpen = null;
let addOpen = false;   // #/finance/add has opened its sheet   // set per render: the Settings "section" is a sheet
export const TABS = ["overview", "tx", P, W, S];
export const SECTIONS = [
  { key: "overview", label: "Overview", icon: "overview", desc: "Balance, the month, budget vs. actual, what's due", render: commandCenter },
  { key: "tx", label: "Activity", icon: "receipt", desc: "Everything in and out, searchable", render: ledger },
  { key: P, label: "Plan", icon: "compass", desc: "Budgets, bills & paydays, pots, goals, debts", render: (m, st, d, ctx) => hubPage(P, plan, m, st, d, ctx) },
  { key: W, label: "Wealth", icon: "bank", desc: "Wallets, investments, assets, net worth & insights", render: (m, st, d, ctx) => hubPage(W, accounts, m, st, d, ctx) },
  { key: S, label: "Auto-Sync", icon: "live", desc: "Connect banks, e-wallets and cards", render: (m, st, d, ctx) => autoSync(m, st, d, { ...ctx, tools: toolsOf(S) }) },
  // Plan
  { key: "bills", label: "Bills & paydays", icon: "bills", parent: P, desc: "Repeating bills, subscriptions, salary paydays & auto-transfers", render: bills },
  { key: "pay", label: "Salary & tax", icon: "briefcase", parent: P, desc: "Take-home in MY, SG, ID or anywhere", render: salary },
  { key: "envelopes", label: "Savings pots & envelopes", icon: "envelope", parent: P, desc: "Give every ringgit a job", render: envelopes },
  { key: "goals", label: "Goals", icon: "target", parent: P, desc: "House, car, wedding, retirement", render: goals },
  { key: "debts", label: "Debts", icon: "chain", parent: P, desc: "Loans, cards, DSR, payoff plan", render: debts },
  { key: "flow", label: "Cash-flow forecast", icon: "forecast", parent: P, desc: "Safe to spend, next 60 days", render: cashflow },
  // Wealth
  { key: "accounts", label: "Wallets & accounts", icon: "bank", parent: W, desc: "Balances & net worth", render: accounts },
  { key: "invest", label: "Investments", icon: "trending", parent: W, desc: "Holdings, returns, dividends", render: investments },
  { key: "insights", label: "Insights", icon: "insights", parent: W, desc: "The month: in vs. out, by category, commitments", render: insights },
  { key: "reports", label: "Reports", icon: "report", parent: W, desc: "Trends, year to date, export", render: reports },
  { key: "fees", label: "Fees & charges", icon: "fees", parent: W, desc: "Bank, card, platform & service fees, hidden ones too", render: fees },
  { key: "live", label: "Live markets", icon: "live", parent: W, desc: "Prices, currencies, gold, crypto, alerts", render: live },
  // Auto-Sync → Tools
  { key: "calc", label: "Calculators", icon: "calculator", parent: S, desc: "Loan, compound interest, affordability, tax & EPF", render: calculators },
  { key: "date", label: "Money date", icon: "money-date", parent: S, desc: "Your monthly review together", render: moneyDate, show: () => !!store.partner },
  { key: "coach", label: "Money coach", icon: "report", parent: S, desc: "This week: unusual spending, price rises, double charges", render: coach },
  { key: "garden", label: "Savings garden", icon: "sprout", parent: S, get desc() { return store.partner ? "Grow it together: streaks & badges" : "Grow it: streaks & badges"; }, render: garden },
  { key: "settings", label: "Money settings", icon: "gear", parent: S, desc: "Currencies, categories, fields, tax rules", open: () => settingsOpen?.() },
];
// The sections a tab lists (Settings is a sheet: it opens in place).
const toolsOf = (tab) => SECTIONS.filter((s) => s.parent === tab && (!s.show || s.show()));
// A tab page: its own content, then its sections as rows, one tap each.
async function hubPage(tab, render, m, state, draw, ctx) {
  const tools = toolsOf(tab).filter((s) => !(tab === W && s.key === "accounts"));
  const body = await render(m, state, draw, ctx);
  return h("div.hub-page.hub-" + tab,
    tab === W ? h("div.cmd-top", syncPill(m, ctx)) : null,
    card({ title: tab === P ? "Planning tools" : "Wealth tools", icon: "grid", cls: "hub-tools" },
      list(tools.map((s) => row({ icon: s.icon, title: s.label, sub: s.desc, chevron: true, onclick: () => (s.open ? s.open() : ctx.go(s.key)) })))),
    body);
}
const TOOL = "budget";
setToolBase(TOOL, "#/finance");   // its own section: #/finance/<key>

let recurringRan = 0, recurringBusy = null;
// Is anything automatic due by this phone's date? Then it must be posted (or
// already was, by the other phone) and this phone's copy refreshed.
// (Payday transfers run with their income, so their own date doesn't count.)
const dueNow = () => (store.items.recurring || []).some((r) => r.active !== false && r.auto !== false && !r.after && r.next && r.next <= dayKey()
  && !(r.hold_until && r.hold_until > dayKey()));
// Post due bills and income. Runs when Money opens (at most every 10 minutes)
// and straight away whenever something is due here. The server posts each one
// only once even if both of you open Money together; whoever didn't post it
// still reloads, so both phones show the same next date.
async function runRecurring() {
  if (recurringBusy) return recurringBusy;
  // Due: check at once, but at most once a minute (the server may still be
  // on yesterday's date for a few hours). Otherwise every 10 minutes.
  if (Date.now() - recurringRan < (dueNow() ? 60_000 : 600_000)) return;
  recurringRan = Date.now();
  recurringBusy = (async () => {
    try {
      const due = dueNow();
      const r = await post(`/api/finance/recurring/run?today=${dayKey()}`);
      if (r.posted?.length || due) {
        await Promise.all([loadItems("expense", true), loadItems("recurring", true)]);
        bus.emit("items", { kind: "expense" });
      }
    } catch { recurringRan = 0; } finally { recurringBusy = null; }
  })();
  return recurringBusy;
}
// Back from the background (or a new day): the other phone may have posted
// things while this one slept and missed the live update.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && store.items.recurring) { recurringRan = 0; runRecurring(); }
});

// ── live data everywhere ───────────────────────────────────────────────────
// Investment prices with a ticker and exchange rates refresh in the
// background while Money is open, so net worth, accounts, goals, reports and
// every conversion move with the market. Each holding's saved price is
// brought up to date once a day, so the other phone (and history) has it too.
const tickers = (m) => [...new Set((m.holding || []).filter((x) => x.symbol && x.track !== "value").map((x) => x.symbol.toUpperCase()))];
async function savePrices(m) {
  const today = dayKey();
  for (const hd of m.holding || []) {
    const p = livePrice(hd);
    if (p == null || !canEdit(hd) || (hd.price_date === today && Math.abs((hd.price || 0) - p) < 1e-9)) continue;
    if (hd.price_date === today) continue; // once a day is enough for the saved copy
    await saveItem("holding", hd.id, { price: Math.round(p * 1e6) / 1e6, price_date: today }).catch(() => {});
  }
}
// Tied to the page: leaving Money ends it (no checking whether Money is still on screen). One per
// page: the kept Finance tab and a Finance sub-page each have their own.
const liveScopes = new WeakMap();
function keepLive(m, draw, key) {
  const page = pageScope();
  liveScopes.get(page || keepLive)?.end();
  if (key !== "live") stopLiveBoard();   // the market board refreshes only while it's shown
  const mine = scope(page);
  liveScopes.set(page || keepLive, mine);
  mine.every(90_000, async () => {
    if (document.hidden || key === "live" || document.querySelector(".sheet-bg")) return;
    const [rates, prices] = await Promise.all([loadFx(cfgOf(m), { force: true }), loadQuotes(tickers(m))]);
    if ((rates || prices) && !mine.ended) draw();
  });
}
// New tax rules waiting for approval (checked at most every 6 hours per session).
let rulesFeed = null, rulesAt = 0;
async function rulesUpdate(m) {
  if (Date.now() - rulesAt > 6 * 3600_000) { rulesAt = Date.now(); rulesFeed = await api("/api/finance/rules-feed").catch(() => null); }
  const applied = cfgOf(m).rules_feed_version || 0;
  return rulesFeed && rulesFeed.version > applied && rulesFeed.changes?.length ? rulesFeed : null;
}

// Sections where "whose money" makes sense (Pay & tax has its own person switch).
const SCOPED = new Set(["overview", "tx", "insights", "accounts", "wealth", "debts", "plan", "goals", "fees", "invest", "reports", "flow", "envelopes"]);
const VIEW_KEY = "meowfee.money.view";
function viewSwitch(state, draw) {
  const p = store.partner?.display_name || "Partner";
  const opts = [["all", "Everything", "users"], ["me", "Mine", "user"], ["ours", "Ours", "heart"], ["partner", `${p}'s`, "user"]];
  return segmented(opts, state.scope, (k) => { state.scope = k; try { devicePrefs.setItem(VIEW_KEY, k); } catch {} draw(); }, { label: "Whose money", small: true });
}

export async function money(params, state, draw) {
  keep(TOOL, state, ["month", "scope", "f", "lf", "im", "wallet", "liveTab", "dateMonth", "reportSpan", "feeSpan", "ovMore"]);
  await runRecurring();
  const m = await loadMoney();
  // #/finance/more (the old junk drawer) lands on Auto-Sync, where its tools are listed now.
  const key = params?.[0] === "more" ? S : sectionKey(params, SECTIONS);
  // #/finance/add (the Finance widget's "+ Log", meowfee://finance/add): Overview with the
  // add sheet open, once per visit (redraws underneath don't open it again).
  const adding = params?.[0] === "add";
  if (adding && !addOpen) setTimeout(() => transactionSheet(m, { mode: "expense", onDone: draw }), 0);
  addOpen = adding;
  state.month ||= monthKey();
  if (!state.scope) { try { state.scope = devicePrefs.getItem(VIEW_KEY) || "all"; } catch { state.scope = "all"; } }
  view.scope = state.scope;
  settingsOpen = () => settingsSheet(m);
  let action = null;
  const ctx = {
    m,
    // Open another section (Back returns here). "settings" is a sheet.
    go: (tab) => (tab === "settings" ? settingsSheet(m) : kitGo(TOOL, tab, SECTIONS)),
    pay: null,
    redraw: () => draw(),
    // The page's one primary action (the button at the bottom right).
    setAction: (a) => { action = a; },
  };
  try { ctx.pay = await payroll(mySalary(m)); } catch { ctx.pay = null; }
  // The partner's pay too, if they share it, so household figures use both incomes.
  const theirs = m.salary.find((x) => !mine(x));
  try { ctx.partnerPay = theirs ? await payroll(theirs) : null; } catch { ctx.partnerPay = null; }
  ctx.paysFor = (scope = view.scope) => (scope === "me" ? [ctx.pay] : scope === "partner" ? [ctx.partnerPay] : [ctx.pay, ctx.partnerPay]).filter(Boolean);
  // A section that is a sheet (Settings), reached by its address (#/finance/settings, from the
  // Settings hub): Overview underneath, the sheet open on top.
  let sec = SECTIONS.find((s) => s.key === key), current = key;
  if (sec && !sec.render) { sec = SECTIONS[0]; current = sec.key; setTimeout(() => settingsSheet(m), 0); }
  // Live prices for investments before anything adds them up.
  const syms = tickers(m);
  if (syms.length) { await loadQuotes(syms); savePrices(m); }
  keepLive(m, draw, key);
  const newRules = await rulesUpdate(m);
  const body = sec ? await sec.render(m, state, draw, ctx) : null;
  const missing = missingRates(m);
  const due = key === "overview" ? moneyDateDue(m) : null;
  const banners = [
    missing.length ? banner({ icon: "alert", tone: "warn", text: `No exchange rate for ${missing.join(", ")}: left out of totals.`, action: { label: "Add rate", onclick: () => settingsSheet(m) } }) : null,
    newRules && !(key === "live" && state.liveTab === "rules") ? banner({ icon: "doc", text: `New tax rules available${newRules.title ? `: ${newRules.title}` : ""}. Nothing changes until you apply them.`,
      action: { label: "Review", onclick: () => { state.liveTab = "rules"; ctx.go("live"); } } }) : null,
    due ? banner({ icon: "money-date", text: `Time for your ${monthLabel(due)} money date with ${store.partner?.display_name}.`,
      action: { label: "Start", onclick: () => { state.dateMonth = due; ctx.go("date"); } } }) : null,
    SCOPED.has(key) && store.partner ? viewSwitch(state, draw) : null,
  ].filter(Boolean);
  return toolPage({ tool: TOOL, sections: SECTIONS, current, tabKeys: TABS, banners, cls: "money", action: action ? fab(action) : null }, body);
}
