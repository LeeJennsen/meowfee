import assert from "node:assert/strict";

const C = await import(new URL("../../src/meowfee/static/js/domain/calc/calcmath.js", import.meta.url).href);
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const throws = (f) => assert.throws(f, C.CalcError);

export const tests = {
  "calc: order of operations, brackets and implicit multiplication"() {
    assert.equal(C.calc("2 + 3 × 4"), 14);
    assert.equal(C.calc("(2 + 3) × 4"), 20);
    assert.equal(C.calc("2^3^2"), 512);
    assert.equal(C.calc("-2^2"), -4);
    assert.equal(C.calc("10 ÷ 4"), 2.5);
    assert.equal(C.calc("2(3+1)"), 8);
    assert.equal(C.calc("(1+1)(2+2)"), 8);
    near(C.calc("2π"), 2 * Math.PI);
    assert.equal(C.fmt(C.calc("0.1 + 0.2")), "0.3");
    assert.equal(C.calc("1,000 + 1"), 1001);
    assert.equal(C.calc("5!"), 120);
    assert.equal(C.calc("3² + 4²"), 25);
  },
  "calc: functions, degrees and radians"() {
    assert.equal(C.calc("sin(30)", { angle: "deg" }), 0.5);
    assert.equal(C.calc("sin30", { angle: "deg" }), 0.5);
    assert.equal(C.calc("cos(180)", { angle: "deg" }), -1);
    assert.equal(C.calc("sin(π)", { angle: "rad" }), 0);
    near(C.calc("asin(1)", { angle: "deg" }), 90);
    near(C.calc("sin⁻¹(0.5)", { angle: "deg" }), 30);
    near(C.calc("atan(1)", { angle: "rad" }), Math.PI / 4);
    assert.equal(C.calc("log(1000)"), 3);
    near(C.calc("ln(e)"), 1);
    assert.equal(C.calc("√16"), 4);
    assert.equal(C.calc("√(9)+1"), 4);
    assert.equal(C.calc("root(27, 3)"), 3);
    assert.equal(C.calc("root(-8, 3)"), -2);
    assert.equal(C.calc("(-8)^(1/3)"), -2);
    assert.equal(C.calc("ncr(5, 2)"), 10);
    assert.equal(C.calc("npr(5, 2)"), 20);
    assert.equal(C.calc("abs(-3)"), 3);
    assert.equal(C.calc("ans × 2", { ans: 21 }), 42);
  },
  "calc: percent works like a calculator"() {
    assert.equal(C.calc("50%"), 0.5);
    assert.equal(C.calc("200 + 10%"), 220);
    assert.equal(C.calc("200 - 10%"), 180);
    assert.equal(C.calc("200 × 10%"), 20);
  },
  "calc: friendly errors, never eval"() {
    throws(() => C.calc("1/0"));
    throws(() => C.calc("(1+2"));
    throws(() => C.calc("1+2)"));
    throws(() => C.calc("sqrt(-1)"));
    throws(() => C.calc("log(0)"));
    throws(() => C.calc("tan(90)", { angle: "deg" }));
    throws(() => C.calc("alert(1)"));
    throws(() => C.calc("constructor"));
    throws(() => C.calc("1;2"));
    throws(() => C.calc(""));
    throws(() => C.calc("2.5!"));
  },
  "calc: formatting"() {
    assert.equal(C.fmt(1 / 3), "0.333333333333");
    assert.equal(C.fmt(1e20), "1e20");
    assert.equal(C.fmt(-0), "0");
    assert.deepEqual(C.asFraction(0.75), [3, 4]);
    assert.equal(C.asFraction(Math.PI, 100), null);
  },
  "solve: linear equations"() {
    const r = C.solveEquation("3x + 5 = 20");
    assert.equal(r.values.x, 5);
    assert.ok(r.steps.length >= 3);
    assert.equal(C.solveEquation("2(x - 3) = x + 4").values.x, 10);
    assert.equal(C.solveEquation("x/4 = 3").values.x, 12);
    assert.match(C.solveEquation("x + 1 = x + 2").answer, /No solution/);
    assert.match(C.solveEquation("2x = x + x").answer, /Every x/);
  },
  "solve: quadratics, real and complex"() {
    const r = C.solveEquation("x^2 - 5x + 6 = 0");
    assert.deepEqual([r.values.x1, r.values.x2].sort(), [2, 3]);
    assert.ok(r.steps.some((s) => s.includes("Discriminant")));
    assert.equal(C.solveQuadratic(1, 2, 1).values.x1, -1);
    const c = C.solveQuadratic(1, 2, 5);
    assert.equal(c.values.re, -1);
    assert.equal(c.values.im, 2);
    assert.match(c.answer, /i/);
    assert.equal(C.solveEquation("x² = 9").values.x1, 3);
    throws(() => C.solveEquation("x^3 = 8"));
  },
  "solve: simultaneous equations"() {
    const two = C.solveSystem([[2, 3, 13], [1, -1, -1]]);
    near(two.values.x, 2); near(two.values.y, 3);
    const three = C.solveSystem([[1, 1, 1, 6], [0, 2, 5, -4], [2, 5, -1, 27]]);
    near(three.values.x, 5); near(three.values.y, 3); near(three.values.z, -2);
    assert.match(C.solveSystem([[1, 1, 2], [2, 2, 4]]).answer, /No single solution/);
  },
  "solve: money"() {
    assert.equal(C.percentOf(15, 80).values.r, 12);
    assert.equal(C.whatPercent(30, 120).values.r, 25);
    assert.equal(C.percentChange(80, 100).values.r, 25);
    assert.equal(C.discount(250, 20).values.final, 200);
    near(C.tax(100, 6).values.total, 106);
    near(C.tax(106, 6, true).values.before, 100);
    near(C.simpleInterest(1000, 5, 3).values.I, 150);
    near(C.compoundInterest(1000, 12, 1, 12).values.A, 1126.825030131969, 1e-6);
    near(C.loan(100000, 0, 10).values.M, 100000 / 120);
    near(C.loan(200000, 4.5, 30).values.M, 1013.37, 0.01);
  },
  "solve: units, BMI, shapes and fractions"() {
    near(C.convert(5, "length", "mi", "km").values.r, 8.04672);
    near(C.convert(100, "temperature", "°C", "°F").values.r, 212);
    near(C.convert(32, "temperature", "°F", "K").values.r, 273.15);
    near(C.bmi(70, 175).values.bmi, 22.857142857, 1e-6);
    near(C.shape("circle", { r: 2 }).values.r, 4 * Math.PI);
    near(C.shape("cone", { r: 3, h: 4 }).values.r, 12 * Math.PI);
    throws(() => C.shape("cube", { s: -1 }));
    assert.equal(C.fractions("1/2 + 3/4").answer, "5/4 = 1 1/4");
    assert.equal(C.fractions("2/3 × 9/4").answer, "3/2 = 1 1/2");
    assert.equal(C.fractions("1 1/2 ÷ 3/4").answer, "2");
    assert.equal(C.fractions("3/4 - 1/4").answer, "1/2");
    assert.equal(C.fractions("1/2 / 1/4").answer, "2");
    throws(() => C.fractions("hello"));
  },
};
