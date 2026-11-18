// life/money/calc — financial calculators. Everything recalculates as you type;
// nothing is saved unless you press a "Save as…" button.
import { h, money, bars, dayKey } from "../../core.js";
import { mine } from "../common.js";
import { fx, convert, futureValue, neededMonthly, pct, kpi, isLiability, accountBalance, curOf, CURRENCIES, payroll, payBody, cfgOf, flatToEIR, loanPayment, debtOwed, canEdit } from "./shared.js";
import { countries } from "./salary.js";
import { goalForm } from "./forms.js";
import { card, list, row, glyph, button } from "../../ui/kit.js";

const CALCS = [
  ["compound", "trending", "Compound growth", "How savings and investments grow"],
  ["goal", "target", "Savings goal", "How much a month to reach a target"],
  ["loan", "bank", "Loan & mortgage", "Repayments, interest, paying early"],
  ["flat", "repeat", "Old flat-rate loan", "Flat rate → real rate (EIR), Rule of 78"],
  ["house", "home", "Buying a home", "Deposit, stamp duty, fees, monthly"],
  ["car", "receipt", "Car: loan & true cost", "EIR instalment plus everything else"],
  ["retire", "coins", "Retirement & FIRE", "How much is enough, are you on track"],
  ["debt", "chain", "Debt payoff", "Avalanche vs snowball"],
  ["fees", "fees", "Fee impact", "What a 1–2% fee costs over years"],
  ["inflation", "expense", "Inflation", "What money will be worth"],
  ["fx", "swap", "Currency converter", "Live rates plus your card's mark-up"],
  ["salary", "briefcase", "Compare job offers", "Take-home across countries"],
];

// A calculator: labelled inputs on the left, results that update live.
function calcCard(fields, compute, state) {
  const vals = { ...Object.fromEntries(fields.map((f) => [f.k, f.v])), ...(state || {}) };
  const out = h("div.calc-out");
  const wraps = [];
  const run = () => {
    for (const [f, el] of wraps) el.hidden = f.show ? !f.show(vals) : false;
    try { out.replaceChildren(...[].concat(compute(vals, run)).filter(Boolean)); } catch (e) { out.replaceChildren(h("p.muted", e.message)); }
  };
  const inputs = fields.map((f) => {
    let el;
    if (f.opts) {
      el = h("select", f.opts.map(([v, l]) => h("option", { value: v, selected: String(vals[f.k]) === String(v) }, l)));
      el.addEventListener("change", () => { vals[f.k] = isNaN(Number(el.value)) || el.value === "" ? el.value : Number(el.value); if (state) state[f.k] = vals[f.k]; run(); });
    } else if (f.check) {
      el = h("input", { type: "checkbox", checked: !!vals[f.k] });
      el.addEventListener("change", () => { vals[f.k] = el.checked; if (state) state[f.k] = el.checked; run(); });
      const w = h("label.row.calc-check", el, h("span", f.l));
      wraps.push([f, w]);
      return w;
    } else {
      el = h("input", { type: "number", step: f.step || "any", min: f.min ?? null, value: vals[f.k], inputmode: "decimal" });
      el.addEventListener("input", () => { vals[f.k] = Number(el.value) || 0; if (state) state[f.k] = vals[f.k]; run(); });
    }
    const w = h("label.field", h("span", f.l), el, f.hint ? h("small.muted", f.hint) : null);
    wraps.push([f, w]);
    return w;
  });
  run();
  return h("div.calc", h("div.calc-in", inputs), out);
}

const M = (v, c) => money(v, c || fx.base);
const yearsBars = (rows, key = "v") => bars(rows.map((r) => ({ label: `${r.y}`, a: Math.round(r[key]) })), { fmt: (v) => (v >= 1e9 ? `${(v / 1e9).toFixed(1)}b` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}m` : v >= 1000 ? `${Math.round(v / 1000)}k` : v) });
const pickYears = (n) => { const step = n <= 10 ? 1 : n <= 20 ? 2 : 5; const ys = []; for (let y = step; y <= n; y += step) ys.push(y); if (ys[ys.length - 1] !== n) ys.push(n); return ys.slice(-12); };

export const payment = loanPayment;
export const flatToEffective = flatToEIR;
// Malaysian fixed-rate hire purchase caps from 1 June 2026 (BNM): 17% EIR up to 5 years, 16% beyond.
const hpCap = (years) => (years <= 5 ? 17 : 16);
let D = { infl: 2.5, ret: 5, growth: 3 }; // household defaults, refreshed when the calculators open

const calcs = {
  compound: (st) => calcCard([
    { k: "pv", l: "Starting amount", v: 10000 }, { k: "pmt", l: "Add each month", v: 500 }, { k: "rate", l: "Return % a year", v: D.ret, step: 0.1 },
    { k: "years", l: "Years", v: 20, min: 1 }, { k: "grow", l: "Raise contributions % a year", v: D.growth, step: 0.5 }, { k: "fee", l: "Fees % a year", v: 0, step: 0.05 },
    { k: "infl", l: "Inflation % a year", v: D.infl, step: 0.1 },
  ], (v) => {
    let bal = v.pv, paid = v.pv, monthly = v.pmt, feesPaid = 0;
    const rows = [], r = (v.rate - v.fee) / 100 / 12, rf = v.fee / 100 / 12;
    for (let mth = 1; mth <= v.years * 12; mth++) {
      feesPaid += bal * rf;
      bal = bal * (1 + r) + monthly; paid += monthly;
      if (mth % 12 === 0) { rows.push({ y: mth / 12, v: bal, paid }); monthly *= 1 + v.grow / 100; }
    }
    const real = bal / (1 + v.infl / 100) ** v.years;
    return [h("div.kpis", kpi("You'd have", M(bal), { tone: "in" }), kpi("You put in", M(paid)), kpi("Growth", M(bal - paid)), kpi("In today's money", M(real), { sub: `after ${v.infl}% inflation` }),
      v.fee ? kpi("Lost to fees", M(feesPaid), { tone: "out" }) : null),
      yearsBars(rows.filter((x) => pickYears(v.years).includes(x.y))),
      h("small.muted", v.rate - v.fee > 0 ? `Rule of 72: money roughly doubles every ${(72 / (v.rate - v.fee)).toFixed(1)} years at ${(v.rate - v.fee).toFixed(1)}%.` : "")];
  }, st),

  goal: (st, m) => calcCard([
    { k: "target", l: "Target", v: 50000 }, { k: "have", l: "Already saved", v: 5000 }, { k: "years", l: "Years to get there", v: 3, step: 0.5 },
    { k: "rate", l: "Return % a year", v: 3, step: 0.1 }, { k: "can", l: "What you can save a month (optional)", v: 0 },
  ], (v) => {
    const need = neededMonthly(v.target, v.have, v.rate, v.years * 12);
    let months = null;
    if (v.can > 0) { let b = v.have; months = 0; while (b < v.target && months < 1200) { b = b * (1 + v.rate / 1200) + v.can; months++; } }
    return [h("div.kpis", kpi("Save each month", M(need), { tone: "in" }), kpi("Per week", M(need * 12 / 52)), kpi("Total you put in", M(v.have + need * v.years * 12)),
      months != null ? kpi(`With ${M(v.can)} a month`, months >= 1200 ? "Never" : `${Math.floor(months / 12)}y ${months % 12}m`) : null),
      h("button.btn.small.ghost", { onclick: () => goalForm(m, { target: v.target, saved: v.have, expected_return: v.rate, monthly: Math.ceil(need),
        deadline: dayKey(new Date(Date.now() + v.years * 365.25 * 864e5)) }) }, "Save as a goal")];
  }, st),

  loan: (st) => calcCard([
    { k: "amount", l: "Loan amount", v: 400000 }, { k: "rate", l: "Interest % a year", v: 4, step: 0.05 }, { k: "years", l: "Years", v: 30, min: 1 },
    { k: "extra", l: "Extra payment each month", v: 0 }, { k: "fee", l: "Upfront fees (processing, stamp duty…)", v: 0 },
  ], (v) => {
    const n = v.years * 12, pmt = payment(v.amount, v.rate, n), total = pmt * n;
    let bal = v.amount, months = 0, interest = 0;
    const rows = [];
    while (bal > 0.01 && months < n) {
      const i = bal * v.rate / 1200; interest += i;
      bal = Math.max(0, bal + i - pmt - v.extra); months++;
      if (months % 12 === 0 || bal <= 0.01) rows.push({ y: Math.ceil(months / 12), v: bal, i: interest });
    }
    const apr = flatApr(v.amount - v.fee, pmt, n);
    return [h("div.kpis", kpi("Monthly payment", M(pmt + v.extra)), kpi("Total interest", M(v.extra ? interest : total - v.amount), { tone: "out" }), kpi("Total paid", M((v.extra ? v.amount + interest : total) + v.fee)),
      v.extra ? kpi("Paid off in", `${Math.floor(months / 12)}y ${months % 12}m`, { sub: `saves ${M(total - v.amount - interest)} interest`, tone: "in" }) : null,
      v.fee ? kpi("Real rate with fees", `${apr.toFixed(2)}%`) : null),
      h("small.muted", "Balance left at the end of each year:"), yearsBars(rows.filter((x) => pickYears(Math.ceil(months / 12)).includes(x.y))),
      h("small.muted", "Many home loans charge a penalty (often 2–3%) for paying off early during a lock-in period. Check before making large extra payments.")];
  }, st),

  flat: (st) => calcCard([
    { k: "amount", l: "Amount borrowed", v: 100000 }, { k: "flat", l: "Flat rate % a year (as on the agreement)", v: 3, step: 0.05 }, { k: "years", l: "Years", v: 9, min: 1 },
    { k: "paid", l: "Instalments already paid", v: 0, min: 0 },
  ], (v) => {
    const n = v.years * 12, interest = v.amount * v.flat / 100 * v.years, inst = (v.amount + interest) / n, eir = flatToEIR(v.flat, v.years);
    const left = Math.max(0, n - v.paid), rebate = interest * (left * (left + 1)) / (n * (n + 1));
    return [h("div.kpis", kpi("Monthly instalment", M(inst)), kpi("Total interest", M(interest), { tone: "out" }), kpi("Real rate (EIR)", `${eir.toFixed(2)}%`, { tone: "out", sub: `vs ${v.flat}% flat` }),
      v.paid ? kpi("To settle now", M(left * inst - rebate), { sub: `Rule of 78 rebate ${M(rebate)}` }) : null),
      h("p.muted", `Only for Malaysian hire-purchase contracts signed before 1 June 2026. New loans must quote the EIR on a reducing balance (Hire-Purchase (Amendment) Act 2026). BNM's example: RM100,000 over 9 years at 3% flat is RM1,175.93 a month, the same as 5.5% EIR.`)];
  }, st),

  house: (st) => calcCard([
    { k: "country", l: "Country", v: "MY", opts: [["MY", "🇲🇾 Malaysia"], ["SG", "🇸🇬 Singapore"], ["ID", "🇮🇩 Indonesia"], ["XX", "🌏 Other"]] },
    { k: "price", l: "Price", v: 500000 }, { k: "down", l: "Down payment %", v: 10, step: 1 }, { k: "rate", l: "Loan interest %", v: 4, step: 0.05 }, { k: "years", l: "Loan years", v: 30 },
    { k: "first", l: "First home (Malaysian citizen)", v: true, check: true, show: (v) => v.country === "MY" },
    { k: "spa", l: "Sale & purchase agreement signed in", v: 2026, show: (v) => v.country === "MY", opts: [[2026, "2026"], [2027, "2027–2030"]] },
    { k: "foreign", l: "Foreign buyer (flat 4% transfer duty)", v: false, check: true, show: (v) => v.country === "MY" },
    { k: "buyer", l: "You are", show: (v) => v.country === "SG", v: "SC1", opts: [["SC1", "Citizen, first home"], ["SC2", "Citizen, second home"], ["SC3", "Citizen, third+"], ["PR1", "PR, first home"], ["PR2", "PR, second+"], ["FR", "Foreigner"]] },
    { k: "newdev", l: "Buying new from a developer (PPN applies)", v: false, check: true, show: (v) => v.country === "ID" },
    { k: "legal", l: "Legal / notary fees % (estimate)", v: 1, step: 0.1 }, { k: "other", l: "Other upfront: valuation, renovation, moving", v: 15000 },
    { k: "upkeep", l: "Maintenance, insurance, property tax a month", v: 300 },
  ], (v) => {
    const cur = { MY: "MYR", SG: "SGD", ID: "IDR" }[v.country] || fx.base, Mc = (x) => M(x, cur);
    const P = v.price, loan = P * (1 - v.down / 100), dp = P - loan, lines = [];
    if (v.country === "MY") {
      let mot = v.foreign ? P * 0.04 : tiered(P, [[100000, 0.01], [500000, 0.02], [1000000, 0.03], [Infinity, 0.04]]), loanDuty = loan * 0.005, note = "";
      if (v.first && !v.foreign) {
        // First home: full exemption up to RM500k (SPA to 2027); from 2027–2030 also 50% off the part between RM500k and RM750k (Budget 2027).
        if (P <= 500000) { mot = 0; loanDuty = 0; note = " (first-home exemption)"; }
        else if (v.spa >= 2027 && P <= 750000) {
          // Duty on the first RM500,000 is exempt; the rest is halved.
          mot = (mot - tiered(500000, [[100000, 0.01], [500000, 0.02]])) * 0.5;
          loanDuty = Math.max(0, loan - 500000) * 0.005 * 0.5; note = " (partly exempt)";
        }
      }
      lines.push([`Stamp duty on transfer${note}`, Math.max(0, mot)]);
      lines.push([`Stamp duty on the loan (0.5%)${note}`, Math.max(0, loanDuty)]);
    } else if (v.country === "SG") {
      lines.push(["Buyer's stamp duty (1–6%)", tiered(P, [[180000, 0.01], [360000, 0.02], [1000000, 0.03], [1500000, 0.04], [3000000, 0.05], [Infinity, 0.06]])]);
      const absd = { SC1: 0, SC2: 0.2, SC3: 0.3, PR1: 0.05, PR2: 0.3, FR: 0.6 }[v.buyer] || 0;
      if (absd) lines.push([`Additional buyer's stamp duty (${absd * 100}%)`, P * absd]);
    } else if (v.country === "ID") {
      lines.push(["BPHTB (5% above Rp80 juta)", Math.max(0, P - 80_000_000) * 0.05]);
      if (v.newdev) lines.push(["PPN 11% (developer sale; incentives may cover part)", P * 0.11]);
    }
    lines.push(["Legal / notary fees", P * v.legal / 100], ["Other upfront costs", v.other]);
    const fees = lines.reduce((s, [, a]) => s + a, 0), pmt = payment(loan, v.rate, v.years * 12);
    return [h("div.kpis", kpi("Cash needed upfront", Mc(dp + fees), { tone: "out", sub: `deposit ${Mc(dp)} + costs ${Mc(fees)}` }), kpi("Loan", Mc(loan)), kpi("Monthly loan payment", Mc(pmt)), kpi("Monthly all-in", Mc(pmt + v.upkeep))),
      h("table.slip", lines.map(([l, a]) => h("tr", h("td", l), h("td", Mc(a)))), h("tr.total", h("td", "Costs on top of the deposit"), h("td", Mc(fees)))),
      h("small.muted", v.country === "MY" ? "First home up to RM500,000: no stamp duty on transfer or loan (agreements to 2027). Budget 2027 (proposal) extends this to 2030 and halves duty on the part between RM500,000 and RM750,000. Foreign buyers pay a flat 4% on transfer. Legal fees follow the Solicitors' Remuneration Order scale; ask for a quote."
        : v.country === "SG" ? "Rates as published by IRAS for residential property. Loans usually need at least 5% of the price in cash, plus CPF or cash for the rest of the deposit."
        : v.country === "ID" ? "The non-taxable amount for BPHTB (NPOPTKP) differs by region; Rp80 juta is Jakarta's. Notary/PPAT fees are capped at 1%."
        : "Enter your country's purchase taxes in “Other upfront” and the legal %."),
      h("small.muted", `Lenders usually want the payment under ~30–35% of take-home pay: about ${Mc(pmt / 0.33)} a month or more.`)];
  }, st),

  car: (st) => calcCard([
    { k: "price", l: "Car price", v: 120000 }, { k: "down", l: "Down payment %", v: 10, hint: "Malaysia requires at least 10% down for hire purchase." },
    { k: "eir", l: "Interest % a year (EIR)", v: 5.5, step: 0.05 }, { k: "years", l: "Loan years", v: 7, min: 1 },
    { k: "ins", l: "Insurance % of value a year", v: 2.5, step: 0.1 }, { k: "tax", l: "Road tax / registration a year", v: 400 }, { k: "fuel", l: "Fuel / charging a month", v: 400 },
    { k: "park", l: "Parking & tolls a month", v: 250 }, { k: "service", l: "Servicing & tyres a year", v: 1500 }, { k: "dep", l: "Value lost % a year", v: 12, step: 0.5 },
  ], (v) => {
    const loan = v.price * (1 - v.down / 100), n = v.years * 12, inst = loanPayment(loan, v.eir, n), interest = inst * n - loan;
    const running = v.price * v.ins / 100 / 12 + v.tax / 12 + v.fuel + v.park + v.service / 12;
    const depMonth = v.price * v.dep / 100 / 12;
    return [h("div.kpis", kpi("Instalment", M(inst)), kpi("Running costs", M(running)), kpi("True monthly cost", M(inst + running), { tone: "out" }),
      kpi("Value lost a month", M(depMonth), { sub: "real when you sell" }), kpi("Interest in total", M(interest)), kpi("Down payment", M(v.price - loan))),
      v.eir > hpCap(v.years) ? h("p.warn-text", `Above the Malaysian cap for fixed-rate hire purchase (${hpCap(v.years)}% EIR for ${v.years <= 5 ? "up to 5" : "over 5"} years).`) : null,
      h("small.muted", "Interest on the reducing balance, as all new Malaysian hire purchase must be from 1 June 2026. A common guide is to keep all car costs under 15–20% of take-home pay.")];
  }, st),

  retire: (st) => calcCard([
    { k: "age", l: "Your age", v: 30 }, { k: "at", l: "Retire at", v: 60 }, { k: "until", l: "Plan until age", v: 90 },
    { k: "have", l: "Saved for retirement now (incl. EPF / CPF / BPJS)", v: 50000 }, { k: "add", l: "Added each month (incl. employer)", v: 1500 },
    { k: "spend", l: "Monthly spending in retirement, in today's money", v: 4000 }, { k: "pension", l: "Pension / annuity income a month, today's money", v: 0 },
    { k: "ret", l: "Return before retiring %", v: D.ret, step: 0.1 }, { k: "ret2", l: "Return after retiring %", v: 4, step: 0.1 }, { k: "infl", l: "Inflation %", v: D.infl, step: 0.1 },
  ], (v) => {
    const yrs = Math.max(0, v.at - v.age), retYrs = Math.max(1, v.until - v.at);
    const real2 = (1 + v.ret2 / 100) / (1 + v.infl / 100) - 1;
    const needMonthly = Math.max(0, v.spend - v.pension) * (1 + v.infl / 100) ** yrs;
    const r = real2 / 12, n = retYrs * 12;
    const needed = r ? needMonthly * (1 - (1 + r) ** -n) / r : needMonthly * n;
    const projected = futureValue(v.have, v.add, v.ret, yrs * 12);
    const gap = needed - projected, extra = neededMonthly(needed, v.have, v.ret, yrs * 12) - v.add;
    const fire = Math.max(0, v.spend - v.pension) * 12 * 25;
    return [h("div.kpis", kpi(`Needed at ${v.at}`, M(needed), { sub: `${M(needMonthly)}/month then` }), kpi("You're on track for", M(projected), { tone: projected >= needed ? "in" : "out" }),
      gap > 0 ? kpi("Shortfall", M(gap), { tone: "out", sub: `add about ${M(Math.max(0, extra))} a month` }) : kpi("Surplus", M(-gap), { tone: "in" }),
      kpi("FIRE number (4% rule)", M(fire), { sub: "in today's money" })),
      h("small.muted", "Assumes steady returns and spending; real markets swing. Revisit this every year.")];
  }, st),

  debt: (st, m) => {
    const fromAccounts = m.account.filter((a) => canEdit(a) && !a.archived && isLiability(a) && debtOwed(m, a) > 0)
      .map((a) => ({ name: a.name, bal: convert(debtOwed(m, a), curOf(a)), rate: a.rate || (a.type === "card" ? cfgOf(m).card_rate ?? 18 : 6), min: Math.max(50, a.installment ? convert(a.installment, curOf(a)) : convert(debtOwed(m, a), curOf(a)) * 0.03) }));
    const debts = st.debts ||= fromAccounts.length ? fromAccounts : [{ name: "Credit card", bal: 5000, rate: 18, min: 150 }, { name: "Personal loan", bal: 20000, rate: 7, min: 500 }];
    const box = h("div");
    const draw = () => {
      const plan = (order) => simulate(debts.map((d) => ({ ...d })), st.extra || 0, order);
      const av = plan("avalanche"), sn = plan("snowball");
      box.replaceChildren(
        ...debts.map((d, i) => h("div.row.debt-row",
          ...[["name", "text"], ["bal", "number"], ["rate", "number"], ["min", "number"]].map(([k, t]) => { const x = h("input", { type: t, value: t === "number" ? Math.round(d[k] * 100) / 100 : d[k], "aria-label": k, step: "any" }); x.addEventListener("change", () => { d[k] = t === "number" ? Number(x.value) || 0 : x.value; draw(); }); return x; }),
          h("button.icon-btn", { onclick: () => { debts.splice(i, 1); draw(); }, "aria-label": "Remove" }, glyph("close")))),
        h("small.muted", "Name · balance · interest % · minimum payment"),
        button("Debt", () => { debts.push({ name: "Debt", bal: 1000, rate: 10, min: 50 }); draw(); }, { icon: "add" }),
        (() => { const x = h("input", { type: "number", value: st.extra || 0 }); x.addEventListener("change", () => { st.extra = Number(x.value) || 0; draw(); }); return h("label.field", h("span", "Extra you can pay each month"), x); })(),
        av.months >= 600 ? h("p.bad", "The minimum payments don't cover the interest. Add more each month.") :
        h("div.kpis", kpi("Avalanche (highest rate first)", `${Math.floor(av.months / 12)}y ${av.months % 12}m`, { sub: `interest ${M(av.interest)}`, tone: "in" }),
          kpi("Snowball (smallest first)", `${Math.floor(sn.months / 12)}y ${sn.months % 12}m`, { sub: `interest ${M(sn.interest)}` }),
          kpi("Avalanche saves", M(sn.interest - av.interest))),
        h("small.muted", "Avalanche costs least. Snowball clears whole debts sooner, which some people find easier to stick with."));
    };
    draw();
    return box;
  },

  fees: (st) => calcCard([
    { k: "pv", l: "Starting amount", v: 20000 }, { k: "pmt", l: "Add each month", v: 500 }, { k: "years", l: "Years", v: 25 }, { k: "ret", l: "Return before fees %", v: 7, step: 0.1 },
    { k: "fee", l: "Yearly fee %", v: 1.5, step: 0.05 }, { k: "load", l: "Sales charge on each deposit %", v: 0, step: 0.1 }, { k: "cheap", l: "Compare with a fee of %", v: 0.2, step: 0.05 },
  ], (v) => {
    const grow = (fee, load) => futureValue(v.pv * (1 - load / 100), v.pmt * (1 - load / 100), v.ret - fee, v.years * 12);
    const none = grow(0, 0), yours = grow(v.fee, v.load), cheap = grow(v.cheap, 0);
    return [h("div.kpis", kpi("With no fees", M(none)), kpi("With your fees", M(yours)), kpi("Lost to fees", M(none - yours), { tone: "out", sub: pct((none - yours) / none) + " of the pot" }),
      kpi(`At ${v.cheap}% instead`, M(cheap), { tone: "in", sub: `${M(cheap - yours)} more` }))];
  }, st),

  inflation: (st) => calcCard([{ k: "amt", l: "Amount today", v: 1000 }, { k: "years", l: "Years", v: 10 }, { k: "rate", l: "Inflation % a year", v: D.infl, step: 0.1 }], (v) => {
    const f = (1 + v.rate / 100) ** v.years;
    return h("div.kpis", kpi(`Costs in ${v.years} years`, M(v.amt * f), { tone: "out" }), kpi("Buys what this does today", M(v.amt / f)), kpi("Value lost", pct(1 - 1 / f)));
  }, st),

  fx: (st) => calcCard([
    { k: "amt", l: "Amount", v: 100 }, { k: "from", l: "From", v: fx.base, opts: CURRENCIES.map((c) => [c, c]) }, { k: "to", l: "To", v: fx.base === "SGD" ? "MYR" : "SGD", opts: CURRENCIES.map((c) => [c, c]) },
    { k: "markup", l: "Card / bank mark-up %", v: 2, step: 0.1 },
  ], (v) => {
    const mid = convert(v.amt, v.from, v.to);
    if (!mid) return h("p.muted", `No rate for ${v.from} or ${v.to}. Add one in Money settings.`);
    return [h("div.kpis", kpi("At the real rate", M(mid, v.to)), kpi("What a card gives you", M(mid / (1 + v.markup / 100), v.to), { tone: "out" }), kpi("Hidden cost", M(mid - mid / (1 + v.markup / 100), v.to))),
      h("small.muted", `1 ${v.from} = ${(convert(1, v.from, v.to)).toPrecision(6)} ${v.to}. ${fx.source ? `${fx.source}, ${fx.date}` : "Your own rates"}.`)];
  }, st),

  salary: (st, m) => {
    const box = h("div", h("p.muted", "Loading countries…"));
    countries().then((list) => {
      const offers = st.offers ||= [{ country: "MY", basic: 8000, currency: "MYR", col: 100 }, { country: "SG", basic: 5500, currency: "SGD", col: 160 }];
      const res = h("div");
      const recalc = async () => {
        res.replaceChildren(h("p.muted", "Calculating…"));
        try {
          const rs = await Promise.all(offers.map((o) => payroll({ ...payBody({}), basic: o.basic, country: o.country, citizen: o.country === "SG" ? !!o.citizen : true, custom: { currency: o.currency } }, o.country)));
          const base = rs.map((r) => convert(r.monthly.net - (r.monthly.tax_reserve || 0), r.currency));
          res.replaceChildren(h("div.kpis", ...rs.map((r, i) => kpi(`${list.find((c) => c.code === offers[i].country)?.flag} Offer ${i + 1}`, M(base[i]),
            { sub: `${money(r.monthly.net - (r.monthly.tax_reserve || 0), r.currency)} take-home · adjusted for living costs: ${M(base[i] / ((offers[i].col || 100) / 100))}` }))),
          h("small.muted", "Living-cost index: 100 = where you live now. A city 60% pricier is 160. Take-home uses each country's standard rules with no extra reliefs."));
        } catch (e) { res.replaceChildren(h("p.muted", e.message)); }
      };
      box.replaceChildren(...offers.map((o, i) => {
        const c = h("select", list.filter((x) => x.code !== "XX").map((x) => h("option", { value: x.code, selected: o.country === x.code }, `${x.flag} ${x.name}`)));
        const b = h("input", { type: "number", value: o.basic });
        const col = h("input", { type: "number", value: o.col });
        const cit = h("input", { type: "checkbox", checked: !!o.citizen });
        c.addEventListener("change", () => { o.country = c.value; o.currency = list.find((x) => x.code === c.value).currency; recalc(); });
        b.addEventListener("change", () => { o.basic = Number(b.value) || 0; recalc(); });
        col.addEventListener("change", () => { o.col = Number(col.value) || 100; recalc(); });
        cit.addEventListener("change", () => { o.citizen = cit.checked; recalc(); });
        return h("div.allow-row", h("b", `Offer ${i + 1}`), h("div.grid2", h("label.field", h("span", "Country"), c), h("label.field", h("span", "Basic a month (local currency)"), b)),
          h("div.grid2", h("label.field", h("span", "Living-cost index"), col), h("label.row", cit, h("small", "SG citizen/PR (CPF)"))));
      }), res);
      recalc();
    }).catch((e) => box.replaceChildren(h("p.muted", e.message)));
    return box;
  },
};

function tiered(amount, tiers) {
  let tax = 0, lower = 0;
  for (const [upper, rate] of tiers) { if (amount <= lower) break; tax += (Math.min(amount, upper) - lower) * rate; lower = upper; }
  return tax;
}
// Annual rate at which `pmt` for `n` months repays `net` (what you actually received).
function flatApr(net, pmt, n) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2; (payment(net, mid * 1200, n) > pmt ? (hi = mid) : (lo = mid)); }
  return lo * 1200;
}
export function simulate(debts, extra, order) {
  let months = 0, interest = 0;
  const sorter = order === "avalanche" ? (a, b) => b.rate - a.rate : (a, b) => a.bal - b.bal;
  while (debts.some((d) => d.bal > 0.01) && months < 600) {
    months++;
    let pool = extra;
    for (const d of debts) if (d.bal > 0) { const i = d.bal * d.rate / 1200; interest += i; d.bal += i; }
    for (const d of debts) if (d.bal > 0) { const p = Math.min(d.min, d.bal); d.bal -= p; }
    for (const d of debts.filter((x) => x.bal > 0.01).sort(sorter)) { const p = Math.min(pool, d.bal); d.bal -= p; pool -= p; if (pool <= 0) break; }
    // A cleared debt's minimum rolls into the next one.
    for (const d of debts) if (d.bal <= 0.01 && !d.done) { d.done = true; extra += d.min; }
  }
  return { months, interest };
}

export function calculators(m, state, draw) {
  const cfg = cfgOf(m);
  D = { infl: +((cfg.inflation ?? 0.025) * 100).toFixed(2), ret: cfg.default_return ?? 5, growth: cfg.salary_growth ?? 3 };
  state.calc ||= null;
  state.cs ||= {};
  if (!state.calc) {
    return h("div",
      h("p.muted", "Plan big decisions before you make them. Amounts are in whatever currency you type."),
      card({}, list(CALCS.map(([k, icon, label, desc]) => row({ icon, title: label, sub: desc, chevron: true, onclick: () => { state.calc = k; draw(); window.scrollTo(0, 0); } })))));
  }
  const [k, icon, label, desc] = CALCS.find((c) => c[0] === state.calc);
  const st = (state.cs[k] ||= {});
  return h("div",
    h("div.row.between.calc-bar", button("All calculators", () => { state.calc = null; draw(); }, { icon: "back" }),
      h("select", { "aria-label": "Switch calculator", onchange: (e) => { state.calc = e.target.value; draw(); } }, CALCS.map(([c, , l]) => h("option", { value: c, selected: c === k }, l)))),
    card({ title: label, icon }, h("p.muted", desc), calcs[k](st, m)));
}

