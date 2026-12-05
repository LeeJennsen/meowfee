// Life rules (habits, alarms), the shared item use cases, the routine toggle and Today's briefing.
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const Hb = await js("domain/life/habits.js");
const Al = await js("domain/life/alarms.js");
const { makeItems } = await js("application/items.js");
const { makeToggleDailyRoutine } = await js("application/life/toggleDailyRoutine.js");
const { getTodayBriefing } = await js("application/today/getTodayBriefing.js");

const ME = 1;
// 2026-12-07 is a Monday.
const daily = { id: 1, user_id: ME, name: "Stretch", schedule: "daily", done: { [ME]: ["2026-12-04", "2026-12-05", "2026-12-06"] } };
const weekdays = { id: 2, user_id: ME, name: "Run", schedule: "days", days: [0, 2, 4], done: { [ME]: ["2026-12-02", "2026-12-04"] } };
const weekly = { id: 3, user_id: 2, name: "Call mum", schedule: "weekly", times: 2, together: true, done: { [ME]: ["2026-11-24", "2026-11-26", "2026-12-01", "2026-12-03"] } };
const theirs = { id: 4, user_id: 2, name: "Their thing", schedule: "daily", together: false, done: {} };

function fakeItems() {
  const rows = new Map([[1, { ...daily }]]); let n = 100;
  return { rows,
    list: async (kind) => [...rows.values()], cached: () => null,
    create: async (kind, d) => { const x = { ...d, id: ++n }; rows.set(x.id, x); return x; },
    update: async (kind, id, d) => { const x = { ...rows.get(id), ...d }; rows.set(id, x); return x; },
    remove: async (kind, id) => { const x = rows.get(id) || null; rows.delete(id); return x; },
    restore: async (kind, old) => { const { id, ...d } = old; const x = { ...d, id: ++n }; rows.set(x.id, x); return x; } };
}

export const tests = {
  "habits: due days, streaks that today doesn't break yet, weekly targets"() {
    assert.ok(Hb.isDue(weekdays, "2026-12-07") && !Hb.isDue(weekdays, "2026-12-08"));
    assert.deepEqual(Hb.habitStreak(daily, daily.done[ME], "2026-12-07"), { n: 3, unit: "day" });
    assert.deepEqual(Hb.habitStreak(weekdays, weekdays.done[ME], "2026-12-07"), { n: 2, unit: "day" });   // Wed + Fri, Mon not yet
    assert.deepEqual(Hb.habitStreak(weekly, weekly.done[ME], "2026-12-07"), { n: 2, unit: "week" });
    assert.equal(Hb.bestRun(daily, daily.done[ME], "2026-12-07"), 3);
    assert.equal(Hb.mondayOf("2026-12-10"), "2026-12-07");
  },
  "habits: ticking on and off keeps other people's days"() {
    const both = { done: { [ME]: ["2026-12-06"], 2: ["2026-12-06"] } };
    const on = Hb.toggleDone(both, ME, "2026-12-07");
    assert.equal(on.on, true);
    assert.deepEqual(on.done, { [ME]: ["2026-12-06", "2026-12-07"], 2: ["2026-12-06"] });
    assert.deepEqual(Hb.toggleDone({ done: on.done }, ME, "2026-12-07").done[ME], ["2026-12-06"]);
  },
  "habits: today's list is mine and the together ones, not paused, only if due"() {
    const r = Hb.routinesOn([daily, weekdays, weekly, theirs, { ...daily, id: 9, paused: true }], ME, "2026-12-08");
    assert.deepEqual(r.map((x) => x.name), ["Stretch", "Call mum"]);
  },
  "alarms: next ring, skips, one-offs and what's still to ring today"() {
    const now = new Date(2026, 11, 7, 9, 0);   // Mon 9:00
    const work = { id: 1, time: "07:00", days: [0, 1, 2, 3, 4], label: "Work" };
    assert.equal(Al.nextRing(work, now).getDate(), 8);
    assert.equal(Al.nextRing({ ...work, skip: "2026-12-08" }, now).getDate(), 9);
    assert.equal(Al.nextRing({ time: "08:00", date: "2026-12-06" }, now), null);
    assert.equal(Al.nextRing({ ...work, on: false }, now), null);
    const later = [{ id: 2, time: "18:30", label: "Gym" }, { id: 3, time: "12:00", days: [0] }, work, { id: 4, time: "21:00", days: [1] }];
    assert.deepEqual(Al.ringingLaterToday(later, now), [{ id: 3, label: "Alarm", time: "12:00" }, { id: 2, label: "Gym", time: "18:30" }]);
  },
  async "items: delete hands back a one-time undo"() {
    const repo = fakeItems(); const uc = makeItems({ items: repo });
    const { removed, undo } = await uc.remove("habit", 1);
    assert.equal(removed.name, "Stretch"); assert.equal(repo.rows.size, 0);
    await undo(); await undo();
    assert.equal(repo.rows.size, 1);
    assert.deepEqual(await makeItems({ items: repo }).remove("habit", 999).then((r) => r.removed), null);
  },
  async "toggleDailyRoutine: saves the whole done map once, defaults to today"() {
    const repo = fakeItems();
    const toggle = makeToggleDailyRoutine({ items: repo, clock: { today: () => "2026-12-07" } });
    const r = await toggle(repo.rows.get(1), ME);
    assert.equal(r.on, true);
    assert.deepEqual(repo.rows.get(1).done[ME].slice(-2), ["2026-12-06", "2026-12-07"]);
  },
  "getTodayBriefing: pace, bills in the next 48 hours, habits and alarms, in calm words"() {
    const b = getTodayBriefing({
      today: "2026-12-07", now: new Date(2026, 11, 7, 9, 0), currency: "MYR", myId: ME,
      pace: { tone: "good", text: { pace: "RM 45.00/day comfortable pace" } },
      recurring: [
        { id: 1, title: "Rent", amount: 900, every: "monthly", next: "2026-12-08" },
        { id: 2, title: "Netflix", amount: 55, every: "monthly", next: "2026-12-05" },
        { id: 3, title: "Insurance", amount: 200, every: "yearly", next: "2026-12-10" },
        { id: 4, title: "Salary", type: "income", amount: 4000, every: "monthly", next: "2026-12-07" },
      ],
      habits: [daily, weekdays], alarms: [{ id: 2, time: "18:30", label: "Gym" }],
    });
    assert.equal(b.money.text, "RM 45.00/day comfortable pace");
    assert.deepEqual(b.bills.map((x) => [x.title, x.when, x.amount.replace(/ /g, " ")]), [["Netflix", "Overdue", "RM 55.00"], ["Rent", "Tomorrow", "RM 900.00"]]);
    assert.equal(b.routineText, "0 of 2 habits done");
    assert.deepEqual(b.alarms.map((a) => a.label), ["Gym"]);
    assert.equal(b.empty, false);
    assert.equal(getTodayBriefing({ today: "2026-12-07", now: new Date(), currency: "MYR", myId: ME }).empty, true);
  },
};
