// life/money/insights — the month in money: ‹ month ›, money in vs. out as two bars, the
// savings rate, spending by category largest first (tap one to see exactly those transactions
// in Activity), and the repeating bills you've committed to each month with what renews next.
// (GetFinancialInsights works it out.)
import { h, dayKey } from "../../core.js";
import { services } from "../../application/services.js";
import { CATEGORY_ICON } from "../../application/finance/model.js";
import { kicon } from "../../ui/primitives/icons.js";
import { emptyState } from "../../ui/primitives/states.js";
import { monthSwitch } from "../../ui/kit.js";
import { convert, fx, txInView, monthKey } from "./shared.js";
import { amountsHidden } from "./command.js";
import { showCategory } from "./ledger.js";
import { pill } from "../../ui/primitives/pills.js";

export async function insights(m, state, draw, ctx) {
  state.im ||= monthKey();
  // The wallet chosen on Overview narrows Insights too (a removable pill says so).
  const w = state.wallet ?? null;
  const inWallet = (x) => w == null || x.account === w || x.to_account === w;
  const visible = new Set(m.expense.filter((x) => txInView(m, x) && inWallet(x)).map((x) => x.id));
  const walletName = w == null ? null : m.account.find((a) => a.id === w)?.name || "Wallet";
  const i = await services.finance.getFinancialInsights({
    currency: fx.base, today: dayKey(), month: state.im, convert, masked: amountsHidden(),
    include: (t) => visible.has(t.id),
    recurring: m.recurring.filter((r) => (r.type || "expense") === "expense" && r.active !== false && (r.user_id === undefined || !r.private || txInView(m, r))),
  });
  const bar = (label, text, width, tone) => h("div.ins-flow",
    h("div.row.between", h("small", label), h("b.t-" + tone, { "data-sensitive": "" }, text)),
    h("span.bar.ins-bar.t-" + tone, h("i", { style: { width: `${Math.round(width * 100)}%` } })));
  return h("div.insights",
    monthSwitch(state.im, (k) => { state.im = k; draw(); }, { future: false }),
    walletName ? h("div.pills.filter-pills", pill(walletName, { onRemove: () => { state.wallet = null; draw(); } }), h("small.muted", "Only this wallet")) : null,
    h("section.card.ins-cash",
      h("div.row.between", h("h3", "Cash flow"), i.rate ? h("span.mpill.ins-rate." + i.rateTone, `Saved ${i.rate}`) : null),
      bar("Money in", i.in, i.inWidth, "in"),
      bar("Money out", i.out, i.outWidth, "out"),
      h("div.row.between.ins-net", h("small.muted", "Net"), h("b.t-" + i.netTone, { "data-sensitive": "" }, i.net))),
    h("section.card.ins-cats", h("h3", "Where it went"),
      i.categories.length ? h("ol.ins-cat-list", i.categories.map((c) => h("li",
        h("button.ins-cat", { type: "button", "aria-label": `${c.category}: ${c.amount}, ${c.pct}%. Show these transactions`,
          onclick: () => { showCategory(state, c.category, i.month); ctx.go("tx"); } },
          h("span.ins-cat-i", CATEGORY_ICON[c.category] ? kicon(CATEGORY_ICON[c.category]) : null),
          h("span.ins-cat-t", h("span.row.between", h("b", c.category), h("span", { "data-sensitive": "" }, c.amount)),
            h("span.bar", h("i", { style: { width: `${Math.max(2, Math.round(c.share * 100))}%` } }))),
          h("small.muted", `${c.pct}%`)))))
        : emptyState({ icon: "chart", title: `Nothing spent in ${i.label}`, text: "Spending shows here by category." })),
    h("section.card.ins-commit",
      h("div.row.between", h("h3", "Repeating bills"), h("button.btn.small.ghost", { type: "button", onclick: () => ctx.go("bills") }, "Manage")),
      h("p", h("b.hero-num.ins-commit-n", { "data-sensitive": "" }, i.commitments.monthly), h("small.muted", ` a month, ${i.commitments.count} bill${i.commitments.count === 1 ? "" : "s"} and subscriptions`)),
      i.commitments.renewals.length ? h("ul.ins-renew", i.commitments.renewals.slice(0, 6).map((r) => h("li", h("span", r.title), h("small.muted", r.when), h("b", { "data-sensitive": "" }, r.amount)))) : null));
}
