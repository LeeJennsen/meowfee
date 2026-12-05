import assert from "node:assert/strict";

const X = await import(new URL("../../src/meowfee/static/js/domain/life/exercise.js", import.meta.url).href);
const near = (a, b, eps = 0.05) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

export const tests = {
  "exercise: volume, 1RM and records"() {
    const sets = [{ ex: "squat", reps: 5, kg: 100 }, { ex: "squat", reps: 5, kg: 100 }, { ex: "pushup", reps: 20, kg: 0 }];
    assert.equal(X.volume(sets), 1000);
    near(X.epley(100, 5), 116.67);
    near(X.brzycki(100, 5), 112.5);
    near(X.e1rm(100, 5), 114.58);
    assert.equal(X.e1rm(100, 1), 100);
    assert.equal(X.e1rm(100, 20), 0); // too many reps to estimate
    near(X.weightFor(X.epley(100, 8), 8, 0), 100);
    assert.deepEqual(X.groupSets(sets).map((g) => [g.ex, g.sets.length]), [["squat", 2], ["pushup", 1]]);
    const old = [{ day: "2026-01-01", sets: [{ ex: "squat", reps: 5, kg: 90 }] }];
    assert.equal(X.records(old).squat.kg, 90);
    assert.deepEqual(X.newRecords({ sets }, old).map((r) => r.ex), ["squat"]);
    assert.deepEqual(X.newRecords({ sets: [{ ex: "squat", reps: 3, kg: 80 }] }, old), []);
    const hist = X.exerciseHistory([{ day: "2026-01-08", sets }, ...old], "squat");
    assert.deepEqual(hist.map((x) => x.day), ["2026-01-01", "2026-01-08"]);
  },
  "exercise: double progression and units"() {
    assert.equal(X.nextTarget([{ reps: 12, kg: 40 }, { reps: 12, kg: 40 }], { lo: 8, hi: 12 }).kg, 42.5);
    assert.equal(X.nextTarget([{ reps: 12, kg: 40 }, { reps: 10, kg: 40 }], { lo: 8, hi: 12 }).reps, 11);
    assert.equal(X.nextTarget([{ reps: 12, kg: 60 }], { lo: 8, hi: 12, lower: true }).kg, 65);
    near(X.toKg(100, "lb"), 45.36);
    near(X.fromKg(X.toKg(135, "lb"), "lb"), 135, 1e-9);
  },
  "exercise: METs, calories and pace"() {
    assert.equal(X.kcalFor(3.5, 60, 70), 184); // (3.5 − 1) × 3.5 × 70 × 60 / 200
    assert.equal(X.metFor("Running", { km: 10, minutes: 60 }), 10); // 10 km/h: between 9.7 (9.8) and 10.8 (10.5)
    assert.equal(X.metFor("Walking", { km: 5, minutes: 60 }), 3.7);
    assert.equal(X.metFor("Badminton", { intensity: "vigorous" }), 7);
    assert.equal(X.metFor("Yoga", { intensity: "light" }), 2);
    assert.ok(X.metFor("Hiking", { km: 10, minutes: 180, climb: 800 }) > 6);
    assert.equal(X.fmtPace(X.paceMinKm(25, 5)), "5:00");
    assert.equal(X.fmtPace(5.999), "6:00");
    near(X.speedKmh(30, 5), 10);
    near(X.pacePer100m(30, 1.5), 2);
    // Old entries keep working: category and MET from the activity name.
    assert.equal(X.catOf({ type: "Weights", minutes: 45 }), "strength");
    assert.equal(X.catOf({ type: "Heart-rate session", minutes: 20 }), "other");
    assert.equal(X.entryMet({ type: "Walking", minutes: 30 }), 3.5);
  },
  "exercise: WHO week and muscle balance"() {
    const w = X.whoWeek([
      { day: "a", type: "Running", minutes: 30, met: 9.8 },
      { day: "b", type: "Walking", minutes: 60 },
      { day: "b", type: "Weights", cat: "strength", minutes: 40, met: 5 },
      { day: "c", type: "Yoga", minutes: 30, met: 2.5 },
    ]);
    assert.equal(w.vigorous, 30);
    assert.equal(w.moderate, 100);
    assert.equal(w.equivalent, 160);
    assert.equal(w.strengthDays, 1);
    assert.equal(w.meets, false);
    const m = X.muscleLoad([{ sets: [{ ex: "bench", reps: 10, kg: 50 }] }]);
    assert.equal(m.chest.sets, 1);
    assert.equal(m.triceps.sets, 0.5);
    assert.equal(m.chest.vol, 500);
  },
  "exercise: weekly plan meets WHO and fits the goal"() {
    for (const goal of ["lose", "muscle", "fit", "healthy"]) for (const days of [2, 3, 4, 5, 6]) for (const equipment of ["gym", "none"]) {
      const p = X.weeklyPlan({ goal, level: "beginner", days, equipment, kg: 70, sex: "f", age: 30, likes: ["Badminton"] });
      const train = p.days.filter((d) => d.kind !== "rest");
      assert.equal(train.length, days, `${goal} ${days}`);
      const s = p.days.filter((d) => d.kind === "strength");
      assert.equal(s.length, p.targets.strengthDays);
      assert.ok(s.length >= (goal === "fit" ? 1 : 2), `${goal} ${days} strength`);
      for (const d of s) for (const it of d.strength) {
        assert.ok(X.exById(it.ex), it.ex);
        assert.ok(it.sets >= 2 && it.guide);
        if (equipment === "none") assert.ok(!it.kg, `${it.ex} at home needs no weight`);
      }
    }
    const m = X.weeklyPlan({ goal: "muscle", level: "intermediate", days: 4, equipment: "gym", kg: 80, sex: "m" });
    assert.deepEqual(m.days.filter((d) => d.kind === "strength").map((d) => d.title), ["Upper body", "Lower body", "Upper body", "Lower body"]);
    const h = X.weeklyPlan({ goal: "healthy", days: 3, kg: 60 });
    assert.ok(h.days.find((d) => d.kind === "cardio").cardio.tip.includes("km/h"));
    assert.ok(h.notes.some((n) => /doctor/.test(n)));
    assert.ok(h.progression.some((n) => /10%/.test(n)));
    assert.equal(X.nextDistance(3), 3.3);
    assert.deepEqual(X.spreadDays(3), [0, 2, 4]);
    // Starting weights: from a logged best, else a light share of body weight.
    assert.equal(X.startWeight("squat", { kg: 70, sex: "m" }), 27.5);
    assert.equal(X.startWeight("squat", { best: 100, reps: 8 }), 75);
    assert.equal(X.startWeight("pushup", { kg: 70 }), 0);
  },
};
