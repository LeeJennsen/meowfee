// The hybrid safe-to-spend: budget pace when a monthly budget is set, payday pace otherwise.
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const M = await js("domain/money.js");
const S = await js("domain/finance/safeToSpend.js");
const { getSafeToSpend } = await js("application/finance/getSafeToSpend.js");
const rm = (n) => M.fromDecimal(n, "MYR");
const plain = (s) => s.replace(/ /g, " ");

export const tests = {
  "safe to spend: budget pace = (budget − spent − upcoming bills) ÷ days left"() {
    // RM 3,000 budget, RM 1,200 spent, RM 300 bills to come, 16 days left (incl. today)
    const p = S.budgetPace({ monthlyBudget: rm(3000), spentToDate: rm(1200), upcomingBills: rm(300), daysLeft: 16, daysInMonth: 31 });
    assert.equal(p.mode, "budget");
    assert.equal(p.free.cents, 150000);
    assert.equal(p.daily.cents, 9375);          // 1500 / 16 = 93.75
    assert.equal(p.leftToday.cents, 9375);
    assert.equal(p.tone, "good");
  },
  "safe to spend: today's spending doesn't shrink today's allowance, it uses it up"() {
    const p = S.budgetPace({ monthlyBudget: rm(3000), spentToDate: rm(1250), upcomingBills: rm(300), spentToday: rm(50), daysLeft: 16, daysInMonth: 31 });
    assert.equal(p.daily.cents, 9375);          // as this morning
    assert.equal(p.leftToday.cents, 4375);      // 93.75 − 50
    const over = S.budgetPace({ monthlyBudget: rm(3000), spentToDate: rm(1400), upcomingBills: rm(300), spentToday: rm(200), daysLeft: 16, daysInMonth: 31 });
    assert.ok(over.leftToday.cents < 0);
    assert.equal(over.tone, "warn");
  },
  "safe to spend: per-day amounts round down, never overstating the pace"() {
    const p = S.budgetPace({ monthlyBudget: rm(100), spentToDate: rm(0), upcomingBills: rm(0), daysLeft: 3, daysInMonth: 30 });
    assert.equal(p.daily.cents, 3333);
  },
  "safe to spend: tone goes matcha → amber → crimson only as lines are crossed"() {
    const ahead = S.budgetPace({ monthlyBudget: rm(3000), spentToDate: rm(2400), upcomingBills: rm(0), daysLeft: 20, daysInMonth: 30 });
    assert.equal(ahead.tone, "warn");           // 80% spent with a third of the month gone
    const out = S.budgetPace({ monthlyBudget: rm(3000), spentToDate: rm(2900), upcomingBills: rm(200), daysLeft: 5, daysInMonth: 30 });
    assert.equal(out.tone, "bad");
    assert.equal(out.daily.cents, 0);
  },
  "safe to spend: payday pace (Meowfee's original) = (balance − committed − buffer) ÷ days to payday"() {
    const p = S.paydayPace({ balance: rm(2000), committed: rm(500), buffer: rm(100), spentToday: rm(40), days: 10 });
    assert.equal(p.mode, "payday");
    assert.equal(p.free.cents, 140000);
    assert.equal(p.daily.cents, 14400);         // (1400 + 40) / 10
    assert.equal(p.leftToday.cents, 10400);
    assert.equal(S.paydayPace({ balance: rm(100), committed: rm(300), days: 0 }).tone, "bad");
  },
  "safe to spend: the hybrid picks budget pace only when a budget above zero is set"() {
    const payday = { balance: rm(2000), committed: rm(0), days: 10 };
    const budget = { monthlyBudget: rm(3000), spentToDate: rm(0), upcomingBills: rm(0), daysLeft: 30, daysInMonth: 30 };
    assert.equal(S.safeToSpend({ budget, payday }).mode, "budget");
    assert.equal(S.safeToSpend({ budget: null, payday }).mode, "payday");
    assert.equal(S.safeToSpend({ budget: { ...budget, monthlyBudget: rm(0) }, payday }).mode, "payday");
  },
  "getSafeToSpend: counts bills still to come this month and returns calm, formatted text"() {
    const v = getSafeToSpend({
      currency: "MYR", today: "2026-12-16",
      payday: { balance: 5000, committed: 0, days: 14 },
      budget: { total: 3000, spentToDate: 1200, spentToday: 0, bills: [
        { amount: 100, every: "monthly", next: "2026-12-20" },               // counts
        { amount: 200, every: "monthly", next: "2027-01-02" },               // next month: doesn't
        { amount: 50, every: "weekly", next: "2026-12-17" },                 // 17, 24, 31: three times
        { amount: 999, every: "monthly", next: "2026-12-18", active: false }, // stopped
      ] },
    });
    assert.equal(v.mode, "budget");
    assert.equal(v.upcomingBills.cents, 25000);   // 100 + 3 × 50
    assert.equal(v.days, 16);                     // 16th to 31st
    assert.equal(v.daily.cents, Math.floor(155000 / 16));
    assert.equal(plain(v.text.pace), "RM 96.87/day comfortable pace");
    assert.match(v.text.period, /16 days left this month/);
    assert.equal(v.text.over, null);
    const afford = getSafeToSpend({ currency: "MYR", today: "2026-12-16", payday: { balance: 5000, committed: 0, days: 14, extra: 160 },
      budget: { total: 3000, spentToDate: 1200, spentToday: 0, bills: [] } });
    assert.equal(afford.daily.cents, Math.floor((3000 - 1200 - 160) * 100 / 16));   // a purchase counts against the budget too
    const none = getSafeToSpend({ currency: "MYR", today: "2026-12-16", payday: { balance: 100, committed: 400, days: 5 }, budget: null });
    assert.equal(none.mode, "payday");
    assert.equal(plain(none.text.daily), "RM 0.00");
    assert.equal(plain(none.text.over), "RM 300.00");
    assert.equal(none.text.pace, "Nothing spare for now: bills come first");
  },
};
