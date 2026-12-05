// life/money — the Money tool, on the standard tool page (ui/kit.js):
// four tabs (Overview · Transactions · Budget · Accounts) and More, a grouped
// list of every other section, one tap away. Each section has its own URL
// (#/finance/<key>), so Back and links from Home and search keep working.
import { bus, store, dayKey, scope, pageScope, lazy } from "../../core.js";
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
import { toolPage, sectionKey, setToolBase, go as kitGo, keep, banner, segmented, fab } from "../../ui/kit.js";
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

// Every section of Money. The first four are the tabs; the rest are listed under
// More in these groups. Keys are the URLs (#/finance/<key>): keep them stable.
const G_DAY = "Everyday", G_PLAN = "Plan ahead", G_GROW = "Grow", G_TOOLS = "Tools";
let settingsOpen = null;   // set per render: the Settings "section" is a sheet
export const SECTIONS = [
  { key: "overview", label: "Overview", icon: "overview", desc: "What you have, what's safe to spend, what's due", render: commandCenter },
  { key: "tx", label: "Activity", icon: "receipt", desc: "Everything in and out, searchable", render: ledger },
  { key: "insights", label: "Insights", icon: "insights", desc: "The month: in vs. out, by category, commitments", render: insights },
  { key: "accounts", label: "Accounts", icon: "bank", desc: "Balances & net worth", render: accounts },
  { key: "plan", label: "Budget", icon: "compass", group: G_DAY, desc: "Split your pay, set limits", render: plan },
  { key: "bills", label: "Bills & subscriptions", tab: "Bills & subs", icon: "bills", group: G_DAY, desc: "Repeating bills, subscriptions & income", render: bills },
  { key: "debts", label: "Debts", icon: "chain", group: G_DAY, desc: "Loans, cards, DSR, payoff plan", render: debts },
  { key: "goals", label: "Goals", icon: "target", group: G_PLAN, desc: "House, car, wedding, retirement", render: goals },
  { key: "flow", label: "Cash flow", icon: "forecast", group: G_PLAN, desc: "Safe to spend, next 60 days", render: cashflow },
  { key: "envelopes", label: "Envelopes", icon: "envelope", group: G_PLAN, desc: "Give every ringgit a job", render: envelopes },
  { key: "date", label: "Money date", icon: "money-date", group: G_PLAN, desc: "Your monthly review together", render: moneyDate, show: () => !!store.partner },
  { key: "invest", label: "Investments", icon: "trending", group: G_GROW, desc: "Holdings, returns, dividends", render: investments },
  { key: "live", label: "Live markets", icon: "live", group: G_GROW, desc: "Prices, currencies, gold, crypto, alerts", render: live },
  { key: "pay", label: "Pay & tax", icon: "briefcase", group: G_GROW, desc: "Take-home in MY, SG, ID or anywhere", render: salary },
  { key: "reports", label: "Reports", icon: "report", group: G_GROW, desc: "Trends, year to date, export", render: reports },
  { key: "garden", label: "Garden", icon: "sprout", group: G_GROW, get desc() { return store.partner ? "Grow it together: streaks & badges" : "Grow it: streaks & badges"; }, render: garden },
  { key: "calc", label: "Calculators", icon: "calculator", group: G_TOOLS, desc: "Loans, compound interest, FIRE…", render: calculators },
  { key: "fees", label: "Fees & charges", icon: "fees", group: G_TOOLS, desc: "Bank, card, platform & service fees, hidden ones too", render: fees },
  { key: "settings", label: "Settings", icon: "gear", group: G_TOOLS, desc: "Currencies, categories, fields", open: () => settingsOpen?.() },
];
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
const SCOPED = new Set(["overview", "tx", "insights", "accounts", "debts", "plan", "goals", "fees", "invest", "reports", "flow", "envelopes"]);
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
  const key = params?.[0] === "more" ? "more" : sectionKey(params, SECTIONS);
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
  let sec = SECTIONS.find((s) => s.key === key);
  if (sec && !sec.render) { sec = SECTIONS[0]; setTimeout(() => settingsSheet(m), 0); }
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
  return toolPage({ tool: TOOL, sections: SECTIONS, current: key, banners, cls: "money", action: action ? fab(action) : null }, body);
}
