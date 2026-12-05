// Use cases with fake ports: no server, no browser.
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const { makeRecordTransaction, makeTransferBetweenWallets, makeUpdateOrDeleteTransaction, TransactionError } = await js("application/finance/transactions.js");
const { makeSettleRecurringBill } = await js("application/finance/settleRecurringBill.js");
const { makeBackup, BackupError } = await js("application/data/backup.js");
const { assertPort, PORTS } = await js("application/ports.js");
const M = await js("domain/money.js");

function fakeRepo() {
  const rows = new Map(); let n = 0;
  return {
    rows,
    async create(t) { const hit = [...rows.values()].find((x) => x.ref && x.ref === t.ref); if (hit) return hit; const s = { ...t, id: ++n }; rows.set(s.id, s); return s; },
    async update(id, ch) { const s = { ...rows.get(id), ...ch }; rows.set(id, s); return s; },
    async remove(id) { const old = rows.get(id) || null; rows.delete(id); return old; },
    async restore(t) { const { id, ...rest } = t; return this.create({ ...rest, ref: undefined }); },
    async list() { return [...rows.values()]; },
  };
}
const clock = { now: () => 0, today: () => "2026-12-05", hour: () => 9 };
let seq = 0;
const ids = { newId: () => `ref${String(++seq).padStart(8, "0")}` };
const buzz = [];
const haptics = { impactLight: () => buzz.push("light"), impactMedium: () => buzz.push("medium"), notifySuccess: () => buzz.push("success") };

export const tests = {
  "ports: assertPort names what an adapter is missing"() {
    assert.throws(() => assertPort("HapticsPort", { impactLight() {} }), /impactMedium, notifySuccess/);
    assert.ok(assertPort("TransactionRepository", fakeRepo()));
    assert.ok(Object.keys(PORTS).length >= 12);
  },
  async "RecordTransaction: a receipt sum becomes the amount, with sensible defaults"() {
    const repo = fakeRepo();
    const record = makeRecordTransaction({ transactions: repo, clock, ids, haptics });
    const t = await record({ amount: "18.90 + 2.50 =", currency: "MYR", wallet: 1, title: "  Lunch  " });
    assert.deepEqual(t.amount, M.money(2140, "MYR"));
    assert.equal(t.type, "expense"); assert.equal(t.date, "2026-12-05"); assert.equal(t.category, "Other");
    assert.equal(t.split, "mine"); assert.equal(t.title, "Lunch"); assert.match(t.ref, /^ref\d+$/);
    assert.equal(buzz.at(-1), "success");
    const inc = await record({ type: "income", amount: 5000, currency: "MYR", wallet: 2 });
    assert.equal(inc.category, "Other income"); assert.equal(inc.amount.cents, 500000);
  },
  async "RecordTransaction: retrying the same save doesn't make a copy"() {
    const repo = fakeRepo();
    const record = makeRecordTransaction({ transactions: repo, clock, ids });
    await record({ amount: 10, currency: "MYR", ref: "fixedref01" });
    await record({ amount: 10, currency: "MYR", ref: "fixedref01" });
    assert.equal(repo.rows.size, 1);
  },
  async "RecordTransaction: bad input is refused with the field to fix, and nothing is saved"() {
    const repo = fakeRepo();
    const record = makeRecordTransaction({ transactions: repo, clock, ids });
    for (const [input, field] of [[{ amount: "0", currency: "MYR" }, "amount"], [{ amount: "2^8", currency: "MYR" }, "amount"],
      [{ amount: 5, currency: "MYR", date: "2026-02-30" }, "date"], [{ type: "transfer", amount: 5, currency: "MYR", wallet: 1, toWallet: 1 }, "toWallet"]]) {
      await assert.rejects(record(input), (e) => e instanceof TransactionError && e.field === field);
    }
    assert.equal(repo.rows.size, 0);
  },
  async "TransferBetweenWallets: a transfer, or settling up with your partner"() {
    const repo = fakeRepo();
    const move = makeTransferBetweenWallets({ transactions: repo, clock, ids });
    const t = await move({ from: 1, to: 2, amount: "50", currency: "MYR" });
    assert.equal(t.type, "transfer"); assert.equal(t.wallet, 1); assert.equal(t.toWallet, 2); assert.equal(t.category, null);
    const s = await move({ from: 1, amount: 20, currency: "MYR", settle: true });
    assert.equal(s.type, "settle"); assert.equal(s.toWallet, null);
  },
  async "UpdateOrDeleteTransaction: sends only what changed; delete has a one-time undo"() {
    const repo = fakeRepo();
    const record = makeRecordTransaction({ transactions: repo, clock, ids });
    const t = await record({ amount: 12, currency: "MYR", category: "Food" });
    let sent = null;
    const spy = { ...repo, update: async (id, ch) => { sent = ch; return repo.update(id, ch); } };
    const uc = makeUpdateOrDeleteTransaction({ transactions: spy, haptics });
    assert.equal(await uc.update(t, { category: "Food" }), t);   // nothing changed: nothing sent
    assert.equal(sent, null);
    await uc.update(t, { category: "Groceries", amountText: "12 + 3" });
    assert.deepEqual(Object.keys(sent).sort(), ["amount", "category"]);
    assert.equal(sent.amount.cents, 1500);
    const { removed, undo } = await uc.remove(t.id);
    assert.equal(removed.id, t.id); assert.equal(repo.rows.size, 0);
    await undo(); await undo();
    assert.equal(repo.rows.size, 1);
  },
  async "SettleRecurringBill: counts the payday transfers it made"() {
    const settle = makeSettleRecurringBill({ recurring: { settle: async () => ({ posted: [{ type: "income" }, { type: "transfer" }, { type: "transfer" }] }) } });
    assert.equal((await settle(4)).transfers, 2);
  },
  async "SettleRecurringBill: Undo removes what was posted and puts the schedule back"() {
    const calls = [];
    const recurring = {
      settle: async (id) => ({ posted: [{ id: 91, type: "expense" }], was: { next: "2026-12-06", active: true } }),
      unsettle: async (id, was, ids) => calls.push([id, was, ids]),
    };
    const r = await makeSettleRecurringBill({ recurring })(4);
    await r.undo();
    assert.deepEqual(calls, [[4, { next: "2026-12-06", active: true }, [91]]]);
  },
  async "Backup: export names the file by date; import is counted before anything is written"() {
    const calls = [];
    const backup = { exportAll: async () => ({ items: [1, 2, 3] }), csvUrl: () => "/api/export/expense.csv",
      importAll: async (data, { dryRun }) => { calls.push(dryRun); return { total: dryRun ? { created: 2, unchanged: 1 } : { created: 2 }, problems: [] }; } };
    const saved = [];
    const files = { saveJson: async (n, d) => saved.push([n, d]), download: async (u, n) => saved.push([n, u]), pickText: async () => JSON.stringify({ items: [{ kind: "expense" }] }) };
    const b = makeBackup({ backup, files, clock });
    assert.deepEqual(await b.exportJson(), { items: 3 });
    await b.exportCsv();
    assert.deepEqual(saved.map((x) => x[0]), ["meowfee-backup-2026-12-05.json", "meowfee-transactions-2026-12-05.csv"]);
    const plan = await b.prepareImport();
    assert.deepEqual(calls, [true]);                 // only the dry run so far
    assert.equal(plan.summary.created, 2); assert.equal(plan.summary.unchanged, 1); assert.equal(plan.summary.invalid, 0);
    await plan.apply();
    assert.deepEqual(calls, [true, false]);
  },
  async "Backup: cancelling or picking the wrong file is handled calmly"() {
    const backup = { importAll: async () => { throw new Error("should not be called"); } };
    const pick = (text) => makeBackup({ backup, clock, files: { pickText: async () => text } });
    assert.equal(await pick(null).prepareImport(), null);
    await assert.rejects(pick("not json").prepareImport(), BackupError);
    await assert.rejects(pick("{\"hello\":1}").prepareImport(), BackupError);
  },
};
