// life/money/accounts — everything you own and owe in one place: cash and
// bank accounts, investments and debts, adding up to net worth. Investments
// and debts are managed in their own sections; this page links to them.
import { h, money, sheet } from "../../core.js";
import { ACCOUNT_TYPES, accountBalance, netWorth, isLiability, curOf, fx, toBase, hasRate, portfolio, ASSETS, inView, canEdit, ownerPill, viewLabel } from "./shared.js";
import { accountForm, adjustBalance } from "./forms.js";
import { debtInfo, LOAN_KINDS, loanLead } from "./debts.js";
import { assetsCard } from "./assets.js";
import { importSheet } from "./import.js";
import { autoAddSheet, autoStatus } from "./autoadd.js";
import { lastSynced } from "./syncpill.js";
import { relinkPrompt } from "./institutions.js";
import { card, list, row, glyph, disclosure, button } from "../../ui/kit.js";
import { accountLead, leadIcon } from "./typeicons.js";

export function accounts(m, state, draw, ctx) {
  const all = m.account.filter((a) => inView(a));
  const live = all.filter((a) => !a.archived), archived = all.filter((a) => a.archived);
  const nw = netWorth(m);
  const pf = portfolio(m);
  // Amount on the right: in its own currency, with the base-currency value under it.
  const amount = (value, cur, { owe = false } = {}) => ({
    value: owe ? `owe ${money(value, cur)}` : money(value, cur), tone: owe || value < 0 ? "out" : null,
    valueSub: cur !== fx.base ? (hasRate(cur) ? `≈ ${money(toBase(value, cur))}` : "no rate") : null,
  });

  const accountRow = (a) => {
    const b = accountBalance(m, a), cur = curOf(a), [, label] = ACCOUNT_TYPES[a.type] || ["", "Other"];
    const sub = [label, a.institution, a.rate ? `${a.rate}% a year` : null, lastSynced(a)].filter(Boolean).join(" · ");
    return row({ ...accountLead(a), title: a.name, badge: ownerPill(a), sub, ...amount(b, cur), onclick: () => accountActions(a) });
  };
  const accountActions = (a) => sheet(a.name, (close) => h("div.stack",
    ownerPill(a),
    button("See its transactions", () => { close(); state.f = { q: "", type: "all", who: "all", cat: "", account: String(a.id), tag: "", all: true }; ctx.go("tx"); }, { icon: "receipt", kind: "", small: false, block: true }),
    canEdit(a) ? button("Import a statement (CSV, Excel, PDF)", () => { close(); importSheet(m, a.id); }, { icon: "download", small: false, block: true }) : null,
    canEdit(a) ? button("Find its transfers saved as spending or income", () => { close(); relinkPrompt(a, { quiet: false }); }, { icon: "chain", small: false, block: true }) : null,
    canEdit(a) ? button("Update the balance to match the bank", () => { close(); adjustBalance(m, a); }, { icon: "scale", small: false, block: true }) : null,
    canEdit(a) ? button("Edit, share or archive", () => { close(); accountForm(m, a); }, { icon: "edit", small: false, block: true }) : h("small.muted", "View only: it's theirs to update.")));

  const cash = live.filter((a) => !isLiability(a) && ["bank", "cash", "ewallet"].includes(a.type));
  const otherAssets = live.filter((a) => !isLiability(a) && !["bank", "cash", "ewallet"].includes(a.type));
  const debts = live.filter(isLiability).map((a) => debtInfo(m, a)).filter((d) => d.owed > 0.005);
  const cashTotal = cash.reduce((s, a) => s + toBase(accountBalance(m, a), curOf(a)), 0);
  const otherTotal = otherAssets.reduce((s, a) => s + toBase(accountBalance(m, a), curOf(a)), 0);
  const jump = (id) => () => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  const split = (icon, label, value, onclick, neg = false) => h("button" + (neg ? ".neg" : ""), { type: "button", onclick }, h("small", glyph(icon), " ", label), h("b", value));
  ctx.setAction?.({ label: "Add account", onclick: () => accountForm(m) });

  return h("div",
    card({ cls: "networth" },
      h("small", `Net worth · ${viewLabel()} (${fx.base})`), h("div.net" + (nw.net < 0 ? ".neg" : ""), money(nw.net)),
      h("div.nw-split",
        split("bank", "Cash & bank", money(cashTotal), jump("acc-cash")),
        split("trending", "Investments", money(pf.value), () => ctx.go("invest")),
        split("home", "Things you own", money(nw.things), jump("acc-things")),
        otherTotal ? split("grid", "Other assets", money(otherTotal), jump("acc-other")) : null,
        split("chain", "Debts", `−${money(-nw.debts)}`, () => ctx.go("debts"), true)),
      fx.date ? h("small.muted", `Other currencies at ${fx.source} rates, ${fx.date}.`) : null),

    autoCard(m, ctx),

    card({ id: "acc-cash", title: "Cash, bank & e-wallets", icon: "bank" },
      cash.length ? list(cash.map(accountRow)) : h("p.muted", "Add your bank accounts, e-wallets and cash in any currency. Transactions linked to them keep the balances right.")),

    card({ title: "Investments", icon: "trending", action: { label: "Open", onclick: () => ctx.go("invest") } },
      pf.rows.length ? list([...pf.rows].sort((a, b) => toBase(b.p.value, b.cur) - toBase(a.p.value, a.cur)).map(({ hd, p, cur }) =>
        row({ ...leadIcon("trending", ASSETS[hd.asset]?.[0]), title: hd.name, badge: ownerPill(hd), sub: [ASSETS[hd.asset]?.[1], hd.platform].filter(Boolean).join(" · "), ...amount(p.value, cur), onclick: () => ctx.go("invest") })))
        : h("p.muted", "EPF, fixed deposits, shares, funds and broker accounts go in Investments.")),

    assetsCard(m, ctx),

    otherAssets.length ? card({ id: "acc-other", title: "Other assets", icon: "grid" },
      list(otherAssets.map(accountRow)),
      otherAssets.some((a) => ["investment", "retirement"].includes(a.type))
        ? h("small.muted", "Tip: EPF and investment accounts track better in Investments (interest, contributions, gains). Add them there and archive the account here, so they aren't counted twice.") : null) : null,

    card({ title: "Debts", icon: "chain", action: { label: "Open", onclick: () => ctx.go("debts") } },
      debts.length ? list(debts.map((d) => row({ ...(d.a.emoji ? { emoji: d.a.emoji } : loanLead(d.kind)), title: d.a.name, badge: ownerPill(d.a),
        sub: [LOAN_KINDS[d.kind]?.[1], d.rate ? `${d.rate.toFixed(2)}%` : null].filter(Boolean).join(" · "), ...amount(d.owed, d.cur, { owe: true }), onclick: () => ctx.go("debts") })))
        : h("p.muted", "No debts. Loans and cards go in Debts.")),

    archived.length ? disclosure(`Archived (${archived.length})`, { icon: "clock" },
      list(archived.map((a) => row({ ...accountLead(a), title: a.name, chevron: true, onclick: () => accountForm(m, a) })))) : null,
    h("small.muted.center", { style: { display: "block" } }, "Accounts are private to you."));
}

// Automatic transactions: on or off, and how many it has added.
function autoCard(m, ctx) {
  const sub = h("span", "Add what you spend from bank, card & e-wallet alerts");
  const r = row({ icon: "sparkle", title: "Auto-Sync ⚡", sub, chevron: true, onclick: () => (ctx?.go ? ctx.go("sync") : autoAddSheet(m)) });
  autoStatus().then((st) => {
    if (st?.on) sub.textContent = `On · ${st.count ? `${st.count} added so far` : "waiting for the first alert"}`;
  });
  return card({ cls: "auto-card" }, list([r]));
}
