// The numpad's inline receipt maths (safe parser, never eval) and the finance rules around it.
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const R = await js("domain/calc/receipt.js");
const D = await js("domain/dates.js");
const Rec = await js("domain/finance/recurring.js");
const L = await js("domain/finance/ledger.js");
const T = await js("domain/finance/transaction.js");
const Def = await js("domain/finance/defaults.js");
const M = await js("domain/money.js");
const rm = (n) => M.fromDecimal(n, "MYR");
const cents = (src, cur = "MYR") => R.evalReceipt(src, cur).cents;

export const tests = {
  "receipt: + − × ÷, brackets, decimals and a trailing ="() {
    assert.equal(cents("18.90 + 2.50 ="), 2140);
    assert.equal(cents("18.90+2.50"), 2140);
    assert.equal(cents("45 ÷ 3"), 1500);
    assert.equal(cents("45 / 4"), 1125);
    assert.equal(cents("3 × 4.35"), 1305);
    assert.equal(cents("3 * 4.35"), 1305);
    assert.equal(cents("(12 + 8.5) × 1.06"), 2173);
    assert.equal(cents("100 − 15.5"), 8450);
    assert.equal(cents("1,250.00 + 10"), 126000);
    assert.equal(cents("2 + 3 × 4"), 1400);           // × before +
    assert.equal(cents("0.1 + 0.2"), 30);             // no floating-point leftovers
    assert.equal(cents("12.5"), 1250);
    assert.equal(cents("1500 + 250", "IDR"), 175000);
  },
  "receipt: refuses anything that isn't arithmetic (no names, powers, code)"() {
    for (const bad of ["", "=", "2^8", "sin(30)", "alert(1)", "1;2", "x + 1", "constructor", "1 ÷ 0", "(", "2 +"]) {
      assert.throws(() => R.evalReceipt(bad, "MYR"), R.CalcError, bad);
    }
    assert.equal(R.tryReceipt("2 +", "MYR"), null);
    assert.ok(R.isExpression("18.90 + 2.5"));
    assert.ok(!R.isExpression("18.90"));
    assert.ok(!R.isExpression("-5"));
  },
  "dates: relative headers, month maths that never skips February"() {
    assert.equal(D.dayHeader("2026-12-05", "2026-12-05"), "Today");
    assert.equal(D.dayHeader("2026-12-04", "2026-12-05"), "Yesterday");
    assert.equal(D.dayHeader("2026-11-28", "2026-12-05"), "Sat, 28 Nov");
    assert.equal(D.dayHeader("2026-12-02", "2026-12-05"), "Wed, 2 Dec");
    assert.equal(D.dayHeader("2025-12-05", "2026-12-05"), "Fri, 5 Dec 2025");
    assert.equal(D.relativeDay("2026-12-02", "2026-12-05").bucket, "week");
    assert.equal(D.addMonths("2026-01-31", 1), "2026-02-28");
    assert.equal(D.addMonths("2028-01-31", 1), "2028-02-29");
    assert.equal(D.addMonths("2026-02-28", 1, 31), "2026-03-31");
    assert.equal(D.daysBetween("2026-03-28", "2026-04-02"), 5);   // across a DST change elsewhere
    assert.ok(D.isDayKey("2026-02-28") && !D.isDayKey("2026-02-30"));
  },
  "recurring: next dates keep their day, due soon, monthly commitment, settle advances"() {
    const rent = { title: "Rent", amount: rm(1200), every: "monthly", next: "2026-01-31" };
    assert.deepEqual(Rec.occurrences(rent, "2026-01-01", "2026-04-30"), ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
    const gym = { amount: rm(30), every: "weekly", next: "2026-12-04" };
    const tv = { amount: rm(55), every: "monthly", next: "2026-12-06" };
    const ins = { amount: rm(1200), every: "yearly", next: "2027-03-01" };
    const old = { amount: rm(10), every: "monthly", next: "2026-12-05", active: false };
    assert.deepEqual(Rec.dueWithin([gym, tv, ins, old], "2026-12-05", 2), [gym, tv]);   // gym is overdue
    assert.ok(Rec.isOverdue(gym, "2026-12-05"));
    assert.equal(Rec.monthlyCommitment([gym, tv, ins, old], "2026-12-05", "MYR").cents, Math.round(3000 * 52 / 12) + 5500 + 10000);
    assert.deepEqual(Rec.advance(tv), { next: "2027-01-06", active: true });
    assert.deepEqual(Rec.advance({ ...tv, until: "2026-12-31" }), { next: "2027-01-06", active: false });
  },
  "ledger: grouped by day with daily net, filters, cash flow and categories"() {
    const t = (id, type, amt, date, extra = {}) => ({ id, type, amount: rm(amt), date, ...extra });
    const list = [
      t(1, "expense", 14.5, "2026-12-05", { category: "Food", note: "Nasi lemak", wallet: 1 }),
      t(2, "income", 250, "2026-12-05", { category: "Salary", wallet: 2 }),
      t(3, "transfer", 100, "2026-12-04", { wallet: 2, toWallet: 1 }),
      t(4, "expense", 30, "2026-12-04", { category: "Transport", wallet: 1 }),
    ];
    const g = L.groupByDay(list, "2026-12-05", "MYR");
    assert.deepEqual(g.map((x) => [x.label, x.net.cents]), [["Today", 23550], ["Yesterday", -3000]]);
    assert.equal(g[0].out.cents, 1450);
    assert.deepEqual(L.filterTransactions(list, { text: "nasi" }).map((x) => x.id), [1]);
    assert.deepEqual(L.filterTransactions(list, { wallet: 1 }).map((x) => x.id), [1, 3, 4]);
    const cf = L.cashflow(list, "MYR");
    assert.equal(cf.net.cents, 20550);
    assert.equal(Math.round(cf.savingsRate * 100), 82);
    assert.deepEqual(L.byCategory(list, "MYR").map((x) => x.category), ["Transport", "Food"]);
  },
  "transaction: validation, with the field to fix"() {
    const ok = { type: "expense", amount: rm(10), date: "2026-12-05" };
    assert.equal(T.validateTransaction(ok), ok);
    const field = (t) => { try { T.validateTransaction(t); return null; } catch (e) { return e.field; } };
    assert.equal(field({ ...ok, amount: rm(0) }), "amount");
    assert.equal(field({ ...ok, date: "2026-13-01" }), "date");
    assert.equal(field({ ...ok, type: "transfer", wallet: 1, toWallet: 1 }), "toWallet");
    assert.equal(field({ ...ok, type: "transfer" }), "toWallet");
    assert.equal(field({ ...ok, type: "transfer", wallet: 1 }), null);    // to outside Meowfee
    assert.deepEqual(T.swapWallets({ wallet: 1, toWallet: 2 }), { wallet: 2, toWallet: 1 });
  },
  "defaults: the usual wallet for this time of day and the most used categories"() {
    const h = [
      { wallet: "tng", category: "Food", hour: 8 }, { wallet: "tng", category: "Food", hour: 9 },
      { wallet: "card", category: "Groceries", hour: 20 }, { wallet: "card", category: "Groceries", hour: 21 }, { wallet: "card", category: "Fun", hour: 21 },
    ];
    assert.equal(Def.smartDefaults(h, { hour: 8 }).wallet, "tng");
    assert.equal(Def.smartDefaults(h, { hour: 20 }).wallet, "card");
    assert.deepEqual(Def.smartDefaults(h, { hour: 12, top: 2 }).categories, ["Food", "Groceries"]);
    assert.deepEqual(Def.noteSuggestions([{ note: "Kopi" }, { note: "Kopi" }, { note: "Kopitiam" }, { note: "Rent" }], "kop"), ["Kopi", "Kopitiam"]);
  },
};
