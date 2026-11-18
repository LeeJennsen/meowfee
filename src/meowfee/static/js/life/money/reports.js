// life/money/reports — the whole picture over time, worked out fresh from
// every transaction, account, investment, debt and goal each time anything
// changes: net worth, money in and out, saving and investing, debts going
// down, spending by category, and exports.
import { h, store, money, bars, donut, PALETTE, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import { card, list, row, segmented, glyph } from "../../ui/kit.js";
import { monthStats, lastMonths, monthLabel, monthKey, catInfo, isSpend, txDay, pct, kpi, netWorthAt, portfolio, goalSaved, curOf, toBase, fx, inView, view, viewLabel, txInView } from "./shared.js";

const short = (v) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}m` : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));
const signed = (v) => `${v >= 0 ? "+" : "−"}${money(Math.abs(v))}`;

export function reports(m, state, draw, ctx) {
  // Its own key: Fees keeps a different range ("ytd"/"12m") in the same state.
  if (![3, 6, 12].includes(state.reportSpan)) state.reportSpan = 6;
  const months = lastMonths(state.reportSpan);
  const stats = months.map((k) => monthStats(m, k));
  const worth = months.map((k) => netWorthAt(m, k));
  const ytd = lastMonths(new Date().getMonth() + 1, monthKey()).map((k) => monthStats(m, k));
  const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
  const y = {
    income: sum(ytd, (x) => x.income), spend: sum(ytd, (x) => x.spendOnly), saved: sum(ytd, (x) => x.saved),
    invested: sum(ytd, (x) => x.invested), debtPaid: sum(ytd, (x) => x.debtPaid), investIncome: sum(ytd, (x) => x.investIncome),
  };
  const catTotals = {};
  for (const s of stats) for (const [c, v] of Object.entries(s.byCat)) catTotals[c] = (catTotals[c] || 0) + v;
  const cats = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);
  const total = cats.reduce((s, [, v]) => s + v, 0);
  const inSpan = m.expense.filter((x) => isSpend(x) && txInView(m, x) && months.some((k) => txDay(x).startsWith(k)));
  const biggest = [...inSpan].sort((a, b) => b.amount - a.amount).slice(0, 6);
  const me = sum(inSpan.filter(mine), (x) => x.amount), them = sum(inSpan.filter((x) => !mine(x)), (x) => x.amount);
  const first = worth[0], last = worth[worth.length - 1];
  const pf = portfolio(m);
  const goals = m.goal.filter((g) => inView(g) && !g.done);
  const spanInvested = sum(stats, (s) => s.invested), spanDebtPaid = sum(stats, (s) => s.debtPaid);
  const mlabel = (k) => monthLabel(k, { month: "short" });

  return h("div.reports",
    segmented([[3, "3 months"], [6, "6 months"], [12, "12 months"]], state.reportSpan, (n) => { state.reportSpan = n; draw(); }, { label: "Period" }),

    card({ title: `Net worth · ${viewLabel()}`, icon: "scale", action: { label: "Accounts", onclick: () => ctx.go("accounts") } },
      h("div.kpis",
        kpi("Now", money(last.net), { tone: last.net >= 0 ? "" : "out" }),
        kpi(`Change in ${state.reportSpan} months`, signed(last.net - first.net), { tone: last.net >= first.net ? "in" : "out" })),
      bars(worth.map((w) => ({ label: mlabel(w.key), a: Math.max(0, Math.round(w.cash + w.invest + w.things)), b: Math.round(w.debts) })), { fmt: short }),
      h("div.legend", h("span", h("i", { style: { background: "var(--me)" } }), "What you own"), h("span", h("i", { style: { background: "var(--you)" } }), "Debts")),
      h("div.kpis",
        kpi("Cash", money(last.cash)), kpi("Investments", money(last.invest)), kpi("Things you own", money(last.things)), kpi("Debts", money(last.debts), { tone: last.debts ? "out" : "" })),
      h("small.muted", "At each month end: accounts, investments, your home, car and other things (at their yearly rate), minus debts. Investments use today's prices.")),

    card({ title: `${new Date().getFullYear()} so far`, icon: "calendar" },
      h("div.kpis",
        kpi("Income", money(y.income), { tone: "in" }), kpi("Spent", money(y.spend)),
        kpi("Saved & invested", money(y.saved), { tone: y.saved > 0 ? "in" : "" }),
        kpi("Savings rate", y.income ? pct((y.income - y.spend) / y.income) : "—"),
        kpi("Debt paid down", money(y.debtPaid)),
        kpi("Dividends & interest", money(y.investIncome), { tone: y.investIncome ? "in" : "" }))),

    card({ title: "Money in vs out", icon: "swap" },
      bars(stats.map((s) => ({ label: mlabel(s.key), a: Math.round(s.income), b: Math.round(s.spendOnly) })), { fmt: short }),
      h("div.legend", h("span", h("i", { style: { background: "var(--me)" } }), "In"), h("span", h("i", { style: { background: "var(--you)" } }), "Spent")),
      h("div.table-wrap", h("table.slip.report", h("tr.head", h("td", "Month"), h("td", "In"), h("td", "Spent"), h("td", "Saved"), h("td", "Rate")),
        ...[...stats].reverse().map((s) => h("tr", h("td", monthLabel(s.key, { month: "short", year: "2-digit" })), h("td", short(s.income)), h("td", short(s.spendOnly)),
          h("td", short(s.saved)), h("td", pct(s.rate))))))),

    cats.length ? card({ title: "Spending by category", icon: "receipt" }, h("div.cat-chart",
      donut(cats.map(([, v], i) => ({ value: v, color: PALETTE[i % PALETTE.length] })), money(total / state.reportSpan)),
      h("ul.legend-list", cats.slice(0, 10).map(([c, v], i) => h("li", h("i", { style: { background: PALETTE[i % PALETTE.length] } }),
        h("span.lg-name", `${catInfo(m, c).emoji} ${c}`), h("b", money(v / state.reportSpan)), h("small.muted", pct(v / total)))))),
      h("small.muted", `Centre and amounts: average a month, ${{ all: "everything both of you spent", me: "your share", ours: "shared (50/50) spending", partner: "their share" }[view.scope]}.`)) : null,

    card({ title: "Investing", icon: "trending", action: { label: "Investments", onclick: () => ctx.go("invest") } },
      h("div.kpis",
        kpi("Worth now", money(pf.value)), kpi("Gain / loss", signed(pf.gain), { tone: pf.gain >= 0 ? "in" : "out" }),
        kpi(`Put in, ${state.reportSpan} months`, money(spanInvested))),
      spanInvested || pf.value ? bars(stats.map((s) => ({ label: mlabel(s.key), a: Math.max(0, Math.round(s.invested)) })), { fmt: short })
        : h("p.muted", "Record what you put into investments (and from which account) to see it here.")),

    first.debts || last.debts ? card({ title: "Debts", icon: "chain", action: { label: "Debts", onclick: () => ctx.go("debts") } },
      h("div.kpis", kpi("Owed now", money(last.debts), { tone: "out" }), kpi(`Change in ${state.reportSpan} months`, signed(last.debts - first.debts), { tone: last.debts <= first.debts ? "in" : "out" }),
        kpi("Repayments recorded", money(spanDebtPaid))),
      bars(worth.map((w) => ({ label: mlabel(w.key), a: Math.round(w.debts) })), { fmt: short })) : null,

    goals.length ? card({ title: "Goals", icon: "target", action: { label: "Goals", onclick: () => ctx.go("goals") } },
      list(goals.map((g) => {
        const saved = goalSaved(m, g), cur = curOf(g), p = g.target ? Math.min(1, saved / g.target) : 0;
        return row({ ...(g.emoji ? { emoji: g.emoji } : { icon: "target" }), title: g.title, sub: `${money(saved, cur)} of ${money(g.target, cur)}`,
          extra: h("div.progress.thin.good", h("i", { style: { width: `${p * 100}%` } })), value: pct(p) });
      }))) : null,

    biggest.length ? card({ title: "Biggest expenses", icon: "expense" }, list(biggest.map((x) =>
      row({ emoji: catInfo(m, x.cat).emoji, title: x.title || x.cat, sub: dateLabel(txDay(x)), value: money(toBase(x.amount, curOf(x))) })))) : null,
    store.partner && me + them > 0 ? card({ title: "Who paid", icon: "users" },
      h("div.duo.big", h("i.a", { style: { width: `${(100 * me) / (me + them)}%` } }), h("i.b", { style: { width: `${(100 * them) / (me + them)}%` } })),
      h("div.row.between", h("small", `You ${money(me)} (${pct(me / (me + them))})`), h("small", `${store.partner?.display_name} ${money(them)}`))) : null,
    card({ title: "Export", icon: "download" }, h("p.muted", `Spreadsheet files (CSV) for Excel or Google Sheets, amounts in their own currency (${fx.base} is your base).`),
      h("div.chips",
        [["expense", "Transactions", "receipt"], ["recurring", "Bills", "bills"], ["account", "Accounts", "bank"], ["holding", "Investments", "trending"], ["itx", "Investment history", "clock"], ["goal", "Goals", "target"]]
          .map(([k, l, ic]) => h("a.chip.k-dl", { href: `/api/export/${k}.csv`, download: `meowfee-${k}.csv` }, glyph(ic), " ", l)))));
}
