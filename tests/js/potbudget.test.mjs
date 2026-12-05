// Savings pots linked to a budget category count against that budget (domain/finance/budget).
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const B = await js("domain/finance/budget.js");
const pots = [{ id: 1, budget_cat: "Travel" }, { id: 2 }, { id: 3, budget_cat: "Kids" }];

export const tests = {
  "pots → budget: money moved into a linked pot counts in its category; unlinked pots don't"() {
    const r = B.potBudgetSpend([{ goal: 1, amount: 300 }, { goal: 2, amount: 50 }, { goal: 1, amount: 20 }, { goal: 3, amount: 10 }, { goal: 9, amount: 99 }], pots);
    assert.deepEqual(r, { Travel: 320, Kids: 10 });
  },
  "pots → budget: taking money back out gives the budget back, never below zero spent"() {
    const r = B.potBudgetSpend([{ goal: 1, amount: 100 }, { goal: 1, amount: 40, out: true }], pots);
    assert.deepEqual(r, { Travel: 60 });
    assert.deepEqual(B.withPotSpend({ Travel: 50, Food: 12 }, { Travel: 60, Kids: -5 }), { Travel: 110, Food: 12, Kids: 0 });
  },
  "pots → budget: no pots, no moves, nothing changes"() {
    assert.deepEqual(B.potBudgetSpend([], pots), {});
    assert.deepEqual(B.potBudgetSpend(undefined, undefined), {});
    assert.deepEqual(B.withPotSpend({ Food: 5 }, {}), { Food: 5 });
  },
};
