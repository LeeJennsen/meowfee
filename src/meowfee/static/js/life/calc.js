// life/calc — Calculator: Basic and Scientific (keypad + keyboard, memory, history) and
// Solve (everyday maths problems worked out step by step). The maths is in domain/calc/calcmath.js (via application/tools/calculator.js)
// (a safe parser, no eval); history and memory stay on this device.
import { h, toast } from "../core.js";
import { toolPage, sectionKey, keep, card, button, segmented } from "../ui/kit.js";
import * as M from "../application/tools/calculator.js";
import { devicePrefs } from "../application/prefs.js";

const SECTIONS = [
  { key: "solve", label: "Solve", icon: "sparkle", cat: "day" },   // first: the equation solver (quick sums are in Search)
  { key: "basic", label: "Basic", icon: "calc", cat: "day" },
  { key: "sci", label: "Scientific", icon: "calc", cat: "day" },
];
const STORE = "meowfee.calc";
const load = () => { try { return { hist: [], mem: 0, angle: "deg", ...JSON.parse(devicePrefs.getItem(STORE) || "{}") }; } catch { return { hist: [], mem: 0, angle: "deg" }; } };
const save = (s) => { try { devicePrefs.setItem(STORE, JSON.stringify({ hist: s.hist.slice(0, 40), mem: s.mem, angle: s.angle, ans: s.ans })); } catch {} };

export async function calc(params, state, draw) {
  keep("calc", state, ["expr", "solve"]);
  const key = sectionKey(params, SECTIONS);
  const page = (...content) => toolPage({ tool: "calc", sections: SECTIONS, current: key, cls: "life-tool calc" }, ...content);
  if (key === "solve") return page(solvePage(state));
  return page(keypad(state, key === "sci", draw));
}

// ── Basic & Scientific ──────────────────────────────────────────────────────
function keypad(state, sci, redraw) {
  const S = load();
  let expr = state.expr || "", justDone = false;
  const exprEl = h("div.calc-expr", { "aria-live": "polite" });
  const outEl = h("div.calc-out", { "aria-live": "polite" });
  const memEl = h("small.calc-mem");
  const histEl = h("ul.calc-hist");
  const env = () => ({ angle: S.angle, ans: S.ans || 0 });
  const preview = () => {
    if (!expr.trim()) return "";
    try { return M.fmt(M.calc(expr, env())); } catch { return ""; }
  };
  const paint = () => {
    exprEl.textContent = expr || "0";
    if (!justDone) outEl.textContent = preview();
    outEl.classList.remove("err");
    memEl.textContent = S.mem ? `M = ${M.fmt(S.mem)}` : "";
    state.expr = expr;
    histEl.replaceChildren(...S.hist.slice(0, 12).map((x) => h("li", h("button", { type: "button", onclick: () => { expr = x.e; justDone = false; paint(); } },
      h("span.calc-he", x.e), h("b", `= ${x.r}`)))));
  };
  const insert = (t) => {
    // after "=", a number starts a new sum and an operator carries on from the answer
    if (justDone) { expr = /^[+\-×÷^%!²)]/.test(t) ? "ans" : ""; justDone = false; }
    expr += t; paint();
  };
  const equals = () => {
    if (!expr.trim()) return;
    try {
      const r = M.calc(expr, env());
      S.ans = r; S.hist.unshift({ e: expr, r: M.fmt(r) }); S.hist = S.hist.slice(0, 40); save(S);
      outEl.textContent = M.fmt(r); justDone = true; paint();
    } catch (e) { outEl.textContent = e.message; outEl.classList.add("err"); }
  };
  const back = () => { justDone = false; expr = expr.replace(/(sin⁻¹\(|cos⁻¹\(|tan⁻¹\(|sinh\(|cosh\(|tanh\(|sin\(|cos\(|tan\(|log\(|ln\(|ans|√\(|∛\(|.)$/, ""); paint(); };
  const clearAll = () => { expr = ""; justDone = false; paint(); };
  const value = () => { try { return M.calc(expr || "0", env()); } catch (e) { toast(e.message); return null; } };
  const mem = (op) => {
    if (op === "mc") S.mem = 0;
    else if (op === "mr") { insert(S.mem < 0 ? `(${M.fmt(S.mem)})` : M.fmt(S.mem)); return; }
    else { const v = value(); if (v == null) return; S.mem += op === "m+" ? v : -v; toast(`Memory: ${M.fmt(S.mem)}`); }
    save(S); paint();
  };
  const K = (label, fn, cls = "", aria) => h(`button.calc-k${cls ? "." + cls : ""}`, { type: "button", onclick: fn, "aria-label": aria || label }, label);
  const ins = (label, t = label, cls = "", aria) => K(label, () => insert(t), cls, aria);
  const basicKeys = [
    K("AC", clearAll, "fn", "Clear"), K("⌫", back, "fn", "Delete"), ins("%", "%", "fn", "Percent"), ins("÷", "÷", "op", "Divide"),
    ins("7"), ins("8"), ins("9"), ins("×", "×", "op", "Times"),
    ins("4"), ins("5"), ins("6"), ins("−", "−", "op", "Minus"),
    ins("1"), ins("2"), ins("3"), ins("+", "+", "op", "Plus"),
    ins("±", "−", "fn", "Negative"), ins("0"), ins(".", ".", "", "Point"), K("=", equals, "eq", "Equals"),
  ];
  const inv = !!state.inv;
  const angleSeg = segmented([["deg", "DEG"], ["rad", "RAD"]], S.angle, (v) => { S.angle = v; save(S); paint(); }, { label: "Angle unit", small: true });
  const sciKeys = sci ? [
    K("2nd", () => { state.inv = !inv; redraw(); }, "fn" + (inv ? ".on" : ""), "Inverse functions"),
    ins("(", "("), ins(")", ")"), ins("π", "π", "", "pi"), ins("e", "e", "", "e"),
    ins(inv ? "sin⁻¹" : "sin", inv ? "sin⁻¹(" : "sin("), ins(inv ? "cos⁻¹" : "cos", inv ? "cos⁻¹(" : "cos("), ins(inv ? "tan⁻¹" : "tan", inv ? "tan⁻¹(" : "tan("),
    ins(inv ? "10ˣ" : "log", inv ? "10^(" : "log(", "", inv ? "ten to the power" : "log base 10"), ins(inv ? "eˣ" : "ln", inv ? "e^(" : "ln(", "", inv ? "e to the power" : "natural log"),
    ins("x²", "²", "", "squared"), ins("xʸ", "^", "", "to the power"), ins(inv ? "∛" : "√", inv ? "∛(" : "√(", "", inv ? "cube root" : "square root"), ins("ʸ√x", "root(", "", "nth root: root(x, n)"), ins("n!", "!", "", "factorial"),
    ins("1/x", "1÷(", "", "reciprocal"), ins("|x|", "abs(", "", "absolute value"), ins(",", ",", "", "comma"), ins("Ans", "ans", "", "last answer"), ins("EE", "e", "", "times ten to the"),
  ] : [];
  const memKeys = [K("MC", () => mem("mc"), "m", "Memory clear"), K("MR", () => mem("mr"), "m", "Memory recall"), K("M+", () => mem("m+"), "m", "Memory add"), K("M−", () => mem("m-"), "m", "Memory subtract")];
  const keys = () => (h("div.calc-keys" + (sci ? ".sci" : ""), sci ? h("div.calc-sci", sciKeys) : null, h("div.calc-mems", memKeys), h("div.calc-basic", basicKeys)));
  // the keyboard: digits, + - * / ^ ( ) . % !, Enter/=, Backspace, Escape
  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) return;
    const k = e.key, map = { "*": "×", "/": "÷", "-": "−", x: "×" };
    if (/^[0-9.+^()%!,]$/.test(k) || k in map) { insert(map[k] || k); e.preventDefault(); }
    else if (k === "Enter" || k === "=") { equals(); e.preventDefault(); }
    else if (k === "Backspace") { back(); e.preventDefault(); }
    else if (k === "Escape" || k === "Delete") clearAll();
    else if (sci && k === "p") insert("π");
    else if (sci && k === "s") insert("sin(");
    else if (sci && k === "c") insert("cos(");
    else if (sci && k === "t") insert("tan(");
    else if (sci && k === "l") insert("log(");
    else if (sci && k === "n") insert("ln(");
    else if (sci && k === "r") insert("√(");
  };
  state.cleanup?.();
  addEventListener("keydown", onKey);
  state.cleanup = () => removeEventListener("keydown", onKey);
  paint();
  return h("div.stack",
    card({ cls: "calc-card" },
      h("div.calc-screen", h("div.calc-top", sci ? angleSeg : h("span"), memEl), exprEl, outEl),
      keys()),
    S.hist.length ? card({ title: "History", icon: "clock", action: { label: "Clear", onclick: () => { S.hist = []; save(S); paint(); } } }, histEl,
      h("small.muted", "Tap a sum to use it again. Kept on this device.")) : h("small.muted.center", "Tip: you can type with your keyboard. Enter for =, Esc to clear."));
}

// ── Solve ───────────────────────────────────────────────────────────────────
const num = (v) => { const t = String(v ?? "").trim(); if (!t) throw new M.CalcError("Fill in every number"); return M.calc(t); };
const n = (label, key, ex) => ({ label, key, ex });
// Each problem: fields, how to solve, and a worked example.
const PROBLEMS = {
  equation: { label: "Equation (linear or quadratic)", group: "Algebra", fields: [{ label: "Equation in x", key: "eq", text: true, ex: "2(x − 3) = x + 4", hint: "e.g. 3x + 5 = 20 or x^2 − 5x + 6 = 0" }],
    solve: (v) => M.solveEquation(v.eq) },
  quadratic: { label: "Quadratic ax² + bx + c = 0", group: "Algebra", fields: [n("a", "a", "1"), n("b", "b", "2"), n("c", "c", "5")],
    solve: (v) => M.solveQuadratic(num(v.a), num(v.b), num(v.c)) },
  sys2: { label: "Simultaneous equations (2 unknowns)", group: "Algebra", grid: 2, ex: [[2, 3, 13], [1, -1, -1]],
    solve: (v) => M.solveSystem(v.rows) },
  sys3: { label: "Simultaneous equations (3 unknowns)", group: "Algebra", grid: 3, ex: [[1, 1, 1, 6], [0, 2, 5, -4], [2, 5, -1, 27]],
    solve: (v) => M.solveSystem(v.rows) },
  fraction: { label: "Fractions", group: "Algebra", fields: [{ label: "Sum with fractions", key: "f", text: true, ex: "1 1/2 + 3/4", hint: "e.g. 2/3 × 9/4 or 5/6 ÷ 1/3" }],
    solve: (v) => M.fractions(v.f) },
  pctOf: { label: "Percentage of a number", group: "Percentages", fields: [n("Percent (%)", "p", "15"), n("Of", "x", "80")], solve: (v) => M.percentOf(num(v.p), num(v.x)) },
  pctWhat: { label: "What percent is A of B?", group: "Percentages", fields: [n("A (part)", "a", "30"), n("B (whole)", "b", "120")], solve: (v) => M.whatPercent(num(v.a), num(v.b)) },
  pctChange: { label: "Percentage change", group: "Percentages", fields: [n("From", "a", "80"), n("To", "b", "100")], solve: (v) => M.percentChange(num(v.a), num(v.b)) },
  discount: { label: "Discount / sale price", group: "Percentages", fields: [n("Price", "p", "250"), n("Discount (%)", "d", "20")], solve: (v) => M.discount(num(v.p), num(v.d)) },
  tax: { label: "Add tax (SST, GST, VAT)", group: "Percentages", fields: [n("Price before tax", "p", "100"), n("Tax rate (%)", "r", "8")], solve: (v) => M.tax(num(v.p), num(v.r)) },
  taxIn: { label: "Remove tax from a price", group: "Percentages", fields: [n("Price with tax", "p", "108"), n("Tax rate (%)", "r", "8")], solve: (v) => M.tax(num(v.p), num(v.r), true) },
  simple: { label: "Simple interest", group: "Money", fields: [n("Amount", "p", "10000"), n("Rate (% a year)", "r", "4"), n("Years", "t", "3")], solve: (v) => M.simpleInterest(num(v.p), num(v.r), num(v.t)) },
  compound: { label: "Compound interest & savings", group: "Money", fields: [n("Starting amount", "p", "5000"), n("Rate (% a year)", "r", "3.5"), n("Years", "t", "10"), n("Times compounded a year", "n", "12"), n("Monthly deposit (optional)", "m", "200")],
    solve: (v) => M.compoundInterest(num(v.p), num(v.r), num(v.t), num(v.n || 12) || 12, Number(v.m) ? num(v.m) : 0) },
  loan: { label: "Loan / mortgage repayment", group: "Money", fields: [n("Loan amount", "p", "450000"), n("Interest rate (% a year)", "r", "4.2"), n("Years", "t", "35")], solve: (v) => M.loan(num(v.p), num(v.r), num(v.t)) },
  units: { label: "Unit conversion", group: "Everyday", units: true, solve: (v) => M.convert(num(v.x), v.kind, v.from, v.to) },
  bmi: { label: "BMI", group: "Everyday", fields: [n("Weight (kg)", "kg", "68"), n("Height (cm)", "cm", "165")], solve: (v) => M.bmi(num(v.kg), num(v.cm)) },
  shape: { label: "Area & volume", group: "Everyday", shape: true, solve: (v) => M.shape(v.shape, v, v.unit || "cm") },
};

function solvePage(state) {
  const st = state.solve ||= { kind: "equation", vals: {} };
  const P = () => PROBLEMS[st.kind];
  const form = h("div.stack.calc-form");
  const result = h("div");
  const pick = h("select", { "aria-label": "Kind of problem", onchange: () => { st.kind = pick.value; st.vals = {}; result.replaceChildren(); draw(); } },
    [...new Set(Object.values(PROBLEMS).map((p) => p.group))].map((g) => h("optgroup", { label: g },
      Object.entries(PROBLEMS).filter(([, p]) => p.group === g).map(([k, p]) => h("option", { value: k, selected: k === st.kind }, p.label)))));
  const field = (label, key, { text, hint, ph } = {}) => {
    const i = h("input", { type: "text", inputmode: text ? "text" : "decimal", value: st.vals[key] ?? "", placeholder: ph || "", "aria-label": label,
      oninput: () => { st.vals[key] = i.value; }, onkeydown: (e) => { if (e.key === "Enter") go(); } });
    return h("label.field", h("span", label), i, hint ? h("small.muted", hint) : null);
  };
  const select = (label, key, options, after) => h("label.field", h("span", label), h("select", { "aria-label": label, onchange: (e) => { st.vals[key] = e.target.value; after?.(); } },
    options.map(([v, l]) => h("option", { value: v, selected: st.vals[key] === v }, l))));
  function draw() {
    const p = P();
    const kids = [];
    if (p.grid) {
      const N = p.grid, names = ["x", "y", "z"].slice(0, N);
      st.vals.rows ||= Array.from({ length: N }, () => Array(N + 1).fill(""));
      kids.push(h("div.calc-sys", { style: { "--n": String(N) } }, st.vals.rows.map((r, i) => h("div.calc-sys-row",
        r.map((c, j) => [h("input", { type: "text", inputmode: "decimal", value: c, "aria-label": j < N ? `Equation ${i + 1}, ${names[j]} coefficient` : `Equation ${i + 1}, answer`,
          oninput: (e) => { st.vals.rows[i][j] = e.target.value; } }), h("span", j < N - 1 ? `${names[j]} +` : j === N - 1 ? `${names[j]} =` : "")]))),
      ), h("small.muted", "Type the number in front of each letter (use − for minus, 0 if it's missing)."));
    } else if (p.units) {
      const kinds = Object.keys(M.UNITS);
      st.vals.kind ||= "length";
      const us = Object.keys(M.UNITS[st.vals.kind].units);
      if (!us.includes(st.vals.from)) st.vals.from = us[0];
      if (!us.includes(st.vals.to)) st.vals.to = us[Math.min(1, us.length - 1)];
      kids.push(select("Measure", "kind", kinds.map((k) => [k, k[0].toUpperCase() + k.slice(1)]), draw), field("Value", "x"),
        h("div.grid2", select("From", "from", us.map((u) => [u, u])), select("To", "to", us.map((u) => [u, u]))));
    } else if (p.shape) {
      st.vals.shape ||= "rectangle";
      st.vals.unit ||= "cm";
      const s = M.SHAPES[st.vals.shape];
      kids.push(select("Shape", "shape", Object.entries(M.SHAPES).map(([k, x]) => [k, x.label]), draw),
        ...s.fields.map(([k, l]) => field(l, k)), select("Unit", "unit", ["mm", "cm", "m", "km", "in", "ft"].map((u) => [u, u])));
    } else {
      kids.push(...p.fields.map((f) => field(f.label, f.key, { text: f.text, hint: f.hint, ph: f.ex })));
    }
    form.replaceChildren(...kids, h("div.row.wrap", button("Solve", go, { icon: "check", kind: "" }), button("Show an example", example, { icon: "sparkle" })));
  }
  function example() {
    const p = P();
    if (p.grid) st.vals.rows = p.ex.map((r) => r.map(String));
    else if (p.units) Object.assign(st.vals, { kind: "length", x: "5", from: "mi", to: "km" });
    else if (p.shape) Object.assign(st.vals, { shape: "cylinder", r: "3", h: "10", unit: "cm" });
    else for (const f of p.fields) st.vals[f.key] = f.ex;
    draw(); go();
  }
  function go() {
    const p = P();
    let r;
    try {
      const v = { ...st.vals };
      if (p.grid) v.rows = st.vals.rows.map((row) => row.map((c) => M.calc(String(c).trim() || "0")));
      r = p.solve(v);
    } catch (e) {
      result.replaceChildren(card({ tone: "warn" }, h("small", e instanceof M.CalcError ? e.message : `Check the numbers: ${e.message}`)));
      return;
    }
    const steps = h("ol.calc-steps", r.steps.map((s) => h("li", s)));
    const det = h("details", { open: st.showSteps !== false, ontoggle: (e) => { st.showSteps = e.target.open; } }, h("summary", h("b", "Show steps")), steps);
    result.replaceChildren(card({ cls: "calc-answer", title: "Answer", icon: "check" }, h("p.calc-ans", r.answer), det));
  }
  draw();
  return h("div.stack",
    card({ title: "What do you want to work out?", icon: "sparkle" }, h("label.field", pick), form),
    result,
    h("p.center.muted", h("small", "Answers are worked out on your phone. Money results are estimates: banks may round differently.")));
}
