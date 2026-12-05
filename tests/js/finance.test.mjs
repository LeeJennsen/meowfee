// Milestone 4: the Finance command header, ledger and insights use cases, and the paste assist.
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const { getFinancialCommandCenter } = await js("application/finance/commandCenter.js");
const { makeGetLedger, makeGetFinancialInsights } = await js("application/finance/ledger.js");
const { amountIn } = await js("domain/calc/receiptInput.js");
const M = await js("domain/money.js");
const plain = (s) => String(s).replace(/ /g, " ");
const rm = (n) => M.fromDecimal(n, "MYR");

const wallets = [
  { id: 1, name: "Cash", type: "cash", balance: 80, baseBalance: 80, currency: "MYR" },
  { id: 2, name: "Maybank", type: "bank", balance: 3000, baseBalance: 3000, currency: "MYR" },
  { id: 3, name: "TNG eWallet", type: "ewallet", balance: 120, baseBalance: 120, currency: "MYR" },
  { id: 4, name: "Visa", type: "card", balance: -42, baseBalance: -42, currency: "MYR", liability: true },
];
const tx = (id, type, amt, date, extra = {}) => ({ id, type, amount: rm(amt), date, ...extra });
const repo = (list) => ({ list: async () => list });
const LIST = [
  tx(1, "expense", 14.5, "2026-12-05", { wallet: 3, category: "Food", title: "Nasi lemak" }),
  tx(2, "expense", 42, "2026-12-04", { wallet: 4, category: "Transport", title: "Petrol" }),
  tx(3, "income", 4200, "2026-12-02", { wallet: 2, category: "Salary", title: "Salary" }),
  tx(4, "expense", 120, "2026-12-02", { wallet: 2, category: "Groceries", title: "Aeon" }),
  tx(5, "transfer", 50, "2026-12-05", { wallet: 2, toWallet: 3 }),
  tx(6, "expense", 30, "2026-11-28", { wallet: 1, category: "Food", title: "Kopi" }),
  { ...tx(7, "expense", 10, "2026-12-05", { wallet: 1, category: "Food" }), amount: M.fromDecimal(10, "SGD") },
];
const convert = (a, from, to) => (from === to ? a : from === "SGD" ? a * 3.3 : a / 3.3);

export const tests = {
  "command center: available balance, wallet pills, one wallet, hidden amounts"() {
    const c = getFinancialCommandCenter({ currency: "MYR", today: "2026-12-05", wallets });
    assert.equal(plain(c.hero.text), "RM 3,158.00");                 // 80 + 3000 + 120 − 42 owed on the card
    assert.deepEqual(c.pills.map((p) => p.name), ["All wallets", "Cash", "Maybank", "TNG eWallet", "Visa"]);
    assert.equal(plain(c.pills.at(-1).text), "-RM 42.00");
    assert.deepEqual(c.actions.map((a) => a[1]), ["Expense", "Income", "Transfer", "Insights"]);
    const one = getFinancialCommandCenter({ currency: "MYR", today: "2026-12-05", wallets, wallet: 3 });
    assert.equal(one.hero.label, "TNG eWallet"); assert.equal(plain(one.hero.text), "RM 120.00");
    assert.ok(one.pills.find((p) => p.id === 3).on);
    const hidden = getFinancialCommandCenter({ currency: "MYR", today: "2026-12-05", wallets, masked: true });
    assert.equal(plain(hidden.hero.text), "RM ••••••");
    assert.ok(hidden.pills.every((p) => plain(p.text) === "RM ••••••"));
  },
  "command center: pots, budget pulse tones and the 7-day bills"() {
    const c = getFinancialCommandCenter({ currency: "MYR", today: "2026-12-05", wallets,
      pots: [{ id: 9, name: "Emergency", saved: 2500, target: 10000, currency: "MYR" }],
      budget: { total: 1200, spent: 1150 },
      recurring: [
        { id: 1, title: "Rent", amount: 800, every: "monthly", next: "2026-12-07" },
        { id: 2, title: "Netflix", amount: 55, every: "monthly", next: "2026-12-03" },
        { id: 3, title: "Insurance", amount: 900, every: "yearly", next: "2026-12-20" },
      ] });
    assert.equal(c.pots[0].ratio, 0.25);
    assert.equal(plain(c.pots[0].of), "of RM 10,000.00");
    assert.equal(c.pulse.tone, "warn");                              // 96% of the budget used
    assert.equal(plain(c.pulse.text), "RM 50.00 left of RM 1,200.00");
    assert.deepEqual(c.bills.map((b) => [b.title, b.when]), [["Netflix", "Overdue"], ["Rent", "In 2 days"]]);
    const over = getFinancialCommandCenter({ currency: "MYR", today: "2026-12-05", wallets, budget: { total: 1000, spent: 1100 } });
    assert.equal(over.pulse.tone, "bad"); assert.equal(over.pulse.ratio, 1);
    assert.equal(plain(over.pulse.text), "RM 100.00 over RM 1,000.00");
  },
  async "ledger: grouped by day, daily nets in the base currency, filters, transfers between named wallets"() {
    const names = { 1: "Cash", 2: "Maybank", 3: "TNG eWallet", 4: "Visa" };
    const get = makeGetLedger({ transactions: repo(LIST) });
    const l = await get({ currency: "MYR", today: "2026-12-05", convert, walletName: (id) => names[id] ?? null, categoryIcon: (c) => (c === "Food" ? "food" : "more"), filters: { month: "2026-12" } });
    assert.deepEqual(l.groups.map((g) => g.label), ["Today", "Yesterday", "Wed, 2 Dec"]);
    assert.equal(plain(l.groups[0].net), "-RM 47.50");                // 14.50 + SGD 10 (= RM 33); the transfer moves no money out
    assert.equal(l.groups[0].rows.find((r) => r.type === "transfer").sub, "Maybank → TNG eWallet");
    assert.equal(plain(l.groups[0].rows.find((r) => r.id === 7).amount), "-SGD 10.00");   // shown in its own currency
    assert.equal(l.count, 6);                                         // November's kopi is in another month
    const food = await get({ currency: "MYR", today: "2026-12-05", convert, filters: { category: "Food", month: null } });
    assert.deepEqual(food.groups.flatMap((g) => g.rows.map((r) => r.id)).sort(), [1, 6, 7]);
    const tng = await get({ currency: "MYR", today: "2026-12-05", convert, filters: { wallet: 3, month: "2026-12" } });
    assert.deepEqual(tng.groups.flatMap((g) => g.rows.map((r) => r.id)).sort(), [1, 5]);   // spent from it, and moved into it
    const hidden = await get({ currency: "MYR", today: "2026-12-05", convert, masked: true });
    assert.ok(hidden.groups[0].rows.every((r) => plain(r.amount).includes("••••••")));
  },
  async "insights: cash flow, savings rate, ranked categories, monthly commitments"() {
    const get = makeGetFinancialInsights({ transactions: repo(LIST) });
    const i = await get({ currency: "MYR", today: "2026-12-05", month: "2026-12", convert,
      recurring: [{ id: 1, title: "Rent", amount: 800, every: "monthly", next: "2026-12-07" }, { id: 2, title: "Gym", amount: 30, every: "weekly", next: "2026-12-06" }] });
    assert.equal(plain(i.in), "RM 4,200.00");
    assert.equal(plain(i.out), "RM 209.50");                         // 14.50 + 42 + 120 + 33
    assert.equal(i.rate, "95%"); assert.equal(i.rateTone, "good");
    assert.deepEqual(i.categories.map((c) => c.category), ["Groceries", "Food", "Transport"]);
    assert.equal(i.inWidth, 1); assert.ok(i.outWidth > 0 && i.outWidth < 0.06);
    assert.equal(plain(i.commitments.monthly), "RM 930.00");         // 800 + 30 × 52/12
    assert.deepEqual(i.commitments.renewals.map((r) => r.title), ["Gym", "Rent"]);
    assert.deepEqual([i.prev, i.next, i.isCurrent], ["2026-11", "2027-01", true]);
  },
  "paste assist: finds the amount someone copied"() {
    assert.equal(amountIn("Total RM 23.40"), 23.4);
    assert.equal(amountIn("RM1,234.50 paid"), 1234.5);
    assert.equal(amountIn("12,50"), 12.5);
    assert.equal(amountIn("see you at 7"), null);              // a number, but not money
    assert.equal(amountIn("7"), 7);
    assert.equal(amountIn("SGD 15"), 15);
    assert.equal(amountIn("no numbers here"), null);
    assert.equal(amountIn("0"), null);
  },
};
