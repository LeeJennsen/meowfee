// life/money/salary — payslip, employer cost, income tax, reliefs, raises and
// pay history for Malaysia, Singapore, Indonesia or rules you enter yourself.
// The maths runs on the server (src/meowfee/finance/).
import { h, store, toast, fail, sheet, dayKey, fromKey, bars, donut, money, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import {
  mySalary,
  payroll,
  pct,
  kpi,
  cfgOf,
  fx,
  toBase,
  currencyOptions,
  countries,
  taxYearOf,
  ruleState,
  pill,
  convert,
  TAX_CURRENCY,
  suggestRelief,
  yearOfTax,
  txDay,
} from "./shared.js";
import { rulesSheet } from "./rules.js";
import { card, empty, segmented, button, disclosure, glyph } from "../../ui/kit.js";
import { addItem, saveItem } from "../../ui/items.js";

export { countries };
const EPF_RATES = [0, 0.09, 0.11, 0.12, 0.13, 0.14, 0.15, 0.2];
const COLORS = ["#7c9cf0", "#e8a25e", "#b28ee0", "#5bc0be", "#f0679a", "#8b5e4a"];

export async function salary(m, state, draw) {
  const list = await countries();
  const partnerS = m.salary.find((s) => !mine(s));
  state.who ||= "me";
  const s = state.who === "me" ? mySalary(m) : partnerS;
  const own = s && mine(s);
  const chooser = partnerS ? segmented([["me", "You", "user"], ["partner", (store.partner?.display_name ?? "your partner"), "user"]], state.who, (k) => { state.who = k; draw(); }, { label: "Whose pay", small: true }) : null;

  if (!s) {
    return h("div", chooser,
      card({ cls: "pay-empty" },
        empty({ icon: "briefcase", title: "What do you really take home?",
          text: "Pick the country you work in and enter your pay. Meowfee works out the pension contributions (EPF, CPF or BPJS), social security, income tax and what you cost your employer. Working somewhere else? Enter that country's rules yourself." }),
        h("div.chips", { style: { justifyContent: "center" } }, list.map((c) => h("button.chip", { onclick: () => setupSheet(m, { country: c.code }, list) }, `${c.flag} ${c.code === "XX" ? "Other" : c.name}`)))),
      disclaimer());
  }

  const country = list.find((c) => c.code === (s.country || "MY")) || list[0];
  let r;
  try { r = await payroll(s); } catch (e) {
    return h("div", chooser, card({ title: "Can't work out this pay yet", icon: "alert", tone: "bad", action: own ? { label: "Edit pay", icon: "edit", onclick: () => setupSheet(m, s, list) } : null }, h("p", e.message)));
  }
  const foreign = r.local_employer === false;
  const payCur = r.pay.currency, rate = r.pay.rate, converted = payCur !== r.currency;
  const P = (v) => money(v / rate, payCur); // a tax-currency amount, in the pay currency
  const year = taxYearOf(s, country.code);
  const overridden = Object.keys(ruleState.overrides?.[country.code]?.[year] || {}).length > 0;
  const cur = r.currency, M = (v) => money(v, cur);
  const mo = r.monthly, an = r.annual, er = r.employer;
  const name = own ? "Your" : `${(store.partner?.display_name ?? "your partner")}'s`;
  const noWithholding = r.withholding === "none";
  const slices = [{ value: mo.net - (mo.tax_reserve || 0), color: "#6fb886" }, ...mo.lines.map((l, i) => ({ value: l.amount, color: COLORS[i % COLORS.length] })),
    ...(mo.tax_reserve ? [{ value: mo.tax_reserve, color: "#f0679a" }] : [])];

  return h("div",
    chooser,
    s.resident === false ? card({ title: "You're set as a non-resident for tax", icon: "alert", tone: "bad" },
      h("p", `Non-residents pay a flat ${pct(r.annual.marginal_rate)} with no reliefs. If you live and work in ${country.name} for 182 days or more this year, you're a resident and pay far less.`),
      own ? button("I'm a resident: fix it", () => saveItem("salary", s.id, { resident: true }).catch(fail), { kind: "" }) : null) : null,
    h("div.rules-bar",
      h("span", `${country.flag} ${r.year}`), r.status === "proposal" ? pill("Proposal", "warn") : pill("Official", "good"),
      overridden ? pill("Your changes", "warn") : null,
      country.code !== "XX" ? button("Rules & sources", () => rulesSheet(m, country, year), { icon: "doc" }) : null,
      own && country.years?.length > 1 ? h("select", { "aria-label": "Tax year", onchange: (e) => saveItem("salary", s.id, { tax_year: e.target.value }).catch(fail) },
        country.years.map((y) => h("option", { value: y.key, selected: y.key === year }, `${y.label}${y.status === "proposal" ? " ✱" : ""}`))) : null),
    h("section.card.payslip",
      h("div.row.between", h("div", h("small", `${country.flag} Taxed in ${country.code === "XX" ? "your own rules" : country.name}${s.employer ? ` · ${s.employer}` : ""}${foreign ? ` · remote for a company ${s.employer_country ? `in ${s.employer_country}` : "abroad"}` : ""}`), h("h3", `${name} take-home`)),
        own ? button("Edit pay", () => setupSheet(m, s, list), { icon: "edit" }) : null),
      h("div.net", M(mo.net - (mo.tax_reserve || 0)), h("small", " a month")),
      converted ? h("small.muted", `= ${P(mo.net - (mo.tax_reserve || 0))} in ${payCur}, the currency you're paid in`) : null,
      cur !== fx.base && payCur !== fx.base ? h("small.muted", h("br"), `≈ ${money(toBase(mo.net - (mo.tax_reserve || 0), cur))} in ${fx.base}`) : null,
      converted ? h("p.fx-note", `Paid in ${payCur}, taxed in ${cur}: 1 ${payCur} = ${rate.toLocaleString(undefined, { maximumFractionDigits: rate < 1 ? 6 : 2 })} ${cur} (${r.pay.fixed ? "your fixed rate" : fx.date ? `${fx.source || "market"} rate, ${fx.date}` : "today's rate"}). Your pay of ${money(s.basic, payCur)} counts as ${M(mo.basic)}.`) : null,
      h("div.row.wrap.payslip-body",
        donut(slices, pct((mo.net - (mo.tax_reserve || 0)) / (mo.gross || 1))),
        h("table.slip",
          h("tr", h("td", "Basic pay"), h("td", M(mo.basic))),
          ...(s.allowances || []).map((a) => h("tr.sub", h("td", `${a.name || "Allowance"}${a.taxable === false ? " (tax-free)" : ""}`), h("td", M(a.amount * rate)))),
          h("tr.total", h("td", "Gross"), h("td", M(mo.gross))),
          ...mo.lines.map((l, i) => h("tr.ded", h("td", h("i", { style: { background: COLORS[i % COLORS.length] } }), l.label), h("td", "−" + M(l.amount)))),
          h("tr.total" + (noWithholding ? "" : ".net-row"), h("td", "Paid into your bank"), h("td", M(mo.net), converted ? h("small.muted", h("br"), P(mo.net)) : null)),
          noWithholding ? h("tr.ded", h("td", h("i", { style: { background: "#f0679a" } }), "Set aside for income tax"), h("td", "−" + M(mo.tax_reserve))) : null,
          noWithholding ? h("tr.total.net-row", h("td", "Yours to spend"), h("td", M(mo.net - mo.tax_reserve))) : null))),

    card({ title: "What the employer pays", icon: "briefcase" },
      h("div.kpis", ...er.lines.map((l) => kpi(l.label, M(l.amount))), kpi("Total cost / month", M(er.total_cost))),
      h("small.muted", foreign ? `A company abroad pays no ${country.code === "XX" ? "local" : country.name} contributions for you, so your package is your pay: ${M(er.total_cost_year)} a year.`
        : `Your full package costs ${M(er.total_cost_year)} a year.`)),

    s.bonus ? card({ title: "Bonus", icon: "sparkle" },
      h("div.kpis", kpi("Bonus", M(r.bonus.gross)), ...r.bonus.lines.map((l) => kpi(l.label, "−" + M(l.amount))), kpi("You get", M(r.bonus.net), { tone: "in" }))) : null,

    card({ title: `Income tax · ${r.year}`, icon: "calculator" },
      h("div.kpis",
        kpi("Tax for the year", M(an.tax_payable)), kpi("Effective rate", pct(an.effective_rate, 1), { sub: "of gross income" }),
        kpi("Top rate", pct(an.marginal_rate), { sub: "on your next unit of income" }),
        noWithholding ? kpi("To pay next year", M(an.tax_payable), { tone: "out" })
          : kpi(an.filing_balance < 0 ? "Refund when filing" : "Due when filing", M(Math.abs(an.filing_balance)), { tone: an.filing_balance < 0 ? "in" : an.filing_balance > 0 ? "out" : "" })),
      h("table.slip.tax",
        h("tr", h("td", "Income for the year"), h("td", M(an.gross))),
        an.taxable !== an.gross ? h("tr.sub", h("td", "taxable"), h("td", M(an.taxable))) : null,
        an.reliefs ? h("tr", h("td", "Reliefs & allowances"), h("td", "−" + M(an.reliefs))) : null,
        h("tr.total", h("td", "Chargeable income"), h("td", M(an.chargeable))),
        ...an.bands.filter((b) => b.amount > 0).map((b) => h("tr.sub", h("td", `${pct(b.rate, b.rate * 100 % 1 ? 1 : 0)} on ${M(b.amount)}`), h("td", M(b.tax)))),
        h("tr", h("td", "Tax before rebates"), h("td", M(an.tax_before_rebate))),
        an.rebate ? h("tr", h("td", "Rebate"), h("td", "−" + M(an.rebate))) : null,
        an.zakat ? h("tr", h("td", "Zakat"), h("td", "−" + M(an.zakat))) : null,
        h("tr.total", h("td", "Tax payable"), h("td", M(an.tax_payable))),
        noWithholding ? null : h("tr", h("td", "Taken from your pay"), h("td", M(an.withheld)))),
      ...r.notes.map((n) => h("p.muted", n))),

    own && country.code === "MY" && year === "YA2026" ? budget2027(s, r) : null,
    own && country.code === "MY" ? reliefSpendCard(m, s, r) : null,
    own && country.reliefs.length ? reliefCard(s, r, country) : null,
    own ? incrementCard(m, s, r) : null,
    historyCard(m, s, own, cur),
    own ? card({}, h("div.row.between", h("div", h("b", "Share with " + (store.partner?.display_name ?? "your partner")), h("br"), h("small.muted", s.private ? "Only you can see your pay." : `${(store.partner?.display_name ?? "your partner")} can see your pay and tax.`)),
      (() => { const inp = h("input", { type: "checkbox", checked: !s.private }); inp.addEventListener("change", () => saveItem("salary", s.id, { private: !inp.checked }).catch(fail)); return h("label.switch", inp, h("span")); })())) : null,
    disclaimer());
}

const disclaimer = () => h("p.muted.center", h("small",
  "Estimates from published rates: Malaysia (EPF, SOCSO, EIS, LHDN), Singapore (CPF 2026, IRAS), Indonesia (BPJS, PPh 21). Rules change every year and your payslip may differ slightly. Check with the official agency before filing. Not tax advice."));

// What Budget 2027 (proposal) would change for you, worked out with your own pay.
function budget2027(s, r) {
  const box = h("section.card.tips", h("small.muted", "Checking Budget 2027…"));
  payroll({ ...s, tax_year: "YA2027" }, "MY").then((n) => {
    const d = r.annual.tax_payable - n.annual.tax_payable, M = (v) => money(v, "MYR");
    box.replaceChildren(h("b", glyph("calendar"), " Budget 2027 (proposal) for you"),
      h("p.muted", d > 0 ? `From YA2027 your tax would drop from ${M(r.annual.tax_payable)} to ${M(n.annual.tax_payable)}: ${M(d)} less a year (about ${M(d / 12)} a month), from the RM12,000 personal relief${r.annual.chargeable > 70000 ? " and lower 18% / 24% bands" : ""}.`
        : "Budget 2027's changes don't lower your tax at your current income."));
  }).catch(() => box.remove());
  return box;
}

// ── reliefs from your spending ─────────────────────────────────────────────
// Spending tagged with a relief (or that looks like one) adds up per relief for
// the tax year; the tax effect is worked out exactly by running your tax again.
function reliefSpendCard(m, s, r) {
  const year = yearOfTax(taxYearOf(s, "MY"));
  const cat = Object.fromEntries((ruleState.catalogue.MY || []).map((x) => [x.key, x]));
  const inYear = m.expense.filter((x) => mine(x) && (x.type || "expense") === "expense" && txDay(x).startsWith(String(year)));
  const toMYR = (x) => convert(x.amount || 0, x.currency || fx.base, "MYR");
  const tagged = {};
  for (const x of inYear) if (x.relief && cat[x.relief]) tagged[x.relief] = (tagged[x.relief] || 0) + toMYR(x);
  const maybe = inYear.filter((x) => !x.relief && suggestRelief(x) && cat[suggestRelief(x)]);
  const entered = s.reliefs || {};
  const keys = [...new Set([...Object.keys(tagged), ...Object.keys(entered).filter((k) => cat[k]?.kind === "amount" && entered[k] > 0)])];
  const M = (v) => money(v, "MYR"), rate = r.annual.marginal_rate;
  const box = h("div");
  // Exact effect: your tax with each relief at the larger of what you entered and what you tagged.
  const merged = { ...entered };
  for (const [k, v] of Object.entries(tagged)) merged[k] = Math.max(Number(entered[k]) || 0, Math.round(v * 100) / 100);
  const better = Object.keys(tagged).some((k) => merged[k] > (Number(entered[k]) || 0));
  if (better) payroll({ ...s, reliefs: merged }, "MY").then((n) => {
    const saved = r.annual.tax_payable - n.annual.tax_payable;
    box.replaceChildren(h("div.alert-box", h("b", saved > 0 ? `Your tagged spending would cut your tax by ${M(saved)}` : "Your tagged spending is over the limits or below the taxable level"),
      saved > 0 ? h("button.btn.small", { onclick: async () => { try { await saveItem("salary", s.id, { reliefs: merged }); toast("Reliefs updated from your spending"); } catch (e) { fail(e); } } }, "Use them in my tax") : null));
  }).catch(() => {});
  // Room left near the year end, on reliefs people spend towards anyway.
  const month = new Date().getMonth();
  const room = month >= 9 && new Date().getFullYear() === year ? ["lifestyle", "sports"].map((k) => [k, Math.max(0, (cat[k]?.cap || 0) - Math.max(tagged[k] || 0, Number(entered[k]) || 0))]).filter(([, v]) => v > 0) : [];
  return card({ title: `Reliefs from your spending · ${year}`, icon: "receipt" },
    keys.length ? h("ul.list", keys.map((k) => {
      const c = cat[k], used = Math.max(tagged[k] || 0, Number(entered[k]) || 0), p = c.cap ? Math.min(1, used / c.cap) : 0;
      return h("li", h("div.grow",
        h("b", c.label), h("br"),
        h("small.muted", [tagged[k] ? `${M(tagged[k])} tagged` : null, entered[k] ? `${M(entered[k])} entered` : null, `limit ${M(c.cap)}`].filter(Boolean).join(" · ")),
        h("div.progress.thin" + (p >= 1 ? ".good" : ""), h("i", { style: { width: `${p * 100}%` } }))),
        h("b", pct(p)));
    })) : h("p.muted", "Tag spending that counts for tax relief (books, gadgets, internet, gym, dental, childcare, SSPN…) when you add or edit it, and Meowfee adds it up against each limit."),
    box,
    maybe.length ? h("button.btn.small.ghost", { onclick: () => reliefReview(m, maybe, cat) }, glyph("search"), ` ${maybe.length} transaction${maybe.length > 1 ? "s" : ""} look claimable (${M(maybe.reduce((t, x) => t + toMYR(x), 0))})`) : null,
    room.length && rate > 0 ? h("p.muted", `Before 31 Dec: ${room.map(([k, v]) => `${M(v)} of ${cat[k].label.split(":")[0].toLowerCase()} relief unused (about ${M(v * rate)} in tax)`).join("; ")}. Only worth it for things you'd buy anyway.`) : null,
    h("small.muted", "Keep receipts for 7 years. Suggestions are a guide: check each relief's conditions."));
}

function reliefReview(m, list, cat) {
  sheet("Claimable spending?", (close) => {
    const picks = new Map(list.map((x) => [x.id, suggestRelief(x)]));
    return h("div.stack",
      h("p.muted", "Tick the ones that really count (in your name, for the right person) and check the relief."),
      h("ul.list", list.map((x) => {
        const on = h("input", { type: "checkbox", checked: true });
        const sel = h("select", Object.values(cat).filter((c) => c.kind === "amount").map((c) => h("option", { value: c.key, selected: c.key === picks.get(x.id) }, c.label)));
        on.addEventListener("change", () => (on.checked ? picks.set(x.id, sel.value) : picks.delete(x.id)));
        sel.addEventListener("change", () => on.checked && picks.set(x.id, sel.value));
        return h("li.relief-pick", on, h("div.grow", h("b", x.title || x.cat), h("small.muted", ` · ${dateLabel(txDay(x))} · ${money(x.amount, x.currency || fx.base)}`), sel));
      })),
      h("button.btn.block", { onclick: async () => {
        let n = 0;
        for (const [id, key] of picks) { if (key) { await saveItem("expense", id, { relief: key }).catch(() => {}); n++; } }
        toast(`Tagged ${n} for tax relief`); close();
      } }, "Tag them"));
  });
}

// ── reliefs ────────────────────────────────────────────────────────────────
function reliefCard(s, r, country) {
  const values = { ...(s.reliefs || {}) };
  const byKey = Object.fromEntries((r.reliefs || []).map((x) => [x.key, x]));
  const groups = {};
  for (const x of r.reliefs?.length ? r.reliefs : country.reliefs) (groups[x.group] ||= []).push({ ...x, ...(byKey[x.key] || {}) });
  const rate = r.annual.marginal_rate, M = (v) => money(v, r.currency);
  const shared = r.relief_groups || {};
  return card({ title: "Tax reliefs", icon: "receipt" },
    h("p.muted", rate > 0 ? `Claimed ${M(r.annual.reliefs)}. Each ${M(1000)} more in reliefs saves about ${M(1000 * rate)} at your top rate. Only claim what you actually spent, and keep the receipts.` : "Your income is below the taxable level, so more reliefs won't change your tax."),
    Object.entries(groups).map(([g, list]) => disclosure(g, { open: g === "Personal", sub: M(list.reduce((t, x) => t + (x.allowed || 0), 0)) },
      h("ul.list", list.map((x) => {
        let input = null;
        if (x.kind === "flag") { input = h("input", { type: "checkbox", checked: !!values[x.key] }); input.addEventListener("change", () => { values[x.key] = input.checked ? 1 : 0; }); }
        else if (x.kind === "count") { input = h("input.num", { type: "number", min: 0, max: 20, value: values[x.key] || 0 }); input.addEventListener("input", () => { values[x.key] = Number(input.value) || 0; }); }
        else if (x.kind === "amount") { input = h("input.num", { type: "number", min: 0, step: 50, value: values[x.key] || "", placeholder: "0", inputmode: "decimal" }); input.addEventListener("input", () => { values[x.key] = Number(input.value) || 0; }); }
        const unused = x.kind === "amount" ? Math.max(0, x.cap - (x.allowed || 0)) : 0;
        const lim = x.within && shared[x.within] ? ` · shares the ${M(shared[x.within].cap)} ${shared[x.within].label.toLowerCase()} limit` : "";
        return h("li.relief",
          h("div.grow", h("b", x.label), h("br"),
            h("small.muted", (x.kind === "auto" ? `Automatic: ${M(x.allowed || 0)}` : x.kind === "count" ? `${M(x.cap)} each` : `Up to ${M(x.cap)}${unused && rate ? ` · ${M(unused)} unused ≈ ${M(unused * rate)} tax` : ""}`) + lim),
            x.info ? h("small.relief-info", x.info) : null,
            x.claimed > x.allowed && x.kind !== "auto" ? h("small.warn-text", `Only ${M(x.allowed)} of ${M(x.claimed)} counts.`) : null),
          input || h("b", M(x.allowed || 0)));
      })))),
    s.country === "MY" || !s.country ? h("label.field", h("span", "Zakat paid this year"), (() => { const z = h("input", { type: "number", min: 0, value: s.zakat || "", placeholder: "0" }); z.addEventListener("input", () => { values.__zakat = Number(z.value) || 0; }); return z; })()) : null,
    h("button.btn.block", { onclick: async () => {
      const { __zakat, ...rel } = values;
      try { await saveItem("salary", s.id, { reliefs: rel, ...(__zakat !== undefined ? { zakat: __zakat } : {}) }); toast("Reliefs saved"); } catch (e) { fail(e); }
    } }, "Save reliefs"));
}

// ── raise simulator ────────────────────────────────────────────────────────
function incrementCard(m, s, r) {
  const infl = cfgOf(m).inflation ?? 0.025, M = (v) => money(v, r.currency);
  const keep = (x) => x.monthly.net - (x.monthly.tax_reserve || 0);
  const out = h("div.sim-out");
  const slider = h("input", { type: "range", min: 0, max: 40, step: 0.5, value: 5, "aria-label": "Raise percent" });
  const label = h("b", "5%");
  const newBasic = h("input", { type: "number", min: 0, placeholder: "or type a new basic pay", inputmode: "decimal" });
  let t = null, seq = 0;
  const run = (basic) => {
    clearTimeout(t);
    t = setTimeout(async () => {
      const mineSeq = ++seq;
      try {
        const nr = await payroll({ ...s, basic });
        if (mineSeq !== seq) return;
        const dGross = nr.monthly.gross - r.monthly.gross, dNet = keep(nr) - keep(r), raise = basic / (s.basic || 1) - 1;
        out.replaceChildren(
          h("div.kpis",
            kpi("New basic", money(basic, r.pay?.currency || r.currency), { sub: `${raise >= 0 ? "+" : ""}${pct(raise, 1)}` }),
            kpi("New take-home", M(keep(nr)), { tone: "in" }),
            kpi("Extra a month", (dNet >= 0 ? "+" : "") + M(dNet), { sub: dGross ? `you keep ${pct(dNet / dGross)} of it` : "" }),
            kpi("Extra a year", (dNet >= 0 ? "+" : "") + M(dNet * 12 + (nr.bonus.net - r.bonus.net)))),
          h("small.muted", [
            nr.annual.marginal_rate !== r.annual.marginal_rate ? `Your top tax rate moves from ${pct(r.annual.marginal_rate)} to ${pct(nr.annual.marginal_rate)}.` : `Your top tax rate stays at ${pct(nr.annual.marginal_rate)}.`,
            raise < infl ? ` With inflation at about ${pct(infl, 1)}, a raise below that is a pay cut in real terms.` : ` That's ${pct(raise - infl, 1)} above inflation (${pct(infl, 1)}).`,
            ` It costs your employer ${M(nr.employer.total_cost - r.employer.total_cost)} more a month, which is useful to know when negotiating.`,
          ].join("")),
          button("Record this raise", () => incrementSheet(s, basic), { icon: "add" }));
      } catch (e) { if (mineSeq === seq) out.replaceChildren(h("small.muted", e.message)); }
    }, 200);
  };
  slider.addEventListener("input", () => { label.textContent = `${slider.value}%`; newBasic.value = ""; run(Math.round(s.basic * (1 + slider.value / 100) * 100) / 100); });
  newBasic.addEventListener("input", () => { const v = Number(newBasic.value); if (v > 0) run(v); });
  run(Math.round(s.basic * 1.05 * 100) / 100);
  return card({ title: "What would a raise give me?", icon: "trending" }, h("div.row", h("span", "Raise"), slider, label), newBasic, out);
}

// ── history (across countries and currencies) ──────────────────────────────
function historyCard(m, s, own, cur) {
  const hist = [...(s.history || [])].sort((a, b) => a.date.localeCompare(b.date));
  const infl = cfgOf(m).inflation ?? 0.025;
  const inBase = (x) => toBase(x.basic, x.currency || cur);
  let stats = null;
  if (hist.length >= 2) {
    const first = hist[0], last = hist[hist.length - 1];
    const years = Math.max(0.0833, (fromKey(last.date) - fromKey(first.date)) / (365.25 * 864e5));
    const a = inBase(first), b = inBase(last);
    if (a > 0 && b > 0) {
      const cagr = (b / a) ** (1 / years) - 1;
      stats = h("div.kpis",
        kpi("Since " + fromKey(first.date).getFullYear(), `${b >= a ? "+" : ""}${pct(b / a - 1)}`, { sub: hist.some((x) => (x.currency || cur) !== fx.base) ? `in ${fx.base}, today's rates` : "" }),
        kpi("Per year", pct(cagr, 1), { sub: "average growth" }),
        kpi("After inflation", pct((1 + cagr) / (1 + infl) - 1, 1), { tone: cagr >= infl ? "in" : "out" }));
    }
  }
  return card({ title: "Pay history", icon: "report", action: own ? { label: "Pay change", icon: "add", onclick: () => incrementSheet(s) } : null },
    stats,
    hist.length ? [
      hist.length > 1 ? bars(hist.slice(-10).map((x) => ({ label: fromKey(x.date).toLocaleDateString([], { month: "short", year: "2-digit" }), a: Math.round(inBase(x)) })), { fmt: (v) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : v) }) : null,
      h("ul.list", [...hist].reverse().map((x, i, arr) => {
        const prev = arr[i + 1], c = x.currency || cur;
        const change = prev && inBase(prev) ? inBase(x) / inBase(prev) - 1 : null;
        return h("li", h("div.grow", h("b", money(x.basic, c)), c !== fx.base ? h("small.muted", ` ≈ ${money(inBase(x))}`) : null, h("br"),
          h("small.muted", `${fromKey(x.date).toLocaleDateString([], { dateStyle: "medium" })}${x.country ? ` · ${x.country}` : ""}${x.note ? ` · ${x.note}` : ""}`)),
          change != null ? h("span.mpill" + (change >= 0 ? ".good" : ".bad"), `${change >= 0 ? "+" : ""}${pct(change, 1)}`) : null);
      })),
    ] : h("p.muted", "Record each raise or new job, even in another country, to see how your pay grows against inflation."));
}

function incrementSheet(s, basic) {
  sheet("Record a pay change", (close) => {
    const amt = h("input", { type: "number", min: 0, value: basic ?? s.basic, inputmode: "decimal" });
    const date = h("input", { type: "date", value: dayKey() });
    const note = h("select", ["Annual increment", "Promotion", "New job", "Moved country", "Adjustment"].map((x) => h("option", x)));
    const apply = h("input", { type: "checkbox", checked: true });
    return h("div.stack",
      h("label.field", h("span", `New basic pay (${s.currency || "same currency"})`), amt), h("label.field", h("span", "From"), date), h("label.field", h("span", "Reason"), note),
      h("label.row", apply, h("span", "Use this as my current basic")),
      h("button.btn.block", { onclick: async () => {
        const v = Number(amt.value); if (!(v > 0)) return toast("Enter the new basic pay");
        const history = [...(s.history || []), { date: date.value || dayKey(), basic: v, note: note.value, country: s.country || "MY", currency: s.currency }].slice(-200);
        try { await saveItem("salary", s.id, { history, ...(apply.checked ? { basic: v } : {}) }); toast("Recorded"); close(); } catch (e) { fail(e); }
      } }, "Save"));
  });
}

// ── setup ──────────────────────────────────────────────────────────────────
export function setupSheet(m, s = {}, list = []) {
  sheet(s.id ? "Your pay" : "Set up your pay", (close) => {
    const allowances = (s.allowances || []).map((a) => ({ ...a }));
    const custom = JSON.parse(JSON.stringify(s.custom || {}));
    custom.deductions ||= []; custom.brackets ||= [];
    const countrySel = h("select", list.map((c) => h("option", { value: c.code, selected: (s.country || "MY") === c.code }, `${c.flag} ${c.name}`)));
    const curSel = h("select", currencyOptions().map(([v, l]) => h("option", { value: v, selected: (s.currency || list.find((c) => c.code === (s.country || "MY"))?.currency || fx.base) === v }, l)));
    const basic = h("input", { type: "number", min: 0, value: s.basic ?? "", inputmode: "decimal" });
    const employer = h("input", { value: s.employer || "", placeholder: "Company (optional)" });
    const bonus = h("input", { type: "number", min: 0, value: s.bonus || "", placeholder: "0", inputmode: "decimal" });
    const other = h("input", { type: "number", min: 0, value: s.other_income || "", placeholder: "0", inputmode: "decimal" });
    const age = h("input", { type: "number", min: 15, max: 100, value: s.age ?? 30 });
    const resident = h("select", [["1", "Yes: here 182 days or more this year (resident)"], ["0", "No: here less than 182 days (non-resident, flat rate)"]]
      .map(([v, l]) => h("option", { value: v, selected: (s.resident !== false) === (v === "1") }, l)));
    const residentRow = h("label.field", h("span", "Are you a tax resident there?"), resident,
      h("small.muted", "Living there 182 days or more in the year makes you a resident, even if your employer is abroad. Non-residents pay a flat rate with no reliefs."));
    // Who pays you: a local employer runs payroll there; a company abroad doesn't.
    const employment = h("select", [["local", "A company in that country (local payroll)"], ["foreign", "A company abroad (remote / overseas employer)"]]
      .map(([v, l]) => h("option", { value: v, selected: (s.employment || "local") === v }, l)));
    const employerCountry = h("input", { value: s.employer_country || "", placeholder: "e.g. Singapore", maxlength: 40 });
    const taxCurSel = h("select", currencyOptions().map(([v, l]) => h("option", { value: v, selected: (s.custom?.currency || s.currency || fx.base) === v }, l)));
    const fxRate = h("input", { type: "number", min: 0, step: "any", value: s.fx_rate || "", inputmode: "decimal" });
    const fxLabel = h("span"), fxHint = h("small.muted");
    const fxRow = h("label.field", fxLabel, fxRate, fxHint);
    const foreignBox = h("div.stack");
    const lindungBox = h("input", { type: "checkbox", checked: s.lindung !== false });
    const tp1Box = h("input", { type: "checkbox", checked: !!s.tp1 });
    const myCitizen = h("select", [["1", "Malaysian citizen or PR"], ["0", "Foreign worker"]].map(([v, l]) => h("option", { value: v, selected: (s.citizen !== false) === (v === "1") }, l)));
    const priv = h("input", { type: "checkbox", checked: s.private !== false });
    // country-specific
    const epf = h("select", [h("option", { value: "", selected: s.epf_rate == null }, "Standard rate (from the rules)"),
      ...EPF_RATES.map((r) => h("option", { value: r, selected: s.epf_rate === r }, `${Math.round(r * 100)}%${r > 0.11 ? " (voluntary extra)" : r < 0.11 ? " (reduced)" : ""}`))]);
    const citizen = h("input", { type: "checkbox", checked: s.citizen !== false });
    const rebate = h("input", { type: "number", min: 0, max: 100, value: Math.round((s.rebate_rate || 0) * 100) });
    const rebateCap = h("input", { type: "number", min: 0, value: s.rebate_cap || 0 });
    const married = h("input", { type: "checkbox", checked: !!s.married });
    const deps = h("input", { type: "number", min: 0, max: 3, value: s.dependents || 0 });
    const jkk = h("select", [[0.0024, "Very low risk (0.24%)"], [0.0054, "Low (0.54%)"], [0.0089, "Medium (0.89%)"], [0.0127, "High (1.27%)"], [0.0174, "Very high (1.74%)"]]
      .map(([v, l]) => h("option", { value: v, selected: (s.jkk_rate ?? 0.0024) === v }, l)));
    const customBox = h("div.stack");
    const extra = h("div.stack");
    const drawCustom = () => customBox.replaceChildren(
      h("p.muted", "Describe your country's rules. Rates are percentages."),
      h("h3", "Deductions from pay (pension, social security…)"),
      ...custom.deductions.map((d, i) => {
        const f = (k, ph, w) => { const x = h("input", { type: k === "name" ? "text" : "number", step: "any", value: k === "name" ? d.name || "" : d[k] != null ? (k === "cap" ? d[k] : d[k] * 100) : "", placeholder: ph, style: { width: w } }); x.addEventListener("input", () => { d[k] = k === "name" ? x.value : k === "cap" ? Number(x.value) || null : (Number(x.value) || 0) / 100; }); return x; };
        const ded = h("input", { type: "checkbox", checked: !!d.deductible }); ded.addEventListener("change", () => { d.deductible = ded.checked; });
        return h("div.allow-row", h("div.row", f("name", "Name", "100%"), h("button.icon-btn", { type: "button", onclick: () => { custom.deductions.splice(i, 1); drawCustom(); } }, glyph("close"))),
          h("div.row", f("employee", "You %", "30%"), f("employer", "Employer %", "30%"), f("cap", "Wage cap", "40%")), h("label.row", ded, h("small", "Reduces taxable income")));
      }),
      h("button.btn.small.ghost", { type: "button", onclick: () => { custom.deductions.push({ name: "", employee: 0, employer: 0 }); drawCustom(); } }, "+ Deduction"),
      h("h3", "Income tax brackets (per year)"),
      ...custom.brackets.map((b, i) => {
        const up = h("input", { type: "number", value: b.upto ?? "", placeholder: "and above" }); up.addEventListener("input", () => { b.upto = up.value === "" ? null : Number(up.value); });
        const rt = h("input", { type: "number", step: "any", value: b.rate != null ? b.rate * 100 : "", placeholder: "%" }); rt.addEventListener("input", () => { b.rate = (Number(rt.value) || 0) / 100; });
        return h("div.row", h("small", "Up to"), up, rt, h("small", "%"), h("button.icon-btn", { type: "button", onclick: () => { custom.brackets.splice(i, 1); drawCustom(); } }, glyph("close")));
      }),
      h("button.btn.small.ghost", { type: "button", onclick: () => { custom.brackets.push({ upto: null, rate: 0 }); drawCustom(); } }, "+ Bracket"),
      (() => { const a = h("input", { type: "number", min: 0, value: custom.allowance || "" }); a.addEventListener("input", () => { custom.allowance = Number(a.value) || 0; }); return h("label.field", h("span", "Tax-free allowance / standard deduction per year"), a); })(),
      (() => { const w = h("input", { type: "checkbox", checked: custom.withholding !== false }); w.addEventListener("change", () => { custom.withholding = w.checked; }); return h("label.row", w, h("span", "Tax is taken from each payslip")); })());
    const taxCur = () => TAX_CURRENCY[countrySel.value] || taxCurSel.value;
    // The rate row only matters when you're paid in another currency.
    const drawFx = () => {
      const from = curSel.value, to = taxCur(), today = convert(1, from, to);
      fxRow.hidden = from === to;
      fxLabel.textContent = `Exchange rate: 1 ${from} = ? ${to} (optional)`;
      fxRate.placeholder = today > 0 ? `${today.toLocaleString(undefined, { maximumFractionDigits: 6 })} today` : "no rate yet: enter one";
      fxHint.textContent = today > 0 ? `Leave blank to use today's rate (${fx.date || "latest"}). Enter your employer's rate or the rate your bank gives you to fix it.`
        : `Meowfee has no ${from}→${to} rate. Enter the rate you're paid at, or add one in Money settings.`;
    };
    const drawForeign = () => foreignBox.replaceChildren(...(employment.value === "foreign" ? [
      h("label.field", h("span", "Where is the company? (optional)"), employerCountry),
      h("small.muted", "No contributions or tax are taken from your pay. You still pay tax where you live, so Meowfee sets the monthly amount aside for you."),
    ] : []));
    const drawExtra = () => {
      const c = countrySel.value, info = list.find((x) => x.code === c);
      if (info?.currency && !s.id) curSel.value = info.currency;
      const local = employment.value !== "foreign";
      extra.replaceChildren(...(
        c === "MY" ? [residentRow, h("label.field", h("span", "You are"), myCitizen), local ? h("label.field", h("span", "Your EPF rate"), epf) : null,
          local ? h("label.row", lindungBox, h("span", "LINDUNG 24 Jam (0.75% from June 2026; you can opt out with PERKESO)")) : null,
          local ? h("label.row", tp1Box, h("span", "I've declared my other reliefs to my employer on form TP1")) : null].filter(Boolean)
        : c === "SG" ? [residentRow, h("label.row", citizen, h("span", "Citizen or PR (pays CPF)")),
          h("div.grid2", h("label.field", h("span", "Tax rebate % (Budget)"), rebate), h("label.field", h("span", "Rebate cap"), rebateCap)),
          h("small.muted", "YA2025 had a 60% rebate capped at $200. Leave 0 unless the Budget announces one.")]
        : c === "ID" ? [h("label.row", married, h("span", "Married (K)")), h("label.field", h("span", "Dependants (max 3 count for PTKP)"), deps),
          local ? h("label.field", h("span", "Workplace risk class (JKK)"), jkk) : null, residentRow].filter(Boolean)
        : [h("label.field", h("span", "Tax is worked out in"), taxCurSel), customBox]));
      if (c === "XX") drawCustom();
      drawForeign(); drawFx();
    };
    countrySel.addEventListener("change", drawExtra);
    employment.addEventListener("change", drawExtra);
    curSel.addEventListener("change", drawFx);
    taxCurSel.addEventListener("change", drawFx);
    const allowList = h("div.stack");
    const drawAllow = () => allowList.replaceChildren(...allowances.map((a, i) => {
      const n = h("input", { value: a.name || "", placeholder: "Allowance name" }); n.addEventListener("input", () => { a.name = n.value; });
      const v = h("input", { type: "number", min: 0, value: a.amount || "", placeholder: "Amount", inputmode: "decimal" }); v.addEventListener("input", () => { a.amount = Number(v.value) || 0; });
      const tx = h("input", { type: "checkbox", checked: a.taxable !== false }); tx.addEventListener("change", () => { a.taxable = tx.checked; });
      const ep = h("input", { type: "checkbox", checked: a.epf !== false }); ep.addEventListener("change", () => { a.epf = ep.checked; });
      return h("div.allow-row", h("div.row", n, v, h("button.icon-btn", { type: "button", onclick: () => { allowances.splice(i, 1); drawAllow(); }, "aria-label": "Remove" }, glyph("close"))),
        h("div.row", h("label.row", tx, h("small", "Taxable")), h("label.row", ep, h("small", "Pension applies"))));
    }));
    drawAllow(); drawExtra();
    return h("div.stack",
      h("label.field", h("span", "Country you live and pay tax in"), countrySel),
      h("label.field", h("span", "Who pays you"), employment),
      foreignBox,
      h("label.field", h("span", "Paid in (currency)"), curSel),
      fxRow,
      h("label.field", h("span", "Basic pay per month, in the currency you're paid in"), basic),
      h("label.field", h("span", "Employer"), employer),
      h("h3", "Fixed allowances"), h("small.muted", "Phone, transport, housing… Mark expense claims as not taxable and without pension."), allowList,
      h("button.btn.small.ghost", { type: "button", onclick: () => { allowances.push({ name: "", amount: 0, taxable: true, epf: true }); drawAllow(); } }, "+ Allowance"),
      h("div.grid2", h("label.field", h("span", "Bonus per year"), bonus), h("label.field", h("span", "Other income per year"), other)),
      h("label.field", h("span", "Age"), age),
      extra,
      h("label.row", priv, h("span", "Keep my pay private")),
      h("button.btn.block", { onclick: async () => {
        const b = Number(basic.value);
        if (!(b > 0)) return toast("Enter your basic pay");
        const c = countrySel.value;
        const rateV = Number(fxRate.value);
        if (fxRate.value !== "" && !(rateV > 0)) return toast("The exchange rate must be above zero");
        const same = curSel.value === taxCur();
        if (!same && !(rateV > 0) && !(convert(1, curSel.value, taxCur()) > 0)) return toast(`Enter the ${curSel.value} to ${taxCur()} exchange rate`);
        const data = { country: c, currency: curSel.value, basic: b, employer: employer.value.trim(),
          employment: employment.value, employer_country: employment.value === "foreign" ? employerCountry.value.trim() || null : null,
          fx_rate: same || !(rateV > 0) ? null : rateV,
          allowances: allowances.filter((a) => a.amount > 0).map((a) => ({ name: (a.name || "").trim() || "Allowance", amount: a.amount, taxable: a.taxable !== false, epf: a.epf !== false })),
          bonus: Number(bonus.value) || 0, other_income: Number(other.value) || 0, age: Number(age.value) || 30, resident: resident.value === "1", private: priv.checked,
          epf_rate: epf.value === "" ? null : Number(epf.value), citizen: c === "MY" ? myCitizen.value === "1" : citizen.checked, lindung: lindungBox.checked, tp1: tp1Box.checked, rebate_rate: (Number(rebate.value) || 0) / 100, rebate_cap: Number(rebateCap.value) || 0,
          married: married.checked, dependents: Number(deps.value) || 0, jkk_rate: Number(jkk.value),
          custom: c === "XX" ? { ...custom, currency: taxCurSel.value } : s.custom || {} };
        const moved = s.id && (s.country || "MY") !== c;
        try {
          if (s.id) await saveItem("salary", s.id, { ...data, ...(moved ? { history: [...(s.history || []), { date: dayKey(), basic: b, note: "Moved country", country: c, currency: curSel.value }] } : {}) });
          else await addItem("salary", { ...data, history: [{ date: dayKey(), basic: b, note: "Starting point", country: c, currency: curSel.value }] });
          toast("Saved"); close();
        } catch (e) { fail(e); }
      } }, "Save"));
  });
}
