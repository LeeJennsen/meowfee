// life/money/accounts — balances in any currency, interest, investments and net worth.
import { h, money } from "../../core.js";
import { mine } from "../common.js";
import { ACCOUNT_TYPES, accountBalance, netWorth, isLiability, kpi, curOf, fx, toBase, hasRate, debtOwed } from "./shared.js";
import { accountForm, adjustBalance } from "./forms.js";

export function accounts(m, state, draw, ctx) {
  const all = m.account.filter(mine);
  const live = all.filter((a) => !a.archived), archived = all.filter((a) => a.archived);
  const nw = netWorth(m);
  const group = (title, list) => list.length ? h("section.card", h("h3", title), h("ul.list", list.map((a) => {
    const b = isLiability(a) ? -debtOwed(m, a) : accountBalance(m, a), cur = curOf(a), [emoji, label] = ACCOUNT_TYPES[a.type] || ["📦", "Other"];
    const yearly = a.rate ? Math.abs(b) * a.rate / 100 : 0;
    return h("li.acc",
      h("span.tx-i", a.emoji || emoji),
      h("div.grow", { onclick: () => { state.f = { q: "", type: "all", who: "all", cat: "", account: String(a.id), tag: "", all: true }; ctx.go("tx"); }, style: { cursor: "pointer" } },
        h("b", a.name), h("br"),
        h("small.muted", [label, a.institution, a.rate ? `${a.rate}% a year (${isLiability(a) ? "costs" : "earns"} ~${money(yearly, cur)}/yr)` : null].filter(Boolean).join(" · "))),
      h("div.acc-r",
        h("b.tx-amt" + (b < 0 ? ".out" : ""), isLiability(a) ? (b < 0 ? `owe ${money(-b, cur)}` : money(b, cur)) : money(b, cur)),
        cur !== fx.base ? h("small.muted", hasRate(cur) ? `≈ ${money(toBase(b, cur))}` : "no rate") : null,
        h("div.row", h("button.btn.small.ghost", { onclick: () => adjustBalance(m, a) }, "Update"), h("button.icon-btn", { onclick: () => accountForm(m, a), "aria-label": `Edit ${a.name}` }, "✎"))));
  }))) : null;
  return h("div",
    h("section.card.networth",
      h("small", `Your net worth (${fx.base})`), h("div.net", money(nw.net)),
      h("div.kpis", kpi("Assets", money(nw.assets), { tone: "in" }), kpi("Investments", money(nw.investments)), kpi("Debts", money(-nw.debts), { tone: nw.debts < 0 ? "out" : "" }), kpi("Cash & bank", money(nw.liquid))),
      fx.date ? h("small.muted", `Other currencies at ${fx.source} rates, ${fx.date}.`) : null),
    live.length ? null : h("div.empty", h("span.big", "🏦"), "Add bank accounts in any currency, e-wallets, cards, loans and your EPF / CPF / BPJS. Transactions linked to them keep the balances up to date."),
    group("Cash, bank & e-wallets", live.filter((a) => ["bank", "cash", "ewallet"].includes(a.type))),
    group("Savings for the future", live.filter((a) => ["investment", "retirement", "property", "other"].includes(a.type))),
    group("Cards & loans", live.filter(isLiability)),
    nw.investments ? h("section.card.mini", { onclick: () => ctx.go("invest") }, h("small", "Investments (from Investments)"), h("b", money(nw.investments))) : null,
    archived.length ? h("details.card", h("summary", `Archived (${archived.length})`), h("ul.list", archived.map((a) => h("li", h("div.grow", a.name), h("button.btn.small.ghost", { onclick: () => accountForm(m, a) }, "Edit"))))) : null,
    h("small.muted.center", { style: { display: "block" } }, "Accounts are private to you."),
    h("button.fab", { onclick: () => accountForm(m), "aria-label": "Add account" }, "+"));
}
