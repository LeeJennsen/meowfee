// life/money — the Money tool. Sections are reached from a grid (on Overview
// and behind the title button on every page) so nothing hides off-screen.
import { h, post, loadItems, bus, sheet } from "../../core.js";
import { loadMoney, mySalary, payroll, monthKey } from "./shared.js";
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
  return h("div.money-grid" + (compact ? ".compact" : ""), SECTIONS.map(([title, list]) => h("section",
    h("h3", title),
    h("div.mg-row", list.map(([k, icon, label, desc]) => h("button.mg" + (k === current ? ".on" : ""), {
      onclick: () => go(k), "aria-current": k === current ? "page" : null,
    }, h("span.mg-i", icon), h("b", label), compact ? null : h("small", desc)))))));
}

let recurringRan = 0;
// Post due bills at most every 10 minutes per device; the server makes sure
// they're only posted once even if both of you open Money together.
async function runRecurring() {
  if (Date.now() - recurringRan < 600_000) return;
  recurringRan = Date.now();
  try {
    const r = await post("/api/finance/recurring/run");
    if (r.posted?.length) { await loadItems("expense", true); await loadItems("recurring", true); bus.emit("items", { kind: "expense" }); }
  } catch { recurringRan = 0; }
}

export async function money(params, state, draw) {
  await runRecurring();
  const m = await loadMoney();
  if (!state.tab) state.tab = FLAT.some((s) => s[0] === params?.[0]) ? params[0] : "overview";
  state.month ||= monthKey();
  const ctx = {
    m,
    go: (tab) => {
      if (tab === "settings") return settingsSheet(m);
      state.tab = tab; history.replaceState(null, "", `#/life/budget/${tab}`); draw(); window.scrollTo(0, 0);
    },
    pay: null,
  };
  try { ctx.pay = await payroll(mySalary(m)); } catch { ctx.pay = null; }
  const [key, icon, label, , render] = find(state.tab);
  const i = FLAT.findIndex((s) => s[0] === key);
  const prev = FLAT[(i - 1 + FLAT.length) % FLAT.length], next = FLAT[(i + 1) % FLAT.length];
  const openGrid = () => sheet("Money", (close) => sectionGrid(key, (k) => { close(); ctx.go(k); }));
  const body = await render(m, state, draw, ctx);
  return h("div.money",
    h("div.money-head",
      h("button.icon-btn", { onclick: () => ctx.go(prev[0]), "aria-label": `Previous: ${prev[2]}`, title: prev[2] }, "‹"),
      h("button.money-title", { onclick: openGrid, "aria-haspopup": "dialog" }, h("span", icon), h("b", label), h("i", "▾")),
      h("button.icon-btn", { onclick: () => ctx.go(next[0]), "aria-label": `Next: ${next[2]}`, title: next[2] }, "›")),
    key === "overview" ? sectionGrid(key, ctx.go, { compact: true }) : null,
    body,
    ["overview", "tx"].includes(key) ? h("button.fab", { onclick: () => transactionForm(m), "aria-label": "Add transaction" }, "+") : null);
}
