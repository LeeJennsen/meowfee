// life/money — the Money tool. Sections are reached from a grid (on Overview
// and behind the title button on every page) so nothing hides off-screen.
import { h, api, post, loadItems, bus, sheet, store, dayKey, saveItem } from "../../core.js";
import { mine } from "../common.js";
import { loadMoney, mySalary, payroll, monthKey, monthLabel, missingRates, view, loadFx, loadQuotes, livePrice, canEdit, cfgOf } from "./shared.js";
import { live } from "./live.js";
import { cashflow } from "./forecast.js";
import { envelopes } from "./envelopes.js";
import { moneyDate, moneyDateDue } from "./moneydate.js";
import { garden } from "./garden.js";
import { quickAdd } from "./quickadd.js";
import { overview } from "./overview.js";
import { transactions } from "./transactions.js";
import { plan } from "./plan.js";
import { salary } from "./salary.js";
import { goals } from "./goals.js";
import { accounts } from "./accounts.js";
import { bills } from "./bills.js";
import { reports } from "./reports.js";
import { investments } from "./invest.js";
import { fees } from "./fees.js";
import { calculators } from "./calc.js";
import { debts } from "./debts.js";
import { transactionForm, settingsSheet } from "./forms.js";

// [key, icon, label, one-line description, render]
export const SECTIONS = [
  ["Everyday", [
    ["overview", "🏠", "Overview", "This month and what to do next", overview],
    ["tx", "🧾", "Transactions", "Everything in and out", transactions],
    ["bills", "📆", "Bills", "Repeating bills & income", bills],
    ["accounts", "🏦", "Accounts", "Balances & net worth", accounts],
    ["debts", "⛓️", "Debts", "Loans, cards, DSR, payoff plan", debts],
  ]],
  ["Plan ahead", [
    ["plan", "🧭", "Plan & budgets", "Split your pay, set limits", plan],
    ["flow", "🔮", "Cash flow", "Safe to spend, next 60 days", cashflow],
    ["envelopes", "✉️", "Envelopes", "Give every ringgit a job", envelopes],
    ["date", "💞", "Money date", "Your monthly review together", moneyDate],
    ["goals", "🎯", "Goals", "House, car, wedding, retirement", goals],
    ["calc", "🧮", "Calculators", "Loans, compound interest, FIRE…", calculators],
    ["fees", "🔍", "Fees & taxes", "Every charge, hidden ones too", fees],
  ]],
  ["Grow", [
    ["live", "📡", "Live markets", "Prices, currencies, gold, crypto, alerts", live],
    ["invest", "📈", "Investments", "Holdings, returns, dividends", investments],
    ["pay", "💼", "Pay & tax", "Take-home in MY, SG, ID or anywhere", salary],
    ["reports", "📊", "Reports", "Trends, year to date, export", reports],
    ["garden", "🌱", "Garden", "Grow it together: streaks & badges", garden],
    ["settings", "⚙️", "Settings", "Currencies, categories, fields", null],
  ]],
];
const FLAT = SECTIONS.flatMap(([, list]) => list).filter((s) => s[4]);
const shown = ([k]) => k !== "date" || !!store.partner;
const find = (k) => FLAT.find((s) => s[0] === k) || FLAT[0];

export function sectionGrid(current, go, { compact = false } = {}) {
  // Compact (on Overview): one even grid of icons, no group headings.
  if (compact) return h("div.money-grid.compact", h("div.mg-row", SECTIONS.flatMap(([, list]) => list).filter(([k]) => k !== "settings").filter(shown).map(([k, icon, label]) =>
    h("button.mg" + (k === current ? ".on" : ""), { onclick: () => go(k), "aria-current": k === current ? "page" : null }, h("span.mg-i", icon), h("b", label)))));
  return h("div.money-grid", SECTIONS.map(([title, list]) => h("section",
    h("h3", title),
    h("div.mg-row", list.filter(shown).map(([k, icon, label, desc]) => h("button.mg" + (k === current ? ".on" : ""), {
      onclick: () => go(k), "aria-current": k === current ? "page" : null,
    }, h("span.mg-i", icon), h("b", label), compact ? null : h("small", desc)))))));
}

function quickSections(go, openGrid) {
  const keys = ["tx", "bills", "plan", "accounts"];
  return h("div.money-grid.compact", h("div.mg-row",
    keys.map((k) => FLAT.find((s) => s[0] === k)).map(([k, icon, label]) => h("button.mg", { onclick: () => go(k) }, h("span.mg-i", icon), h("b", label))),
    h("button.mg", { onclick: openGrid, "aria-haspopup": "dialog" }, h("span.mg-i", "▦"), h("b", "All sections"))));
}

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
let liveTimer = null;
function keepLive(m, draw, key) {
  clearInterval(liveTimer);
  liveTimer = setInterval(async () => {
    if (!document.querySelector(".money")) return clearInterval(liveTimer);
    if (document.hidden || key === "live" || document.querySelector(".sheet-bg")) return;
    const [rates, prices] = await Promise.all([loadFx(cfgOf(m), { force: true }), loadQuotes(tickers(m))]);
    if (rates || prices) draw();
  }, 90_000);
}
// New tax rules waiting for approval (checked at most every 6 hours per session).
let rulesFeed = null, rulesAt = 0;
async function rulesUpdate(m) {
  if (Date.now() - rulesAt > 6 * 3600_000) { rulesAt = Date.now(); rulesFeed = await api("/api/finance/rules-feed").catch(() => null); }
  const applied = cfgOf(m).rules_feed_version || 0;
  return rulesFeed && rulesFeed.version > applied && rulesFeed.changes?.length ? rulesFeed : null;
}

// Sections where "whose money" makes sense (Pay & tax has its own person switch).
const SCOPED = new Set(["overview", "tx", "accounts", "debts", "plan", "goals", "fees", "invest", "reports", "flow", "envelopes"]);
const VIEW_KEY = "meowfee.money.view";
function viewSwitch(state, draw) {
  const p = store.partner?.display_name || "Partner";
  const opts = [["all", "👫", "Everything"], ["me", "🙋", "Mine"], ["ours", "💞", "Ours"], ["partner", "💁", `${p}'s`]];
  return h("div.view-switch", { role: "tablist", "aria-label": "Whose money" },
    h("small", "Whose money"),
    h("div.chips", opts.map(([k, e, l]) => h("button.chip" + (state.scope === k ? ".on" : ""), { role: "tab", "aria-selected": String(state.scope === k), title: l, onclick: () => {
      state.scope = k; try { localStorage.setItem(VIEW_KEY, k); } catch {} draw();
    } }, h("span", e), h("span", l)))));
}

export async function money(params, state, draw) {
  await runRecurring();
  const m = await loadMoney();
  if (!state.tab) state.tab = FLAT.some((s) => s[0] === params?.[0]) ? params[0] : "overview";
  state.month ||= monthKey();
  if (!state.scope) { try { state.scope = localStorage.getItem(VIEW_KEY) || "all"; } catch { state.scope = "all"; } }
  view.scope = state.scope;
  const ctx = {
    m,
    go: (tab) => {
      if (tab === "settings") return settingsSheet(m);
      state.tab = tab; history.replaceState(null, "", `#/life/budget/${tab}`); draw(); window.scrollTo(0, 0);
    },
    pay: null,
    redraw: () => draw(),
  };
  try { ctx.pay = await payroll(mySalary(m)); } catch { ctx.pay = null; }
  // The partner's pay too, if they share it, so household figures use both incomes.
  const theirs = m.salary.find((x) => !mine(x));
  try { ctx.partnerPay = theirs ? await payroll(theirs) : null; } catch { ctx.partnerPay = null; }
  ctx.paysFor = (scope = view.scope) => (scope === "me" ? [ctx.pay] : scope === "partner" ? [ctx.partnerPay] : [ctx.pay, ctx.partnerPay]).filter(Boolean);
  const [key, icon, label, , render] = find(state.tab);
  const NAVL = FLAT.filter(shown), i = Math.max(0, NAVL.findIndex((s) => s[0] === key));
  const prev = NAVL[(i - 1 + NAVL.length) % NAVL.length], next = NAVL[(i + 1) % NAVL.length];
  const openGrid = () => sheet("Money", (close) => sectionGrid(key, (k) => { close(); ctx.go(k); }));
  // Live prices for investments before anything adds them up.
  const syms = tickers(m);
  if (syms.length) { await loadQuotes(syms); savePrices(m); }
  keepLive(m, draw, key);
  const newRules = await rulesUpdate(m);
  const body = await render(m, state, draw, ctx);
  const missing = missingRates(m);
  return h("div.money",
    h("div.money-head",
      h("button.icon-btn", { onclick: () => ctx.go(prev[0]), "aria-label": `Previous: ${prev[2]}`, title: prev[2] }, "‹"),
      h("button.money-title", { onclick: openGrid, "aria-haspopup": "dialog" }, h("span", icon), h("b", label), h("i", "▾")),
      h("button.icon-btn", { onclick: () => ctx.go(next[0]), "aria-label": `Next: ${next[2]}`, title: next[2] }, "›")),
    missing.length ? h("div.rate-alert", h("span", `⚠️ No exchange rate for ${missing.join(", ")}: left out of totals.`),
      h("button.btn.small", { onclick: () => settingsSheet(m) }, "Add rate")) : null,
    newRules && !(key === "live" && state.liveTab === "rules") ? h("div.rate-alert.rules-alert", h("span", `📜 New tax rules available${newRules.title ? `: ${newRules.title}` : ""}. Nothing changes until you apply them.`),
      h("button.btn.small", { onclick: () => { state.liveTab = "rules"; ctx.go("live"); } }, "Review")) : null,
    key === "overview" && moneyDateDue(m) ? h("div.rate-alert.date-alert", h("span", `💞 Time for your ${monthLabel(moneyDateDue(m))} money date with ${store.partner?.display_name}.`),
      h("button.btn.small", { onclick: () => { state.dateMonth = moneyDateDue(m); ctx.go("date"); } }, "Start")) : null,
    // Overview gets the everyday shortcuts; every section is behind the title (▾) on every page.
    key === "overview" ? quickSections(ctx.go, openGrid) : null,
    SCOPED.has(key) && store.partner ? viewSwitch(state, draw) : null,
    body,
    ["overview", "tx"].includes(key) ? h("button.fab", { onclick: () => quickAdd(m), "aria-label": "Add money in or out" }, "+") : null);
}
