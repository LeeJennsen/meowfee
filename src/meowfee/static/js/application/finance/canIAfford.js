// application/finance/canIAfford — the "Can I afford it?" answer as a ready-to-show view model.
// The pace before and after comes from the same safe-to-spend as the Overview card.
import { fromDecimal, formatMoney, abs } from "../../domain/money.js";
import { affordVerdict, accountDip } from "../../domain/finance/afford.js";
import { getSafeToSpend } from "./getSafeToSpend.js";

const HEAD = { yes: "Yes", maybe: "Yes, if you spend less than usual", "no-ish": "Not really", no: "Not before payday" };
const TONE = { yes: "yes", maybe: "maybe", "no-ish": "no", no: "no" };

/**
 * @param {{ forecast: ReturnType<typeof import("../../domain/finance/forecast.js").makeForecast>, m: Object,
 *   scope: string, price: number, currency: string, today: string, account?: { id: any, type: string, name: string } | null,
 *   convert: (amount: number, from: string, to: string) => number, dateLabel: (day: string) => string }} p
 */
export function canIAfford({ forecast, m, scope, price, currency, today, account, convert, dateLabel }) {
  const pace = (extra) => {
    const s = forecast.safeToSpendInputs(m, scope, extra);
    return { s, p: getSafeToSpend({ currency, today, budget: s.budget, payday: { balance: s.balance, committed: s.committed, buffer: s.buffer, extra, spentToday: s.spentToday, days: s.days } }) };
  };
  const before = pace(0), after = pace(price);
  const usualDec = forecast.usualDaily(m, scope);
  const usual = usualDec == null ? null : fromDecimal(usualDec, currency);
  const verdict = affordVerdict({ afterFree: after.p.free, afterDaily: after.p.daily, beforeDaily: before.p.daily, usual });
  const f = (x) => formatMoney(x);
  const until = after.p.mode === "budget" ? "the end of the month" : dateLabel(after.s.until);
  let dip = null;
  if (account && account.type !== "card") {
    const pr = forecast.projections(m).find((p) => p.a.id === account.id);
    const d = pr && accountDip(pr, convert(price, currency, pr.cur), after.s.until, !!after.s.pay);
    if (d) dip = `${account.name} would go down to ${formatMoney(fromDecimal(d.balance, pr.cur))} on ${dateLabel(d.date)} (after its bills). Pay from another account or move money in first.`;
  }
  return {
    verdict, tone: TONE[verdict], head: HEAD[verdict],
    summary: after.p.free.cents < 0
      ? `You'd be ${f(abs(after.p.free))} short of ${after.p.mode === "budget" ? "your budget and the bills" : "the bills, card balances and set-asides"} due by ${until}.`
      : `After it you'd have ${after.p.text.daily} a day until ${until} (now ${before.p.text.daily}).`,
    usual: usual && after.p.free.cents >= 0
      ? `You usually spend about ${f(usual)} a day on everyday things.${verdict === "maybe" ? ` You'd need to keep to ${after.p.text.daily}.` : verdict === "no-ish" ? " That's well under it: wait for payday or use savings you've set aside." : ""}`
      : null,
    dip,
    card: account?.type === "card" ? "On the card it's counted now, because you'll pay the card from this money." : null,
  };
}
