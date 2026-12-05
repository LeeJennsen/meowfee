// The Finance engine and forecast (moved out of the screens into domain/finance/).
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const { makeFinanceEngine } = await js("domain/finance/engine.js");
const { makeForecast } = await js("domain/finance/forecast.js");
const { affordVerdict, accountDip } = await js("domain/finance/afford.js");
const { canIAfford } = await js("application/finance/canIAfford.js");
const M = await js("domain/money.js");

const ME = 1, PARTNER = 2;
function setup(today = "2026-12-05", scope = "all") {
  const ctx = { fx: { base: "MYR", rates: { MYR: 1, SGD: 0.3 } }, mine: (x) => x.user_id === ME, today: () => today, scope: () => scope };
  const E = makeFinanceEngine(ctx);
  return { E, F: makeForecast(E, ctx), ctx };
}
const data = () => ({
  account: [
    { id: 1, user_id: ME, type: "bank", name: "Maybank", opening: 1000 },
    { id: 2, user_id: ME, type: "card", name: "Visa", opening: 0 },
    { id: 3, user_id: PARTNER, type: "ewallet", name: "TNG", opening: 200, joint: true },
    { id: 4, user_id: ME, type: "bank", name: "Savings", opening: 5000 },
  ],
  expense: [
    { user_id: ME, type: "expense", amount: 50, account: 1, date: "2026-12-01", split: "shared", cat: "Food" },
    { user_id: ME, type: "income", amount: 300, account: 1, date: "2026-12-02", cat: "Salary" },
    { user_id: ME, type: "transfer", amount: 100, account: 1, to_account: 4, date: "2026-12-03" },
    { user_id: ME, type: "expense", amount: 80, account: 2, date: "2026-12-04", cat: "Fun" },
    { user_id: PARTNER, type: "expense", amount: 30, currency: "SGD", account: 3, date: "2026-12-04", split: "shared", cat: "Food" },
    { user_id: ME, type: "expense", amount: 20, account: 1, date: "2026-12-05", cat: "Food", tags: ["adjustment"] },
  ],
  recurring: [
    { id: 10, user_id: ME, type: "income", title: "Salary", amount: 4000, account: 1, every: "monthly", next: "2026-12-25" },
    { id: 11, user_id: ME, type: "expense", title: "Rent", amount: 900, account: 1, every: "monthly", next: "2026-12-07", cat: "Rent" },
    { id: 12, user_id: ME, type: "transfer", title: "Save", amount: 0, percent: 10, after: 10, account: 1, to_account: 4 },
  ],
  goal: [{ id: 20, user_id: ME, accounts: [4] }], itx: [], holding: [], asset: [], fincfg: [], budget: [],
});

export const tests = {
  "engine: balances in each account's currency, transfers in and out, adjustments counted"() {
    const { E } = setup(); const m = data(); m.cfg = E.cfgOf(m);
    assert.equal(E.accountBalance(m, m.account[0]), 1000 - 50 + 300 - 100 - 20);
    assert.equal(E.accountBalance(m, m.account[3]), 5100);
    assert.equal(E.accountBalance(m, m.account[0], "2026-12-01"), 950);
    assert.equal(E.debtOwed(m, m.account[1]), 80);
    assert.equal(E.convert(30, "SGD", "MYR"), 100);
  },
  "engine: who owes whom, shares per view, real spending only"() {
    const { E } = setup(); const m = data(); m.cfg = E.cfgOf(m);
    assert.equal(E.balance(m.expense), 25 - 50);        // I paid half of 50 for them, they paid half of RM100 for me
    assert.equal(E.shareFor(m.expense[0], "me"), 25);
    assert.equal(E.shareFor(m.expense[4], "me"), 50);   // SGD 30 = RM 100, shared
    assert.ok(!E.isSpend(m.expense[5]));
    assert.equal(E.monthStats(m, "2026-12", "all").spent, 50 + 80 + 100);
    assert.equal(E.monthStats(m, "2026-12", "me").income, 300);
  },
  "engine: views, net worth and goals"() {
    const { E } = setup(); const m = data(); m.cfg = E.cfgOf(m);
    assert.equal(E.ownerOf(m.account[2]), "ours");
    assert.ok(E.inView(m.account[2], "ours") && !E.inView(m.account[0], "ours"));
    const nw = E.netWorth(m, "all");
    assert.equal(E.accountBalance(m, m.account[2]), 100);     // SGD 30 = RM 100 out of TNG
    assert.equal(Math.round(nw.net), 1130 + 5100 + 100 - 80);
    assert.equal(E.goalSaved(m, m.goal[0]), 5100);
  },
  "engine: loans, card payoff, months and schedules"() {
    const { E } = setup();
    const st = E.loanStatus({ principal: 12000, rate: 0, tenure: 12, start: "2026-06-05" }, "2026-12-05");
    assert.equal(st.paid, 6); assert.equal(Math.round(st.outstanding), 6000);
    assert.equal(Math.round(E.loanPayment(100000, 4, 360)), 477);
    assert.equal(E.cardPayoff(1000, 0, { fixed: 100 }).months, 10);
    assert.equal(E.addMonths("2026-01-31", 1), "2026-02-28");   // no longer skips into March
    assert.equal(E.addPeriod("2026-01-31", "monthly"), "2026-02-28");
    assert.deepEqual(E.lastMonths(3), ["2026-10", "2026-11", "2026-12"]);
    assert.equal(E.monthlyCost({ amount: 120, every: "yearly" }), 10);
  },
  "forecast: expected movements, payday transfers, balances day by day"() {
    const { E, F } = setup(); const m = data(); m.cfg = E.cfgOf(m);
    const ev = F.events(m, 30);
    assert.deepEqual(ev.map((e) => [e.date, e.kind, e.title]), [["2026-12-07", "bill", "Rent"], ["2026-12-25", "income", "Salary"], ["2026-12-25", "transfer", "Save"]]);
    assert.equal(ev[2].amount, 400);                    // 10% of the salary
    const p = F.projections(m, 30).find((x) => x.a.id === 1);
    assert.equal(p.low.balance, 1130 - 900);
    assert.equal(p.end, 1130 - 900 + 4000 - 400);
  },
  "forecast: safe-to-spend inputs (payday pace) count bills before payday, cards and set-asides"() {
    const { E, F } = setup(); const m = data(); m.cfg = E.cfgOf(m);
    const s = F.safeToSpendInputs(m, "all");
    assert.equal(s.until, "2026-12-25");
    assert.equal(s.days, 20);
    assert.deepEqual(s.accounts.map((a) => a.id).sort(), [1, 3]);   // Savings is set aside for a goal
    assert.equal(s.balance, 1130 + 100);
    assert.equal(s.committed, 900 + 80);                           // rent before payday + the card balance
    assert.equal(s.budget, null);
    m.budget = [{ cat: "Food", amount: 600 }];
    assert.equal(F.safeToSpendInputs(m, "all").budget.total, 600);
  },
  "afford: verdicts and dips"() {
    const rm = (n) => M.fromDecimal(n, "MYR");
    assert.equal(affordVerdict({ afterFree: rm(-1), afterDaily: rm(0), beforeDaily: rm(50), usual: null }), "no");
    assert.equal(affordVerdict({ afterFree: rm(500), afterDaily: rm(40), beforeDaily: rm(50), usual: null }), "yes");
    assert.equal(affordVerdict({ afterFree: rm(500), afterDaily: rm(20), beforeDaily: rm(50), usual: rm(30) }), "maybe");
    assert.equal(affordVerdict({ afterFree: rm(500), afterDaily: rm(10), beforeDaily: rm(50), usual: rm(30) }), "no-ish");
    assert.deepEqual(accountDip({ pts: [["2026-12-05", 300], ["2026-12-07", 100], ["2026-12-25", 900]] }, 150, "2026-12-25", true), { date: "2026-12-07", balance: -50 });
    assert.equal(accountDip({ pts: [["2026-12-05", 300]] }, 100, null, false), null);
  },
  "canIAfford: the answer uses the same rounded pace as the card"() {
    const { E, F } = setup(); const m = data(); m.cfg = E.cfgOf(m);
    const r = canIAfford({ forecast: F, m, scope: "all", price: 100, currency: "MYR", today: "2026-12-05", account: m.account[0],
      convert: E.convert, dateLabel: (d) => d });
    // RM 250 free over 20 days: RM 12.50 a day now, RM 7.50 after; usually ~RM 16.43 a day (RM 230 over the 14-day minimum)
    const plain = (t) => t.replace(/\u00a0/g, " ");
    assert.equal(r.verdict, "no-ish");
    assert.equal(plain(r.summary), "After it you'd have RM 7.50 a day until 2026-12-25 (now RM 12.50).");
    assert.match(plain(r.usual), /usually spend about RM 16\.43 a day/);
    assert.equal(r.dip, null);
    const big = canIAfford({ forecast: F, m, scope: "all", price: 1000, currency: "MYR", today: "2026-12-05", account: m.account[0], convert: E.convert, dateLabel: (d) => d });
    assert.equal(big.verdict, "no");
    assert.match(big.dip, /Maybank would go down to/);
  },
};
