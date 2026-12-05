// life/money/forecast — where your money is heading: every account's balance
// for the next 60 days from paydays (early, late or waiting to be confirmed),
// bills and auto-transfers; "safe to spend" per day until the next payday;
// and "can I afford this?". One engine, used by Overview and Cash flow.
import { h, store, money, sheet, fromKey, dayKey, dateLabel, daysBetween } from "../../core.js";
import { mine } from "../common.js";
import { accountBalance, curOf, toBase, convert, fx, isLiquid, isLiability, inView, view, earnedByMe, setAsideAmount, paydayOf, txDay, amt, isSpend, cfgOf, kpi, debtOwed, ACCOUNT_TYPES, accountIcon, monthStats, monthKey, shareFor, isBill } from "./shared.js";
import { card, kicon, glyph, button, empty } from "../../ui/kit.js";
import { addPeriod } from "../../domain/finance/recurring.js";
import { services } from "../../application/services.js";

export const HORIZON = 60;
// The next date in a schedule, keeping the day of the month (31st -> 30th -> 31st).
const step = (key, every, anchor) => addPeriod(key, every, anchor);
// Dates a repeating item happens on from today to `end`. Anything already due
// (waiting to be confirmed, delayed, or about to post) is expected today, or
// on the day it was delayed to.
function occurrences(r, today, end) {
  if (!r.next || r.active === false) return [];
  const anchor = Number(r.anchor_day) || fromKey(r.next).getDate();
  const out = [];
  let k = r.next, guard = 0;
  const hold = r.hold_until && r.hold_until > today ? r.hold_until : null;
  while (k <= end && guard++ < 120) {
    if (r.until && k > r.until) break;
    let when = k < today ? today : k;
    if (hold && out.length === 0) when = hold > when ? hold : when;
    if (when <= end) out.push(when);
    k = step(k, r.every || "monthly", anchor);
  }
  return out;
}

// Every expected movement in the next `days` days, in each account's own currency.
export function events(m, days = HORIZON) {
  const today = dayKey(), end = dayKey(new Date(Date.now() + days * 864e5));
  const visible = m.recurring.filter((r) => mine(r) || !r.private);
  const out = [];
  for (const r of visible) {
    if (r.type === "transfer") {
      const inc = r.after ? paydayOf(m, r) : null;
      if (r.after && (!inc || inc.active === false)) continue;
      const dates = r.after ? occurrences(inc, today, end).filter((d) => (!r.until || d <= r.until) && (!r.since || d >= r.since)) : occurrences(r, today, end);
      const { amount, currency } = setAsideAmount(m, r);
      if (r.active === false) continue;
      for (const d of dates) out.push({ date: d, kind: "transfer", title: r.title, amount, currency, from: r.account, to: r.to_account, r });
    } else {
      for (const d of occurrences(r, today, end)) {
        out.push({ date: d, kind: r.type === "income" ? "income" : "bill", title: r.title, amount: r.amount || 0, currency: r.currency || fx.base,
          from: r.type === "income" ? null : r.account, to: r.type === "income" ? r.account : null, r, waiting: r.type === "income" && r.auto === false });
      }
    }
  }
  // Same day: money arrives before it goes out (salary first, then its set-asides).
  const order = { income: 0, transfer: 1, bill: 2 };
  return out.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
}

// Each account's balance day by day (own currency), with its lowest point.
export function projections(m, days = HORIZON) {
  const evs = events(m, days), today = dayKey();
  const accs = m.account.filter((a) => !a.archived && inView(a) && !isLiability(a) && isLiquid(a));
  return accs.map((a) => {
    const cur = curOf(a);
    let bal = accountBalance(m, a);
    const start = bal, pts = [[today, bal]];
    const moves = [];
    for (const e of evs) {
      let delta = 0;
      if (e.to === a.id) delta += convert(e.amount, e.currency, cur);
      if (e.from === a.id) delta -= convert(e.amount, e.currency, cur);
      if (!delta) continue;
      bal += delta;
      pts.push([e.date, bal]);
      moves.push({ ...e, delta, after: bal });
    }
    const low = pts.reduce((lo, p) => (p[1] < lo[1] ? p : lo), pts[0]);
    return { a, cur, start, end: bal, pts, moves, low: { date: low[0], balance: low[1] } };
  });
}

// Worries worth flagging: an account going below zero (or below your buffer) before money comes in.
export function lowBalanceWarnings(m, within = 21) {
  const buffer = cfgOf(m).low_balance ?? 100, today = dayKey(), limit = dayKey(new Date(Date.now() + within * 864e5));
  const out = [];
  for (const p of projections(m)) {
    const first = p.pts.find(([d, b]) => d <= limit && b < convert(buffer, fx.base, p.cur));
    if (!first) continue;
    const below0 = p.pts.find(([d, b]) => d <= limit && b < 0);
    const hit = below0 || first;
    const nextIn = p.moves.find((x) => x.delta > 0 && x.date > hit[0]);
    out.push({ a: p.a, cur: p.cur, date: hit[0], balance: hit[1], negative: !!below0, today: hit[0] === today, payday: nextIn?.date || null, payTitle: nextIn?.title || "" });
  }
  return out;
}

// ── safe to spend ──────────────────────────────────────────────────────────
// For a view (me / ours / partner / all): spendable money now, minus bills and
// money set aside before the next payday, divided by the days left.
export function safeToSpend(m, scope = view.scope, extra = 0) {
  const today = dayKey();
  // Money set aside isn't spendable: accounts a goal counts, or that an auto-transfer fills.
  const setAside = new Set([...m.goal.filter((g) => !g.done).flatMap((g) => g.accounts || []),
    ...m.recurring.filter((r) => r.type === "transfer" && r.active !== false && r.to_account).map((r) => r.to_account)]);
  const spendable = m.account.filter((a) => !a.archived && isLiquid(a) && !isLiability(a) && inView(a, scope) && !setAside.has(a.id));
  const ids = new Set(spendable.map((a) => a.id));
  const evs = events(m, 62);
  // Next payday for the people in this view.
  const incomeIn = (e) => e.kind === "income" && (scope === "all" || (scope === "ours" ? ids.has(e.to) : scope === "me" ? earnedByMe(e.r) : !earnedByMe(e.r)));
  const pay = evs.find(incomeIn);
  const endOfMonth = (() => { const d = new Date(); return dayKey(new Date(d.getFullYear(), d.getMonth() + 1, 0)); })();
  const until = pay ? pay.date : endOfMonth;
  const days = Math.max(1, daysBetween(fromKey(today), fromKey(until)) + (pay ? 0 : 1));
  const balance = spendable.reduce((t, a) => t + toBase(accountBalance(m, a), curOf(a)), 0);
  let committed = 0;
  const lines = [];
  for (const e of evs) {
    if (e.date >= until) break;
    let out = 0;
    if (e.kind === "bill") {
      const ownBill = e.from != null ? ids.has(e.from) : scope === "all" || (scope === "me" ? mine(e.r) : scope === "partner" ? !mine(e.r) : e.r.split === "shared");
      if (ownBill) out = toBase(e.amount, e.currency) * (e.from == null && e.r.split === "shared" && (scope === "me" || scope === "partner") ? 0.5 : 1);
    } else if (e.kind === "transfer" && ids.has(e.from) && !ids.has(e.to)) out = toBase(e.amount, e.currency);
    else if (e.kind === "income" && ids.has(e.to) && e.date < until) out = -toBase(e.amount, e.currency); // other money arriving before payday
    if (out) { committed += out; lines.push({ ...e, base: out }); }
  }
  // Card balances will be paid from this money: they're already spent.
  const cards = m.account.filter((a) => !a.archived && a.type === "card" && inView(a, scope));
  for (const a of cards) {
    const owed = toBase(debtOwed(m, a), curOf(a));
    if (owed > 0.005) { committed += owed; lines.push({ title: `${a.name} balance to pay`, date: today, base: owed, kind: "card" }); }
  }
  // Today's spending at its real cash cost, from these accounts and cards
  // (the whole bill, even if half of it is your partner's to settle up).
  const cashIds = new Set([...ids, ...cards.map((a) => a.id)]);
  const spentToday = m.expense.filter((x) => isSpend(x) && txDay(x) === today && cashIds.has(x.account)).reduce((t, x) => t + amt(x), 0);
  const buffer = cfgOf(m).safe_buffer || 0;
  const free = balance - committed - buffer - extra;
  const daily = free / days;
  const dailyStart = (free + spentToday) / days;
  // The pace to show: budget pace when there's a monthly budget, this payday pace otherwise
  // (application/finance/getSafeToSpend.js does the maths, in whole sen/cents).
  const budget = budgetInputs(m, scope, today);
  const pace = services.finance.getSafeToSpend({ currency: fx.base, today, budget,
    payday: { balance, committed, buffer, extra, spentToday, days } });
  return { balance, committed, buffer, free, days, daily, dailyStart, spentToday, leftToday: dailyStart - spentToday, until, pay, lines, accounts: spendable, cards, pace, budget };
}

// Budget pace inputs: the month's category budgets, what's been spent in those categories,
// and repeating bills in them still to come. null when no budget is set.
function budgetInputs(m, scope, today) {
  const cats = new Set(m.budget.map((b) => b.cat));
  const total = m.budget.reduce((t, b) => t + (b.amount || 0), 0);
  if (!(total > 0)) return null;
  const st = monthStats(m, monthKey(), scope);
  const spentToDate = [...cats].reduce((t, c) => t + (st.byCat[c] || 0), 0);
  const spentToday = m.expense.filter((x) => isSpend(x) && txDay(x) === today && cats.has(x.cat || "Other")).reduce((t, x) => t + shareFor(x, scope), 0);
  const bills = m.recurring.filter((r) => isBill(r) && r.active !== false && cats.has(r.cat || "Other") && inView(r, scope))
    .map((r) => ({ type: "expense", amount: toBase(r.amount || 0, r.currency), every: r.every, next: r.next, until: r.until, active: true }));
  return { total, spentToDate, spentToday, bills };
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

// What you usually spend a day on day-to-day things (last 60 days, at real
// cash cost, leaving out bills that repeat and money moved between accounts).
export function usualDaily(m, scope = view.scope) {
  const since = dayKey(new Date(Date.now() - 60 * 864e5)), today = dayKey();
  const accs = new Set(m.account.filter((a) => !a.archived && (isLiquid(a) || a.type === "card") && inView(a, scope)).map((a) => a.id));
  const list = m.expense.filter((x) => isSpend(x) && !x.recurring && txDay(x) >= since && txDay(x) < today && accs.has(x.account));
  if (!list.length) return null;
  const first = list.reduce((d, x) => (txDay(x) < d ? txDay(x) : d), today);
  const days = Math.max(14, daysBetween(fromKey(first), fromKey(today)));
  return list.reduce((t, x) => t + amt(x), 0) / days;
}

export function affordSheet(m, scope = view.scope) {
  // Bank accounts and e-wallets first (the usual way to pay), cards after.
  const payFrom = m.account.filter((a) => !a.archived && inView(a, scope) && ((isLiquid(a) && !isLiability(a)) || a.type === "card"))
    .sort((a, b) => (a.type === "card") - (b.type === "card") || toBase(accountBalance(m, b), curOf(b)) - toBase(accountBalance(m, a), curOf(a)));
  sheet("Can I afford it?", () => {
    const amt_ = h("input", { type: "number", min: 0, step: "any", inputmode: "decimal", placeholder: `Price (${fx.base})`, "aria-label": "Price" });
    const from = h("select", { "aria-label": "Pay from" }, payFrom.map((a) => h("option", { value: a.id }, a.name)));
    const out = h("div.afford-out");
    const usual = usualDaily(m, scope);
    const check = () => {
      const v = Number(amt_.value) || 0;
      if (!v) return out.replaceChildren();
      const before = safeToSpend(m, scope), after = safeToSpend(m, scope, v);
      const per = Math.max(0, after.dailyStart), until = dateLabel(after.until);
      // The account it's paid from: does it dip below zero before money comes in?
      const acc = m.account.find((a) => a.id === Number(from.value));
      let dip = null;
      if (acc && acc.type !== "card") {
        const pr = projections(m).find((p) => p.a.id === acc.id);
        if (pr) {
          const cost = convert(v, fx.base, pr.cur);
          const lowest = pr.pts.filter(([d]) => d < after.until || !after.pay).reduce((lo, p) => (p[1] < lo[1] ? p : lo), pr.pts[0]);
          if (lowest[1] - cost < 0) dip = { name: acc.name, date: lowest[0], bal: lowest[1] - cost, cur: pr.cur };
        }
      }
      const verdict = after.free < 0 ? "no" : usual == null ? (per >= before.dailyStart * 0.6 ? "yes" : "maybe") : per >= usual ? "yes" : per >= usual * 0.6 ? "maybe" : "no-ish";
      const head = { yes: "Yes", maybe: "Yes, if you spend less than usual", "no-ish": "Not really", no: "Not before payday" }[verdict];
      out.replaceChildren(h("div.afford." + ({ yes: "yes", maybe: "maybe", "no-ish": "no", no: "no" }[verdict]),
        h("b", head),
        after.free < 0 ? h("p", `You'd be ${money(-after.free)} short of the bills, card balances and set-asides due by ${until}.`)
          : h("p", `After it you'd have ${money(per)} a day until ${until} (now ${money(Math.max(0, before.dailyStart))}).`),
        usual != null && after.free >= 0 ? h("p.muted", `You usually spend about ${money(usual)} a day on everyday things.${verdict === "maybe" ? ` You'd need to keep to ${money(per)}.` : verdict === "no-ish" ? ` That's well under it: wait for payday or use savings you've set aside.` : ""}`) : null,
        dip ? h("p.warn-text", `${dip.name} would go down to ${money(dip.bal, dip.cur)} on ${dateLabel(dip.date)}${acc ? " (after its bills)" : ""}. Pay from another account or move money in first.`) : null,
        acc?.type === "card" ? h("p.muted", "On the card it's counted now, because you'll pay the card from this money.") : null));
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
