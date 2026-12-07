// life/money/import — bring in a bank or e-wallet statement (Maybank2u, Ryt,
// Touch 'n Go, any bank): CSV, Excel or PDF. Meowfee reads it on the server,
// shows every line with a suggested type and category, spots ones you
// already typed in (so nothing is counted twice), skips lines imported
// before, and checks the balance against the statement's closing balance.
import { h, store, sheet, money, toast, fail, bus, dateLabel } from "../../core.js";
import { mine } from "../common.js";
import { logo, relinkPrompt } from "./institutions.js";
import { categories, canEdit, isLiability, accountBalance, curOf, linkPrivate, loadMoney } from "./shared.js";
import { addItem, loadItems } from "../../ui/items.js";
import { api } from "../../application/remote.js";
import { closingSuperseded } from "../../application/finance/balanceSync.js";

const ROLES = [["date", "Date"], ["desc", "Description"], ["desc2", "More description"], ["amount", "Amount (+/−)"], ["debit", "Money out (debit)"], ["credit", "Money in (credit)"], ["balance", "Balance"], ["sign", "DR / CR or type column"], ["status", "Status (failed lines skipped)"]];
const TYPES = [["expense", "Spending"], ["income", "Income"], ["transfer", "Transfer"]];
const PAGE = 150;
const accName = (a) => `${a.emoji ? a.emoji + " " : ""}${a.name}${a.joint ? " (ours)" : mine(a) ? "" : ` (${store.partner?.display_name || "partner"}'s)`}`;
// "GRAB*RIDE KL 1234" -> "GRAB RIDE": the words that name the merchant, for a remembered rule.
const keyOf = (desc) => (desc || "").toUpperCase().replace(/[^A-Z&' ]+/g, " ").split(/\s+/).filter((w) => w.length > 1).slice(0, 2).join(" ");

/** `dropped`: a file already chosen (dragged onto Auto-Sync's import card), read straight away. */
export function importSheet(m, accountId = null, { dropped = null } = {}) {
  const accounts = m.account.filter((a) => canEdit(a) && !a.archived);
  if (!accounts.length) return toast("Add the account first (in Accounts), then import its statement");
  sheet("Import a statement", (close) => {
    // No guessing the account: a statement in the wrong account would be wrong everywhere.
    const preset = accounts.some((a) => a.id === accountId) ? accountId : accounts.length === 1 ? accounts[0].id : null;
    const accSel = h("select", [h("option", { value: "", disabled: true, selected: preset == null }, "Which account is this statement for?"),
      ...accounts.map((a) => h("option", { value: a.id, selected: a.id === preset }, accName(a)))]);
    const file = h("input", { type: "file", accept: ".csv,.txt,.xlsx,.xlsm,.pdf,text/csv,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const box = h("div.stack");
    let bytes = null, fname = "", mapping = null, table = "", password = "";
    const read = async () => {
      if (!bytes) return;
      if (!accSel.value) { box.replaceChildren(h("p.warn-text", "Pick the account this statement is for.")); accSel.focus(); return; }
      box.replaceChildren(h("p.muted", "Reading the statement…"));
      try {
        const q = new URLSearchParams({ account: accSel.value, name: fname, today: new Date().toLocaleDateString("en-CA") });
        if (mapping) q.set("mapping", JSON.stringify(mapping));
        if (table) q.set("table", table);
        const pv = await api(`/api/finance/import/preview?${q}`, { method: "POST", raw: bytes, type: "application/octet-stream", label: fname || "Statement",
          headers: password ? { "x-pdf-password": password } : undefined });
        mapping = pv.mapping; table = pv.table || "";
        box.replaceChildren(review(m, pv, close, (newMap) => { mapping = newMap; read(); }, (t) => { table = t; read(); }, read));
      } catch (e) {
        if (e.field === "password") return box.replaceChildren(askPassword(e.message, (pw) => { password = pw; read(); }));
        box.replaceChildren(h("p.warn-text", e.message), h("small.muted", "Tip: from your bank's website, download the transaction history as CSV or Excel; PDF e-statements work too unless they're scanned images.")); }
    };
    file.addEventListener("change", async () => {
      const f = file.files?.[0];
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) return toast("The file is larger than 5 MB");
      bytes = await f.arrayBuffer(); fname = f.name; mapping = null; table = ""; password = "";
      read();
    });
    if (dropped) {
      try { const dt = new DataTransfer(); dt.items.add(dropped); file.files = dt.files; file.dispatchEvent(new Event("change")); } catch {}
    }
    accSel.addEventListener("change", () => { mapping = null; table = ""; read(); });
    return h("div.stack.import",
      h("label.field", h("span", "Into account"), accSel),
      h("label.field", h("span", "Statement file (CSV, Excel or PDF)"), file),
      h("details", h("summary", h("small", "Where do I get it?")),
        h("ul.import-help",
          h("li", "Maybank2u, CIMB Clicks, RHB, Public Bank and most banks: on the website, open the account's transaction history and download it (CSV or Excel if offered), or download the monthly e-statement PDF."),
          h("li", "Ryt Bank and other digital banks: download the monthly statement (PDF) in the app, and send it to yourself."),
          h("li", "Touch 'n Go eWallet: request the transaction history (statement) in the app; it arrives as a file you can save."),
          h("li", "Password-protected PDFs: Meowfee asks for the password (often your IC number or date of birth) and only uses it to open the file."),
          h("li", "Nothing is sent anywhere but your own Meowfee server."))),
      box);
  });
}

// A PDF that needs its password: ask, then read it again. The password is sent only with this file.
function askPassword(message, retry) {
  const input = h("input", { type: "password", autocomplete: "off", placeholder: "PDF password" });
  const go = () => { if (input.value) retry(input.value); };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  setTimeout(() => input.focus(), 0);
  return h("div.stack", h("p.warn-text", message), h("label.field", h("span", "Password"), input), h("button.btn.block", { onclick: go }, "Open the statement"));
}

// The preview: what will be added, linked or skipped, each line editable.
function review(m, pv, close, remap, retable, reread) {
  const acc = m.account.find((a) => a.id === pv.account), cur = pv.currency || curOf(acc);
  const others = m.account.filter((a) => canEdit(a) && a.id !== pv.account && !a.archived);
  const catsFor = (t) => (t === "income" ? categories(m, "income") : categories(m, "expense")).map((c) => c.name);
  // "covered": on or before the day the balance was last set to the bank's (pv.anchor), so
  // already counted in it. Shown as new but not ticked: adding it would shift the balance.
  const rows = pv.rows.map((r) => ({ ...r, covered: r.status === "covered", status: r.status === "covered" ? "new" : r.status,
    keep: r.status === "new", link: r.status === "match", origCat: r.cat, origType: r.type, remember: false }));
  let filter = "all", shown = PAGE;
  const list = h("ul.list.import-rows"), counts = h("small.muted"), go = h("button.btn.block");
  const needsCat = (r) => r.keep && r.type !== "transfer" && !r.cat;

  const rowEl = (r) => {
    const amt = h("b.tx-amt" + (r.amount > 0 ? ".in" : ""), `${r.amount > 0 ? "+" : "−"}${money(Math.abs(r.amount), cur)}`);
    if (r.status === "imported") return h("li.imp-row.off", h("div.grow", h("small.muted", dateLabel(r.date)), h("br"), h("span", r.desc)), h("div.acc-r", amt, h("small.muted", "imported before")));
    const keep = h("input", { type: "checkbox", checked: r.keep || r.link, "aria-label": "Include" });
    keep.addEventListener("change", () => { if (r.status === "match") r.link = keep.checked; else r.keep = keep.checked; refresh(); });
    // Money out can be spending or a transfer; money in, income or a transfer. Lines
    // whose direction is uncertain can be any (choosing Income makes it money in).
    const typeSel = h("select", { "aria-label": "Type" }, TYPES.filter(([k]) => r.uncertain || k === "transfer" || (k === "income") === (r.amount > 0))
      .map(([k, l]) => h("option", { value: k, selected: r.type === k }, l)));
    const catSel = h("select", { "aria-label": "Category" }, [h("option", { value: "" }, "Pick a category"), ...catsFor(r.type).map((c) => h("option", { value: c, selected: r.cat === c }, c))]);
    const toSel = h("select", { "aria-label": r.amount < 0 ? "To account" : "From account" }, [h("option", { value: "" }, r.amount < 0 ? "To which account?" : "From which account?"),
      ...others.map((a) => h("option", { value: a.id, selected: a.id === r.to_account }, accName(a)))]);
    const remember = h("label.row.rem", (() => { const c = h("input", { type: "checkbox", checked: r.remember }); c.addEventListener("change", () => { r.remember = c.checked; }); return c; })(),
      h("small", `Always do this for “${keyOf(r.desc)}”`));
    const changed = () => { r.remember = r.cat !== r.origCat || r.type !== r.origType; remember.querySelector("input").checked = r.remember; remember.hidden = !keyOf(r.desc) || !r.remember; };
    typeSel.addEventListener("change", () => {
      r.type = typeSel.value;
      if (r.uncertain && r.type !== "transfer") {
        const a = Math.abs(r.amount) * (r.type === "income" ? 1 : -1);
        if (a !== r.amount) { r.amount = a; amt.textContent = `${a > 0 ? "+" : "−"}${money(Math.abs(a), cur)}`; amt.classList.toggle("in", a > 0); }
      }
      if (!catsFor(r.type).includes(r.cat)) r.cat = null;
      catSel.replaceChildren(h("option", { value: "" }, "Pick a category"), ...catsFor(r.type).map((c) => h("option", { value: c, selected: r.cat === c }, c)));
      toSel.hidden = r.type !== "transfer"; catSel.hidden = r.type === "transfer"; changed(); refresh();
    });
    catSel.addEventListener("change", () => { r.cat = catSel.value || null; changed(); refresh(); });
    toSel.addEventListener("change", () => { r.to_account = toSel.value ? Number(toSel.value) : null; changed(); });
    toSel.hidden = r.type !== "transfer"; catSel.hidden = r.type === "transfer"; remember.hidden = true;
    if (r.cat && !catsFor(r.type).includes(r.cat)) r.cat = null; // a suggested category you don't use
    const note = r.status === "match" ? h("small.match-note", `Already in meowfee: “${r.match.title || "transaction"}” (${dateLabel(r.match.date)}). Ticked = link them, so it isn't counted twice. `,
      h("button.linkish", { onclick: () => { r.status = "new"; r.link = false; r.keep = true; draw(); } }, "It's a different one: add it"))
      : r.covered ? h("small.muted", `Before your balance was set on ${dateLabel(pv.anchor)}, so already counted in it. Tick to add it anyway.`)
      : r.uncertain ? h("small.warn-text", "Check: couldn't tell if this was money in or out.") : r.why ? h("small.muted", r.why) : null;
    return h("li.imp-row" + (r.status === "match" ? ".match" : ""),
      keep,
      h("div.grow",
        h("div.row.between", h("small.muted", dateLabel(r.date)), amt),
        h("div.imp-desc", r.desc),
        r.status === "match" ? note : [h("div.imp-ctl", typeSel, catSel, toSel), remember, note]));
  };
  const visible = () => rows.filter((r) => filter === "all" || (filter === "new" && r.status === "new") || (filter === "match" && r.status === "match")
    || (filter === "cat" && needsCat(r)) || (filter === "check" && r.uncertain));
  const draw = () => {
    const v = visible();
    list.replaceChildren(...v.slice(0, shown).map(rowEl), v.length > shown ? h("li", h("button.btn.small.ghost", { onclick: () => { shown += PAGE; draw(); } }, `Show ${Math.min(PAGE, v.length - shown)} more`)) : null);
    refresh();
  };
  const refresh = () => {
    const add = rows.filter((r) => r.status === "new" && r.keep).length, link = rows.filter((r) => r.status === "match" && r.link).length;
    const missing = rows.filter(needsCat).length, noTo = rows.filter((r) => r.keep && r.type === "transfer" && !r.to_account).length;
    counts.textContent = `${pv.rows.length} lines: ${pv.counts.new} new, ${pv.counts.match} already in Meowfee, ${pv.counts.imported} imported before${pv.counts.covered ? `, ${pv.counts.covered} already in your balance (before ${dateLabel(pv.anchor)})` : ""}${pv.skipped ? `, ${pv.skipped} other line${pv.skipped > 1 ? "s" : ""} skipped (headings, opening balance…)` : ""}.`
      + (missing ? ` ${missing} without a category will go under Other.` : "");
    go.textContent = add + link ? `Add ${add}${link ? ` and link ${link}` : ""}` : "Nothing to add";
    go.disabled = !(add + link) || noTo > 0;
    if (noTo) go.textContent = `Pick the other account for ${noTo} transfer${noTo > 1 ? "s" : ""}`;
  };
  go.addEventListener("click", async () => {
    const chosen = rows.filter((r) => (r.status === "new" && r.keep) || (r.status === "match" && r.link));
    const lines = chosen.map((r) => ({ ref: r.ref, date: r.date, desc: r.desc, amount: r.amount, type: r.type, to_account: r.type === "transfer" ? r.to_account : null,
      cat: r.type === "transfer" ? "Savings" : r.cat || (r.amount > 0 ? "Other income" : "Other"), link: r.status === "match" ? r.match.id : null }));
    const learn = chosen.filter((r) => r.remember && keyOf(r.desc)).map((r) => ({ match: keyOf(r.desc), cat: r.cat, type: r.type, to_account: r.to_account }));
    go.disabled = true; go.textContent = "Adding…";
    try {
      const res = await api("/api/finance/import/commit", { method: "POST", body: { account: pv.account, rows: lines, learn } });
      await Promise.all([loadItems("expense", true), loadItems("fincfg", true)]);
      bus.emit("items", { kind: "expense" });
      toast(`Added ${res.added}${res.linked ? `, linked ${res.linked}` : ""}${res.skipped ? `, skipped ${res.skipped} already imported` : ""}`);
      close();
      balanceCheck(acc, pv);
    } catch (e) { fail(e); refresh(); }
  });

  // Column choices, in case the guess was wrong.
  const mapBox = h("details.import-map", h("summary", h("small", "Columns read wrong? Choose them")),
    h("div.grid2", ROLES.map(([k, l]) => {
      const s = h("select", [h("option", { value: "" }, "—"), ...pv.header.map((c, i) => h("option", { value: i, selected: pv.mapping[k] === i }, c || `Column ${i + 1}`))]);
      s.dataset.k = k;
      return h("label.field", h("span", l), s);
    })),
    pv.sample?.length ? h("div.table-wrap", h("table.slip.report", h("tr.head", pv.header.map((c) => h("td", c))), pv.sample.slice(0, 3).map((r) => h("tr", r.map((c) => h("td", String(c))))))) : null,
    h("button.btn.small", { onclick: (e) => {
      const map = {};
      e.target.closest("details").querySelectorAll("select[data-k]").forEach((s) => { map[s.dataset.k] = s.value === "" ? null : Number(s.value); });
      remap(map);
    } }, "Read again with these columns"));

  // Touch 'n Go's file holds two tables, the wallet and GO+: one goes into this account.
  const tablePick = pv.tables?.length > 1 ? h("label.field", h("span", "This file has more than one table. Import:"),
    (() => {
      const s = h("select", pv.tables.map((t) => h("option", { value: t, selected: t === pv.table }, /wallet/i.test(t) ? `${t} transactions` : `${t} transactions (a separate account)`)));
      s.addEventListener("change", () => retable(s.value));
      return s;
    })()) : null;
  // Accounts this statement moves money to and from that aren't in Meowfee yet: add them
  // here, and those lines become transfers instead of spending and income.
  const missing = (pv.missing || []).map((x) => {
    const add = h("button.btn.small", `Add a ${x.name} account`);
    add.addEventListener("click", async () => {
      add.disabled = true; add.textContent = "Adding…";
      try {
        const shared = acc?.joint ? { joint: true, private: false } : { private: true };
        const made = await addItem("account", { name: x.name, type: x.type, inst: x.inst, institution: x.name, currency: cur || curOf(acc),
          opening: x.opening != null && x.table ? x.opening : 0, ...shared });
        if (!m.account.some((a) => a.id === made.id)) m.account.push(made);
        toast(`Added ${x.name}${x.table ? `. Import this same file into ${x.name} afterwards for its own table (${x.table})` : ""}`);
        await relinkPrompt(made); // lines from an earlier import that belong to it
        reread();
      } catch (e) { fail(e); add.disabled = false; add.textContent = `Add a ${x.name} account`; }
    });
    const what = [x.lines ? `moves money to and from ${x.name} on ${x.lines} line${x.lines > 1 ? "s" : ""}` : null,
      x.table ? `has a separate ${x.table} table (${x.table_lines || 0} lines)` : null].filter(Boolean).join(" and ");
    return h("div.inst-missing", logo(x.inst), h("div.grow", h("p", `This statement ${what}, but there's no ${x.name} account in Meowfee. `,
      x.lines ? "Add it and those lines become transfers, not spending and income." : ""),
      x.table && x.opening != null ? h("small.muted", `It starts with ${money(x.opening, cur)} in it (from the ${x.table} table).`) : null, add));
  });
  draw();
  return h("div.stack",
    ...missing,
    tablePick,
    counts,
    pv.signs_unknown ? h("p.warn-text", "This file doesn't say which lines are money in. They're all counted as spending: change the ones that were money in to Income or Transfer.")
      : pv.unsure ? h("p.warn-text", `${pv.unsure} line${pv.unsure > 1 ? "s" : ""} couldn't be worked out as money in or out and ${pv.unsure > 1 ? "are" : "is"} counted as spending: see “To check”.`) : null,
    pv.signs_from_balance ? h("small.muted", "Money in and out was worked out from the running balance and the transaction types.") : null,
    pv.unsure ? h("div.row", h("small.muted", "All lines to check are: "),
      ...[["expense", "Spending"], ["income", "Income"]].map(([t, l]) => h("button.btn.small.ghost", { onclick: () => {
        rows.filter((r) => r.uncertain && r.status === "new").forEach((r) => {
          r.type = t; r.amount = Math.abs(r.amount) * (t === "income" ? 1 : -1);
          if (!catsFor(t).includes(r.cat)) r.cat = null;
        });
        draw();
      } }, l))) : null,
    mapBox,
    h("div.chips", [["all", "All"], ["new", "New"], ["cat", "Need a category"], ["match", "Already in Meowfee"], ["check", "To check"]].map(([k, l]) =>
      h("button.chip" + (filter === k ? ".on" : ""), { onclick: (e) => { filter = k; shown = PAGE; e.target.parentElement.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === e.target)); draw(); } }, l))),
    list,
    h("div.set-save", go));
}

// After importing: does Meowfee's balance match the statement's closing balance?
function balanceCheck(acc, pv) {
  const cb = pv.closing_balance;
  if (!cb || !acc) return;
  // The balance was set to the bank's after this statement ended: adjusting to this older
  // closing balance would move today's balance away from the bank's again.
  if (closingSuperseded(pv.anchor, cb.date)) return;
  setTimeout(async () => {
    const m = await loadMoney(true);
    const a = m.account.find((x) => x.id === acc.id) || acc;
    const ours = accountBalance(m, a, cb.date);
    const statement = isLiability(a) ? -Math.abs(cb.balance) : cb.balance;
    const diff = Math.round((statement - ours) * 100) / 100;
    if (Math.abs(diff) < 0.01) return toast(`✅ ${a.name} matches the statement: ${money(statement, curOf(a))} on ${dateLabel(cb.date)}`);
    sheet("Balance check", (close) => h("div.stack",
      h("p", `On ${dateLabel(cb.date)} the statement says ${a.name} had `, h("b", money(statement, curOf(a))), `, but Meowfee works out `, h("b", money(ours, curOf(a))), ` (a difference of ${money(Math.abs(diff), curOf(a))}).`),
      h("p.muted", "Usually it's transactions from before this statement that aren't in Meowfee, or a different opening balance."),
      h("button.btn.block", { onclick: async () => {
        try {
          await addItem("expense", { type: diff > 0 ? "income" : "expense", amount: Math.abs(diff), currency: curOf(a), account: a.id, title: "Balance adjustment (statement)",
            cat: diff > 0 ? "Other income" : "Other", split: "mine", private: linkPrivate(m, [a.id]), date: cb.date, tags: ["adjustment"] });
          toast("Balance now matches the statement"); close();
        } catch (e) { fail(e); }
      } }, `Add a ${money(Math.abs(diff), curOf(a))} adjustment on ${dateLabel(cb.date)}`),
      h("button.btn.ghost.block", { onclick: close }, "Leave it")));
  }, 400);
}
