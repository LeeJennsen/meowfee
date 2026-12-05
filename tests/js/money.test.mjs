// domain/money (whole minor units) and the adapter's decimal ↔ Money boundary.
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const M = await js("domain/money.js");
const { toEntity, toItem } = await js("adapters/persistence/mapping.js");
const myr = (c) => M.money(c, "MYR");
// Intl puts a no-break space after "RM" (so it never wraps apart); compare as plain spaces.
const fm = (...a) => M.formatMoney(...a).replace(/\u00a0/g, " ");

export const tests = {
  "money: decimals become whole cents, rounded half away from zero"() {
    assert.equal(M.fromDecimal(18.9, "MYR").cents, 1890);
    assert.equal(M.fromDecimal(0.1 + 0.2, "MYR").cents, 30);
    assert.equal(M.fromDecimal(1.005, "MYR").cents, 101);
    assert.equal(M.fromDecimal(-2.675, "MYR").cents, -268);
    assert.equal(M.fromDecimal("12.5", "MYR").cents, 1250);
    assert.equal(M.fromDecimal(1500, "JPY").cents, 1500);       // no minor unit
    assert.equal(M.fromDecimal(1.2345, "KWD").cents, 1235);     // three
    assert.equal(M.fromDecimal(0, "MYR").cents, 0);
    assert.throws(() => M.fromDecimal("abc", "MYR"), M.MoneyError);
    assert.throws(() => M.money(1.5, "MYR"), M.MoneyError);
  },
  "money: every 2-decimal amount survives decimal → cents → decimal exactly"() {
    for (let c = -100_000; c <= 100_000; c += 7) assert.equal(M.toDecimal(M.fromDecimal(c / 100, "MYR")), c / 100);
    for (const v of [0.01, 0.07, 0.29, 1.15, 4.35, 19.99, 1234567.89, 9999999999.99]) assert.equal(M.toDecimal(M.fromDecimal(v, "MYR")), v);
    assert.equal(M.toDecimal(M.money(150000000, "IDR")), 1500000);
  },
  "money: arithmetic stays exact and refuses mixed currencies"() {
    assert.equal(M.add(myr(1890), myr(250)).cents, 2140);
    assert.equal(M.sub(myr(100), myr(250)).cents, -150);
    assert.equal(M.mul(myr(1000), 0.06).cents, 60);
    assert.equal(M.mul(myr(333), 0.5).cents, 167);
    assert.equal(M.sum([myr(10), myr(20), myr(30)]).cents, 60);
    assert.equal(M.sum([], "MYR").cents, 0);
    assert.throws(() => M.add(myr(1), M.money(1, "SGD")), M.MoneyError);
    assert.equal(M.ratio(myr(250), myr(1000)), 0.25);
    assert.equal(M.ratio(myr(1), myr(0)), 0);
  },
  "money: allocate splits without losing a sen"() {
    assert.deepEqual(M.allocate(myr(1000), 3).map((x) => x.cents), [334, 333, 333]);
    assert.deepEqual(M.allocate(myr(-1000), 3).map((x) => x.cents), [-334, -333, -333]);
    assert.equal(M.sum(M.allocate(myr(1001), 7)).cents, 1001);
    assert.equal(M.divideFloor(myr(1000), 3).cents, 333);
    assert.equal(M.divideFloor(myr(-1000), 3).cents, -333);
  },
  "money: formatMoney is the one way money becomes text, and can be masked"() {
    assert.equal(fm(myr(123450)), "RM 1,234.50");
    assert.equal(fm(myr(-1450), { sign: "always" }), "-RM 14.50");
    assert.equal(fm(myr(25000), { sign: "always" }), "+RM 250.00");
    assert.equal(fm(myr(123450), { masked: true }), "RM ••••••");
    assert.equal(fm(myr(-5), { masked: true }), "RM ••••••");   // no sign either
    assert.equal(fm(M.money(1500000, "IDR")), "Rp 15.000");
    assert.equal(fm(M.money(1999, "USD")), "$19.99");
  },
  "mapping: server items become Money and go back unchanged"() {
    const item = { id: 7, user_id: 1, kind: "expense", private: false, created_at: 1764900000, updated_at: 1764900000,
      type: "expense", amount: 18.9, currency: "MYR", date: "2026-12-05", account: 3, cat: "Food", title: "Kopi", split: "shared",
      tags: ["work"], fields: { receipt: "A1" }, relief: "lifestyle", recurring: 9 };
    const t = toEntity(item, "MYR");
    assert.deepEqual(t.amount, { cents: 1890, currency: "MYR" });
    assert.equal(t.wallet, 3); assert.equal(t.category, "Food"); assert.equal(t.split, "shared");
    assert.deepEqual(t.extra, { fields: { receipt: "A1" }, relief: "lifestyle", recurring: 9, private: false });
    const back = toItem(t);
    for (const k of ["type", "amount", "currency", "date", "account", "cat", "title", "split", "tags", "fields", "relief", "recurring", "private"]) assert.deepEqual(back[k], item[k], k);
    assert.ok(!("id" in back) && !("user_id" in back));
  },
  "mapping: no currency means the household's base; only changed fields are sent"() {
    const t = toEntity({ id: 1, amount: 5, created_at: Date.UTC(2026, 11, 5, 4) / 1000 }, "SGD");
    assert.deepEqual(t.amount, { cents: 500, currency: "SGD" });
    assert.equal(t.type, "expense");
    assert.match(t.date, /^2026-12-0[45]$/);
    assert.deepEqual(toItem({ category: "Transport" }), { cat: "Transport" });
    assert.deepEqual(toItem({ amount: M.money(2140, "MYR") }), { amount: 21.4, currency: "MYR" });
  },
};
