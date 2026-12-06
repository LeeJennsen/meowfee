// life/money/setaside — automatic transfers: "every payday, move RM500 to the
// joint education account", "25% of my salary to the home-loan account", or
// on a set date. The server posts them together with the income they follow,
// once, so balances, goals and debts all move on their own.
import { h, store, money, formSheet, toast, fail, confirmBox, dayKey, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import { partnersTx, viewRecurring } from "./viewonly.js";
import { ACCOUNT_TYPES, isLiability, canEdit, linkPrivate, fx, currencyOptions, curOf, setAsideAmount, paydayOf, nextRun, monthlyCost,
  isAutoTransfer, earnedByMe } from "./shared.js";
import { card, list as klist, row as krow, kicon, glyph } from "../../ui/kit.js";
import { addItem, removeItem, saveItem } from "../../ui/items.js";

// Common reasons to set money aside, each with a sensible name.
export const PURPOSES = [
  ["education", "🎓", "Children's education"],
  ["home", "🏠", "Home loan repayment"],
  ["emergency", "🛟", "Emergency fund"],
  ["household", "💞", "Shared household"],
  ["retirement", "🧓", "Retirement"],
  ["travel", "✈️", "Travel"],
  ["other", "📦", "Something else"],
];
const purposeOf = (r) => PURPOSES.find(([k]) => k === r.purpose) || PURPOSES[PURPOSES.length - 1];
const PURPOSE_ICON = { education: "doc", home: "home", emergency: "alert", household: "heart", retirement: "clock", travel: "compass", other: "repeat" };
// An account's name for a row (no emoji: the row has its own icon).
const plainName = (a) => (a ? `${a.name}${a.joint ? " (ours)" : mine(a) ? "" : ` (${partnerName()}'s)`}` : "an account outside Meowfee");
const partnerName = () => store.partner?.display_name || "Partner";
const accName = (a) => (a ? `${a.emoji || ACCOUNT_TYPES[a.type]?.[0] || "🏦"} ${a.name}${a.joint ? " (ours)" : mine(a) ? "" : ` (${partnerName()}'s)`}` : "an account outside Meowfee");

// From: accounts I can move money out of. To: mine and joint ones, loans and cards too
// (never the partner's own: their accounts are view-only).
const fromAccounts = (m) => m.account.filter((a) => canEdit(a) && !a.archived && !isLiability(a));
const toAccounts = (m) => m.account.filter((a) => canEdit(a) && !a.archived);
// Incomes a transfer can follow: repeating income either of us can see.
const incomes = (m) => m.recurring.filter((r) => r.type === "income" && r.active !== false && (mine(r) || !r.private));
const incomeLabel = (r) => `${r.title} (${earnedByMe(r) ? "yours" : `${partnerName()}'s`}) · ${money(r.amount, r.currency || fx.base)}${r.next ? ` · next ${dateLabel(r.next)}` : ""}`;

// "RM500 · 25% of Salary · on payday" for a list row.
export function describe(m, r) {
  const inc = paydayOf(m, r), { amount, currency } = setAsideAmount(m, r);
  const how = r.percent ? `${r.percent}% of ${inc?.title || "pay"} (${money(amount, currency)})` : money(amount, currency);
  const when = r.after ? (inc ? `every ${inc.title} payday` : "its income was deleted") : `${{ weekly: "weekly", monthly: "monthly", quarterly: "every 3 months", yearly: "yearly" }[r.every] || "monthly"}`;
  return { how, when, amount, currency };
}

export function setAsideCard(m) {
  const list = m.recurring.filter((r) => isAutoTransfer(r) && (mine(r) || !r.private));
  const live = list.filter((r) => r.active !== false && (!r.after || paydayOf(m, r)));
  const total = live.reduce((t, r) => t + monthlyCost(r, m), 0);
  const row = (r) => {
    const from = m.account.find((a) => a.id === r.account), to = m.account.find((a) => a.id === r.to_account);
    const goal = m.goal.find((g) => g.id === r.goal);
    const { when, amount, currency } = describe(m, r), nxt = nextRun(m, r), broken = r.after && !paydayOf(m, r);
    const nextText = !nxt ? null : nxt < dayKey() ? "runs when the pay is recorded" : `next ${dateLabel(nxt)}`;
    const [, emoji] = purposeOf(r);
    return krow({
      lead: kicon(PURPOSE_ICON[r.purpose] || "repeat", { emoji }), title: r.title, badge: r.private ? glyph("lock", { label: "Private" }) : null,
      sub: [h("span", [when, r.active === false ? "paused" : broken ? "its income was deleted: edit it" : nextText].filter(Boolean).join(" · ")), h("br"),
        h("span", `${plainName(from)} → ${plainName(to)}${goal ? ` · ${goal.title}` : ""}${to && isLiability(to) ? " · pays the loan down" : ""}`)],
      value: money(amount, currency), tone: "muted", valueSub: r.percent ? `${r.percent}% of pay` : null,
      onclick: () => setAsideForm(m, r), cls: r.active === false || broken ? "off" : null,
    });
  };
  return card({ id: "set-aside", title: "Auto-transfers", icon: "repeat", action: { label: "Add", icon: "add", onclick: () => setAsideForm(m) } },
    list.length ? [
      klist(list.map(row)),
      h("div.row.between", { style: { marginTop: "6px" } }, h("small.muted", "Set aside a month"), h("b", money(total))),
    ] : h("p.muted", "Move part of each paycheck automatically: to a shared account for the children's education, to the account your home loan is paid from, or to savings. It happens on payday, as soon as the salary is recorded."));
}

export function setAsideForm(m, r = {}, preset = {}) {
  r = { ...preset, ...r };
  if (partnersTx(r)) return viewRecurring(m, r);
  const from = fromAccounts(m), to = toAccounts(m), incs = incomes(m);
  if (!from.length || to.length < 2) return toast("Add the two accounts first (in Accounts): where the money comes from and where it goes");
  const goals = m.goal.filter((g) => !g.done || g.id === r.goal);
  const when = r.when || (r.id ? (r.after ? "payday" : "date") : incs.length ? "payday" : "date");
  const how = r.how || (r.percent ? "percent" : "fixed");
  const ref = {};
  // Re-open with the current answers kept, when a choice changes the fields.
  const reopen = (inputs, change) => {
    const keep = {};
    for (const [k, el] of Object.entries(inputs)) keep[k] = el.type === "checkbox" ? el.checked : el.dataset?.value ?? el.value;
    const merged = { ...r, ...keep, ...change };
    for (const k of ["account", "to_account", "goal", "after"]) merged[k] = merged[k] === "" || merged[k] == null ? null : Number(merged[k]);
    for (const k of ["amount", "percent"]) merged[k] = merged[k] === "" || merged[k] == null ? null : Number(merged[k]);
    ref.close?.(); setAsideForm(m, merged);
  };
  const fields = [
    { name: "purpose", label: "What it's for", type: "chips", value: r.purpose || "other", options: PURPOSES.map(([k, e, l]) => [k, `${e} ${l}`]),
      onPick: (v, inputs) => { const t = inputs.title; const known = PURPOSES.some(([, , l]) => l === t.value); if (!t.value || known) t.value = PURPOSES.find(([k]) => k === v)[2]; } },
    { name: "title", label: "Name", value: r.title || "", required: true, placeholder: "Children's education" },
    { name: "account", label: "From", type: "select", value: r.account ?? "", options: from.map((a) => [a.id, accName(a)]) },
    { name: "to_account", label: "To", type: "select", value: r.to_account ?? "", options: to.map((a) => [a.id, `${accName(a)}${isLiability(a) ? " · loan/card" : ""}`]),
      hint: "A loan or card account is paid down. Joint accounts and your partner's visible accounts are listed too." },
    { name: "when", label: "When", type: "chips", value: when, options: [["payday", "💰 On payday"], ["date", "📅 On a set date"]], onPick: (v, inputs) => v !== when && reopen(inputs, { when: v }) },
  ];
  if (when === "payday") {
    fields.push(incs.length
      ? { name: "after", label: "Which pay", type: "select", value: r.after ?? incs[0].id, options: incs.map((x) => [x.id, incomeLabel(x)]),
        hint: "It runs the moment this income is recorded, automatically or when you tap Received." }
      : { type: "section", label: "No repeating income yet: add your salary under Bills → Repeating income, or pick “On a set date”." });
    fields.push({ name: "how", label: "How much", type: "chips", value: how, options: [["fixed", "Fixed amount"], ["percent", "% of the pay"]], onPick: (v, inputs) => v !== how && reopen(inputs, { how: v }) });
  }
  if (when === "payday" && how === "percent") {
    fields.push({ name: "percent", label: "Percent of the pay", type: "number", value: r.percent ?? "", min: 0.1, max: 100, step: "0.1", inputmode: "decimal",
      hint: "Worked out from each payment's actual amount, in the pay's currency." });
  } else {
    fields.push({ name: "amount", label: "Amount", type: "number", value: r.amount ?? "", inputmode: "decimal", min: 0 });
    fields.push({ name: "currency", label: "Currency", type: "select", value: r.currency || curOf(m.account.find((a) => a.id === r.account)) || fx.base, options: currencyOptions() });
  }
  if (when === "date") {
    fields.push({ name: "every", label: "How often", type: "select", value: r.every || "monthly", options: [["weekly", "Every week"], ["monthly", "Every month"], ["quarterly", "Every 3 months"], ["yearly", "Every year"]] });
    fields.push({ name: "next", label: "First transfer", type: "date", value: r.next || dayKey(), required: true });
  }
  fields.push({ name: "until", label: "Stop on (optional)", type: "date", value: r.until || "", hint: "e.g. when the loan is paid off or the child starts university." });
  if (goals.length) fields.push({ name: "goal", label: "Counts towards a goal (optional)", type: "select", value: r.goal ?? "", options: [["", "No goal"], ...goals.map((g) => [g.id, `${g.emoji || "🎯"} ${g.title}`])] });
  if (r.id) fields.push({ name: "active", label: "Active", type: "checkbox", value: r.active !== false });
  fields.push({ name: "private", label: "Only I can see this", type: "checkbox", value: !!r.private });

  ref.close = formSheet(r.id ? `Edit ${r.title}` : "Set up an auto-transfer", fields, async (d) => {
    const n = (v) => (v === "" || v == null ? null : Number(v));
    const out = { type: "transfer", purpose: d.purpose || "other", title: d.title, account: n(d.account), to_account: n(d.to_account),
      until: d.until || null, goal: n(d.goal), cat: "Savings", split: "mine", auto: true, active: r.id ? d.active : true };
    if (!out.account || !out.to_account) { toast("Pick both accounts"); return false; }
    if (out.account === out.to_account) { toast("Pick two different accounts"); return false; }
    if (when === "payday") {
      const inc = incs.find((x) => x.id === n(d.after));
      if (!inc) { toast("Pick the pay it follows, or choose “On a set date”"); return false; }
      Object.assign(out, { after: inc.id, every: inc.every || "monthly", next: inc.next || dayKey() });
      if (how === "percent") {
        const p = n(d.percent);
        if (!(p > 0 && p <= 100)) { toast("Enter a percentage between 0 and 100"); return false; }
        Object.assign(out, { percent: p, amount: Math.round((inc.amount || 0) * p) / 100, currency: inc.currency || fx.base });
      } else Object.assign(out, { percent: null });
    } else Object.assign(out, { after: null, percent: null, every: d.every || "monthly", next: d.next || dayKey() });
    if (!(how === "percent" && when === "payday")) {
      const amt = n(d.amount);
      if (!(amt > 0)) { toast("Enter an amount above zero"); return false; }
      Object.assign(out, { amount: amt, currency: d.currency || fx.base });
    }
    if (out.until && out.until < out.next) { toast("The stop date is before the first transfer"); return false; }
    // Already counted: if the goal tracks the destination account, its balance
    // includes these transfers, so tagging them too would count them twice.
    const g = m.goal.find((x) => x.id === out.goal);
    if (g && (g.accounts || []).includes(out.to_account)) out.goal = null;
    // On a shared or visible account it has to be visible to both of you.
    out.private = !!d.private && linkPrivate(m, [out.account, out.to_account], true);
    if (d.private && !out.private) toast("Shown to both of you: it uses an account you share");
    r.id ? await saveItem("recurring", r.id, out) : await addItem("recurring", out);
    toast(r.id ? "Saved" : when === "payday" ? "Set: it runs every payday" : `Set: first transfer ${dateLabel(out.next)}`);
  }, { submit: r.id ? "Save" : "Set it up", extra: r.id && mine(r) ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => {
    if (await confirmBox(`Stop and delete ${r.title}? Transfers already made stay.`, { danger: true, ok: "Delete" })) { await removeItem("recurring", r.id).catch(fail); close(); }
  } }, "Delete") : null });
}

