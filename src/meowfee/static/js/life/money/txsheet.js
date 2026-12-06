// life/money/txsheet — the one sheet for money in and out: Expense | Income | Transfer.
// The calculator keypad takes the amount (receipt maths like "18.90 + 2.50 ="); the wallet you
// usually use at this time of day and your most used categories come first; past notes
// autocomplete; Today / Yesterday / a date; and if you've just copied an amount, one tap pastes
// it; or scan a receipt. Saving goes through RecordTransaction (or the edit use case); deleting gives a 4-second Undo.
import { h, store, sheet, toast, fail, dayKey } from "../../core.js";
import { services } from "../../application/services.js";
import { api } from "../../application/remote.js";
import { smartDefaults, noteSuggestions, CATEGORY_ICON, WALLET_TYPES } from "../../application/finance/model.js";
import { formatMoney, fromDecimal, amountIn } from "../../application/tools/receipt.js";
import { numpad } from "../../ui/primitives/numpad.js";
import { segmented } from "../../ui/primitives/segmented.js";
import { pill } from "../../ui/primitives/pills.js";
import { undoToast } from "../../ui/primitives/toast.js";
import { icon, kicon } from "../../ui/primitives/icons.js";
import { categories, fx, curOf, isLiability, canEdit } from "./shared.js";
import { transactionForm } from "./forms.js";
import { partnersTx, viewTransaction } from "./viewonly.js";

const MODES = [["expense", "Expense"], ["income", "Income"], ["transfer", "Transfer"]];
const yesterday = () => dayKey(new Date(Date.now() - 864e5));
/**
 * @param {Object} m  the finance model (loadMoney)
 * @param {{ mode?: "expense"|"income"|"transfer", tx?: Object|null, wallet?: any, onDone?: Function }} [o]
 */
export function transactionSheet(m, { mode = "expense", tx = null, wallet = null, onDone } = {}) {
  if (partnersTx(tx)) return viewTransaction(m, tx);
  const order = (a) => (WALLET_TYPES.includes(a.type) ? WALLET_TYPES.indexOf(a.type) : WALLET_TYPES.length);
  const wallets = m.account.filter((a) => canEdit(a) && !a.archived && (WALLET_TYPES.includes(a.type) || a.type === "other"))
    .sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
  const history = [...m.expense].sort((a, b) => (b.created_at || 0) - (a.created_at || 0)).map((x) => ({
    type: x.type || "expense", wallet: x.account, category: x.cat, note: x.title, hour: new Date((x.created_at || 0) * 1000).getHours(),
  }));
  const st = {
    type: tx?.type === "settle" ? "transfer" : tx?.type || mode,
    wallet: tx ? tx.account ?? null : wallet,
    toWallet: tx?.to_account ?? null,
    category: tx?.cat || null,
    title: tx?.title || "",
    date: tx?.date || dayKey(),
    shared: tx?.split === "shared",
    allCats: false,
    money: null,
  };
  const currency = () => curOf(wallets.find((a) => a.id === st.wallet)) || fx.base;
  const defaults = () => smartDefaults(history, { hour: new Date().getHours(), type: st.type === "transfer" ? "expense" : st.type });
  // a wallet chosen elsewhere (say the partner's, picked on Overview) that isn't mine to use
  if (!tx && st.wallet != null && !wallets.some((a) => a.id === st.wallet)) st.wallet = null;
  if (!tx && st.wallet == null) st.wallet = defaults().wallet ?? wallets[0]?.id ?? null;

  sheet(null, (close) => {
    const parts = h("div.tx-parts");
    const saveBtn = h("button.btn.block.tx-save", { type: "button", onclick: () => save() }, tx ? "Save changes" : "Add");
    const pad = numpad({ currency: currency(), value: tx ? String(tx.amount) : "", onChange: (v) => { st.money = v.money; saveBtn.disabled = !v.money; } });
    const seg = segmented(MODES, st.type, (v) => { st.type = v; if (v !== "expense") st.category = null; draw(); }, { label: "Kind of transaction" });
    const note = h("input.tx-note", { type: "text", placeholder: "Merchant or note", value: st.title, autocomplete: "off", "aria-label": "Merchant or note", list: "tx-notes" });
    const notes = h("datalist", { id: "tx-notes" });
    note.addEventListener("input", () => {
      st.title = note.value;
      notes.replaceChildren(...noteSuggestions(history, note.value).map((n) => h("option", { value: n })));
    });
    const paste = h("div.tx-paste");
    // Just copied an amount ("RM 12.50" from a receipt or a chat)? One tap to use it.
    if (!tx) services.device.clipboard.readText().then((t) => {
      const v = amountIn(t);
      if (!v) return;
      paste.replaceChildren(pill(`Paste ${formatMoney(fromDecimal(v, currency()))}`, { onclick: () => { pad.setExpr(String(v)); paste.replaceChildren(); } }));
    }).catch(() => {});

    const walletPills = (key, label) => h("div.tx-row",
      h("small.tx-label", label),
      h("div.pills", { role: "radiogroup", "aria-label": label },
        key === "toWallet" || st.type === "transfer" ? pill("Outside Meowfee", { pressed: st[key] == null, onclick: () => { st[key] = null; draw(); } }) : null,
        wallets.filter((a) => key !== "toWallet" || a.id !== st.wallet).map((a) => pill(a.name, { pressed: st[key] === a.id, onclick: () => { st[key] = a.id; draw(); } }))));
    const catChips = () => {
      const all = categories(m, st.type === "income" ? "income" : "expense");
      const top = defaults().categories.filter((c) => all.some((x) => x.name === c));
      const shown = st.allCats ? all.map((c) => c.name) : [...new Set([...(st.category ? [st.category] : []), ...top, ...all.map((c) => c.name)])].slice(0, 6);
      const iconOf = (name) => (CATEGORY_ICON[name] ? kicon(CATEGORY_ICON[name]) : h("span.k-emoji", all.find((c) => c.name === name)?.emoji || ""));
      return h("div.tx-row",
        h("small.tx-label", "Category"),
        h("div.chips.tx-cats", shown.map((c) => h("button.chip" + (st.category === c ? ".on" : ""), { type: "button", "aria-pressed": String(st.category === c), onclick: () => { st.category = c; draw(); } }, iconOf(c), c)),
          all.length > 6 ? h("button.chip.ghost", { type: "button", onclick: () => { st.allCats = !st.allCats; draw(); } }, st.allCats ? "Fewer" : `All ${all.length}`) : null));
    };
    const datePills = () => {
      const pick = h("input.tx-date", { type: "date", value: st.date, max: dayKey(), "aria-label": "Date" });
      pick.addEventListener("change", () => { if (pick.value) { st.date = pick.value; draw(); } });
      return h("div.tx-row", h("small.tx-label", "When"),
        h("div.pills", pill("Today", { pressed: st.date === dayKey(), onclick: () => { st.date = dayKey(); draw(); } }),
          pill("Yesterday", { pressed: st.date === yesterday(), onclick: () => { st.date = yesterday(); draw(); } }), pick));
    };
    function draw() {
      parts.replaceChildren(
        st.type === "transfer"
          ? h("div.tx-transfer", walletPills("wallet", "From"),
            h("button.icon-btn.tx-swap", { type: "button", "aria-label": "Swap from and to", onclick: () => { [st.wallet, st.toWallet] = [st.toWallet, st.wallet]; draw(); } }, icon("swap")),
            walletPills("toWallet", "To"))
          : walletPills("wallet", st.type === "income" ? "Into" : "From"),
        st.type === "transfer" ? null : catChips(),
        h("div.tx-row", note, notes),
        datePills(),
        st.type === "expense" && store.partner ? h("div.tx-row", pill("Shared 50/50", { pressed: st.shared, onclick: () => { st.shared = !st.shared; draw(); } })) : null);
      // the chosen wallet is always in sight, even far along its row
      requestAnimationFrame(() => parts.querySelectorAll(".pills .pill.on").forEach((p) => {
        const row = p.parentElement;
        row.scrollLeft = Math.max(0, p.offsetLeft - (row.clientWidth - p.offsetWidth) / 2);
      }));
    }
    async function save() {
      const money = pad.value();
      if (!money) return toast("Type the amount");
      if (st.type === "transfer" && st.wallet == null && st.toWallet == null) return toast("Pick where the money goes");
      saveBtn.disabled = true;
      const input = { type: st.type, amount: money, date: st.date, wallet: st.wallet, toWallet: st.toWallet, title: st.title,
        category: st.type === "transfer" ? (st.toWallet != null && isLiability(m.account.find((a) => a.id === st.toWallet) || {}) ? "Loan" : "Transfer") : st.category,
        split: st.type === "expense" ? (st.shared ? "shared" : "mine") : "mine",
        tags: tx?.tags || [], extra: tx ? Object.fromEntries(Object.entries(tx).filter(([k]) => ["fields", "goal", "fee_type", "relief", "earner", "recurring", "note", "private"].includes(k))) : { fields: {} } };
      try {
        if (tx) await services.finance.updateOrDeleteTransaction.edit(tx.id, input, dayKey());
        else await services.finance.recordTransaction(input);
        toast(tx ? "Saved" : `Added ${formatMoney(money)}`);
        close(); onDone?.();
      } catch (e) { saveBtn.disabled = false; fail(e); }
    }
    // A receipt photo fills the amount, merchant and date (when the server can read receipts).
    const scan = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true });
    const scanPill = pill("Scan a receipt", { onclick: () => scan.click() });
    scan.addEventListener("change", async () => {
      const file = scan.files?.[0];
      if (!file) return;
      scanPill.querySelector("span").textContent = "Reading the receipt…";
      try {
        const r = await api("/api/finance/receipt", { method: "POST", raw: await file.arrayBuffer(), type: file.type || "image/jpeg", label: file.name || "Receipt" });
        if (!r.amount) { toast("Couldn't find the total on that photo. Type it instead."); return; }
        pad.setExpr(String(r.amount));
        if (r.merchant) { st.title = r.merchant; note.value = r.merchant; }
        if (r.date && r.date <= dayKey()) st.date = r.date;
        draw();
      } catch (e) { fail(e); } finally { scanPill.querySelector("span").textContent = "Scan a receipt"; scan.value = ""; }
    });
    draw();
    return h("div.tx-sheet",
      h("div.tx-head", seg, h("div.pills", tx ? null : scanPill, scan), paste),
      pad,
      parts,
      saveBtn,
      h("div.tx-foot",
        tx ? h("button.btn.ghost.danger.small", { type: "button", onclick: async () => {
          close();
          try {
            const r = await services.finance.updateOrDeleteTransaction.remove(tx.id);
            undoToast("Transaction deleted", () => r.undo().then(() => onDone?.()).catch(fail));
            onDone?.();
          } catch (e) { fail(e); }
        } }, icon("trash"), "Delete") : null,
        h("button.btn.ghost.small", { type: "button", onclick: () => { close(); transactionForm(m, tx || { type: st.type === "transfer" ? "transfer" : st.type, account: st.wallet, cat: st.category, title: st.title, date: st.date }); } },
          "More details")));
  }, { label: tx ? "Edit transaction" : "New transaction", detent: "92" });
}
