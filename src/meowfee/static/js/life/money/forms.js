// life/money/forms — every add/edit sheet for money.
import { h, store, toast, fail, sheet, formSheet, confirmBox, dayKey, dateLabel, burst, money } from "../../core.js";
import { services } from "../../application/services.js";
import { mine } from "../common.js";
import { rulesSheet } from "./rules.js";
import { segmented, kicon, glyph } from "../../ui/kit.js";
import { setAsideForm } from "./setaside.js";
import { partnersTx, partnersThing, viewTransaction, viewRecurring, viewAccount, viewGoal } from "./viewonly.js";
import { instPicker, relinkPrompt } from "./institutions.js";
import { countries, ruleState, suggestRelief } from "./shared.js";
import {
  ACCOUNT_TYPES,
  FEE_TYPES,
  CURRENCIES,
  MANUAL_ONLY,
  categories,
  cfgOf,
  saveCfg,
  isLiability,
  accountBalance,
  addPeriod,
  currencyOptions,
  fx,
  curOf,
  missingRates,
  canEdit,
  sharingOf,
  sharingFields,
  sharingField,
  applySharing,
  linkPrivate,
  revealLinked,
} from "./shared.js";
import { addItem, removeItem, saveItem } from "../../ui/items.js";

const delBtn = (label, kind, id, close, msg) => h("button.btn.line.block", {
  type: "button", style: { marginBottom: "10px" },
  onclick: async () => { if (!msg || await confirmBox(msg, { danger: true, ok: "Delete" })) { await removeItem(kind, id).catch(fail); close(); } },
}, label);

// Accounts I can move money in or out of: mine and joint ones.
const myAccounts = (m) => m.account.filter((a) => canEdit(a) && !a.archived);
const accLabel = (a) => `${a.emoji || ACCOUNT_TYPES[a.type]?.[0] || ""} ${a.name}${a.joint ? " (ours)" : mine(a) ? "" : ` (${store.partner?.display_name || "partner"}'s)`}`;
const accountOptions = (m, none = "No account") => [["", none], ...myAccounts(m).map((a) => [a.id, accLabel(a)])];
// Income lands only in my own or joint accounts: the partner's accounts are
// theirs alone to record into (the server refuses it too).
const incomeAccountOptions = (m, earner = "me") => {
  const own = myAccounts(m).filter((a) => !isLiability(a));
  const list = earner === "partner" ? [...own.filter((a) => a.joint), ...own.filter((a) => !a.joint)] : own;
  return [["", "No account"], ...list.map((a) => [a.id, accLabel(a)])];
};
// "Whose income is this?": me, or my partner (recorded on their behalf).
// Picking whose it is re-orders the accounts and moves to one of theirs.
const earnerField = (x, m) => (store.partner ? { name: "earner", label: "Whose income", type: "chips",
  value: x.id ? (x.earner === "partner" ? (mine(x) ? "partner" : "me") : mine(x) ? "me" : "partner") : x.earner || "me",
  options: [["me", "Mine"], ["partner", `${(store.partner?.display_name ?? "your partner")}'s`]],
  onPick: (v, inputs) => {
    const sel = inputs.account; if (!sel) return;
    const opts = incomeAccountOptions(m, v);
    const cur = m.account.find((a) => String(a.id) === sel.value);
    // Keep a joint account or one of the earner's own; otherwise move to their first.
    const fits = cur ? cur.joint || (v === "me") === mine(cur) : v === "me";
    const pick = fits ? sel.value : String(opts[1]?.[0] ?? "");
    sel.replaceChildren(...opts.map(([val, l]) => h("option", { value: val, selected: String(val) === pick }, l)));
    sel.value = pick;
  } } : null);
// The form speaks from the viewer's side; saved relative to the author.
const earnerOut = (d, x) => {
  if (!d.earner) return null;
  const authorIsMe = !x.id || mine(x);
  const meEarned = d.earner === "me";
  return (authorIsMe ? meEarned : !meEarned) ? null : "partner";
};
const num = (v) => (v === "" || v == null ? null : Number(v));

// ── transactions ───────────────────────────────────────────────────────────
// A new transaction defaults to its account's currency, else the base currency.
function defaultTxCurrency(m, accountId) {
  const a = m.account.find((x) => x.id === accountId);
  return a ? curOf(a) : fx.base;
}
export function transactionForm(m, x = {}, preset = {}) {
  if (partnersTx(x)) return viewTransaction(m, x);
  x = { ...preset, ...x };
  const type = x.type || "expense";
  const cats = categories(m, type === "income" ? "income" : "expense");
  const custom = cfgOf(m).fields || [];
  const goals = m.goal.filter((g) => !g.done);
  const fields = [
    { name: "type", label: "Type", type: "chips", value: type, options: [["expense", "Spending"], ["income", "Income"], ["transfer", "Transfer"]],
      onPick: (v) => { if (v !== type) { closeRef.close?.(); transactionForm(m, { ...x, type: v, id: x.id }); } } },
    { name: "amount", label: "Amount", type: "number", value: x.amount ?? "", required: true, inputmode: "decimal", min: 0 },
    { name: "currency", label: "Currency", type: "select", value: x.currency || defaultTxCurrency(m, x.account), options: currencyOptions() },
    { name: "title", label: type === "transfer" ? "Note" : "What for", value: x.title || "", placeholder: type === "income" ? "November salary" : type === "transfer" ? "Move to savings" : "Lunch, groceries…" },
  ];
  if (type !== "transfer") fields.push({ name: "cat", label: "Category", type: "chips", value: x.cat || cats[0]?.name, options: cats.map((c) => [c.name, `${c.emoji} ${c.name}`]) });
  if (type === "expense") fields.push({ name: "fee_type", label: "Is this a fee or charge?", type: "select", value: x.fee_type || "", options: [["", "No"], ...FEE_TYPES] });
  // Spending you can claim as Malaysian tax relief (keep the receipt).
  const reliefs = (ruleState.catalogue.MY || []).filter((r) => r.kind === "amount");
  if (type === "expense" && reliefs.length && (m.salary.some((s) => mine(s) && (s.country || "MY") === "MY") || x.relief)) {
    const hint = suggestRelief(x);
    fields.push({ name: "relief", label: "Counts towards a tax relief (LHDN)", type: "select", value: x.relief ?? "",
      options: [["", "No"], ...reliefs.map((r) => [r.key, `${r.label} (max ${money(r.cap, "MYR")})`])],
      hint: hint && !x.relief ? `Looks like it could be: ${reliefs.find((r) => r.key === hint)?.label}. Keep the receipt.` : "Keep the receipt or invoice in case LHDN asks." });
  }
  if (type === "income" && store.partner) fields.push(earnerField(x, m));
  fields.push({ name: "account", label: type === "transfer" ? "From account" : type === "income" ? "Paid into" : "Paid from", type: "select", value: x.account ?? "",
    options: type === "income" ? incomeAccountOptions(m, x.earner === "partner" && (!x.id || mine(x)) ? "partner" : "me") : accountOptions(m) });
  if (type === "transfer") fields.push({ name: "to_account", label: "To account", type: "select", value: x.to_account ?? "", options: accountOptions(m, "Outside Meowfee") });
  if (type !== "income" && goals.length) fields.push({ name: "goal", label: "Counts towards a goal", type: "select", value: x.goal ?? "", options: [["", "No goal"], ...goals.map((g) => [g.id, `${g.emoji || "🎯"} ${g.title}`])] });
  if (type === "expense") fields.push({ name: "split", label: "Who it's for", type: "select", value: x.split || "mine", options: [["mine", "Just me"], ["shared", "Shared 50/50"], ["for_partner", `I paid for ${store.partner?.display_name}`]] });
  fields.push({ name: "date", label: "Date", type: "date", value: x.date || dayKey() });
  fields.push({ name: "tags", label: "Tags (comma separated)", value: (x.tags || []).join(", "), placeholder: "work, claimable, trip-japan" });
  if (custom.length) fields.push({ type: "section", label: "Your fields" });
  for (const f of custom) {
    const v = x.fields?.[f.key];
    if (f.type === "select") fields.push({ name: `f:${f.key}`, label: f.key, type: "select", value: v ?? "", options: ["", ...(f.options || [])] });
    else if (f.type === "checkbox") fields.push({ name: `f:${f.key}`, label: f.key, type: "checkbox", value: !!v });
    else fields.push({ name: `f:${f.key}`, label: f.key, type: f.type === "number" ? "number" : f.type === "date" ? "date" : "text", value: v ?? "" });
  }
  fields.push({ name: "note", label: "Note", value: x.note || "" });
  // Repeating: set it when adding, and change or stop it when editing. A
  // transaction made by an auto-transfer is managed from that auto-transfer.
  const rec = x.recurring ? m.recurring.find((r) => r.id === x.recurring) || null : null;
  const recEditable = rec && (mine(rec) || !rec.private);
  const autoMade = rec && rec.type === "transfer" && (rec.after || rec.purpose);
  if (autoMade) {
    const inc = rec.after ? m.recurring.find((r) => r.id === rec.after) : null;
    fields.push({ type: "section", label: `Made by the auto-transfer “${rec.title}”${inc ? `, on ${inc.title} payday` : ""}` });
  } else if (!x.id || !rec || recEditable) {
    fields.push({ type: "section", label: "Repeats" });
    fields.push({ name: "repeat", label: rec && rec.active !== false && rec.next ? `Repeats · next ${dateLabel(rec.next)}` : "Repeats", type: "select",
      value: rec && rec.active !== false ? rec.every || "monthly" : "",
      options: [["", rec ? "Stop repeating" : "Doesn't repeat"], ["weekly", "Every week"], ["monthly", "Every month"], ["quarterly", "Every 3 months"], ["yearly", "Every year"]] });
    if (type === "income") fields.push({ name: "ask_first", label: "Ask me before adding each payment (pay can come early or late)", type: "checkbox", value: rec ? rec.auto === false : true });
    if (rec) fields.push({ name: "apply_future", label: "Also use these changes for the next ones (name, amount, account, category)", type: "checkbox", value: true });
  } else {
    fields.push({ type: "section", label: "Repeats: only the person who set it up can change it" });
  }
  fields.push({ name: "private", label: "Only I can see this", type: "checkbox", value: x.private });

  const closeRef = {};
  closeRef.close = formSheet(x.id ? "Edit transaction" : "Add a transaction", fields, async (d) => {
    // On a shared or visible account the transaction has to be visible too.
    const forced = d.private && !linkPrivate(m, [d.account, d.to_account], true);
    if (forced) toast("Shown to both of you: it's on an account you share");
    const out = { type: d.type || type, amount: d.amount, title: d.title, date: d.date, note: d.note, private: d.private && !forced,
      tags: (d.tags || "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 10),
      fields: {}, account: num(d.account), to_account: num(d.to_account), goal: num(d.goal), cat: d.cat || (type === "transfer" ? "Savings" : null),
      currency: d.currency || fx.base, fee_type: d.fee_type || null };
    if (out.type === "income") out.earner = earnerOut(d, x);
    if (out.type === "expense" && "relief" in d) out.relief = d.relief || null;
    if (out.fee_type && (!d.cat || d.cat === cats[0]?.name)) out.cat = "Fees & charges";
    for (const f of custom) { const v = d[`f:${f.key}`]; if (v !== "" && v != null && v !== false) out.fields[f.key] = v; }
    out.split = out.type === "expense" ? d.split || "mine" : "mine";
    if (!(out.amount > 0)) { toast("Enter an amount above zero"); return false; }
    if (out.private && out.split !== "mine") { toast("Shared spending can't be private"); return false; }
    if (out.type === "transfer" && out.account && out.account === out.to_account) { toast("Pick two different accounts"); return false; }
    // The repeating item mirrors this transaction (whose income is relative to its own author).
    const recFields = (r) => ({ title: out.title || out.cat || "Repeating", amount: out.amount, currency: out.currency, fee_type: out.fee_type, type: out.type,
      cat: out.cat, split: out.split, account: out.account, to_account: out.to_account, goal: out.goal,
      earner: out.type === "income" ? earnerOut(d, r || {}) : null });
    const auto = out.type === "income" ? !d.ask_first : true;
    const start = (every) => addPeriod(out.date || dayKey(), every);
    let note = null;
    if (rec && !autoMade && recEditable) {
      if (!d.repeat) {
        if (rec.active !== false) { await saveItem("recurring", rec.id, { active: false }); note = "Saved. It won't repeat any more; past ones stay."; }
      } else {
        const patch = { every: d.repeat, active: true, auto, ...(d.apply_future ? recFields(rec) : {}) };
        // A new frequency counts from this transaction; otherwise the schedule stays.
        if (d.repeat !== rec.every || rec.active === false || !rec.next) patch.next = start(d.repeat);
        if (mine(rec)) patch.private = out.private;
        await saveItem("recurring", rec.id, patch);
        note = rec.active === false ? "Saved. It repeats again." : "Saved, and the next ones too.";
      }
    } else if (d.repeat && !autoMade && (!x.id || !rec)) {
      // Older transactions weren't linked to the repeating item they started:
      // link to that one rather than creating a second copy.
      const same = x.id && m.recurring.find((r) => r.active !== false && r.type === out.type && (r.title || "") === (out.title || out.cat || "Repeating")
        && r.user_id === x.user_id && Math.abs((r.amount || 0) - out.amount) < 0.005);
      if (same) { out.recurring = same.id; note = `Linked to the repeating “${same.title}”.`; }
      else {
        // Repeating item first, so this transaction is linked to it (🔁 on both phones).
        const r = await addItem("recurring", { ...recFields(null), every: d.repeat, next: start(d.repeat), auto, private: out.private });
        out.recurring = r.id;
        note = auto ? "Saved. It will repeat automatically." : "Saved. Meowfee will ask you on each payday.";
      }
    }
    const { type: tt, amount, currency, date, account, to_account, cat, title, split, tags, ...extra } = out;
    const input = { type: tt, amount, currency, date, wallet: account, toWallet: to_account, category: cat, title, split, tags, extra };
    if (x.id) await services.finance.updateOrDeleteTransaction.edit(x.id, input, dayKey());
    else {
      await services.finance.recordTransaction(input);
      if (out.goal) burst("🐷", 8);
    }
    if (note) toast(note);
  }, { submit: x.id ? "Save" : "Add", extra: x.id ? (_, close) => h("div",
    autoMade && (mine(rec) || !rec.private) ? h("button.btn.ghost.block", { type: "button", style: { marginBottom: "10px" }, onclick: () => { close(); setAsideForm(m, rec); } }, glyph("repeat"), " Edit the auto-transfer") : null,
    mine(x) ? delBtn("Delete", "expense", x.id, close) : null) : null });
}

// ── accounts ───────────────────────────────────────────────────────────────
// Everyday accounts only: cards and loans live in Debts, and EPF / FD / funds
// in Investments, so nothing is counted twice. Old accounts keep their type.
const EVERYDAY = ["bank", "cash", "ewallet", "other"];
export function accountForm(m, a = {}) {
  if (partnersThing(a)) return viewAccount(m, a);
  const liab = isLiability(a);
  const types = Object.entries(ACCOUNT_TYPES).filter(([k]) => EVERYDAY.includes(k) || k === a.type);
  let picker = null;
  // Picking "Maybank" fills in the name (if empty) and the type.
  const picked = (inputs) => (x) => {
    if (inputs.name && !inputs.name.value.trim()) inputs.name.value = x.name;
    const chip = inputs.type?.querySelector(`.chip[data-v="${x.type}"]`);
    if (chip) chip.click();
  };
  const close = formSheet(a.id ? "Edit account" : "Add an account", [
    { name: "name", label: "Name", value: a.name || "", required: true, placeholder: "Maybank savings, Touch 'n Go, cash…" },
    { name: "type", label: "Type", type: "chips", value: a.type || "bank", options: types.map(([k, [e, l]]) => [k, `${e} ${l}`]) },
    { name: "opening", label: liab ? "Amount owed when you started" : "Balance when you started", type: "number", value: a.id ? Math.abs(a.opening || 0) : "", inputmode: "decimal",
      hint: "Transactions you add with this account move the balance from here." },
    { name: "currency", label: "Currency", type: "select", value: a.currency || fx.base, options: currencyOptions() },
    { name: "institution", label: "Bank / e-wallet (optional)", type: "custom", render: (inputs) => (picker = instPicker(a, picked(inputs))),
      hint: "Pick it from the list for its logo, and so imported statements know which lines are moves to or from it." },
    { name: "cards", label: "Card ending (last 4 digits, optional)", value: (a.cards || []).join(", "), placeholder: "1234, 5678", inputmode: "numeric",
      hint: "So card alerts that say “card ending 1234” land in this account (Automatic transactions)." },
    { name: "rate", label: liab ? "Interest charged (% a year)" : "Interest earned (% a year, optional)", type: "number", value: a.rate ?? "", step: "0.01", inputmode: "decimal" },
    sharingField(a, "private"),
    { name: "emoji", label: "Icon (optional)", value: a.emoji || "" },
    ...(a.id ? [{ name: "archived", label: "Archived (hide it, keep its history)", type: "checkbox", value: a.archived }] : []),
  ], async (d) => {
    const owed = ACCOUNT_TYPES[d.type]?.[2] === "liability";
    const out = { ...d, opening: (owed ? -1 : 1) * Math.abs(d.opening || 0), rate: d.rate === null ? null : d.rate };
    delete out.sharing;
    out.cards = [...new Set(String(d.cards || "").match(/\d{4}(?!\d)/g) || [])].slice(0, 8);
    out.inst = picker?.inst || null;
    if (!a.id) out.private = true;
    applySharing(out, d, a);
    const saved = a.id ? await saveItem("account", a.id, out) : await addItem("account", out);
    // A new account, or one now named differently: were moves to or from it imported before it existed?
    if (!a.id || out.inst !== (a.inst || null) || out.name !== a.name) close.closed.then(() => relinkPrompt(saved));
    if (a.id && a.private && out.private === false) {
      const n = await revealLinked(m, a.id);
      if (n) toast(`Shared. Its ${n} transaction${n > 1 ? "s are" : " is"} now visible to both of you.`);
    }
  }, { extra: a.id ? (_, closeIt) => delBtn("Delete account", "account", a.id, closeIt, "Delete this account? Its transactions stay, without an account.")
    : () => h("div.elsewhere", h("small.muted", "Something else?"),
      h("button.chip", { type: "button", onclick: async () => { close(); (await import("./debts.js")).debtForm(m); } }, glyph("creditcard"), " Card or loan → Debts"),
      h("button.chip", { type: "button", onclick: async () => { close(); (await import("./invest.js")).holdingForm(m, { asset: "pension" }, null, "value"); } }, "🧓 EPF, FD, funds → Investments"),
      h("button.chip", { type: "button", onclick: async () => { close(); (await import("./assets.js")).assetForm(m); } }, glyph("home"), " Home, car, land → Things you own")) });
}

export function adjustBalance(m, a) {
  if (partnersThing(a)) return viewAccount(m, a);
  const now = accountBalance(m, a);
  formSheet(`Update ${a.name}`, [
    { name: "actual", label: isLiability(a) ? "What you owe now" : "Actual balance now", type: "number", value: Math.abs(now), required: true, inputmode: "decimal",
      hint: "Meowfee adds an adjustment so the balance matches your bank." },
  ], async (d) => {
    const target = (isLiability(a) ? -1 : 1) * Math.abs(d.actual), diff = Math.round((target - now) * 100) / 100;
    if (!diff) return;
    await addItem("expense", { type: diff > 0 ? "income" : "expense", amount: Math.abs(diff), currency: curOf(a), account: a.id, title: "Balance adjustment", cat: diff > 0 ? "Other income" : "Other", split: "mine", private: linkPrivate(m, [a.id]), date: dayKey(), tags: ["adjustment"] });
  }, { submit: "Update balance" });
}

// ── goals ──────────────────────────────────────────────────────────────────
export const GOAL_TEMPLATES = [
  ["house", "🏡", "House deposit", "Down payment plus stamp duty, legal fees and moving in. The House calculator works it out."],
  ["car", "🚗", "Car", "Down payment plus insurance, road tax and registration."],
  ["wedding", "💍", "Wedding", ""], ["emergency", "🛟", "Emergency fund", "Usually 3–6 months of spending."],
  ["education", "🎓", "Education", ""], ["retirement", "🧓", "Retirement", "The Retirement calculator estimates the target."],
  ["travel", "✈️", "Travel", ""], ["baby", "👶", "Baby", ""], ["other", "🎯", "Something else", ""],
];

export function goalForm(m, g = {}) {
  if (partnersThing(g)) return viewGoal(m, g);
  sheet(g.id ? "Edit goal" : "New goal", (close) => {
    let tpl = g.template || "";
    const title = h("input", { value: g.title || "", placeholder: "What are you saving for?", required: true });
    const tplRow = h("div.chips", GOAL_TEMPLATES.map(([k, e, l]) => {
      const c = h("button.chip" + (tpl === k ? ".on" : ""), { type: "button", onclick: () => {
        tpl = k; tplRow.querySelectorAll(".chip").forEach((x) => x.classList.remove("on")); c.classList.add("on");
        if (!title.value) title.value = l; emoji.value = e; hint.textContent = GOAL_TEMPLATES.find((t) => t[0] === k)[3];
      } }, `${e} ${l}`);
      return c;
    }));
    const hint = h("small.muted", GOAL_TEMPLATES.find((t) => t[0] === tpl)?.[3] || "");
    const target = h("input", { type: "number", min: 0, value: g.target ?? "", inputmode: "decimal" });
    const cur = h("select", currencyOptions().map(([v, l]) => h("option", { value: v, selected: (g.currency || fx.base) === v }, l)));
    const saved = h("input", { type: "number", min: 0, value: g.saved ?? 0, inputmode: "decimal" });
    const deadline = h("input", { type: "date", value: g.deadline || "" });
    const ret = h("input", { type: "number", step: "0.1", value: g.expected_return ?? 0 });
    const monthly = h("input", { type: "number", min: 0, value: g.monthly || "", placeholder: "0", inputmode: "decimal" });
    const emoji = h("input", { value: g.emoji || "🎯", maxlength: 4, style: { width: "64px" } });
    // Who it's for: just me, visible to my partner, or a shared goal.
    const canShare = !g.id || mine(g);
    let sharing = g.id ? sharingOf(g) : "joint";
    const shareRow = h("div.chips", [["private", "Just me"], ["visible", `Mine, ${store.partner?.display_name || "partner"} can see`], ["joint", "Shared goal"]].map(([k, l]) => {
      const c = h("button.chip" + (sharing === k ? ".on" : ""), { type: "button", disabled: !canShare, onclick: () => { sharing = k; shareRow.querySelectorAll(".chip").forEach((x) => x.classList.toggle("on", x === c)); } }, l);
      return c;
    }));
    // Count what goes into this pot toward a monthly budget (Budget vs. Actual, Safe-to-Spend).
    const budgetCats = [...new Set([...(m.budget || []).map((b) => b.cat), ...categories(m, "expense").map((c) => c.name)])];
    const budgetCat = h("select", { "aria-label": "Counts toward a monthly budget" },
      h("option", { value: "", selected: !g.budget_cat }, "Not linked to a budget"),
      budgetCats.map((c) => h("option", { value: c, selected: g.budget_cat === c }, (m.budget || []).some((b) => b.cat === c) ? `${c} (budgeted)` : c)));
    const linked = new Set(g.accounts || []), linkedH = new Set(g.holdings || []);
    // My own and joint money can count towards it.
    const accs = m.account.filter((a) => canEdit(a) && !a.archived && !isLiability(a));
    const holds = m.holding.filter((x) => canEdit(x) && !x.archived);
    const check = (set, id, label) => { const c = h("input", { type: "checkbox", checked: set.has(id) }); c.addEventListener("change", () => (c.checked ? set.add(id) : set.delete(id))); return h("label.row", c, h("span", label)); };
    return h("div.stack",
      h("div.row", emoji, title), tplRow, hint,
      h("div.grid2", h("label.field", h("span", "Target"), target), h("label.field", h("span", "Currency"), cur)),
      h("div.grid2", h("label.field", h("span", "By when"), deadline), h("label.field", h("span", "Already saved"), saved)),
      h("div.grid2", h("label.field", h("span", "Plan to add a month"), monthly), h("label.field", h("span", "Expected return % a year"), ret)),
      h("small.muted", "Return: 0 for cash, roughly 2–4 for savings accounts and deposits; higher for investments, which can also fall."),
      h("label.field", h("span", "Count pot contributions toward a monthly budget"), budgetCat),
      h("small.muted", "Money you move into this pot then shows in that category's Budget vs. Actual and Safe-to-Spend, as if spent from the budget."),
      accs.length || holds.length ? h("h3", "Money already set aside for it") : null,
      accs.length ? h("div.stack", accs.map((a) => check(linked, a.id, `${a.emoji || ACCOUNT_TYPES[a.type][0]} ${a.name} (${curOf(a)})`))) : null,
      holds.length ? h("div.stack", holds.map((x) => check(linkedH, x.id, x.name))) : null,
      h("h3", "Who is it for"), shareRow,
      g.id ? h("button.btn.line.block", { type: "button", onclick: async () => { if (await confirmBox("Delete this goal? Money already moved stays recorded.", { danger: true, ok: "Delete" })) { await removeItem("goal", g.id).catch(fail); close(); } } }, "Delete goal") : null,
      h("button.btn.block", { onclick: async () => {
        if (!title.value.trim() || !(Number(target.value) > 0)) return toast("Add a name and a target");
        const out = { title: title.value.trim(), target: Number(target.value), currency: cur.value, saved: Number(saved.value) || 0, deadline: deadline.value || null,
          expected_return: Number(ret.value) || 0, monthly: Number(monthly.value) || 0, emoji: emoji.value || "🎯", template: tpl, budget_cat: budgetCat.value || null, accounts: [...linked], holdings: [...linkedH], ...(canShare ? sharingFields(sharing) : {}) };
        try { g.id ? await saveItem("goal", g.id, out) : await addItem("goal", out); close(); } catch (e) { fail(e); }
      } }, g.id ? "Save" : "Create goal"));
  });
}

export function contributeForm(m, g) {
  formSheet(`Add to ${g.emoji || "🎯"} ${g.title}`, [
    { name: "amount", label: `Amount (${curOf(g)})`, type: "number", required: true, inputmode: "decimal" },
    { name: "account", label: "From account", type: "select", value: "", options: accountOptions(m) },
    { name: "to_account", label: "Into account", type: "select", value: "", options: accountOptions(m, "Not tracked") },
    { name: "date", label: "Date", type: "date", value: dayKey() },
  ], async (d) => {
    const out = { type: "transfer", amount: d.amount, currency: curOf(g), goal: g.id, title: `To ${g.title}`, cat: "Savings", date: d.date, split: "mine",
      private: !!g.private && !g.joint && linkPrivate(m, [d.account, d.to_account], true) };
    if (d.account) out.account = Number(d.account);
    if (d.to_account) out.to_account = Number(d.to_account);
    if (out.account && out.account === out.to_account) { toast("Pick two different accounts"); return false; }
    await addItem("expense", out);
    burst("🐷", 10);
  }, { submit: "Add to goal", extra: (_, close) => h("button.btn.ghost.block", { type: "button", style: { marginBottom: "10px" }, onclick: () => {
    close();
    const t = (g.title || "").toLowerCase();
    const purpose = /educat|school|uni|child|kid/.test(t) ? "education" : /house|home|condo|loan/.test(t) ? "home" : /emergenc|rainy/.test(t) ? "emergency"
      : /travel|trip|holiday|honeymoon/.test(t) ? "travel" : /retire/.test(t) ? "retirement" : "other";
    setAsideForm(m, {}, { goal: g.id, title: g.title, purpose, to_account: (g.accounts || [])[0] ?? null, currency: curOf(g) });
  } }, glyph("repeat"), " Do this automatically every payday") });
}

// ── bills & subscriptions ──────────────────────────────────────────────────
export function recurringForm(m, r = {}, preset = {}) {
  if (partnersTx(r)) return viewRecurring(m, r);
  r = { ...preset, ...r };
  const type = r.type === "income" ? "income" : "expense";
  const cats = categories(m, type);
  const ref = {};
  const income = type === "income";
  const fields = [
    { name: "type", label: "Type", type: "chips", value: type, options: [["expense", "Bill or subscription"], ["income", "Income"]],
      onPick: (v) => { if (v !== type) { ref.close?.(); recurringForm(m, { ...r, type: v, cat: undefined, split: undefined, fee_type: undefined }); } } },
    { name: "title", label: "Name", value: r.title || "", required: true, placeholder: income ? "Salary, rental income, freelance retainer…" : "Rent, Netflix, TNB, phone plan…" },
    ...(income && store.partner ? [earnerField(r, m)] : []),
    { name: "amount", label: "Amount", type: "number", value: r.amount ?? "", required: true, inputmode: "decimal", min: 0 },
    { name: "currency", label: "Currency", type: "select", value: r.currency || fx.base, options: currencyOptions() },
    ...(income ? [] : [{ name: "fee_type", label: "Is it a fee? (card annual fee, account fee…)", type: "select", value: r.fee_type || "", options: [["", "No"], ...FEE_TYPES] }]),
    { name: "every", label: "How often", type: "select", value: r.every || "monthly", options: [["weekly", "Every week"], ["monthly", "Every month"], ["quarterly", "Every 3 months"], ["yearly", "Every year"]] },
    { name: "next", label: income ? "Next payday" : "Next due", type: "date", value: r.next || dayKey(), required: true },
    { name: "until", label: "Ends on (optional)", type: "date", value: r.until || "" },
    { name: "cat", label: "Category", type: "chips", value: cats.some((c) => c.name === r.cat) ? r.cat : income ? (cats.find((c) => c.name === "Salary") || cats[0])?.name : (cats.find((c) => c.name === "Bills") || cats[0])?.name,
      options: cats.map((c) => [c.name, `${c.emoji} ${c.name}`]) },
    { name: "account", label: income ? "Paid into" : "Paid from", type: "select", value: r.account ?? "",
      options: income ? incomeAccountOptions(m, r.earner === "partner" && (!r.id || mine(r)) ? "partner" : "me") : accountOptions(m) },
    ...(income ? [] : [{ name: "split", label: "Who it's for", type: "select", value: r.split || "mine", options: [["mine", "Just me"], ["shared", "Shared 50/50"], ["for_partner", `For ${store.partner?.display_name || "my partner"}`]] }]),
    income ? { name: "mode", label: "How it's added", type: "chips", value: r.id ? (r.auto === false ? "ask" : "auto") : r.mode || "ask",
      options: [["ask", "Ask me first"], ["auto", "Automatically on payday"]],
      hint: "Pay can come a few days early or late. “Ask me first” waits until you confirm it arrived, on the day and amount it really came." }
      : { name: "auto", label: "Add it to transactions automatically when due", type: "checkbox", value: r.auto !== false },
    ...(r.id ? [{ name: "active", label: "Active", type: "checkbox", value: r.active !== false }] : []),
    { name: "private", label: "Only I can see this", type: "checkbox", value: r.private },
  ];
  ref.close = formSheet(r.id ? (income ? "Edit repeating income" : "Edit bill") : income ? "Add repeating income" : "Add a bill or subscription", fields.filter(Boolean), async (d) => {
    if (!(Number(d.amount) > 0)) { toast("Enter an amount above zero"); return false; }
    if (income) { d.auto = d.mode !== "ask"; delete d.mode; }
    const out = { ...d, type, account: num(d.account), until: d.until || null, split: income ? "mine" : d.split || "mine", fee_type: income ? null : d.fee_type || null,
      earner: income ? earnerOut(d, r) : null };
    if (out.until && out.until < out.next) { toast("The end date is before the next date"); return false; }
    const forced = out.private && !linkPrivate(m, [out.account], true);
    if (forced) { out.private = false; toast("Shown to both of you: it's on an account you share"); }
    if (out.private && out.split !== "mine") { toast("Shared bills can't be private"); return false; }
    if (out.private && out.earner === "partner") { toast(`Income for ${store.partner?.display_name} can't be private`); return false; }
    r.id ? await saveItem("recurring", r.id, out) : await addItem("recurring", out);
  }, { submit: r.id ? "Save" : "Add", extra: r.id ? (_, close) => delBtn("Delete", "recurring", r.id, close, "Stop and delete this? Past transactions stay.") : null });
}

export function budgetForm(m, b = {}) {
  const cats = categories(m, "expense");
  formSheet(b.id ? "Edit budget" : "Monthly budget", [
    { name: "cat", label: "Category", type: "chips", value: b.cat || cats[0]?.name, options: cats.map((c) => [c.name, `${c.emoji} ${c.name}`]) },
    { name: "amount", label: "Limit per month (together)", type: "number", value: b.amount ?? "", required: true, inputmode: "decimal" },
    { name: "rollover", label: "Carry unspent money into next month", type: "checkbox", value: b.rollover },
    { name: "alert", label: "Warn me at (% used)", type: "number", value: b.alert ?? 80, min: 10, max: 100 },
  ], async (d) => {
    if (!b.id && m.budget.some((x) => x.cat === d.cat)) { toast(`There's already a ${d.cat} budget`); return false; }
    b.id ? await saveItem("budget", b.id, d) : await addItem("budget", d);
  }, { extra: b.id ? (_, close) => delBtn("Remove budget", "budget", b.id, close) : null });
}

// ── money settings: categories, custom fields, assumptions ─────────────────
export function settingsSheet(m, onDone) {
  sheet("Money settings", (close) => {
    const cfg = cfgOf(m);
    let cats = [...(cfg.categories || [])], fields = [...(cfg.fields || [])];
    const GROUPS = [["needs", "Need"], ["wants", "Want"], ["savings", "Saving"], ["income", "Income"]];
    const groupSelect = (value, onChange, label) => {
      const sel = h("select.mini", { "aria-label": label }, GROUPS.map(([v, l]) => h("option", { value: v, selected: value === v }, l)));
      sel.addEventListener("change", () => onChange(sel.value));
      return sel;
    };
    const upsertCat = (c, p) => {
      const i = cats.findIndex((x) => x.name === c.name);
      const next = { name: c.name, emoji: c.emoji, group: c.group, ...(i >= 0 ? cats[i] : {}), ...p };
      if (i >= 0) cats[i] = next; else cats.push(next);
    };

    // Categories: one tidy row each — icon, name, group, hide.
    const catList = h("div.set-list");
    const hiddenList = h("div.chips");
    const drawCats = () => {
      const visible = [...categories({ cfg: { categories: cats } }, "expense"), ...categories({ cfg: { categories: cats } }, "income")];
      catList.replaceChildren(...visible.map((c) => h("div.cat-row",
        h("span.cat-e", c.emoji), h("span.cat-n", c.name),
        groupSelect(c.group, (g) => upsertCat(c, { group: g }), `${c.name} group`),
        h("button.icon-btn.sm", { type: "button", title: "Hide", "aria-label": `Hide ${c.name}`, onclick: () => { upsertCat(c, { hidden: true }); drawCats(); } }, glyph("close")))));
      const hidden = cats.filter((c) => c.hidden);
      hiddenList.replaceChildren(...(hidden.length ? hidden.map((c) => h("button.chip", { type: "button", onclick: () => { upsertCat(c, { hidden: false }); drawCats(); } }, `↺ ${c.emoji || ""} ${c.name}`))
        : [h("small.muted", "None hidden.")]));
    };
    const newCat = { e: h("input.emoji-in", { placeholder: "🏷️", maxlength: 4, "aria-label": "Icon" }), n: h("input", { placeholder: "New category name", "aria-label": "New category name" }), g: null };
    newCat.g = groupSelect("wants", () => {}, "New category group");
    const addCat = () => {
      const n = newCat.n.value.trim(); if (!n) return toast("Give it a name");
      upsertCat({ name: n, emoji: newCat.e.value.trim() || "🏷️", group: newCat.g.value }, { hidden: false }); newCat.n.value = ""; newCat.e.value = ""; drawCats();
    };

    // Custom fields.
    const fieldList = h("div.set-list");
    const drawFields = () => fieldList.replaceChildren(...(fields.length ? fields.map((f, i) => h("div.cat-row",
      h("span.cat-e", kicon("doc")), h("span.cat-n", f.key, h("small.muted", ` ${f.type}${f.options?.length ? `: ${f.options.join(", ")}` : ""}`)), h("span"),
      h("button.icon-btn.sm", { type: "button", "aria-label": `Remove ${f.key}`, onclick: () => { fields.splice(i, 1); drawFields(); } }, glyph("close"))))
      : [h("small.muted", "None yet. Add things like Receipt no., Claimable, Project or Payment method.")]));
    const newField = { k: h("input", { placeholder: "Field name", maxlength: 40, "aria-label": "Field name" }),
      t: h("select", { "aria-label": "Field type" }, [["text", "Text"], ["number", "Number"], ["date", "Date"], ["select", "Choice"], ["checkbox", "Yes / no"]].map(([v, l]) => h("option", { value: v }, l))),
      o: h("input", { placeholder: "Choices, comma separated", "aria-label": "Choices" }) };
    const syncChoice = () => newField.o.classList.toggle("hidden", newField.t.value !== "select");
    newField.t.addEventListener("change", syncChoice); syncChoice();

    // Currencies.
    const base = h("select", CURRENCIES.map((c) => h("option", { value: c, selected: (cfg.base_currency || fx.base) === c }, c)));
    const manual = { ...(cfg.fx_manual || {}) };
    const fxList = h("div.set-list");
    const drawFx = () => fxList.replaceChildren(...CURRENCIES.filter((c) => c !== (base.value || fx.base)).map((c) => {
      const live = fx.rates[c] && !(c in manual) ? fx.rates[c] : null;
      const inp = h("input.num", { type: "number", step: "any", min: 0, value: manual[c] ?? "", placeholder: live ? String(+live.toPrecision(6)) : MANUAL_ONLY.has(c) ? "needed" : "auto", "aria-label": `${c} rate` });
      inp.addEventListener("input", () => { const v = Number(inp.value); if (v > 0) manual[c] = v; else delete manual[c]; });
      return h("div.fx-row", h("span", `1 ${base.value} =`), inp, h("b", c), !live && !(c in manual) ? h("small.bad-text", "no rate") : null);
    }));
    base.addEventListener("change", drawFx);
    const fxLiveBox = h("input", { type: "checkbox", checked: cfg.fx_live !== false });
    const markup = h("input", { type: "number", step: "0.1", min: 0, max: 20, value: ((cfg.fx_markup ?? 0.02) * 100).toFixed(1) });

    // Assumptions.
    const months = h("input", { type: "number", min: 1, max: 24, value: cfg.emergency_months });
    const ret = h("input", { type: "number", step: "0.1", value: cfg.default_return ?? 5 });
    const growth = h("input", { type: "number", step: "0.1", value: cfg.salary_growth ?? 3 });
    const cardRate = h("input", { type: "number", step: "0.1", value: cfg.card_rate ?? 18 });
    const infl = h("input", { type: "number", step: "0.1", min: 0, max: 50, value: ((cfg.inflation ?? 0.025) * 100).toFixed(1) });
    const safeBuf = h("input", { type: "number", step: "any", min: 0, value: cfg.safe_buffer ?? 0 });
    const lowBal = h("input", { type: "number", step: "any", min: 0, value: cfg.low_balance ?? 100 });

    const rulesBox = h("div.chips");
    countries().then((list) => rulesBox.replaceChildren(...list.filter((c) => c.code !== "XX").map((c) => {
      const changed = Object.values(ruleState.overrides?.[c.code] || {}).some((o) => Object.keys(o || {}).length);
      return h("button.chip" + (changed ? ".on" : ""), { type: "button", onclick: () => { close(); rulesSheet(m, c, c.default_year); } }, `${c.flag} ${c.name}${changed ? " ✎" : ""}`);
    }))).catch(() => rulesBox.replaceChildren(h("small.muted", "Couldn't load the rule sets.")));
    drawCats(); drawFields(); drawFx();

    const panes = {
      general: h("div.stack",
        h("label.field", h("span", "Household base currency (all totals and reports)"), base),
        h("div.grid2",
          h("label.field", h("span", "Expected investment return (%/yr)"), ret),
          h("label.field", h("span", "Expected pay rise (%/yr)"), growth),
          h("label.field", h("span", "Inflation (%/yr)"), infl),
          h("label.field", h("span", "Emergency fund (months)"), months)),
        h("label.field", h("span", "Card interest when a card has no rate (%)"), cardRate),
        h("small.muted", "Used by projections, goals, the emergency fund target and debt payoff when nothing more specific is set."),
        h("div.grid2",
          h("label.field", h("span", "Safety buffer kept out of “safe to spend”"), safeBuf),
          h("label.field", h("span", "Warn when an account will drop below"), lowBal))),
      categories: h("div.stack",
        h("p.muted", "Needs, wants and savings drive your budget plan. Change a group, or hide categories you never use."),
        catList,
        h("div.add-row", newCat.e, newCat.n, newCat.g, h("button.btn.small", { type: "button", onclick: addCat }, "Add")),
        h("h4", "Hidden"), hiddenList),
      fields: h("div.stack",
        h("p.muted", "Extra boxes on every transaction. They're included in the CSV export."),
        fieldList,
        h("div.add-row.two", newField.k, newField.t), newField.o,
        h("button.btn.small.ghost", { type: "button", onclick: () => {
          const k = newField.k.value.trim(); if (!k || fields.some((f) => f.key === k)) return toast("Give it a new name");
          fields.push({ key: k, type: newField.t.value, options: newField.t.value === "select" ? newField.o.value.split(",").map((x) => x.trim()).filter(Boolean) : undefined });
          newField.k.value = ""; newField.o.value = ""; drawFields();
        } }, "+ Add field")),
      currencies: h("div.stack",
        h("label.row", fxLiveBox, h("span", "Live market rates, updated every few minutes (off: the European Central Bank's daily rates)")),
        h("small.muted", fx.date ? `Live rates: ${fx.source}, ${fx.date}${fx.stale ? " (couldn't refresh, showing the last ones)" : ""}. Type a rate to override it.` : "Live rates aren't available right now. Type the rates you need."),
        fxList,
        h("label.field", h("span", "Card currency-conversion mark-up you pay (%)"), markup),
        h("small.muted", "Used to estimate hidden FX fees on spending in other currencies. Often 1–3.5%.")),
      rules: h("div.stack",
        h("p.muted", "Official tax bands, EPF / CPF / BPJS rates, ceilings and relief limits, with sources. Change any number if it differs for you."),
        rulesBox),
    };
    const TABS = [["general", "General"], ["categories", "Categories"], ["fields", "Fields"], ["currencies", "Currencies"], ["rules", "Tax rules"]];
    const body = h("div.set-body");
    const tabs = h("div.set-tabs");
    function show(k) {
      body.replaceChildren(panes[k]);
      tabs.replaceChildren(segmented(TABS, k, show, { label: "Money settings", small: true }));
    }
    show(missingRates(m).length ? "currencies" : "general");

    const save = h("button.btn.block", { type: "button", onclick: async () => {
      try {
        await saveCfg(m, { categories: cats, fields, emergency_months: Math.max(1, Math.min(24, Number(months.value) || 6)), inflation: Math.max(0, Number(infl.value) || 0) / 100,
          base_currency: base.value, fx_live: fxLiveBox.checked, fx_manual: manual, fx_markup: Math.max(0, Math.min(20, Number(markup.value) || 0)) / 100,
          safe_buffer: Math.max(0, Number(safeBuf.value) || 0), low_balance: Math.max(0, Number(lowBal.value) || 0),
          default_return: Number(ret.value) || 0, salary_growth: Number(growth.value) || 0, card_rate: Number(cardRate.value) || 0 });
        toast("Saved"); close(); onDone?.();
      } catch (e) { fail(e); }
    } }, "Save settings");
    return h("div.settings", tabs, body, h("div.set-save", save));
  });
}
