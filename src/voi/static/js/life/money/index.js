// life/money — the Money tool. Sections are reached from a grid (on Overview
// and behind the title button on every page) so nothing hides off-screen.
import { h, post, loadItems, bus, sheet, store, dayKey } from "../../core.js";
import { mine } from "../common.js";
import { loadMoney, mySalary, payroll, monthKey, missingRates, view } from "./shared.js";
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
    ["goals", "🎯", "Goals", "House, car, wedding, retirement", goals],
    ["calc", "🧮", "Calculators", "Loans, compound interest, FIRE…", calculators],
    ["fees", "🔍", "Fees & taxes", "Every charge, hidden ones too", fees],
  ]],
  ["Grow", [
    ["invest", "📈", "Investments", "Holdings, returns, dividends", investments],
    ["pay", "💼", "Pay & tax", "Take-home in MY, SG, ID or anywhere", salary],
    ["reports", "📊", "Reports", "Trends, year to date, export", reports],
    ["settings", "⚙️", "Settings", "Currencies, categories, fields", null],
  ]],
];
const FLAT = SECTIONS.flatMap(([, list]) => list).filter((s) => s[4]);
const find = (k) => FLAT.find((s) => s[0] === k) || FLAT[0];

export function sectionGrid(current, go, { compact = false } = {}) {
  // Compact (on Overview): one even grid of icons, no group headings.
  if (compact) return h("div.money-grid.compact", h("div.mg-row", SECTIONS.flatMap(([, list]) => list).filter(([k]) => k !== "settings").map(([k, icon, label]) =>
    h("button.mg" + (k === current ? ".on" : ""), { onclick: () => go(k), "aria-current": k === current ? "page" : null }, h("span.mg-i", icon), h("b", label)))));
  return h("div.money-grid", SECTIONS.map(([title, list]) => h("section",
    h("h3", title),
    h("div.mg-row", list.map(([k, icon, label, desc]) => h("button.mg" + (k === current ? ".on" : ""), {
      onclick: () => go(k), "aria-current": k === current ? "page" : null,
    }, h("span.mg-i", icon), h("b", label), compact ? null : h("small", desc)))))));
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

// Sections where "whose money" makes sense (Pay & tax has its own person switch).
const SCOPED = new Set(["overview", "tx", "accounts", "debts", "plan", "goals", "fees", "invest", "reports"]);
const VIEW_KEY = "voi.money.view";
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
  const i = FLAT.findIndex((s) => s[0] === key);
  const prev = FLAT[(i - 1 + FLAT.length) % FLAT.length], next = FLAT[(i + 1) % FLAT.length];
  const openGrid = () => sheet("Money", (close) => sectionGrid(key, (k) => { close(); ctx.go(k); }));
  const body = await render(m, state, draw, ctx);
  const missing = missingRates(m);
  return h("div.money",
    h("div.money-head",
      h("button.icon-btn", { onclick: () => ctx.go(prev[0]), "aria-label": `Previous: ${prev[2]}`, title: prev[2] }, "‹"),
      h("button.money-title", { onclick: openGrid, "aria-haspopup": "dialog" }, h("span", icon), h("b", label), h("i", "▾")),
      h("button.icon-btn", { onclick: () => ctx.go(next[0]), "aria-label": `Next: ${next[2]}`, title: next[2] }, "›")),
    missing.length ? h("div.rate-alert", h("span", `⚠️ No exchange rate for ${missing.join(", ")}: left out of totals.`),
      h("button.btn.small", { onclick: () => settingsSheet(m) }, "Add rate")) : null,
    key === "overview" ? sectionGrid(key, ctx.go, { compact: true }) : null,
    SCOPED.has(key) && store.partner ? viewSwitch(state, draw) : null,
    body,
    ["overview", "tx"].includes(key) ? h("button.fab", { onclick: () => transactionForm(m), "aria-label": "Add transaction" }, "+") : null);
}
