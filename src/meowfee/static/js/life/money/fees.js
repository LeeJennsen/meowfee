// life/money/fees — every fee and tax: what you've paid, what's hidden, what
// keeps costing you each year, and a checklist of the usual suspects.
import { h, money, bars, toast, fail, dayKey } from "../../core.js";
import { mine } from "../common.js";
import { card, segmented, disclosure, glyph, button } from "../../ui/kit.js";
import {
  FEE_TYPES,
  txDay,
  isSpend,
  amt,
  curOf,
  fx,
  toBase,
  portfolio,
  isLiability,
  monthlyCost,
  cfgOf,
  saveCfg,
  mySalary,
  payroll,
  pct,
  kpi,
  pill,
  debtOwed,
  inView,
  txInView,
  shareFor,
} from "./shared.js";
import { addItem } from "../../ui/items.js";

// Typical ranges, not quotes. Sources: bank tariff sheets (e.g. HSBC, Standard
// Chartered, Hong Leong, Alliance Bank Malaysia), Bank Indonesia and IRAS/CPF
// guidance. Every bank differs, so each entry says to check yours.
export const HIDDEN_FEES = {
  ALL: [
    ["fx_markup", "Card currency conversion", "Usually 1–3.5% on anything charged in another currency", "Banks and card networks add a margin on top of the real exchange rate; it's folded into the rate, so you rarely see it as a line.", "Use a multi-currency card or account, and compare the rate you got with the mid-market rate."],
    ["dcc", "“Pay in your home currency?” at the till", "Often several % worse than your card's rate", "Dynamic currency conversion lets the shop's bank pick the exchange rate.", "Always choose to pay in the local currency."],
    ["remit", "Sending money abroad", "A flat fee plus an exchange-rate margin, often 1–3%", "Bank transfers abroad charge both; intermediary banks can deduct more.", "Compare the total received with Wise-type services."],
    ["fund_fee", "Fund management fees", "0.03–2% of your money every year", "Taken inside the fund, so it never appears on a statement but lowers your return every year.", "Check the total expense ratio; low-cost index funds charge a fraction."],
    ["sales_charge", "Sales charge / front-end load", "Up to around 5% of what you invest (unit trusts)", "Paid when you buy, before anything is invested.", "Use platforms with low or no sales charge; ask for the charge in writing."],
    ["us_wht", "US dividend withholding tax", "30% of US dividends for residents of countries without a US tax treaty (e.g. Malaysia, Singapore)", "Taken before the dividend reaches you; often unrecoverable.", "Ireland-domiciled ETFs pay a lower rate at fund level."],
    ["card_interest", "Credit card interest", "Often 15–28% a year on any unpaid balance", "Interest usually applies to new purchases too once you carry a balance.", "Pay the full statement balance; set up auto-debit."],
    ["min_pay", "Paying only the minimum", "Years of interest on small balances", "Minimum payments are mostly interest at first.", "Pay more than the minimum, highest-interest debt first."],
    ["late", "Late payment fees", "A fixed fee or % of the balance each time", "Charged on cards, loans, utilities and BNPL.", "Auto-pay at least the minimum."],
    ["subs", "Forgotten subscriptions & free trials", "Small monthly charges that add up", "Free trials roll into paid plans automatically.", "Review the Bills section every few months."],
    ["ilp", "Investment-linked insurance charges", "Premium allocation charges, cost of insurance that rises with age", "Part of each premium pays fees before it's invested.", "Ask for the benefit illustration and total charges."],
    ["lockin", "Early settlement / lock-in penalties", "Often 2–3% of the loan within the lock-in period", "Mortgages and car loans charge to repay early.", "Check the lock-in before refinancing or selling."],
    ["atm_abroad", "Overseas ATM withdrawals", "A flat fee plus FX mark-up, sometimes an ATM owner fee too", "", "Withdraw larger amounts less often; use fee-free cards."],
    ["platform", "Brokerage & platform fees", "Minimum commissions, custody, exchange and FX fees", "Small trades can cost a high % in minimum commission.", "Compare total cost per trade, including FX."],
  ],
  MY: [
    ["my_card_sst", "Service tax on credit/charge cards", "RM25 per card a year (RM50 for some charge cards)", "Charged even when the annual fee is waived.", "Cancel cards you don't use."],
    ["my_sst8", "8% service tax on bank fees", "8% on many fee-based banking services from July 2025", "Added on top of the fee itself (stamp duty is excluded).", "Check your bank's updated tariff sheet."],
    ["my_cash_adv", "Credit card cash advance", "About 5% (min RM20) plus interest from day one", "No interest-free period on cash.", "Avoid; use a debit card instead."],
    ["my_card_fx", "Card FX on foreign spending", "Often 1% network fee + 1% bank mark-up", "", "Use a no-FX-fee card or multi-currency e-wallet."],
    ["my_late", "Card late payment charge", "Commonly 1% of the balance, min RM10, max RM100", "", "Auto-debit the full balance."],
    ["my_card_tier", "Tiered card interest", "15%, 17% or 18% a year depending on whether you paid on time in the past 12 months", "One late month can move you to a higher tier for a year.", "Pay at least the minimum on time, every time."],
    ["my_hp_legacy", "Old flat-rate car loans (before June 2026)", "Real rate (EIR) is roughly 1.8× the flat rate; Rule of 78 front-loads interest", "Settling early returns less interest than you'd expect.", "Use the Old flat-rate loan calculator before settling or refinancing."],
    ["my_lindung", "LINDUNG 24 Jam deduction", "0.75% of pay (up to RM6,000) from June 2026", "Covers accidents outside work; employees can opt out with PERKESO.", "Keep it if you lack personal accident cover."],
    ["my_stamp_property", "Property stamp duty & legal fees", "Stamp duty 1–4% of the price, 0.5% on the loan, plus legal fees", "The biggest upfront costs after the deposit.", "Use the House calculator; check first-home exemptions."],
    ["my_cheque", "Cheque book stamp duty", "RM0.15 per cheque leaf", "", "Pay by DuitNow / IBG."],
    ["my_ut", "Unit trust sales charges", "Up to around 5% upfront plus ~1.5% a year", "", "Compare with low-cost platforms."],
  ],
  SG: [
    ["sg_fall_below", "Fall-below fees", "A few dollars a month if under the minimum balance", "", "Keep the minimum or switch to a no-minimum account."],
    ["sg_card_fx", "Card FX on overseas spending", "Around 3% or more in total on many cards", "", "Use a multi-currency card for travel and online."],
    ["sg_card_interest", "Card interest", "Around 27–28% a year on unpaid balances", "", "Pay in full."],
    ["sg_gst", "9% GST on fees", "Added to card annual fees and many service charges", "", ""],
    ["sg_stamp", "Buyer's & Additional Buyer's Stamp Duty", "BSD 1–6% of the price; ABSD up to 60% depending on residency and how many homes you own", "", "Use the House calculator before you commit."],
    ["sg_trading", "Clearing and trading fees", "Exchange fees on top of the broker's commission", "", "Check the all-in cost per trade."],
  ],
  ID: [
    ["id_admin", "Monthly account admin fee", "Charged on most savings accounts", "", "Compare digital-bank accounts with no admin fee."],
    ["id_bifast", "Interbank transfer fees", "BI-FAST is capped at Rp2.500 per transfer; other methods cost more", "", "Use BI-FAST."],
    ["id_meterai", "Bea meterai (stamp duty)", "Rp10.000 on documents such as statements and agreements of Rp5 juta or more", "", ""],
    ["id_card_interest", "Credit card interest", "Capped by Bank Indonesia, around 1.75% a month", "", "Pay in full."],
    ["id_deposit_tax", "Final tax on deposit interest", "20% of interest on time deposits", "Deducted before you see the interest.", "Compare after-tax rates, or government bonds (SBN) taxed at 10%."],
    ["id_dividend_tax", "Tax on dividends and share sales", "10% final on dividends (unless reinvested as required); 0.1% of the value of every share sale", "", ""],
    ["id_bphtb", "BPHTB on buying property", "5% of the price above the tax-free amount, plus notary fees", "", "Use the House calculator."],
  ],
};

const COUNTRY_OF_CURRENCY = { MYR: "MY", SGD: "SG", IDR: "ID" };

export async function fees(m, state, draw) {
  const cfg = cfgOf(m);
  state.feeSpan ||= "ytd";
  const now = new Date(), year = String(now.getFullYear());
  const from = state.feeSpan === "ytd" ? `${year}-01-01` : dayKey(new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()));
  const inSpan = (d) => d >= from && d <= dayKey();
  const share = (x) => (isSpend(x) ? shareFor(x) : txInView(m, x) ? amt(x) : 0);

  // 1. Fees you recorded as transactions
  const feeTx = m.expense.filter((x) => inSpan(txDay(x)) && (x.fee_type || x.cat === "Fees & charges"));
  const byType = {};
  for (const x of feeTx) byType[x.fee_type || "other"] = (byType[x.fee_type || "other"] || 0) + share(x);
  const taxTx = m.expense.filter((x) => inSpan(txDay(x)) && x.cat === "Tax").reduce((s, x) => s + share(x), 0);

  // 2. Investment fees and taxes
  let invFees = 0, invTax = 0;
  for (const t of m.itx.filter((t) => inSpan(t.date) && inView(m.holding.find((x) => x.id === t.holding) || t))) {
    const hd = m.holding.find((x) => x.id === t.holding), cur = curOf(hd);
    invFees += toBase((t.fees || 0) + (t.type === "fee" ? t.amount || 0 : 0), cur);
    invTax += toBase((t.tax || 0) + (t.type === "tax" ? t.amount || 0 : 0), cur);
  }
  if (invFees) byType.platform = (byType.platform || 0) + invFees;

  // 3. Hidden, estimated
  const foreign = m.expense.filter((x) => isSpend(x) && txInView(m, x) && inSpan(txDay(x)) && x.currency && x.currency !== fx.base);
  const fxHidden = foreign.reduce((s, x) => s + amt(x), 0) * (cfg.fx_markup ?? 0.02);
  const pf = portfolio(m);
  const dayOfSpan = state.feeSpan === "ytd" ? (now - new Date(now.getFullYear(), 0, 1)) / 864e5 + 1 : 365;
  const fundHidden = pf.annualFee * (dayOfSpan / 365);
  const debts = m.account.filter((a) => inView(a) && !a.archived && isLiability(a) && a.rate > 0 && debtOwed(m, a) > 0);
  const interestYear = debts.reduce((s, a) => s + toBase(debtOwed(m, a), curOf(a)) * (a.rate / 100), 0);

  // 4. Income tax (estimate for the year, from Pay & tax)
  let incomeTax = 0;
  try { const r = await payroll(mySalary(m)); if (r) incomeTax = toBase(r.annual.tax_payable, r.currency); } catch {}

  // 5. Ongoing yearly costs
  const recurringFees = m.recurring.filter((r) => r.active !== false && (mine(r) || !r.private) && (r.fee_type || r.cat === "Fees & charges"));
  const recurringYear = recurringFees.reduce((s, r) => s + monthlyCost(r) * 12, 0);

  const paid = Object.values(byType).reduce((a, b) => a + b, 0);
  const hidden = fxHidden + fundHidden;
  const label = (k) => FEE_TYPES.find((f) => f[0] === k)?.[1] || k;
  const rows = Object.entries(byType).sort((a, b) => b[1] - a[1]);

  // Which countries' checklists to show
  const codes = new Set([COUNTRY_OF_CURRENCY[fx.base], ...m.salary.map((s) => s.country || "MY")].filter((c) => HIDDEN_FEES[c]));
  const watch = new Set(cfg.fee_watch || []);
  const toggle = async (id) => { const next = watch.has(id) ? [...watch].filter((x) => x !== id) : [...watch, id]; await saveCfg(m, { fee_watch: next }).catch(fail); };

  return h("div",
    segmented([["ytd", `${year} so far`], ["12m", "Last 12 months"]], state.feeSpan, (k) => { state.feeSpan = k; draw(); }, { label: "Period" }),
    h("div.kpis",
      kpi("Fees you paid", money(paid), { tone: paid ? "out" : "" }),
      kpi("Hidden fees (estimated)", money(hidden), { sub: "FX mark-ups and fund fees" }),
      kpi("Investment taxes", money(invTax)),
      kpi("Income tax this year", money(incomeTax), { sub: "estimate from Pay & tax" })),

    card({ title: "Where the fees went", icon: "report" },
      rows.length ? [bars(rows.slice(0, 8).map(([k, v]) => ({ label: label(k).split(" ")[0], a: Math.round(v) }))),
        h("ul.list", rows.map(([k, v]) => h("li", h("div.grow", label(k)), h("b", money(v)))))]
        : h("p.muted", "No fees recorded yet. When you add a transaction, set “Is this a fee or charge?”, or use the Fees & charges category."),
      taxTx ? h("p.muted", `Plus ${money(taxTx)} recorded under the Tax category.`) : null),

    card({ title: "Hidden costs we can estimate", icon: "fees" },
      h("ul.list",
        h("li", h("div.grow", h("b", "Currency conversion on foreign spending"), h("br"), h("small.muted", `${foreign.length} transaction${foreign.length === 1 ? "" : "s"} in other currencies × ${pct(cfg.fx_markup ?? 0.02, 1)} mark-up (change it in Settings)`)), h("b", money(fxHidden))),
        h("li", h("div.grow", h("b", "Fund management fees"), h("br"), h("small.muted", `${pct(pf.value ? pf.annualFee / pf.value : 0, 2)} a year on ${money(pf.value)} invested, taken inside the funds`)), h("b", money(fundHidden))),
        h("li", h("div.grow", h("b", "Interest on debts (per year)"), h("br"), h("small.muted", debts.length ? debts.map((a) => `${a.name} ${a.rate}%`).join(", ") : "Add an interest rate to your cards and loans in Accounts")), h("b", money(interestYear))))),

    card({ title: "Fees you pay every year", icon: "bills" },
      h("div.kpis", kpi("Repeating fees", money(recurringYear)), kpi("Fund fees", money(pf.annualFee)), kpi("Debt interest", money(interestYear)), kpi("Total a year", money(recurringYear + pf.annualFee + interestYear), { tone: "out" })),
      recurringFees.length ? h("ul.list", recurringFees.map((r) => h("li", h("div.grow", r.title, h("br"), h("small.muted", label(r.fee_type || "other"))), h("b", money(monthlyCost(r) * 12))))) : h("small.muted", "Add card annual fees, account fees and similar in Bills and mark them as fees.")),

    card({ title: "Hidden-fee checklist", icon: "check" },
      h("p.muted", "Common charges people miss. Tick the ones that apply to you; anything with a fixed yearly cost can be added to Bills."),
      ["ALL", ...codes].map((code) => disclosure(code === "ALL" ? "Anywhere" : { MY: "Malaysia", SG: "Singapore", ID: "Indonesia" }[code],
        { open: code !== "ALL", sub: `${HIDDEN_FEES[code].filter((f) => watch.has(f[0])).length}/${HIDDEN_FEES[code].length}` },
        h("ul.list", HIDDEN_FEES[code].map(([id, title, typical, why, avoid]) => {
          const c = h("input", { type: "checkbox", checked: watch.has(id), "aria-label": `I pay this: ${title}` });
          c.addEventListener("change", () => toggle(id));
          return h("li.fee-item", h("label.row", c),
            h("div.grow", h("b", title), h("br"), h("small", typical), why ? h("small.muted", h("br"), why) : null, avoid ? h("small.tip-line", h("br"), glyph("bulb"), " ", avoid) : null),
            id === "my_card_sst" ? button("Bill", () => addItem("recurring", { title: "Card service tax (SST)", amount: 25, currency: "MYR", every: "yearly", next: `${Number(year) + (now.getMonth() > 0 ? 1 : 0)}-01-15`, cat: "Fees & charges", fee_type: "sst", auto: false }).then(() => toast("Added to Bills")).catch(fail), { icon: "add" }) : null);
        })))),
      h("small.muted", "Typical ranges from bank fee schedules and regulators. Your bank's own tariff sheet is the final word.")),
    pill(`Amounts in ${fx.base}`),
  );
}

