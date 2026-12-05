// life/money/rules — see and change the official numbers behind the pay & tax
// maths: tax bands, contribution rates, ceilings, relief limits. Changes are
// stored as overrides on top of the official set and can be reset any time.
import { h, toast, fail, sheet, money } from "../../core.js";
import { cfgOf, saveCfg, ruleState, deepMerge, pill } from "./shared.js";
import { disclosure } from "../../ui/kit.js";
import { api } from "../../application/remote.js";

const NAMES = {
  rebate: "Tax rebate", "rebate.limit": "Rebate: chargeable income up to", "rebate.amount": "Rebate amount", "rebate.rate": "Rebate (% of tax)", "rebate.cap": "Rebate cap",
  non_resident_rate: "Non-resident tax rate", epf: "EPF", "epf.employee": "Employee", "epf.employer_low": "Employer (wage ≤ switch)", "epf.employer_high": "Employer (wage > switch)",
  "epf.switch": "Employer rate switch at wage", "epf.employee_60": "Employee, age 60+", "epf.employer_60": "Employer, age 60+", "epf.foreign_employee": "Foreign worker (employee)",
  "epf.foreign_employer": "Foreign worker (employer)", socso: "SOCSO", "socso.ceiling": "Wage ceiling", "socso.employee": "Employee", "socso.employer": "Employer",
  "socso.employer_60": "Employer, age 60+", "socso.foreign_employer": "Employer, foreign worker", eis: "EIS", "eis.ceiling": "Wage ceiling", "eis.employee": "Employee",
  "eis.employer": "Employer", "eis.max_age": "Stops at age", lindung: "LINDUNG 24 Jam", "lindung.rate": "Employee rate", "lindung.ceiling": "Wage ceiling", pcb_minimum: "PCB below this isn't deducted",
  ow_ceiling: "CPF ordinary wage ceiling (month)", annual_ceiling: "CPF annual salary ceiling", sdl: "Skills Development Levy", "sdl.rate": "Rate", "sdl.min": "Minimum", "sdl.max": "Maximum",
  relief_cap: "Total personal relief cap", earned_income: "Earned income relief", "earned_income.below_55": "Below 55", "earned_income.55_to_59": "55–59", "earned_income.60_plus": "60+",
  non_resident_flat: "Non-resident flat rate (employment)", non_resident_other: "Non-resident rate (other income)",
  jp_cap: "BPJS JP wage cap", kes_cap: "BPJS Kesehatan wage cap", jht_employee: "JHT employee", jht_employer: "JHT employer", jp_employee: "JP employee", jp_employer: "JP employer",
  jkm_employer: "JKM employer", kes_employee: "Kesehatan employee", kes_employer: "Kesehatan employer", biaya_jabatan: "Biaya jabatan", "biaya_jabatan.rate": "Rate", "biaya_jabatan.max": "Maximum a year",
  ptkp: "PTKP", "ptkp.self": "Yourself", "ptkp.married": "Married", "ptkp.dependent": "Each dependant", "ptkp.max_dependents": "Dependants counted (max)",
};
const SKIP = new Set(["meta", "reliefs", "relief_groups", "tax_bands", "cpf_rates"]);
// A value is a rate (shown as %) when it's between 0 and 1 and isn't an amount.
const isRate = (path, v) => typeof v === "number" && v > 0 && v < 1 && !/ceiling|cap|max|min|limit|amount|switch|self|married|dependent/.test(path.split(".").pop());

function leaves(obj, path = "") {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const p = path ? `${path}.${k}` : k;
    if (!path && SKIP.has(k)) continue;
    if (v && typeof v === "object" && !Array.isArray(v)) out.push(...leaves(v, p));
    else if (typeof v === "number") out.push([p, v]);
  }
  return out;
}
const getIn = (o, p) => p.split(".").reduce((x, k) => (x == null ? x : x[k]), o);
function setIn(o, p, v) { const ks = p.split("."); let x = o; ks.slice(0, -1).forEach((k) => (x = x[k] ||= {})); x[ks[ks.length - 1]] = v; }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export async function rulesSheet(m, country, year) {
  let data;
  try { data = await api(`/api/finance/rules/${country.code.toLowerCase()}`); } catch (e) { return fail(e); }
  const cur = country.currency;
  sheet(`${country.flag} ${country.name}: rules & sources`, (close) => {
    let y = year || data.default_year;
    const box = h("div.stack");
    const draw = () => {
      // Official numbers with any rule updates you applied from the rules file.
      const official = deepMerge(data.years[y], ruleState.official?.[country.code]?.[y]);
      const saved = cfgOf(m).rules?.[country.code]?.[y] || {};
      const edits = JSON.parse(JSON.stringify(saved));
      const effective = (p) => (getIn(edits, p) ?? getIn(official, p));
      const numInput = (p, v, opts = {}) => {
        const asRate = opts.rate ?? isRate(p, getIn(official, p));
        const shown = asRate ? +(v * 100).toFixed(4) : v;
        const inp = h("input.num", { type: "number", step: "any", value: shown, "aria-label": NAMES[p] || p });
        inp.addEventListener("input", () => {
          const n = Number(inp.value);
          if (inp.value === "" || !isFinite(n)) return;
          setIn(edits, p, asRate ? n / 100 : n);
          inp.classList.toggle("changed", (asRate ? n / 100 : n) !== getIn(official, p));
        });
        if (getIn(saved, p) !== undefined && getIn(saved, p) !== getIn(official, p)) inp.classList.add("changed");
        return h("span.row", inp, h("small", asRate ? "%" : cur));
      };
      const meta = official.meta || {};
      const groups = {};
      for (const [p, v] of leaves(official)) (groups[p.includes(".") ? p.split(".")[0] : "_"] ||= []).push([p, v]);
      const bandsSrc = edits.tax_bands || official.tax_bands;
      const bandRows = bandsSrc.map((b) => [...b]);
      const cpfRows = (edits.cpf_rates || official.cpf_rates || []).map((r) => [...r]);

      box.replaceChildren(
        data.years && Object.keys(data.years).length > 1 ? h("label.field", h("span", "Rule set"), (() => {
          const sel = h("select", Object.entries(data.years).map(([k, r]) => h("option", { value: k, selected: k === y }, `${r.meta.label}${r.meta.status === "proposal" ? " (proposal)" : ""}`)));
          sel.addEventListener("change", () => { y = sel.value; draw(); });
          return sel;
        })()) : null,
        h("div.rules-meta", meta.status === "proposal" ? pill("Proposal: not law until passed", "warn") : pill("In force", "good"), ` · checked ${meta.updated || ""}`,
          h("ul", (meta.sources || []).map((src) => h("li", src)))),
        h("p.muted", "Change a number if a rate or limit has changed, or your situation differs. Changed values are highlighted, and only your household sees them."),

        disclosure("Income tax bands (per year)", { open: true },
          h("table.slip.rules-bands", h("tr.head", h("td", "Up to"), h("td", "Rate")),
            bandRows.map((b, i) => {
              const up = h("input.num", { type: "number", value: b[0] ?? "", placeholder: "and above" });
              const rt = h("input.num", { type: "number", step: "any", value: +(b[1] * 100).toFixed(3) });
              up.addEventListener("input", () => { bandRows[i][0] = up.value === "" ? null : Number(up.value); edits.tax_bands = bandRows; });
              rt.addEventListener("input", () => { bandRows[i][1] = (Number(rt.value) || 0) / 100; edits.tax_bands = bandRows; });
              return h("tr", h("td", up), h("td", h("span.row", rt, h("small", "%"))));
            }))),
        cpfRows.length ? disclosure("CPF rates by age", {},
          h("table.slip", h("tr.head", h("td", "Age up to"), h("td", "Employer"), h("td", "Employee")),
            cpfRows.map((r, i) => h("tr", ...r.map((v, j) => {
              const inp = h("input.num", { type: "number", step: "any", value: j ? +(v * 100).toFixed(3) : v });
              inp.addEventListener("input", () => { cpfRows[i][j] = j ? (Number(inp.value) || 0) / 100 : Number(inp.value) || 0; edits.cpf_rates = cpfRows; });
              return h("td", inp);
            }))))) : null,
        ...Object.entries(groups).map(([g, list]) => disclosure(g === "_" ? "Other settings" : NAMES[g] || g, {},
          h("ul.list", list.map(([p, v]) => h("li", h("div.grow", NAMES[p] || p.split(".").pop().replaceAll("_", " "),
            getIn(saved, p) !== undefined ? h("small.muted", ` (official ${isRate(p, v) ? (v * 100).toFixed(2) + "%" : money(v, cur)})`) : null), numInput(p, effective(p))))))),
        official.reliefs ? disclosure("Relief limits", {},
          h("ul.list", Object.entries(official.reliefs).map(([k, r]) => h("li", h("div.grow", r.label,
            r.info ? h("small.relief-info", r.info) : null), numInput(`reliefs.${k}.cap`, effective(`reliefs.${k}.cap`), { rate: false })))),
          official.relief_groups ? [h("h3", "Shared limits"), h("ul.list", Object.entries(official.relief_groups).map(([k, g]) => h("li", h("div.grow", g.label), numInput(`relief_groups.${k}.cap`, effective(`relief_groups.${k}.cap`), { rate: false }))))] : null) : null,

        h("div.grid2",
          h("button.btn.line", { onclick: async () => {
            const all = { ...(cfgOf(m).rules || {}) };
            all[country.code] = { ...(all[country.code] || {}) }; delete all[country.code][y];
            try { await saveCfg(m, { rules: all }); ruleState.overrides = all; toast("Back to the official rules"); close(); } catch (e) { fail(e); }
          } }, "Reset to official"),
          h("button.btn", { onclick: async () => {
            // keep only what differs from the official numbers
            const diff = {};
            for (const [p] of leaves(official)) { const v = getIn(edits, p); if (v !== undefined && v !== getIn(official, p)) setIn(diff, p, v); }
            for (const k of Object.keys(official.reliefs || {})) { const v = getIn(edits, `reliefs.${k}.cap`); if (v !== undefined && v !== official.reliefs[k].cap) setIn(diff, `reliefs.${k}.cap`, v); }
            for (const k of Object.keys(official.relief_groups || {})) { const v = getIn(edits, `relief_groups.${k}.cap`); if (v !== undefined && v !== official.relief_groups[k].cap) setIn(diff, `relief_groups.${k}.cap`, v); }
            if (edits.tax_bands && !same(edits.tax_bands, official.tax_bands)) diff.tax_bands = edits.tax_bands;
            if (edits.cpf_rates && !same(edits.cpf_rates, official.cpf_rates)) diff.cpf_rates = edits.cpf_rates;
            const all = { ...(cfgOf(m).rules || {}), [country.code]: { ...(cfgOf(m).rules?.[country.code] || {}), [y]: diff } };
            try {
              await api(`/api/finance/payroll/${country.code.toLowerCase()}`, { method: "POST", body: { basic: 5000, year: y, overrides: diff } }); // validates
              await saveCfg(m, { rules: all }); ruleState.overrides = all;
              toast(Object.keys(diff).length ? "Your rule changes are saved" : "Using the official rules"); close();
            } catch (e) { fail(e); }
          } }, "Save")));
    };
    draw();
    return box;
  });
}
