// life/money/suggest — plain-language suggestions worked out from your own
// numbers. Each rule is small and explains itself; none of it is advice.
import { money, fromKey, daysBetween } from "../../core.js";
import { mine } from "../common.js";
import { debtInfo } from "./debts.js";
import { takeHomeBase, portfolio, toBase, monthStats, monthKey, avgSpend, netWorth, accountBalance, goalSaved, monthlyCost, pct, rm, cfgOf, debtOwed, canEdit } from "./shared.js";

// Reliefs people most often leave unused, and what they cover.
const RELIEF_TIPS = {
  srs: "SRS (Supplementary Retirement Scheme) contributions",
  cpf_topup_self: "topping up your CPF retirement savings",
  prs: "a Private Retirement Scheme",
  lifestyle: "books, a phone, a computer, internet bills",
  sports: "sports gear, gym or classes",
  edu_medical_insurance: "medical or education insurance",
  life_insurance: "life insurance or takaful",
  sspn: "SSPN savings for a child",
};

// Each suggestion: icon = a drawn icon name (ui/primitives/icons.js), emoji = what the "Classic emoji" style shows.
const ICON_NAME = { "⏰": "clock", "⏱️": "clock", "⚠️": "alert", "🚨": "alert", "⛓️": "chain", "🚗": "chain", "📉": "trending", "🌟": "sparkle", "💸": "coins", "🐷": "coins",
  "🏷️": "receipt", "🧾": "receipt", "📝": "doc", "📱": "wallet", "🗓️": "bills", "🧮": "calculator", "⚖️": "scale", "💱": "swap", "💳": "creditcard", "🔍": "fees", "🔒": "lock" };

export function suggestions(m, pay) {
  const out = [];
  const add = (tone, icon, title, text, tab) => out.push({ tone, icon: ICON_NAME[icon] || "bulb", emoji: icon, title, text, tab });
  const now = monthKey(), st = monthStats(m, now);
  const cfg = cfgOf(m);
  const day = new Date().getDate(), dim = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
  const monthlyNet = takeHomeBase(pay) || st.income;

  if (pay && m.salary.find((x) => mine(x))?.resident === false) add("bad", "⚠️", "You're set as a non-resident for tax", `That means a flat ${pct(pay.annual.marginal_rate)} with no reliefs. If you live where you work for 182+ days a year, change it in Pay & tax.`, "pay");
  const mySal = m.salary.find((x) => mine(x));
  if (pay?.country === "MY" && !mySal?.tp1 && pay.annual.filing_balance < -300) add("info", "📝", "Get your refund every month instead", `You're on track for a ${rm(-pay.annual.filing_balance, "MYR")} refund. Declaring your reliefs to your employer on form TP1 lowers your PCB now.`, "pay");
  // Debts
  const ds = m.account.filter((a) => canEdit(a) && !a.archived && a.type && ["card", "loan"].includes(a.type)).map((a) => debtInfo(m, a));
  const repay = ds.reduce((s, d) => s + toBase(d.payment || 0, d.cur), 0), th = takeHomeBase(pay);
  if (th && repay / th > 0.6) add("bad", "⛓️", `Debt repayments take ${pct(repay / th)} of take-home`, "Above about 60% many lenders decline new loans and there's little left for emergencies. See Debts for the fastest way out.", "debts");
  for (const d of ds) {
    if (d.st?.method === "flat") add("info", "🚗", `${d.a.name}: really ${d.st.eir.toFixed(2)}% a year`, `Flat ${d.a.rate}% on an old hire-purchase contract. Settling today costs about ${rm(d.st.settle, d.cur)} after the Rule of 78 rebate.`, "debts");
    if (d.kind === "card" && d.owed > 0 && !d.a.installment && isFinite(d.interestLeft) && d.interestLeft > d.owed * 0.2) add("warn", "💳", `${d.a.name}: minimum payments cost ${rm(d.interestLeft, d.cur)} in interest`, "Paying more than the minimum each month clears it years sooner.", "debts");
    if (!d.rate && d.owed > 0) add("info", "🧾", `Add the interest rate for ${d.a.name}`, "Then Meowfee can work out what it costs and when it ends.", "debts");
  }
  if (!m.salary.some(mine)) add("info", "🧾", "Add your salary", "Pick your country (Malaysia, Singapore, Indonesia or your own rules). Meowfee works out pension, social security and tax, and what you actually take home.", "pay");

  // Savings rate
  if (st.income > 0 && st.rate != null) {
    if (st.rate < 0) add("bad", "📉", "Spending more than you earn", `This month you've spent ${money(st.spendOnly - st.income)} more than came in. Look at the biggest categories below first.`, "overview");
    else if (st.rate < 0.1) add("warn", "🐷", `Savings rate ${pct(st.rate)}`, "A common target is 20% of take-home. Even moving 5% to a goal on payday, before you spend, adds up.", "plan");
    else if (st.rate >= 0.2) add("good", "🌟", `Saving ${pct(st.rate)} this month`, "That's at or above the usual 20% target. Nice work.", "overview");
  }

  // Emergency fund
  const avg = avgSpend(m), nw = netWorth(m), months = cfg.emergency_months || 6;
  if (avg > 0) {
    const cover = nw.liquid / avg;
    if (cover < months) add(cover < 1 ? "bad" : "warn", "🛟", `Emergency fund covers ${cover.toFixed(1)} months`,
      `Aim for ${months} months of spending (${money(avg * months)}). You're ${money(Math.max(0, avg * months - nw.liquid))} away.`, "plan");
  }

  // Budgets: over, or on pace to be over
  for (const b of m.budget) {
    const spent = st.byCat[b.cat] || 0, pace = (spent / Math.max(1, day)) * dim;
    if (spent > b.amount) add("bad", "🚨", `${b.cat} is over budget`, `${money(spent)} of ${money(b.amount)}, ${money(spent - b.amount)} over.`, "plan");
    else if (day >= 7 && pace > b.amount * 1.1) add("warn", "⏱️", `${b.cat} is running fast`, `At this pace you'll spend about ${money(pace)} this month against ${money(b.amount)}.`, "plan");
  }

  // Credit cards and loans
  const cards = m.account.filter((a) => canEdit(a) && !a.archived && a.type === "card" && debtOwed(m, a) > 0);
  if (cards.length) add("warn", "💳", "Credit card balance", `You owe ${money(cards.reduce((s, a) => s + toBase(debtOwed(m, a), a.currency), 0))} on cards. Card interest is usually far higher than any savings return, so paying it in full each month comes first.`, "debts");

  // Fixed commitments
  const fixed = m.recurring.filter((r) => r.active !== false && (r.type || "expense") === "expense" && (mine(r) || !r.private)).reduce((s, r) => s + monthlyCost(r), 0);
  if (monthlyNet > 0 && fixed / monthlyNet > 0.5) add("warn", "🔒", `Fixed bills take ${pct(fixed / monthlyNet)} of take-home`, `${money(fixed)} a month is committed before you spend anything. Above 50% leaves little room for surprises.`, "bills");
  const subs = m.recurring.filter((r) => r.active !== false && r.cat === "Subscriptions");
  if (subs.length >= 4) add("info", "📱", `${subs.length} subscriptions`, `They cost ${money(subs.reduce((s, r) => s + monthlyCost(r), 0))} a month. Worth checking which you still use.`, "bills");

  // Goals behind schedule
  for (const g of m.goal) {
    if (!g.deadline || g.done) continue;
    const saved = goalSaved(m, g), left = g.target - saved, monthsLeft = Math.max(0, daysBetween(new Date(), fromKey(g.deadline)) / 30.4);
    if (left <= 0) continue;
    if (monthsLeft < 0.5) add("bad", "⏰", `${g.title} is due`, `${money(left)} still to go.`, "goals");
    else add("info", g.emoji || "🎯", `${g.title}: ${money(left / monthsLeft)} a month`, `That's what's needed to reach ${money(g.target)} by ${fromKey(g.deadline).toLocaleDateString([], { month: "short", year: "numeric" })}.`, "goals");
  }

  // Tax: unused reliefs at your marginal rate
  if (pay?.annual?.marginal_rate > 0) {
    const rate = pay.annual.marginal_rate;
    const hasKids = pay.reliefs.some((r) => ["child_u18", "child_tertiary"].includes(r.key) && r.allowed > 0);
    const tips = pay.reliefs.filter((r) => RELIEF_TIPS[r.key] && r.allowed < r.cap && (r.key !== "sspn" || hasKids)).map((r) => ({ ...r, save: (r.cap - r.allowed) * rate })).sort((a, b) => b.save - a.save).slice(0, 2);
    const R = (v) => rm(v, pay.currency);
    for (const r of tips) add("info", "🧮", `Up to ${R(r.save)} less tax`, `${r.label}: you've claimed ${R(r.allowed)} of ${R(r.cap)}. At your ${pct(rate)} top rate, spending you'd do anyway on ${RELIEF_TIPS[r.key]} lowers your tax.`, "pay");
    if (pay.withholding === "none") add("info", "🗓️", `Set aside ${R(pay.monthly.tax_reserve)} a month for tax`, `Your income tax (about ${R(pay.annual.tax_payable)}) isn't taken from your pay; you'll be billed next year.`, "pay");
    else if (pay.annual.filing_balance < -50) add("good", "💸", `Expect about ${R(-pay.annual.filing_balance)} back`, "Your employer's monthly tax only uses basic reliefs. Claim the others when you file.", "pay");
    else if (pay.annual.filing_balance > 50) add("warn", "🧾", `You may owe ${R(pay.annual.filing_balance)} at filing`, "Your bonus or other income isn't fully covered by monthly tax. Set it aside.", "pay");
  }

  // Uncategorised spending
  const other = st.byCat.Other || 0;
  if (st.together > 0 && other / st.together > 0.25) add("info", "🏷️", "A lot of spending is “Other”", `${pct(other / st.together)} this month. Better categories make the plan and reports more useful.`, "tx");

  if (nw.debts < 0 && nw.net < 0) add("warn", "⚖️", "Net worth is below zero", `Debts are ${money(-nw.debts)} against ${money(nw.assets)} in assets. Paying off the highest-interest debt first helps fastest.`, "debts");

  // Investments: high fees
  const pf = portfolio(m);
  if (pf.value > 0 && pf.annualFee / pf.value > 0.01) add("warn", "🔍", `Your investments cost ${pct(pf.annualFee / pf.value, 2)} a year`, `About ${money(pf.annualFee)} a year in fund fees, taken inside the funds. Over decades that's a large share of your returns; try the Fee impact calculator.`, "fees");
  // Foreign transactions without a rate
  const missing = [...new Set(m.expense.filter((x) => x.currency && !(toBase(1, x.currency) > 0)).map((x) => x.currency))];
  if (missing.length) add("warn", "💱", `No exchange rate for ${missing.join(", ")}`, "Those transactions are left out of totals until you add a rate in Money settings.", "settings");

  const order = { bad: 0, warn: 1, info: 2, good: 3 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]);
}

