// life/money/overview — this month at a glance, with what to do next.
import { h, store, toast, fail, confirmBox, addItem, money, moneyShort, dayKey, fromKey, daysBetween, donut, PALETTE, dateLabel } from "../../core.js";
import { mine, who } from "../common.js";
import { monthStats, shiftMonth, monthLabel, balance, catInfo, netWorth, kpi, pct, pill, txDay, fx, toBase, hasRate, portfolio, goalSaved, accountBase, isLiability, curOf, takeHomeBase, ACCOUNT_TYPES, earnedByMe, earnerName,
  view, inView, viewLabel, ownerPill, ownerOf, txInView } from "./shared.js";
import { debtSummary, payDebt, fmtMonths, LOAN_KINDS } from "./debts.js";
import { suggestions } from "./suggest.js";
import { allocationBars } from "./plan.js";
import { transactionForm } from "./forms.js";
import { paydayPrompts } from "./paydays.js";
import { safeCard, lowBalanceWarnings } from "./forecast.js";
import { checkinCard } from "./coach.js";

export function monthNav(state, draw) {
  return h("div.month-nav",
    h("button.icon-btn", { onclick: () => { state.month = shiftMonth(state.month, -1); draw(); }, "aria-label": "Previous month" }, "‹"),
    h("b", monthLabel(state.month)),
    h("button.icon-btn", { onclick: () => { state.month = shiftMonth(state.month, 1); draw(); }, "aria-label": "Next month" }, "›"));
}

// Income shows whose it is, and who added it when that's someone else.
const incomeWho = (x) => {
  if (x.type !== "income" || earnedByMe(x) === mine(x)) return who(x);
  const e = earnerName(x);
  return `${e === "You" ? "Yours" : e + "'s"}, added by ${who(x)}`;
};
const EVERY_LABEL = { weekly: "weekly", monthly: "monthly", quarterly: "every 3 months", yearly: "yearly" };
// "🔁 Auto-transfer on Salary payday", "🔁 monthly": how a transaction repeats.
export function repeatLabel(m, x) {
  if (!x.recurring) return null;
  const r = m.recurring.find((y) => y.id === x.recurring);
  if (!r) return "🔁 repeating";
  if (r.type === "transfer") {
    const inc = r.after ? m.recurring.find((y) => y.id === r.after) : null;
    return `🔁 Auto-transfer${inc ? ` on ${inc.title} payday` : r.every ? `, ${EVERY_LABEL[r.every] || r.every}` : ""}${r.active === false ? " (stopped)" : ""}`;
  }
  return `🔁 ${r.active === false ? "stopped repeating" : EVERY_LABEL[r.every] || "repeats"}`;
}
export function txRow(m, x, onClick) {
  const c = catInfo(m, x.cat), acc = m.account.find((a) => a.id === x.account);
  const sign = x.type === "income" ? "+" : x.type === "transfer" ? "" : "−";
  const to = x.type === "transfer" ? m.account.find((a) => a.id === x.to_account) : null;
  const goal = x.goal ? m.goal.find((g) => g.id === x.goal) : null;
  const where = x.type === "transfer" ? `${acc?.name || "outside Meowfee"} → ${to?.name || "outside Meowfee"}${to && isLiability(to) ? " (repayment)" : ""}` : acc?.name;
  const meta = [incomeWho(x), x.type === "transfer" ? null : x.split === "shared" ? "50/50" : x.split === "for_partner" ? "for partner" : null,
    where, goal ? `🎯 ${goal.title}` : null, repeatLabel(m, x), ...(x.tags || []).map((t) => "#" + t), x.private ? "🔒" : null].filter(Boolean).join(" · ");
  return h("li.tx" + (x.recurring ? ".rep" : ""), { onclick: onClick, tabindex: 0 },
    h("span.tx-i", x.type === "transfer" ? "🔁" : c.emoji),
    h("div.grow", h("b", x.title || x.cat || "Transfer"), h("br"), h("small", meta)),
    h("div.acc-r", h("b.tx-amt" + (x.type === "income" ? ".in" : x.type === "transfer" ? ".mv" : ""), sign + money(x.amount, x.currency || fx.base)),
      x.currency && x.currency !== fx.base ? h("small.muted", hasRate(x.currency) ? `≈ ${money(toBase(x.amount, x.currency))}` : "no rate") : null));
}

export async function overview(m, state, draw, ctx) {
  const st = monthStats(m, state.month), prev = monthStats(m, shiftMonth(state.month, -1));
  const delta = (a, b) => (b ? `${a >= b ? "▲" : "▼"} ${pct(Math.abs(a - b) / b)} vs last month` : "");
  const bal = balance(m.expense), name = store.partner?.display_name;
  const cats = Object.entries(st.byCat).sort((a, b) => b[1] - a[1]);
  const tips = suggestions(m, ctx.pay).slice(0, 3);
  const spentLabel = { all: store.partner ? "Spent by both of you" : "You spent", me: "You spent", ours: "Spent together (50/50)", partner: `${name || "Partner"} spent` }[view.scope];
  const today = dayKey();
  const dueSoon = m.recurring.filter((r) => r.active !== false && !r.after && r.next && daysBetween(new Date(), fromKey(r.next)) <= 14 && (mine(r) || !r.private))
    .sort((a, b) => a.next.localeCompare(b.next)).slice(0, 4);
  const recent = [...st.inMonth].filter((x) => txInView(m, x)).sort((a, b) => txDay(b).localeCompare(txDay(a)) || b.created_at - a.created_at).slice(0, 5);

  const lows = lowBalanceWarnings(m, 14).filter((w) => w.negative);
  const weekCard = await checkinCard(ctx);
  return h("div",
    paydayPrompts(m),
    lows.map((w) => h("div.rate-alert", h("span", `🚨 ${w.a.name} goes below zero ${w.today ? "today" : `on ${dateLabel(w.date)}`} (${money(w.balance, w.cur)})${w.payday ? `, before ${w.payTitle}` : ""}.`),
      h("button.btn.small", { onclick: () => ctx.go("flow") }, "See why"))),
    safeCard(m, ctx),
    weekCard,
    monthNav(state, draw),
    h("div.kpis",
      kpi("Money in", money(st.income), { sub: delta(st.income, prev.income), tone: "in" }),
      kpi(spentLabel, money(st.spendOnly), { sub: delta(st.spendOnly, prev.spendOnly) }),
      kpi("Left over", money(st.income - st.spendOnly), { tone: st.income - st.spendOnly >= 0 ? "in" : "out" }),
      kpi("Savings rate", pct(st.rate), { sub: "target 20%", tone: st.rate == null ? "" : st.rate >= 0.2 ? "in" : st.rate < 0 ? "out" : "" })),

    store.partner ? whoCard(m, state, ctx) : null,

    tips.length ? h("section.card.tips", h("h3", "💡 Suggestions"), h("ul.list", tips.map((t) =>
      h("li.tip." + t.tone, { onclick: () => t.tab && ctx.go(t.tab) }, h("span.tip-i", t.icon), h("div.grow", h("b", t.title), h("br"), h("small", t.text))))),
      h("small.muted", "Worked out from what you've entered. Not financial advice.")) : null,

    h("section.card", h("div.row.between", h("h3", view.scope === "me" || !store.partner ? "Your plan this month" : `Plan this month · ${viewLabel()}`), h("button.btn.small.ghost", { onclick: () => ctx.go("plan") }, "Open plan")),
      allocationBars(m, st, ctx.paysFor ? ctx.paysFor() : ctx.pay)),

    !store.partner ? null : h("section.card", h("h3", "🤝 Settle up"),
      bal === 0 ? h("p", "You're all square ✨") : h("p", h("b", bal > 0 ? `${name} owes you ${money(bal)}` : `You owe ${name} ${money(-bal)}`)),
      bal !== 0 ? h("button.btn.small", { onclick: async () => {
        if (await confirmBox(`Record that ${bal > 0 ? `${name} paid you` : `you paid ${name}`} ${money(Math.abs(bal))}?`)) {
          await addItem("expense", { type: "settle", amount: Math.abs(bal), date: today, title: "Settled up", payer: bal > 0 ? "partner" : "me" }).catch(fail); toast("Settled 🤝");
        }
      } }, "Mark as settled") : null,
      h("small.muted", { style: { display: "block", marginTop: "6px" } }, "Shared costs split 50/50. “Paid for partner” counts fully to them.")),

    cats.length ? h("section.card", h("h3", "Where it went"), h("div.cat-chart",
      donut(cats.map(([, v], i) => ({ value: v, color: PALETTE[i % PALETTE.length] })), money(st.together)),
      h("ul.legend-list", cats.slice(0, 8).map(([c, v], i) => h("li", h("i", { style: { background: PALETTE[i % PALETTE.length] } }),
        h("span.lg-name", `${catInfo(m, c).emoji} ${c}`), h("b", money(v)), h("small.muted", pct(v / st.together))))))) : null,

    dueSoon.length ? h("section.card", h("div.row.between", h("h3", "📆 Due soon"), h("button.btn.small.ghost", { onclick: () => ctx.go("bills") }, "All bills")),
      h("ul.list", dueSoon.map((r) => { const n = daysBetween(new Date(), fromKey(r.next));
        return h("li", h("span.tx-i", catInfo(m, r.cat).emoji), h("div.grow", h("b", r.title), h("br"), h("small", n < 0 ? "Overdue" : n === 0 ? "Today" : n === 1 ? "Tomorrow" : `${dateLabel(r.next)} · in ${n} days`)),
          r.auto === false ? pill("Manual", "warn") : null, h("b", money(r.amount, r.currency || fx.base))); }))) : null,

    h("section.card", h("div.row.between", h("h3", "Recent"), h("button.btn.small.ghost", { onclick: () => ctx.go("tx") }, "All transactions")),
      recent.length ? h("ul.list", recent.map((x) => txRow(m, x, () => mine(x) && transactionForm(m, x))))
        : h("p.muted", "Nothing this month yet. Tap + to add spending, income or a transfer.")),

    h("details.more-card", { open: !!state.ovMore, ontoggle: (e) => { state.ovMore = e.target.open; } },
      h("summary", "Net worth, debts, goals & investments"),
      snapshot(m, ctx), debtsCard(m, ctx), goalsCard(m, ctx), investCard(m, ctx), accountsCard(m, ctx)),
  );
}

// ── everything at a glance ────────────────────────────────────────────────
const go = (ctx, k) => ({ onclick: () => ctx.go(k), role: "button", tabindex: 0 });

function snapshot(m, ctx) {
  const nw = netWorth(m), pf = portfolio(m), ds = debtSummary(m, ctx);
  const goals = m.goal.filter((g) => inView(g) && !g.done);
  const goalTarget = goals.reduce((t, g) => t + toBase(g.target || 0, curOf(g)), 0), goalSaved_ = goals.reduce((t, g) => t + toBase(Math.min(goalSaved(m, g), g.target || 0), curOf(g)), 0);
  const size = (v) => (v.length > 15 ? ".xlong" : v.length > 11 ? ".long" : "");
  const tile = (k, icon, label, value, sub, tone = "") => h("section.card.mini.snap" + (tone ? `.${tone}` : ""), go(ctx, k), h("small", `${icon} ${label}`), h("b" + size(value), value), sub ? h("small.muted", sub) : null);
  return h("div.snap-grid",
    tile("accounts", "⚖️", "Net worth", money(nw.net), `${money(nw.assets)} assets − ${money(-nw.debts)} debts`, nw.net < 0 ? "out" : ""),
    tile("accounts", "🏦", "Cash & bank", money(nw.liquid), `${m.account.filter((a) => inView(a) && !a.archived && !isLiability(a)).length} accounts`),
    tile("debts", "⛓️", "You owe", money(ds.owed), ds.owed ? `${money(ds.monthly)}/month${ds.dsr != null ? ` · DSR ${pct(ds.dsr)}` : ""}` : "No debts 🎉", ds.owed ? "out" : "in"),
    tile("invest", "📈", "Investments", money(pf.value), pf.rows.length ? (pf.cost ? `${pf.gain >= 0 ? "▲" : "▼"} ${money(Math.abs(pf.gain))} (${pct(pf.gain / pf.cost, 1)})` : `${pf.rows.length} holding${pf.rows.length > 1 ? "s" : ""}`) : "Nothing tracked yet", pf.gain < 0 ? "out" : ""),
    tile("goals", "🎯", "Goals", goals.length ? pct(goalTarget ? goalSaved_ / goalTarget : 0) : "—", goals.length ? `${money(goalSaved_)} of ${money(goalTarget)}` : "Set a goal"),
    tile("pay", "💼", "Take-home pay", ctx.pay ? money(takeHomeBase(ctx.pay)) : "—", ctx.pay ? "a month, after tax & contributions" : "Add your salary"));
}

function debtsCard(m, ctx) {
  const ds = debtSummary(m, ctx);
  if (!ds.list.length) return null;
  const rows = [...ds.list].sort((x, y) => (x.due?.days ?? 99) - (y.due?.days ?? 99));
  return h("section.card", h("div.row.between", h("h3", "⛓️ Debts"), h("button.btn.small.ghost", { onclick: () => ctx.go("debts") }, "All debts")),
    h("div.kpis",
      kpi("Owe in total", money(ds.owed), { tone: "out" }),
      kpi("Repayments a month", money(ds.monthly), { sub: ds.dsr != null ? `${pct(ds.dsr)} of take-home` : "", tone: ds.dsr > 0.6 ? "out" : "" }),
      kpi("Debt-free by", ds.freeOn ? fromKey(ds.freeOn).toLocaleDateString([], { month: "short", year: "numeric" }) : "—"),
      kpi("Paid this month", money(ds.paidThisMonth), { tone: "in" })),
    h("ul.list", rows.map((d) => {
      const original = d.a.principal || Math.abs(d.a.opening || 0);
      const card = d.kind === "card" || d.kind === "bnpl";
      const prog = card ? (d.a.credit_limit ? d.owed / d.a.credit_limit : null) : original ? 1 - d.owed / original : null;
      const due = d.due ? (d.paidThisMonth >= d.payment - 0.01 && d.payment ? "✓ paid this month" : d.due.days === 0 ? "due today" : d.due.days === 1 ? "due tomorrow" : `due in ${d.due.days} days`) : null;
      return h("li.debt-row",
        h("span.tx-i", d.a.emoji || LOAN_KINDS[d.kind]?.[0] || "🧾"),
        h("div.grow", h("b", d.a.name), h("br"),
          h("small", [d.rate ? `${d.rate.toFixed(2)}%` : null, d.payment ? `${money(d.payment, d.cur)}/mo` : null, d.monthsLeft != null ? `${fmtMonths(d.monthsLeft)} left` : null, due].filter(Boolean).join(" · ")),
          prog != null ? h("div.progress.thin" + (card ? (prog > 0.8 ? ".bad" : "") : ".good"), h("i", { style: { width: `${Math.max(0, Math.min(1, prog)) * 100}%` } })) : null),
        h("div.acc-r", h("b.tx-amt.out", money(d.owed, d.cur)), h("button.btn.small.ghost", { onclick: (e) => { e.stopPropagation(); payDebt(m, d); } }, "Pay")));
    })));
}

function goalsCard(m, ctx) {
  const goals = m.goal.filter((g) => inView(g) && !g.done);
  if (!goals.length) return null;
  return h("section.card", h("div.row.between", h("h3", "🎯 Goals"), h("button.btn.small.ghost", { onclick: () => ctx.go("goals") }, "All goals")),
    h("ul.list", goals.slice(0, 6).map((g) => {
      const saved = goalSaved(m, g), cur = curOf(g), p = g.target ? Math.min(1, saved / g.target) : 0;
      const left = g.deadline ? Math.max(0, Math.round((fromKey(g.deadline) - new Date()) / (30.44 * 86400e3))) : null;
      return h("li", go(ctx, "goals"), h("span.tx-i", g.emoji || "🎯"), h("div.grow", h("b", g.title), " ", ownerPill(g), h("br"),
        h("small", `${money(saved, cur)} of ${money(g.target, cur)}${left != null ? ` · ${left} months to go` : ""}`),
        h("div.progress.thin.good", h("i", { style: { width: `${p * 100}%` } }))), h("b", pct(p)));
    })));
}

function investCard(m, ctx) {
  const pf = portfolio(m);
  if (!pf.rows.length) return null;
  const top = [...pf.rows].sort((x, y) => toBase(y.p.value, y.cur) - toBase(x.p.value, x.cur)).slice(0, 5);
  return h("section.card", h("div.row.between", h("h3", "📈 Investments"), h("button.btn.small.ghost", { onclick: () => ctx.go("invest") }, "Portfolio")),
    h("div.kpis", kpi("Value", money(pf.value)), kpi("Gain / loss", `${pf.gain >= 0 ? "+" : "−"}${money(Math.abs(pf.gain))}`, { tone: pf.gain >= 0 ? "in" : "out", sub: pf.cost ? pct(pf.gain / pf.cost, 1) : "" }),
      kpi("Dividends & interest", money(pf.income), { tone: "in" })),
    h("ul.list", top.map((r) => h("li", go(ctx, "invest"), h("div.grow", h("b", r.hd.name || r.hd.symbol || "Holding"), h("br"), h("small", [r.hd.symbol, r.hd.asset].filter(Boolean).join(" · "))),
      h("div.acc-r", h("b", money(r.p.value, r.cur)), h("small" + (r.p.gain >= 0 ? ".good-text" : ".bad-text"), `${r.p.gain >= 0 ? "+" : "−"}${money(Math.abs(r.p.gain), r.cur)}`))))));
}

function accountsCard(m, ctx) {
  const accs = m.account.filter((a) => inView(a) && !a.archived && !isLiability(a));
  if (!accs.length) return null;
  return h("section.card", h("div.row.between", h("h3", "🏦 Accounts"), h("button.btn.small.ghost", { onclick: () => ctx.go("accounts") }, "All accounts")),
    h("ul.list", accs.slice(0, 8).map((a) => h("li", go(ctx, "accounts"), h("span.tx-i", a.emoji || ACCOUNT_TYPES[a.type]?.[0] || "🏦"),
      h("div.grow", h("b", a.name), " ", ownerPill(a), h("br"), h("small", [ACCOUNT_TYPES[a.type]?.[1], a.institution, a.rate ? `${a.rate}% a year` : null].filter(Boolean).join(" · "))),
      h("b", money(accountBase(m, a)))))));
}

// ── who has what: you, ours, your partner, together ────────────────────────
// Four small cards (never a wide table, so nothing scrolls sideways). Tap one
// to look at Money from that side.
function whoCard(m, state, ctx) {
  const p = store.partner?.display_name || "Partner";
  const cols = [["me", "🙋 You"], ["ours", "💞 Ours"], ["partner", `💁 ${p}`], ["all", "👫 Together"]];
  // Compact amounts (RM 249.7K) so four cards fit a phone; the exact amount is the tooltip.
  const short = (v) => moneyShort(v);
  const line = (label, v, tone = "") => h("div.who-line", h("small", label), h("b" + (tone ? `.${tone}` : ""), { title: money(v) }, short(v)));
  return h("section.card.who", h("div.row.between", h("h3", "👫 Who has what"), h("small.muted", monthLabel(state.month, { month: "short", year: "numeric" }))),
    h("div.who-grid", cols.map(([k, label]) => {
      const nw = netWorth(m, k), st = monthStats(m, state.month, k);
      return h("button.who-card" + (k === view.scope ? ".on" : ""), { "aria-pressed": String(k === view.scope), onclick: () => {
        state.scope = k; try { localStorage.setItem("meowfee.money.view", k); } catch {} ctx.redraw?.();
      } },
        h("span.who-name", label),
        h("b.who-net" + (nw.net < 0 ? ".out" : ""), { title: money(nw.net) }, short(nw.net)), h("small.who-sub", "net worth"),
        line("Cash", nw.liquid), line("Invested", nw.investments), nw.things ? line("Owns", nw.things) : null, nw.debts ? line("Owes", -nw.debts, "out") : null,
        h("hr"),
        line("In", st.income, "in"), line("Spent", st.spendOnly), st.saved ? line("Saved", st.saved, "in") : null);
    })),
    h("small.muted", `"Ours" is what you've marked as shared. ${p}'s card only counts what ${p} lets you see; "Together" counts everything once.`));
}
