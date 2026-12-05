// domain/calc/calcmath — the Calculator's maths, pure (no DOM): a safe expression parser (no eval,
// no Function), number formatting, and step-by-step solvers for everyday maths problems.
// Tested in tests/js/calc.test.mjs.

// ── numbers ─────────────────────────────────────────────────────────────────
/** Tidy a float for display: 12 significant digits, no 0.30000000000000004, no -0. */
export function fmt(x, digits = 12) {
  if (typeof x !== "number") return String(x);
  if (Number.isNaN(x)) return "Not a number";
  if (!Number.isFinite(x)) return x > 0 ? "∞" : "−∞";
  if (x === 0) return "0";
  const a = Math.abs(x);
  if (a >= 1e15 || a < 1e-9) return x.toExponential(Math.min(digits - 1, 10)).replace(/\.?0+e/, "e").replace("e+", "e");
  const s = Number(x.toPrecision(digits)).toString();
  return s === "-0" ? "0" : s;
}
/** Money-style: 2 decimals with thousands separators. */
export const money = (x) => (Math.round(x * 100) / 100).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; };
/** A number as a fraction when it's a simple one (den ≤ 1000), else null. */
export function asFraction(x, maxDen = 1000) {
  if (!Number.isFinite(x)) return null;
  if (Number.isInteger(x)) return [x, 1];
  let h1 = 1, h0 = 0, k1 = 0, k0 = 1, b = x;
  for (let i = 0; i < 40; i++) {
    const a = Math.floor(b);
    [h1, h0] = [a * h1 + h0, h1]; [k1, k0] = [a * k1 + k0, k1];
    if (k1 > maxDen) return null;
    if (Math.abs(x - h1 / k1) < 1e-10 * Math.max(1, Math.abs(x))) return [h1, k1];
    b = 1 / (b - a);
    if (!Number.isFinite(b)) break;
  }
  return Math.abs(x - h1 / k1) < 1e-10 ? [h1, k1] : null;
}
/** "5", "3/4" or "0.4142…" for a solver answer. */
export function nice(x) {
  const f = asFraction(x, 100);
  if (f && f[1] !== 1) return `${f[0]}/${f[1]} (${fmt(x, 8)})`;
  return fmt(x, 10);
}

// ── the parser ──────────────────────────────────────────────────────────────
// Grammar (lowest to highest):
//   expr   := term (("+" | "-") term)*
//   term   := unary (("*" | "/" | implicit) unary)*      2π, 3(4), (1)(2), 2sin30
//   unary  := ("-" | "+") unary | power
//   power  := postfix ("^" unary)?                       right-associative, -2^2 = -4
//   postfix:= atom ("!" | "%" | "²" | "³")*
//   atom   := number | constant | name "(" args ")" | name atom | "(" expr ")" | "√" atom
const FUNCS = {
  sin: 1, cos: 1, tan: 1, asin: 1, acos: 1, atan: 1, sinh: 1, cosh: 1, tanh: 1,
  log: 1, ln: 1, log2: 1, sqrt: 1, cbrt: 1, abs: 1, exp: 1, round: 1, floor: 1, ceil: 1,
  root: 2, ncr: 2, npr: 2, logb: 2,
};
const ALIAS = { "sin⁻¹": "asin", "cos⁻¹": "acos", "tan⁻¹": "atan", arcsin: "asin", arccos: "acos", arctan: "atan", "√": "sqrt", "∛": "cbrt", lg: "log" };
const CONSTS = { pi: Math.PI, "π": Math.PI, e: Math.E, phi: (1 + Math.sqrt(5)) / 2, "τ": 2 * Math.PI };

export class CalcError extends Error {}

export function tokenize(src) {
  const s = String(src).replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/\*\*/g, "^").replace(/,(?=\d{3}\b)/g, "");
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
    if (num) { out.push({ t: "num", v: parseFloat(num[0]) }); i += num[0].length; continue; }
    const word = /^(sin⁻¹|cos⁻¹|tan⁻¹|log2(?=\()|[a-zA-Z]+|[πτ])/.exec(s.slice(i));
    if (word) { out.push({ t: "name", v: word[0].toLowerCase() }); i += word[0].length; continue; }
    if ("+-*/^()!%,²³√∛".includes(c)) { out.push({ t: "op", v: c }); i++; continue; }
    throw new CalcError(`Unexpected “${c}”`);
  }
  return out;
}

/** Parse to a tree: {n} number, {v} variable, {op, a, b}, {neg}, {fn, args}, {post, a}. */
export function parse(src, { vars = [] } = {}) {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v) => peek()?.t === "op" && peek().v === v;
  const take = (v) => { if (!isOp(v)) throw new CalcError(v === ")" ? "A bracket isn't closed" : `Expected “${v}”`); p++; };
  const startsAtom = () => { const t = peek(); return t && (t.t === "num" || t.t === "name" || (t.t === "op" && "(√∛".includes(t.v))); };
  function expr() {
    let a = term();
    while (isOp("+") || isOp("-")) { const op = toks[p++].v; a = { op, a, b: term() }; }
    return a;
  }
  function term() {
    let a = unary();
    for (;;) {
      if (isOp("*") || isOp("/")) { const op = toks[p++].v; a = { op, a, b: unary() }; }
      else if (startsAtom()) a = { op: "*", a, b: power() };   // implicit: 2π, 3(4), 2x
      else return a;
    }
  }
  function unary() {
    if (isOp("-")) { p++; return { neg: unary() }; }
    if (isOp("+")) { p++; return unary(); }
    return power();
  }
  function power() {
    const a = postfix();
    if (isOp("^")) { p++; return { op: "^", a, b: unary() }; }
    return a;
  }
  function postfix() {
    let a = atom();
    for (;;) {
      if (isOp("!")) { p++; a = { post: "!", a }; }
      else if (isOp("%")) { p++; a = { post: "%", a }; }
      else if (isOp("²")) { p++; a = { op: "^", a, b: { n: 2 } }; }
      else if (isOp("³")) { p++; a = { op: "^", a, b: { n: 3 } }; }
      else return a;
    }
  }
  function args() {
    take("(");
    const out = [expr()];
    while (isOp(",")) { p++; out.push(expr()); }
    take(")");
    return out;
  }
  function atom() {
    const t = peek();
    if (!t) throw new CalcError("The sum isn't finished");
    if (t.t === "num") { p++; return { n: t.v }; }
    if (t.t === "op" && t.v === "(") { p++; const e = expr(); take(")"); return e; }
    if (t.t === "op" && (t.v === "√" || t.v === "∛")) { p++; return { fn: ALIAS[t.v], args: [isOp("(") ? args()[0] : postfix()] }; }
    if (t.t === "name") {
      p++;
      const name = ALIAS[t.v] || t.v;
      if (vars.includes(name)) return { v: name };
      if (name in CONSTS || name === "ans") return { c: name };
      if (name in FUNCS) {
        if (isOp("(")) {
          const a = args();
          if (a.length !== FUNCS[name]) throw new CalcError(`${name} takes ${FUNCS[name]} number${FUNCS[name] > 1 ? "s" : ""}`);
          return { fn: name, args: a };
        }
        if (FUNCS[name] === 1) return { fn: name, args: [power()] };   // sin30, ln 2
      }
      throw new CalcError(`Unknown “${t.v}”`);
    }
    throw new CalcError(t.v === ")" ? "A bracket is closed too soon" : `Unexpected “${t.v}”`);
  }
  if (!toks.length) throw new CalcError("Type a sum");
  const tree = expr();
  if (p < toks.length) throw new CalcError(isOp(")") ? "A bracket is closed too soon" : `Unexpected “${toks[p].v}”`);
  return tree;
}

export function factorial(n) {
  if (!Number.isInteger(n) || n < 0) throw new CalcError("Factorial needs a whole number ≥ 0");
  if (n > 170) return Infinity;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}
// 15 significant digits: sin 30° is 0.5, not 0.49999999999999994
const clean = (x) => (Number.isFinite(x) && x !== 0 ? Number(x.toPrecision(15)) : x);
const snap = (x) => (Math.abs(x) < 1e-12 ? 0 : clean(x));   // trig only: sin 180° is 0

/** Evaluate a tree. env: { angle: "deg" | "rad", ans, vars: { x: 2 } }. */
export function evaluate(node, env = {}) {
  const deg = env.angle === "deg";
  const toRad = (x) => (deg ? (x * Math.PI) / 180 : x), fromRad = (x) => (deg ? (x * 180) / Math.PI : x);
  const ev = (n) => {
    if ("n" in n) return n.n;
    if ("v" in n) { const v = env.vars?.[n.v]; if (typeof v !== "number") throw new CalcError(`No value for ${n.v}`); return v; }
    if ("c" in n) return n.c === "ans" ? Number(env.ans) || 0 : CONSTS[n.c];
    if ("neg" in n) return -ev(n.neg);
    if (n.post === "!") return factorial(ev(n.a));
    if (n.post === "%") return ev(n.a) / 100;
    if (n.fn) {
      const a = n.args.map(ev), x = a[0];
      switch (n.fn) {
        case "sin": return snap(Math.sin(toRad(x)));
        case "cos": return snap(Math.cos(toRad(x)));
        case "tan": {
          if (deg && Math.abs(((x % 180) + 180) % 180 - 90) < 1e-12) throw new CalcError("tan isn't defined there");
          return snap(Math.tan(toRad(x)));
        }
        case "asin": case "acos": if (x < -1 || x > 1) throw new CalcError(`${n.fn === "asin" ? "sin⁻¹" : "cos⁻¹"} needs a number from −1 to 1`);
          return snap(fromRad(Math[n.fn](x)));
        case "atan": return snap(fromRad(Math.atan(x)));
        case "sinh": case "cosh": case "tanh": case "exp": case "abs": case "round": case "floor": case "ceil": case "cbrt": return Math[n.fn](x);
        case "sqrt": if (x < 0) throw new CalcError("No real square root of a negative number"); return Math.sqrt(x);
        case "log": case "ln": case "log2": if (x <= 0) throw new CalcError("Logs need a number above 0");
          return n.fn === "log" ? clean(Math.log10(x)) : n.fn === "ln" ? Math.log(x) : clean(Math.log2(x));
        case "logb": if (x <= 0 || a[1] <= 0 || a[1] === 1) throw new CalcError("logb(x, base): x > 0, base > 0 and not 1"); return clean(Math.log(x) / Math.log(a[1]));
        case "root": {
          const [v, k] = a;
          if (k === 0) throw new CalcError("A 0th root isn't defined");
          if (v < 0 && Number.isInteger(k) && k % 2) return -Math.pow(-v, 1 / k);
          if (v < 0) throw new CalcError("No real even root of a negative number");
          return clean(Math.pow(v, 1 / k));
        }
        case "ncr": case "npr": {
          const [N, R] = a;
          if (!Number.isInteger(N) || !Number.isInteger(R) || R < 0 || N < 0 || R > N) throw new CalcError("nCr/nPr need whole numbers with 0 ≤ r ≤ n");
          let r = 1;
          for (let i = 0; i < R; i++) r = (r * (N - i)) / (n.fn === "ncr" ? i + 1 : 1);
          return Math.round(r);
        }
      }
    }
    if (n.op) {
      // calculator percent: 200 + 10% = 220, 200 − 10% = 180
      if ((n.op === "+" || n.op === "-") && n.b.post === "%") { const base = ev(n.a), pc = ev(n.b.a); return base * (1 + (n.op === "+" ? pc : -pc) / 100); }
      const a = ev(n.a), b = ev(n.b);
      switch (n.op) {
        case "+": return a + b;
        case "-": return a - b;
        case "*": return a * b;
        case "/": if (b === 0) throw new CalcError("Can't divide by zero"); return a / b;
        case "^": {
          if (a < 0 && !Number.isInteger(b)) {
            const f = asFraction(b, 99);   // (−8)^(1/3) = −2
            if (f && f[1] % 2) return (f[0] % 2 ? -1 : 1) * Math.pow(-a, b);
            throw new CalcError("No real answer for that power");
          }
          return clean(Math.pow(a, b));
        }
      }
    }
    throw new CalcError("Couldn't work that out");
  };
  const r = ev(node);
  if (Number.isNaN(r)) throw new CalcError("Not a number");
  return clean(r);
}

/** Parse and evaluate a sum in one go. Throws CalcError with a friendly message. */
export function calc(src, env = {}) { return evaluate(parse(src, { vars: Object.keys(env.vars || {}) }), env); }

// ── polynomials (for equations in x) ────────────────────────────────────────
// A tree in x as coefficients [c0, c1, c2] (up to x²; higher is refused).
function poly(node, env) {
  const P = (n) => {
    if ("v" in n) return [0, 1];
    if ("neg" in n) return P(n.neg).map((c) => -c);
    if (n.op === "+" || n.op === "-") {
      const a = P(n.a), b = P(n.b), out = [];
      for (let i = 0; i < Math.max(a.length, b.length); i++) out[i] = (a[i] || 0) + (n.op === "+" ? 1 : -1) * (b[i] || 0);
      return out;
    }
    if (n.op === "*") {
      const a = P(n.a), b = P(n.b), out = Array(a.length + b.length - 1).fill(0);
      a.forEach((x, i) => b.forEach((y, j) => { out[i + j] += x * y; }));
      return out;
    }
    if (n.op === "/") {
      const b = P(n.b);
      if (b.slice(1).some((c) => Math.abs(c) > 1e-12)) throw new CalcError("Only dividing by a number is supported (no x under a fraction)");
      if (!b[0]) throw new CalcError("Can't divide by zero");
      return P(n.a).map((c) => c / b[0]);
    }
    if (n.op === "^") {
      const e = evaluate(n.b, env);
      if (!Number.isInteger(e) || e < 0 || e > 2) {
        const base = P(n.a);
        if (base.slice(1).every((c) => !c)) return [Math.pow(base[0], e)];
        throw new CalcError("Powers of x up to x² are supported");
      }
      let out = [1];
      for (let i = 0; i < e; i++) out = poly({ op: "*", a: { raw: out }, b: n.a }, env);
      return out;
    }
    if (n.raw) return n.raw;
    return [evaluate(n, env)];   // no x inside
  };
  const out = P(node);
  while (out.length > 1 && Math.abs(out[out.length - 1]) < 1e-12) out.pop();
  if (out.length > 3) throw new CalcError("Equations up to x² (quadratic) are supported");
  return out;
}
const term = (c, pow, first) => {
  if (Math.abs(c) < 1e-12) return "";
  const sign = c < 0 ? (first ? "−" : " − ") : first ? "" : " + ";
  const a = Math.abs(c), num = pow && a === 1 ? "" : fmt(a, 8);
  return sign + num + (pow === 2 ? "x²" : pow === 1 ? "x" : "");
};
/** "2x² − 3x + 1" */
export function polyText(cs) {
  let s = "", first = true;
  for (let i = cs.length - 1; i >= 0; i--) { const t = term(cs[i], i, first); if (t) { s += t; first = false; } }
  return s || "0";
}

// ── solvers: each returns { answer, steps: [...], values? } ────────────────
/** Any linear or quadratic equation in x: "3x + 5 = 20", "2(x − 3) = x + 4", "x^2 − 5x + 6 = 0". */
export function solveEquation(src) {
  const text = String(src).trim();
  const sides = text.split("=");
  if (sides.length > 2) throw new CalcError("Use one “=” sign");
  const [l, r = "0"] = sides;
  if (!l.trim() || !r.trim()) throw new CalcError("Write something on both sides of “=”");
  const L = poly(parse(l, { vars: ["x"] }), {}), R = poly(parse(r, { vars: ["x"] }), {});
  const cs = [0, 1, 2].map((i) => (L[i] || 0) - (R[i] || 0));
  while (cs.length > 1 && Math.abs(cs[cs.length - 1]) < 1e-12) cs.pop();
  const steps = [`Start: ${text}`];
  if (cs.length === 3) {
    steps.push(`Move everything to one side: ${polyText(cs)} = 0`);
    const q = solveQuadratic(cs[2], cs[1], cs[0]);
    return { ...q, steps: [...steps, ...q.steps] };
  }
  if (cs.length === 2) {
    const [b, a] = cs;
    steps.push(`Move the x terms to the left and the numbers to the right: ${term(a, 1, true)} = ${fmt(-b, 10)}`);
    const x = -b / a;
    if (a !== 1) steps.push(`Divide both sides by ${fmt(a, 10)}: x = ${fmt(-b, 10)} ÷ ${fmt(a, 10)}`);
    steps.push(`x = ${nice(x)}`);
    steps.push(`Check: put x = ${fmt(x, 8)} back in — both sides give ${fmt(evaluate(parse(l, { vars: ["x"] }), { vars: { x } }), 8)}`);
    return { answer: `x = ${nice(x)}`, steps, values: { x } };
  }
  return Math.abs(cs[0]) < 1e-12
    ? { answer: "Every x works (both sides are always equal)", steps: [...steps, "Everything cancels to 0 = 0: true for any x"] }
    : { answer: "No solution", steps: [...steps, `Everything cancels to ${fmt(cs[0])} = 0, which is never true`] };
}

export function solveQuadratic(a, b, c) {
  if (!a) throw new CalcError("a can't be 0 (that's a linear equation)");
  const steps = [`Standard form ax² + bx + c = 0 with a = ${fmt(a)}, b = ${fmt(b)}, c = ${fmt(c)}`];
  const D = b * b - 4 * a * c;
  steps.push(`Discriminant: D = b² − 4ac = (${fmt(b)})² − 4 × ${fmt(a)} × ${fmt(c)} = ${fmt(D)}`);
  steps.push("Formula: x = (−b ± √D) ÷ 2a");
  if (Math.abs(D) < 1e-12) {
    const x = -b / (2 * a);
    steps.push(`D = 0, so there's one (repeated) root: x = ${fmt(-b)} ÷ ${fmt(2 * a)} = ${nice(x)}`);
    return { answer: `x = ${nice(x)}`, steps, values: { x1: x, x2: x } };
  }
  if (D > 0) {
    const s = Math.sqrt(D), x1 = (-b + s) / (2 * a), x2 = (-b - s) / (2 * a);
    steps.push(`D > 0, so two real roots. √D = ${fmt(s, 10)}`);
    steps.push(`x₁ = (${fmt(-b)} + ${fmt(s, 8)}) ÷ ${fmt(2 * a)} = ${nice(x1)}`);
    steps.push(`x₂ = (${fmt(-b)} − ${fmt(s, 8)}) ÷ ${fmt(2 * a)} = ${nice(x2)}`);
    const f1 = asFraction(x1, 100), f2 = asFraction(x2, 100);
    if (f1 && f2 && f1[1] === 1 && f2[1] === 1 && a === 1) steps.push(`Factorised: (x ${x1 < 0 ? "+" : "−"} ${Math.abs(x1)})(x ${x2 < 0 ? "+" : "−"} ${Math.abs(x2)}) = 0`);
    return { answer: `x = ${nice(x1)} or x = ${nice(x2)}`, steps, values: { x1, x2 } };
  }
  const re = -b / (2 * a), im = Math.sqrt(-D) / Math.abs(2 * a);
  steps.push(`D < 0, so no real roots: two complex roots. √D = ${fmt(Math.sqrt(-D), 10)}i`);
  steps.push(`x = ${fmt(re, 10)} ± ${fmt(im, 10)}i`);
  return { answer: `x = ${fmt(re, 10)} + ${fmt(im, 10)}i or x = ${fmt(re, 10)} − ${fmt(im, 10)}i`, steps, values: { re, im } };
}

const det2 = (m) => m[0][0] * m[1][1] - m[0][1] * m[1][0];
const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
/** Simultaneous linear equations by Cramer's rule. rows: [[a, b, (c,) = k], …] (2 or 3 unknowns). */
export function solveSystem(rows) {
  const n = rows.length;
  if (n !== 2 && n !== 3) throw new CalcError("2 or 3 equations");
  const names = ["x", "y", "z"].slice(0, n);
  const A = rows.map((r) => r.slice(0, n).map(Number)), k = rows.map((r) => Number(r[n]));
  if ([...A.flat(), ...k].some((v) => !Number.isFinite(v))) throw new CalcError("Fill in every number");
  const det = n === 2 ? det2 : det3;
  const eq = (r) => {
    let out = "", first = true;
    r.slice(0, n).forEach((c, i) => { const t = term(c, 1, first).replace("x", names[i]); if (t) { out += t; first = false; } });
    return `${out || "0"} = ${fmt(r[n])}`;
  };
  const steps = ["The equations:", ...rows.map((r, i) => `(${i + 1}) ${eq(r)}`)];
  const D = det(A);
  steps.push(`Determinant of the coefficients: D = ${fmt(D, 10)}`);
  if (Math.abs(D) < 1e-12) {
    steps.push("D = 0: the equations are parallel or the same, so there's no single solution");
    return { answer: "No single solution (no solution, or infinitely many)", steps };
  }
  const values = {};
  names.forEach((nm, i) => {
    const Ai = A.map((r, j) => r.map((c, col) => (col === i ? k[j] : c)));
    const Di = det(Ai);
    values[nm] = Di / D;
    steps.push(`D${nm} (replace the ${nm} column with the answers) = ${fmt(Di, 10)}, so ${nm} = D${nm} ÷ D = ${fmt(Di, 10)} ÷ ${fmt(D, 10)} = ${nice(values[nm])}`);
  });
  steps.push(`Check in (1): ${A[0].map((c, i) => `${fmt(c)}×${fmt(values[names[i]], 6)}`).join(" + ")} = ${fmt(A[0].reduce((s, c, i) => s + c * values[names[i]], 0), 8)}`);
  return { answer: names.map((nm) => `${nm} = ${nice(values[nm])}`).join(", "), steps, values };
}

// percentages
export function percentOf(p, x) {
  const r = (p / 100) * x;
  return { answer: fmt(r), steps: [`${fmt(p)}% means ${fmt(p)} ÷ 100 = ${fmt(p / 100)}`, `${fmt(p / 100)} × ${fmt(x)} = ${fmt(r)}`], values: { r } };
}
export function whatPercent(a, b) {
  if (!b) throw new CalcError("The whole can't be 0");
  const r = (a / b) * 100;
  return { answer: `${fmt(r, 8)}%`, steps: [`Divide the part by the whole: ${fmt(a)} ÷ ${fmt(b)} = ${fmt(a / b, 10)}`, `× 100 to make it a percentage: ${fmt(r, 8)}%`], values: { r } };
}
export function percentChange(from, to) {
  if (!from) throw new CalcError("The starting value can't be 0");
  const r = ((to - from) / Math.abs(from)) * 100;
  return { answer: `${r >= 0 ? "+" : "−"}${fmt(Math.abs(r), 8)}% (${r >= 0 ? "increase" : "decrease"})`,
    steps: [`Change = new − old = ${fmt(to)} − ${fmt(from)} = ${fmt(to - from)}`, `Divide by the old value: ${fmt(to - from)} ÷ ${fmt(Math.abs(from))} = ${fmt((to - from) / Math.abs(from), 10)}`, `× 100 = ${fmt(r, 8)}%`], values: { r } };
}
export function discount(price, pct) {
  const save = (price * pct) / 100, final = price - save;
  return { answer: `Pay ${money(final)} (you save ${money(save)})`,
    steps: [`Saving = ${fmt(pct)}% of ${money(price)} = ${fmt(pct / 100)} × ${money(price)} = ${money(save)}`, `Price after discount = ${money(price)} − ${money(save)} = ${money(final)}`, `Shortcut: ${money(price)} × ${fmt(1 - pct / 100)} = ${money(final)}`], values: { save, final } };
}
/** Tax (SST, GST, VAT…). inclusive: the price already has tax in it. */
export function tax(price, rate, inclusive = false) {
  if (inclusive) {
    const before = price / (1 + rate / 100), t = price - before;
    return { answer: `Before tax ${money(before)}, tax ${money(t)}`,
      steps: [`A price with ${fmt(rate)}% tax is ${fmt(1 + rate / 100)} × the price before tax`, `Before tax = ${money(price)} ÷ ${fmt(1 + rate / 100)} = ${money(before)}`, `Tax = ${money(price)} − ${money(before)} = ${money(t)}`], values: { before, tax: t } };
  }
  const t = (price * rate) / 100, total = price + t;
  return { answer: `Total ${money(total)} (tax ${money(t)})`,
    steps: [`Tax = ${fmt(rate)}% of ${money(price)} = ${money(t)}`, `Total = ${money(price)} + ${money(t)} = ${money(total)}`], values: { tax: t, total } };
}

// interest & loans
export function simpleInterest(P, rate, years) {
  const I = P * (rate / 100) * years;
  return { answer: `Interest ${money(I)}, total ${money(P + I)}`,
    steps: ["Simple interest: I = P × r × t", `I = ${money(P)} × ${fmt(rate / 100)} × ${fmt(years)} = ${money(I)}`, `Total = P + I = ${money(P)} + ${money(I)} = ${money(P + I)}`], values: { I, A: P + I } };
}
export function compoundInterest(P, rate, years, perYear = 12, monthly = 0) {
  const n = perYear, i = rate / 100 / n, N = Math.round(n * years);
  const growth = Math.pow(1 + i, N);
  const fromP = P * growth;
  // regular deposits at the end of each month, converted to the compounding period
  const dep = monthly ? (i ? monthly * (12 / n) * ((growth - 1) / i) : monthly * 12 * years) : 0;
  const A = fromP + dep, paidIn = P + monthly * 12 * years;
  const steps = ["Compound interest: A = P × (1 + r/n)^(n × t)",
    `r/n = ${fmt(rate / 100)} ÷ ${n} = ${fmt(i, 8)}, n × t = ${n} × ${fmt(years)} = ${N}`,
    `A = ${money(P)} × (1 + ${fmt(i, 8)})^${N} = ${money(P)} × ${fmt(growth, 8)} = ${money(fromP)}`];
  if (monthly) steps.push(`Plus ${money(monthly)} a month: ${money(dep)} with its interest`);
  steps.push(`Total ${money(A)}; you put in ${money(paidIn)}, interest earned ${money(A - paidIn)}`);
  return { answer: `${money(A)} (interest ${money(A - paidIn)})`, steps, values: { A, interest: A - paidIn } };
}
export function loan(P, rate, years) {
  const N = Math.round(years * 12), i = rate / 100 / 12;
  if (!N) throw new CalcError("The loan needs a length");
  const M = i ? (P * i * Math.pow(1 + i, N)) / (Math.pow(1 + i, N) - 1) : P / N;
  const total = M * N;
  const firstInterest = P * i;
  return { answer: `${money(M)} a month · total ${money(total)} · interest ${money(total - P)}`,
    steps: ["Monthly repayment: M = P × i × (1 + i)^n ÷ ((1 + i)^n − 1)",
      `i (monthly rate) = ${fmt(rate)}% ÷ 12 = ${fmt(i, 8)}; n (months) = ${fmt(years)} × 12 = ${N}`,
      i ? `(1 + i)^n = ${fmt(Math.pow(1 + i, N), 8)}` : "No interest: M = P ÷ n",
      `M = ${money(M)}`,
      `Total paid = ${money(M)} × ${N} = ${money(total)}; interest = ${money(total)} − ${money(P)} = ${money(total - P)}`,
      `In the first month ${money(firstInterest)} of the payment is interest and ${money(M - firstInterest)} pays down the loan`],
    values: { M, total, interest: total - P } };
}

// BMI
export function bmi(kg, cm) {
  if (!(kg > 0) || !(cm > 0)) throw new CalcError("Enter weight and height");
  const m = cm / 100, v = kg / (m * m);
  const who = v < 18.5 ? "underweight" : v < 25 ? "healthy weight" : v < 30 ? "overweight" : "obese";
  const asia = v < 18.5 ? "underweight" : v < 23 ? "healthy weight" : v < 27.5 ? "overweight (higher risk)" : "obese (high risk)";
  return { answer: `BMI ${v.toFixed(1)} · ${who}`,
    steps: ["BMI = weight (kg) ÷ height (m)²", `Height ${fmt(cm)} cm = ${fmt(m)} m; ${fmt(m)}² = ${fmt(m * m, 6)}`, `BMI = ${fmt(kg)} ÷ ${fmt(m * m, 6)} = ${v.toFixed(1)}`,
      `WHO ranges: under 18.5 underweight, 18.5–24.9 healthy, 25–29.9 overweight, 30+ obese → ${who}`,
      `Asian ranges (used in Malaysia, Singapore…): 18.5–22.9 healthy, 23–27.4 overweight, 27.5+ obese → ${asia}`,
      "BMI is a rough guide: it doesn't tell muscle from fat."], values: { bmi: v } };
}

// shapes
export const SHAPES = {
  rectangle: { label: "Rectangle (area)", fields: [["l", "Length"], ["w", "Width"]], f: ({ l, w }) => [l * w, "A = l × w", `${fmt(l)} × ${fmt(w)}`], unit: 2 },
  square: { label: "Square (area)", fields: [["s", "Side"]], f: ({ s }) => [s * s, "A = s²", `${fmt(s)}²`], unit: 2 },
  triangle: { label: "Triangle (area)", fields: [["b", "Base"], ["h", "Height"]], f: ({ b, h }) => [(b * h) / 2, "A = ½ × b × h", `½ × ${fmt(b)} × ${fmt(h)}`], unit: 2 },
  circle: { label: "Circle (area)", fields: [["r", "Radius"]], f: ({ r }) => [Math.PI * r * r, "A = π r²", `π × ${fmt(r)}²`], unit: 2 },
  circumference: { label: "Circle (circumference)", fields: [["r", "Radius"]], f: ({ r }) => [2 * Math.PI * r, "C = 2 π r", `2 × π × ${fmt(r)}`], unit: 1 },
  trapezium: { label: "Trapezium (area)", fields: [["a", "Side a"], ["b", "Side b"], ["h", "Height"]], f: ({ a, b, h }) => [((a + b) / 2) * h, "A = ½ (a + b) × h", `½ × (${fmt(a)} + ${fmt(b)}) × ${fmt(h)}`], unit: 2 },
  parallelogram: { label: "Parallelogram (area)", fields: [["b", "Base"], ["h", "Height"]], f: ({ b, h }) => [b * h, "A = b × h", `${fmt(b)} × ${fmt(h)}`], unit: 2 },
  cube: { label: "Cube (volume)", fields: [["s", "Side"]], f: ({ s }) => [s ** 3, "V = s³", `${fmt(s)}³`], unit: 3 },
  cuboid: { label: "Cuboid / box (volume)", fields: [["l", "Length"], ["w", "Width"], ["h", "Height"]], f: ({ l, w, h }) => [l * w * h, "V = l × w × h", `${fmt(l)} × ${fmt(w)} × ${fmt(h)}`], unit: 3 },
  cylinder: { label: "Cylinder (volume)", fields: [["r", "Radius"], ["h", "Height"]], f: ({ r, h }) => [Math.PI * r * r * h, "V = π r² h", `π × ${fmt(r)}² × ${fmt(h)}`], unit: 3 },
  sphere: { label: "Sphere (volume)", fields: [["r", "Radius"]], f: ({ r }) => [(4 / 3) * Math.PI * r ** 3, "V = ⁴⁄₃ π r³", `⁴⁄₃ × π × ${fmt(r)}³`], unit: 3 },
  cone: { label: "Cone (volume)", fields: [["r", "Radius"], ["h", "Height"]], f: ({ r, h }) => [(Math.PI * r * r * h) / 3, "V = ⅓ π r² h", `⅓ × π × ${fmt(r)}² × ${fmt(h)}`], unit: 3 },
};
export function shape(key, vals, unit = "cm") {
  const s = SHAPES[key];
  if (!s) throw new CalcError("Pick a shape");
  const v = {};
  for (const [k, l] of s.fields) { v[k] = Number(vals[k]); if (!(v[k] > 0)) throw new CalcError(`${l}: enter a number above 0`); }
  const [r, formula, sub] = s.f(v);
  const u = unit + (s.unit === 2 ? "²" : s.unit === 3 ? "³" : "");
  return { answer: `${fmt(r, 8)} ${u}`, steps: [`Formula: ${formula}`, `Put the numbers in: ${sub}`, `= ${fmt(r, 10)} ${u}`], values: { r } };
}

// unit conversions: everything through a base unit per kind
export const UNITS = {
  length: { base: "m", units: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344, "nautical mi": 1852 } },
  mass: { base: "kg", units: { mg: 1e-6, g: 0.001, kg: 1, tonne: 1000, oz: 0.028349523125, lb: 0.45359237, stone: 6.35029318, kati: 0.6, tahil: 0.0378 } },
  volume: { base: "L", units: { mL: 0.001, L: 1, "m³": 1000, "tsp": 0.00492892, "tbsp": 0.0147868, cup: 0.25, "fl oz (US)": 0.0295735, "pint (UK)": 0.568261, "gallon (US)": 3.785411784, "gallon (UK)": 4.54609 } },
  area: { base: "m²", units: { "cm²": 1e-4, "m²": 1, "km²": 1e6, "ft²": 0.09290304, "sq yd": 0.83612736, acre: 4046.8564224, hectare: 10000, "mi²": 2589988.110336 } },
  speed: { base: "m/s", units: { "m/s": 1, "km/h": 1 / 3.6, mph: 0.44704, knot: 0.514444 } },
  time: { base: "s", units: { s: 1, min: 60, h: 3600, day: 86400, week: 604800, year: 31557600 } },
  data: { base: "B", units: { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, KiB: 1024, MiB: 1048576, GiB: 1073741824 } },
  temperature: { base: "°C", units: { "°C": null, "°F": null, K: null } },
};
export function convert(value, kind, from, to) {
  const x = Number(value);
  if (!Number.isFinite(x)) throw new CalcError("Enter a number");
  if (kind === "temperature") {
    const c = from === "°C" ? x : from === "°F" ? ((x - 32) * 5) / 9 : x - 273.15;
    const r = to === "°C" ? c : to === "°F" ? (c * 9) / 5 + 32 : c + 273.15;
    const steps = [];
    if (from === "°F") steps.push(`°F to °C: (${fmt(x)} − 32) × 5 ÷ 9 = ${fmt(c, 8)} °C`);
    if (from === "K") steps.push(`K to °C: ${fmt(x)} − 273.15 = ${fmt(c, 8)} °C`);
    if (to === "°F") steps.push(`°C to °F: ${fmt(c, 8)} × 9 ÷ 5 + 32 = ${fmt(r, 8)} °F`);
    if (to === "K") steps.push(`°C to K: ${fmt(c, 8)} + 273.15 = ${fmt(r, 8)} K`);
    if (!steps.length) steps.push("Same unit");
    return { answer: `${fmt(x)} ${from} = ${fmt(r, 8)} ${to}`, steps, values: { r } };
  }
  const U = UNITS[kind]?.units;
  if (!U || !(from in U) || !(to in U)) throw new CalcError("Pick the units");
  const factor = U[from] / U[to], r = x * factor;
  return { answer: `${fmt(x)} ${from} = ${fmt(r, 8)} ${to}`,
    steps: [`1 ${from} = ${fmt(factor, 10)} ${to}`, `${fmt(x)} × ${fmt(factor, 10)} = ${fmt(r, 10)} ${to}`], values: { r } };
}

// fractions
const parseFrac = (s) => {
  const t = String(s).trim().replace(/−/g, "-");
  let m = /^(-?\d+)\s+(\d+)\/(\d+)$/.exec(t);   // mixed: 1 1/2
  if (m) { const w = Number(m[1]), n = Number(m[2]), d = Number(m[3]); return [w < 0 ? w * d - n : w * d + n, d]; }
  m = /^(-?\d+)\s*\/\s*(-?\d+)$/.exec(t);
  if (m) return [Number(m[1]), Number(m[2])];
  m = /^-?\d+$/.exec(t);
  if (m) return [Number(t), 1];
  throw new CalcError(`“${s}” isn't a fraction like 3/4 or 1 1/2`);
};
const reduce = ([n, d]) => { if (!d) throw new CalcError("A fraction can't have 0 at the bottom"); const g = gcd(n, d), s = d < 0 ? -1 : 1; return [(s * n) / g, (s * d) / g]; };
const ft = ([n, d]) => (d === 1 ? String(n) : `${n}/${d}`);
const mixed = ([n, d]) => (d !== 1 && Math.abs(n) > d ? ` = ${n < 0 ? "−" : ""}${Math.floor(Math.abs(n) / d)} ${Math.abs(n) % d}/${d}` : "");
/** "1/2 + 3/4", "2/3 × 9/4", "1 1/2 ÷ 3/4". */
export function fractions(src) {
  const t = String(src).replace(/×/g, "*").replace(/÷/g, ":").replace(/−/g, "-");
  const F = "(-?\\d+(?:\\s+\\d+\\/\\d+|\\s*\\/\\s*\\d+)?)";
  const m = new RegExp(`^\\s*${F}\\s*([+*:]|\\s-\\s|-(?=\\d)|\\s\\/\\s)\\s*${F}\\s*$`).exec(t);
  if (!m) throw new CalcError("Write it like 1/2 + 3/4 (use ÷ or “ / ” with spaces to divide)");
  const a = reduce(parseFrac(m[1])), b = reduce(parseFrac(m[3])), op = m[2].trim() === "/" ? ":" : m[2].trim();
  const steps = [];
  let r;
  if (op === "+" || op === "-") {
    const L = (a[1] * b[1]) / gcd(a[1], b[1]), sign = op === "+" ? 1 : -1;
    const an = a[0] * (L / a[1]), bn = b[0] * (L / b[1]);
    steps.push(`Common denominator: the lowest common multiple of ${a[1]} and ${b[1]} is ${L}`);
    steps.push(`${ft(a)} = ${an}/${L}, ${ft(b)} = ${bn}/${L}`);
    steps.push(`${an}/${L} ${sign > 0 ? "+" : "−"} ${bn}/${L} = ${an + sign * bn}/${L}`);
    r = [an + sign * bn, L];
  } else if (op === "*") {
    steps.push(`Multiply the tops and the bottoms: (${a[0]} × ${b[0]}) / (${a[1]} × ${b[1]}) = ${a[0] * b[0]}/${a[1] * b[1]}`);
    r = [a[0] * b[0], a[1] * b[1]];
  } else {
    if (!b[0]) throw new CalcError("Can't divide by zero");
    steps.push(`Dividing is multiplying by the flipped fraction: ${ft(a)} × ${b[1]}/${b[0]}`);
    steps.push(`= ${a[0] * b[1]}/${a[1] * b[0]}`);
    r = [a[0] * b[1], a[1] * b[0]];
  }
  const red = reduce(r);
  if (red[0] !== r[0] || red[1] !== r[1]) steps.push(`Simplify (divide top and bottom by ${gcd(r[0], r[1])}): ${ft(red)}`);
  steps.push(`As a decimal: ${fmt(red[0] / red[1], 10)}`);
  return { answer: `${ft(red)}${mixed(red)}`, steps, values: { n: red[0], d: red[1] } };
}
