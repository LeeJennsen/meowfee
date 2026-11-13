// life/money/accounts — everything you own and owe in one place: cash and
// bank accounts, investments and debts, adding up to net worth. Investments
// and debts are managed in their own sections; this page links to them.
import { h, money, sheet } from "../../core.js";
import { mine } from "../common.js";
import { ACCOUNT_TYPES, accountBalance, netWorth, isLiability, kpi, curOf, fx, toBase, hasRate, debtOwed, portfolio, ASSETS, inView, canEdit, ownerPill, viewLabel } from "./shared.js";
import { accountForm, adjustBalance } from "./forms.js";
import { debtInfo, LOAN_KINDS } from "./debts.js";
import { assetsCard } from "./assets.js";
import { importSheet } from "./import.js";

export function accounts(m, state, draw, ctx) {
  const all = m.account.filter((a) => inView(a));
  const live = all.filter((a) => !a.archived), archived = all.filter((a) => a.archived);
  const nw = netWorth(m);
  const pf = portfolio(m);
  const amountCell = (value, cur, { owe = false } = {}) => h("div.acc-r",
    h("b.tx-amt" + (owe ? ".out" : value < 0 ? ".out" : ""), owe ? `owe ${money(value, cur)}` : money(value, cur)),
    cur !== fx.base ? h("small.muted", hasRate(cur) ? `≈ ${money(toBase(value, cur))}` : "no rate") : null);

  const accountRow = (a) => {
    const b = accountBalance(m, a), cur = curOf(a), [emoji, label] = ACCOUNT_TYPES[a.type] || ["📦", "Other"];
    const sub = [label, a.institution, a.rate ? `${a.rate}% a year` : null].filter(Boolean).join(" · ");
    return h("li.tx", { tabindex: 0, onclick: () => accountActions(a) }, h("span.tx-i", a.emoji || emoji), h("div.grow", h("b", a.name), " ", ownerPill(a), h("br"), h("small.muted", sub)), amountCell(b, cur));
  };
  const accountActions = (a) => sheet(a.name, (close) => h("div.stack",
    ownerPill(a),
    h("button.btn.block", { onclick: () => { close(); state.f = { q: "", type: "all", who: "all", cat: "", account: String(a.id), tag: "", all: true }; ctx.go("tx"); } }, "🧾 See its transactions"),
    canEdit(a) ? h("button.btn.ghost.block", { onclick: () => { close(); importSheet(m, a.id); } }, "📥 Import a statement (CSV, Excel, PDF)") : null,
    canEdit(a) ? h("button.btn.ghost.block", { onclick: () => { close(); adjustBalance(m, a); } }, "⚖️ Update the balance to match the bank") : null,
    canEdit(a) ? h("button.btn.ghost.block", { onclick: () => { close(); accountForm(m, a); } }, "✎ Edit, share or archive") : h("small.muted", "View only: it's theirs to update.")));

  const cash = live.filter((a) => !isLiability(a) && ["bank", "cash", "ewallet"].includes(a.type));
  const otherAssets = live.filter((a) => !isLiability(a) && !["bank", "cash", "ewallet"].includes(a.type));
  const debts = live.filter(isLiability).map((a) => debtInfo(m, a)).filter((d) => d.owed > 0.005);
  const cashTotal = cash.reduce((s, a) => s + toBase(accountBalance(m, a), curOf(a)), 0);
  const otherTotal = otherAssets.reduce((s, a) => s + toBase(accountBalance(m, a), curOf(a)), 0);

  return h("div",
    h("section.card.networth",
      h("small", `Net worth · ${viewLabel()} (${fx.base})`), h("div.net" + (nw.net < 0 ? ".neg" : ""), money(nw.net)),
      h("div.nw-split",
        h("button", { onclick: () => document.getElementById("acc-cash")?.scrollIntoView({ behavior: "smooth" }) }, h("small", "🏦 Cash & bank"), h("b", money(cashTotal))),
        h("button", { onclick: () => ctx.go("invest") }, h("small", "📈 Investments"), h("b", money(pf.value))),
        h("button", { onclick: () => document.getElementById("acc-things")?.scrollIntoView({ behavior: "smooth" }) }, h("small", "🏡 Things you own"), h("b", money(nw.things))),
        otherTotal ? h("button", { onclick: () => document.getElementById("acc-other")?.scrollIntoView({ behavior: "smooth" }) }, h("small", "📦 Other assets"), h("b", money(otherTotal))) : null,
        h("button.neg", { onclick: () => ctx.go("debts") }, h("small", "⛓️ Debts"), h("b", `−${money(-nw.debts)}`))),
      fx.date ? h("small.muted", `Other currencies at ${fx.source} rates, ${fx.date}.`) : null),

    h("section.card", { id: "acc-cash" }, h("div.row.between", h("h3", "🏦 Cash, bank & e-wallets"), h("button.btn.small", { onclick: () => accountForm(m) }, "+ Add")),
      cash.length ? h("ul.list", cash.map(accountRow)) : h("p.muted", "Add your bank accounts, e-wallets and cash in any currency. Transactions linked to them keep the balances right.")),

    h("section.card", h("div.row.between", h("h3", "📈 Investments"), h("button.btn.small.ghost", { onclick: () => ctx.go("invest") }, "Open")),
      pf.rows.length ? h("ul.list", [...pf.rows].sort((a, b) => toBase(b.p.value, b.cur) - toBase(a.p.value, a.cur)).map(({ hd, p, cur }) =>
        h("li.tx", { tabindex: 0, onclick: () => ctx.go("invest") }, h("span.tx-i", ASSETS[hd.asset]?.[0] || "📈"),
          h("div.grow", h("b", hd.name), " ", ownerPill(hd), h("br"), h("small.muted", [ASSETS[hd.asset]?.[1], hd.platform].filter(Boolean).join(" · "))), amountCell(p.value, cur))))
        : h("p.muted", "EPF, fixed deposits, shares, funds and broker accounts go in Investments.")),

    assetsCard(m, ctx),

    otherAssets.length ? h("section.card", { id: "acc-other" }, h("h3", "📦 Other assets"),
      h("ul.list", otherAssets.map(accountRow)),
      otherAssets.some((a) => ["investment", "retirement"].includes(a.type))
        ? h("small.muted", "Tip: EPF and investment accounts track better in Investments (interest, contributions, gains). Add them there and archive the account here, so they aren't counted twice.") : null) : null,

    h("section.card", h("div.row.between", h("h3", "⛓️ Debts"), h("button.btn.small.ghost", { onclick: () => ctx.go("debts") }, "Open")),
      debts.length ? h("ul.list", debts.map((d) => h("li.tx", { tabindex: 0, onclick: () => ctx.go("debts") },
        h("span.tx-i", d.a.emoji || LOAN_KINDS[d.kind]?.[0] || "🧾"),
        h("div.grow", h("b", d.a.name), " ", ownerPill(d.a), h("br"), h("small.muted", [LOAN_KINDS[d.kind]?.[1], d.rate ? `${d.rate.toFixed(2)}%` : null].filter(Boolean).join(" · "))),
        amountCell(d.owed, d.cur, { owe: true }))))
        : h("p.muted", "No debts. Loans and cards go in Debts.")),

    archived.length ? h("details.card", h("summary", `Archived (${archived.length})`), h("ul.list", archived.map((a) => h("li", h("div.grow", a.name), h("button.btn.small.ghost", { onclick: () => accountForm(m, a) }, "Edit"))))) : null,
    h("small.muted.center", { style: { display: "block" } }, "Accounts are private to you."));
}
