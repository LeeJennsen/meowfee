// Finance Overview's month (GetMonthOverview over domain/finance/budget) and wallet balance sync.
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const B = await js("domain/finance/budget.js");
const R = await js("domain/finance/reconcile.js");
const { getMonthOverview } = await js("application/finance/monthOverview.js");
const plain = (s) => s.replace(/[\u00a0\u202f]/g, " ");

export const tests = {
  "budget tones: good under 80%, warn from 80%, bad over 100%"() {
    assert.equal(B.budgetTone(7999, 10000), "good");
    assert.equal(B.budgetTone(8000, 10000), "warn");
    assert.equal(B.budgetTone(10000, 10000), "warn");
    assert.equal(B.budgetTone(10001, 10000), "bad");
  },
  "savings rate and days left in the month"() {
    assert.equal(B.savingsRate(500000, 350000), 30);
    assert.equal(B.savingsRate(0, 100), null);
    assert.equal(B.daysLeftInMonth("2026-12", "2026-12-05"), 27);
    assert.equal(B.daysLeftInMonth("2026-12", "2026-12-31"), 1);
    assert.equal(B.daysLeftInMonth("2026-11", "2026-12-05"), 0);
    assert.equal(B.daysLeftInMonth("2027-02", "2026-12-05"), 28);
  },
  "month overview: four metrics, budget left, pace and budget vs. actual in sen"() {
    const o = getMonthOverview({ currency: "MYR", month: "2026-12", today: "2026-12-05", balance: 1234.5, netWorth: 50000,
      income: 5000, spent: 0.1 + 0.2 + 349.7, budgets: [{ cat: "Food", amount: 400 }, { cat: "Transport", amount: 100 }],
      byCat: { Food: 330, Transport: 20.0, Fun: 15 } });
    assert.equal(plain(o.metrics.income.text), "RM 5,000.00");
    assert.equal(plain(o.metrics.spent.text), "RM 350.00");
    assert.equal(plain(o.metrics.left.text), "RM 150.00");          // 500 − (330 + 20); Fun has no budget
    assert.equal(o.metrics.net.rate, "93%");
    assert.equal(plain(o.pace.daily), "RM 5.55");                  // 150 ÷ 27, rounded down
    assert.deepEqual(o.budget.map((b) => [b.category, b.tone, b.pct]), [["Food", "warn", 83], ["Transport", "good", 20], ["Fun", "none", null]]);
    assert.equal(plain(o.netWorth), "RM 50,000.00");
  },
  "month overview: over budget, no income, masked, past month has no pace"() {
    const o = getMonthOverview({ currency: "MYR", month: "2026-11", today: "2026-12-05", masked: true, balance: 0,
      income: 0, spent: 120, budgets: [{ cat: "Food", amount: 100 }], byCat: { Food: 120 } });
    assert.equal(o.budget[0].tone, "bad");
    assert.equal(o.metrics.left.tone, "bad");
    assert.equal(o.metrics.net.rate, null);
    assert.equal(o.pace, null);
    assert.ok(!/120/.test(o.metrics.spent.text));                 // the eye hides amounts
  },
  "balance sync: adjustment to match the bank, cards count what you owe"() {
    assert.equal(R.balanceAdjustment(100000, 95050), -4950);
    assert.equal(R.balanceAdjustment(-20000, 25000, { liability: true }), -5000);
    assert.equal(R.balanceAdjustment(5000, 5000), 0);
    assert.equal(R.reconcileDue({ auto_balance: true, reported_at: "2026-12-05T10:00", reconciled_at: "2026-12-04T10:00" }), true);
    assert.equal(R.reconcileDue({ auto_balance: true, reported_at: "2026-12-05T10:00", reconciled_at: "2026-12-05T10:00" }), false);
    assert.equal(R.reconcileDue({ auto_balance: false, reported_at: "2026-12-05T10:00" }), false);
    // A statement that ended before the balance was last set to the bank's: never adjust to it.
    assert.equal(R.closingSuperseded("2026-12-03", "2026-11-30"), true);
    assert.equal(R.closingSuperseded("2026-12-03", "2026-12-03"), false);
    assert.equal(R.closingSuperseded(null, "2026-12-05"), false);
  },
};
const { balanceSyncAdjustment } = await js("application/finance/balanceSync.js");
tests["balance sync use case: decimal adjustment without float drift"] = () => {
  assert.deepEqual(balanceSyncAdjustment({ book: 0.1 + 0.2, reported: 10.3, currency: "MYR" }), { type: "income", amount: 10 });
  assert.deepEqual(balanceSyncAdjustment({ book: -200, reported: 250, currency: "MYR", liability: true }), { type: "expense", amount: 50 });
  assert.equal(balanceSyncAdjustment({ book: 5, reported: 5, currency: "MYR" }), null);
};
