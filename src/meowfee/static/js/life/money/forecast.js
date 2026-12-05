// life/money/forecast — where your money is heading: every account's balance
// for the next 60 days from paydays (early, late or waiting to be confirmed),
// bills and auto-transfers; "safe to spend" per day until the next payday;
// and "can I afford this?". One engine, used by Overview and Cash flow.
import { h, store, money, sheet, fromKey, dayKey, dateLabel } from "../../core.js";

import {
  accountBalance,
  curOf,
  toBase,
  convert,
  fx,
  isLiquid,
  isLiability,
  inView,
  view,
  amt,
  kpi,
  accountIcon,
  engine,
  financeContext,
} from "./shared.js";
import { card, kicon, glyph, button, empty } from "../../ui/kit.js";
import { makeForecast } from "../../application/finance/model.js";
import { services } from "../../application/services.js";

// The arithmetic is in domain/finance/forecast.js.
const forecast = makeForecast(engine, financeContext);
export const { HORIZON, events, projections, lowBalanceWarnings, usualDaily } = forecast;

// Safe to spend for a view: the domain gathers the inputs, the application layer picks the
// pace (budget pace with a monthly budget, payday pace otherwise) and formats it.
export function safeToSpend(m, scope = view.scope, extra = 0, { masked = false } = {}) {
  const s = forecast.safeToSpendInputs(m, scope, extra);
  const pace = services.finance.getSafeToSpend({ currency: fx.base, today: dayKey(), budget: s.budget, masked,
    payday: { balance: s.balance, committed: s.committed, buffer: s.buffer, extra, spentToday: s.spentToday, days: s.days } });
  return { ...s, pace };
}

// The card at the top of Overview.
export function safeCard(m, ctx, scope = view.scope) {
  const s = safeToSpend(m, scope);
  if (!s.accounts.length && !s.budget) return null;
  const p = s.pace, byBudget = p.mode === "budget";
  const tone = p.tone;
  const who = { all: store.partner ? "you two" : "you", me: "you", ours: "the shared accounts", partner: store.partner?.display_name || "your partner" }[scope];
  return h("section.card.safe-card." + tone,
    h("div.row.between",
      h("div", h("small.muted", `Safe to spend · ${who}`),
        h("div.safe-big", p.text.daily, h("small", " a day")),
        h("small.muted", byBudget ? p.text.period : s.pay ? `until ${s.pay.title} on ${dateLabel(s.until)} (${s.days} day${s.days > 1 ? "s" : ""})` : `until the end of the month (${s.days} days)`)),
      h("div.safe-today",
        h("small.muted", "Left today"),
        h("b." + (p.leftToday.cents < 0 ? "out" : "in"), p.text.leftToday),
        s.spentToday || s.budget?.spentToday ? h("small.muted", `spent ${money(byBudget ? s.budget.spentToday : s.spentToday)}`) : null)),
    p.free.cents < 0 ? h("p.warn-text", byBudget
      ? `Spending and bills this month come to ${p.text.over} more than your budget. Easy days from here bring it back.`
      : `Bills and set-asides before payday are ${money(-s.free)} more than the money in your accounts.`) : null,
    h("div.row.wrap", button("Can I afford it?", () => affordSheet(m, scope), { icon: "calculator" }), button("How it's worked out", () => explainSheet(m, scope), { icon: "info" }),
      ctx ? button("Cash flow", () => ctx.go("flow"), { icon: "forecast" }) : null));
}

function explainSheet(m, scope) {
  const s = safeToSpend(m, scope);
  if (s.pace.mode === "budget") return explainBudget(s);
  sheet("Safe to spend", () => h("div.stack",
    h("table.slip",
      h("tr", h("td", `In your spendable accounts (${s.accounts.map((a) => a.name).join(", ")})`), h("td", money(s.balance))),
      ...s.lines.map((e) => h("tr.sub", h("td", `${e.base < 0 ? "+ " : "− "}${e.title}${e.kind === "card" ? "" : ` · ${dateLabel(e.date)}`}`), h("td", `${e.base < 0 ? "+" : "−"}${money(Math.abs(e.base))}`))),
      s.buffer ? h("tr.sub", h("td", "Your safety buffer"), h("td", `−${money(s.buffer)}`)) : null,
      s.spentToday ? h("tr.sub", h("td", "Spent today from these accounts and cards (added back: today has its own allowance)"), h("td", `+${money(s.spentToday)}`)) : null,
      h("tr.total", h("td", "Free to spend until payday, from this morning"), h("td", money(s.free + s.spentToday))),
      h("tr", h("td", `÷ ${s.days} day${s.days > 1 ? "s" : ""}`), h("td", h("b", `${s.pace.text.daily} a day`))),
      s.spentToday ? h("tr.sub", h("td", "Left today"), h("td", s.pace.text.leftToday)) : null),
    h("p.muted", "Real cash: bills, auto-transfers to savings, goals or loans, and card balances (paid from this money) come out first. Shared spending counts in full here, since your bank paid all of it (settle up evens it out). Pay waiting to be confirmed counts on its payday. Change the safety buffer in Settings › Assumptions.")));
}

function explainBudget(s) {
  const p = s.pace, b = s.budget;
  sheet("Safe to spend", () => h("div.stack",
    h("table.slip",
      h("tr", h("td", "Your monthly budget (all categories)"), h("td", money(b.total))),
      h("tr.sub", h("td", "Spent in those categories so far this month"), h("td", `−${money(b.spentToDate)}`)),
      p.upcomingBills.cents ? h("tr.sub", h("td", "Repeating bills in them still to come this month"), h("td", `−${p.text.upcomingBills}`)) : null,
      b.spentToday ? h("tr.sub", h("td", "Spent today (added back: today has its own allowance)"), h("td", `+${money(b.spentToday)}`)) : null,
      h("tr.total", h("td", "Left in your budget, from this morning"), h("td", p.text.fromMorning)),
      h("tr", h("td", `÷ ${p.days} day${p.days > 1 ? "s" : ""} left this month`), h("td", h("b", `${p.text.daily} a day`))),
      h("tr.sub", h("td", "Left today"), h("td", p.text.leftToday))),
    h("p.muted", "With a monthly budget set, the pace follows your budget. Without one, it follows the money in your accounts until payday. Change budgets in Finance › Budget.")));
}

export function affordSheet(m, scope = view.scope) {
  // Bank accounts and e-wallets first (the usual way to pay), cards after.
  const payFrom = m.account.filter((a) => !a.archived && inView(a, scope) && ((isLiquid(a) && !isLiability(a)) || a.type === "card"))
    .sort((a, b) => (a.type === "card") - (b.type === "card") || toBase(accountBalance(m, b), curOf(b)) - toBase(accountBalance(m, a), curOf(a)));
  sheet("Can I afford it?", () => {
    const amt_ = h("input", { type: "number", min: 0, step: "any", inputmode: "decimal", placeholder: `Price (${fx.base})`, "aria-label": "Price" });
    const from = h("select", { "aria-label": "Pay from" }, payFrom.map((a) => h("option", { value: a.id }, a.name)));
    const out = h("div.afford-out");
    const check = () => {
      const v = Number(amt_.value) || 0;
      if (!v) return out.replaceChildren();
      const acc = m.account.find((a) => a.id === Number(from.value)) || null;
      const r = services.finance.canIAfford({ forecast, m, scope, price: v, currency: fx.base, today: dayKey(), account: acc, convert, dateLabel });
      out.replaceChildren(h("div.afford." + r.tone, h("b", r.head), h("p", r.summary),
        r.usual ? h("p.muted", r.usual) : null, r.dip ? h("p.warn-text", r.dip) : null, r.card ? h("p.muted", r.card) : null));
    };
    amt_.addEventListener("input", check); from.addEventListener("change", check);
    return h("div.stack", h("div.grid2", amt_, from), out,
      h("small.muted", "Uses real cash: your spendable accounts, minus bills, card balances and set-asides due before your next payday."));
  });
}

// ── the Cash flow section ──────────────────────────────────────────────────
export function cashflow(m, state, draw, ctx) {
  const proj = projections(m), warns = lowBalanceWarnings(m, HORIZON);
  const evs = events(m).filter((e) => [e.from, e.to].some((id) => id == null || proj.some((p) => p.a.id === id)));
  const total = proj.reduce((t, p) => t + toBase(p.start, p.cur), 0), totalEnd = proj.reduce((t, p) => t + toBase(p.end, p.cur), 0);
  return h("div",
    safeCard(m, null),
    card({ title: "Next 60 days", icon: "forecast" },
      h("div.kpis", kpi("In spendable accounts now", money(total)), kpi("Expected in 60 days", money(totalEnd), { tone: totalEnd >= total ? "in" : "out", sub: `${totalEnd >= total ? "+" : "−"}${money(Math.abs(totalEnd - total))}` })),
      warns.length ? h("ul.list.flow-warn", warns.map((w) => h("li", h("span.tx-i", kicon("alert")),
        h("div.grow", h("b", `${w.a.name} ${w.negative ? "goes below zero" : "runs low"} ${w.today ? "today" : `on ${dateLabel(w.date)}`}`), h("br"),
          h("small.muted", `${money(w.balance, w.cur)}${w.payday ? `, before ${w.payTitle} on ${dateLabel(w.payday)}` : ""}. Move money in or delay a payment.`)))))
        : h("p.muted", glyph("check"), " No account runs low in the next 60 days.")),
    proj.map((p) => card({ title: p.a.name, ...(p.a.emoji ? { emoji: p.a.emoji } : { icon: accountIcon(p.a.type) }), note: `lowest ${money(p.low.balance, p.cur)} on ${dateLabel(p.low.date)}` },
      flowChart(p),
      p.moves.length ? h("ul.list.flow-moves", p.moves.slice(0, 12).map((x) => h("li",
        h("small.muted.fdate", dateLabel(x.date)),
        h("div.grow", h("span", x.title), x.waiting ? h("small.muted", " · waiting for you to confirm") : null),
        h("b.tx-amt" + (x.delta > 0 ? ".in" : ""), `${x.delta > 0 ? "+" : "−"}${money(Math.abs(x.delta), p.cur)}`),
        h("small.muted.fbal", money(x.after, p.cur))))) : h("p.muted", "Nothing scheduled. Add bills, salary and auto-transfers in Bills to see where it's heading."))),
    !proj.length ? empty({ icon: "bank", title: "No accounts yet", text: "Add your bank accounts and e-wallets in Accounts to see where their balances are heading.", action: ctx ? { label: "Open Accounts", icon: "chevron", onclick: () => ctx.go("accounts") } : null }) : null,
    h("small.muted.center", { style: { display: "block" } }, "From your bills, repeating income and auto-transfers. One-off spending isn't predicted."));
}

// A step chart of one account's balance; the zero line shows if it's crossed.
function flowChart(p) {
  const W = 320, H = 90, today = fromKey(dayKey()).getTime(), span = HORIZON * 864e5;
  const ys = p.pts.map((x) => x[1]), lo = Math.min(0, ...ys), hi = Math.max(...ys, 1), r = hi - lo || 1;
  const X = (d) => ((fromKey(d).getTime() - today) / span) * W, Y = (v) => H - 6 - ((v - lo) / r) * (H - 12);
  let path = `M0,${Y(p.pts[0][1])}`;
  for (let i = 1; i < p.pts.length; i++) path += ` H${X(p.pts[i][0])} V${Y(p.pts[i][1])}`;
  path += ` H${W}`;
  const NS = "http://www.w3.org/2000/svg", el = (t, a) => { const e = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "flow-svg" + (p.low.balance < 0 ? " neg" : "") , role: "img", "aria-label": `${p.a.name} balance over the next 60 days` });
  if (lo < 0) svg.append(el("line", { x1: 0, x2: W, y1: Y(0), y2: Y(0), class: "zero" }));
  svg.append(el("path", { d: path, class: "line" }));
  return svg;
}
