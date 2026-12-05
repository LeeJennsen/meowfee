// life/money/quickadd — add a transaction by typing it the way you'd say it:
// "grab 12.50", "lunch 18 shared", "salary 5000 in", "tng reload 50 from
// maybank", "rm20 kopi yesterday", "1.2k rent". Meowfee shows what it understood
// before saving, and "More details" opens the full form already filled in.
// A receipt photo can fill it too (when the server can read receipts).
import { h, store, sheet, money, toast, fail, dayKey, dateLabel } from "../../core.js";
import { services } from "../../application/services.js";
import { mine } from "../common.js";
import { categories, cfgOf, fx, curOf, canEdit, isLiability } from "./shared.js";
import { transactionForm } from "./forms.js";
import { glyph } from "../../ui/kit.js";
import { api } from "../../application/remote.js";

const CURS = { rm: "MYR", myr: "MYR", "s$": "SGD", sgd: "SGD", rp: "IDR", idr: "IDR", usd: "USD", "$": "USD", "us$": "USD", eur: "EUR", "€": "EUR", gbp: "GBP", "£": "GBP", thb: "THB", jpy: "JPY", "¥": "JPY" };
const WORDS = [
  [/\b(grab ?food|food ?panda|shopee ?food|lunch|dinner|breakfast|brunch|supper|makan|nasi|mamak|kopi|coffee|teh|tea|bubble ?tea|boba|mcd|kfc|pizza|snack)\b/, "Food"],
  [/\b(grab|taxi|petrol|fuel|minyak|parking|toll|tol|lrt|mrt|bus|train|ktm|e-?hailing)\b/, "Transport"],
  [/\b(groceries|grocery|aeon|lotus|tesco|giant|mydin|jaya grocer|99 ?speedmart|pasar|market)\b/, "Groceries"],
  [/\b(rent|sewa)\b/, "Rent"], [/\b(tnb|electric|electricity|water bill|air|unifi|internet|wifi|phone bill|postpaid|prepaid|bill)\b/, "Bills"],
  [/\b(netflix|spotify|youtube|disney|icloud|chatgpt|subscription)\b/, "Subscriptions"],
  [/\b(movie|cinema|gsc|tgv|game|steam|karaoke|concert)\b/, "Fun"], [/\b(shopee|lazada|shopping|clothes|shoes|uniqlo)\b/, "Shopping"],
  [/\b(doctor|clinic|klinik|pharmacy|medicine|ubat|dental|dentist|guardian|watsons)\b/, "Health"],
  [/\b(insurance|takaful)\b/, "Insurance"], [/\b(gift|present|hadiah|ang ?pao|duit raya)\b/, "Gifts"], [/\b(date night|date)\b/, "Dates"],
  [/\b(zakat|donation|derma|sedekah|charity)\b/, "Charity & zakat"], [/\b(flight|hotel|airbnb|trip|holiday|cuti)\b/, "Travel"],
  [/\b(tuition|school|yuran|course|book|books)\b/, "Education"], [/\b(baby|diaper|lampin|kids?|anak|toys?)\b/, "Kids"],
];
const INCOME = /\b(salary|gaji|paid me|got paid|received|terima|income|bonus|refund|cashback|dividend|interest|freelance|commission)\b|(^|\s)(in|\+)(\s|$)/;
const INCOME_CAT = [[/\b(salary|gaji)\b/, "Salary"], [/\bbonus\b/, "Bonus"], [/\b(refund|cashback)\b/, "Refund"], [/\bdividend\b/, "Dividends"], [/\binterest\b/, "Interest"], [/\b(freelance|commission|side)\b/, "Side income"], [/\b(gift|ang ?pao)\b/, "Gift"]];
const MOVE = /\b(transfer|move|moved|top ?up|reload|save|saved|to savings)\b/;
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

// Account names and their usual short forms.
function accountMatchers(m) {
  return m.account.filter((a) => canEdit(a) && !a.archived && !isLiability(a)).map((a) => {
    const n = a.name.toLowerCase(), keys = new Set([n, n.split(/\s+/)[0]]);
    if (/touch|tng/.test(n)) ["tng", "touch n go", "touchngo", "ewallet", "e-wallet"].forEach((k) => keys.add(k));
    if (a.type === "cash") keys.add("cash");
    if (a.institution) keys.add(String(a.institution).toLowerCase());
    return { a, keys: [...keys].filter((k) => k.length >= 2) };
  });
}

export function parse(m, text) {
  const raw = ` ${text.toLowerCase().trim()} `;
  let rest = raw;
  const out = { type: "expense", amount: null, currency: null, cat: null, account: null, to_account: null, split: "mine", date: dayKey(), title: "" };
  // Amount (and currency): "rm12.50", "12.50", "1.2k", "s$30".
  const am = rest.match(/(?:^|\s)(rm|myr|s\$|sgd|rp|idr|usd|us\$|\$|eur|€|gbp|£|thb|jpy|¥)?\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(k)?\s?(rm|myr|sgd|idr|usd|eur|gbp|thb|jpy)?(?=\s|$)/i);
  if (am) {
    out.amount = Number(am[2].replace(/,/g, "")) * (am[3] ? 1000 : 1);
    const c = (am[1] || am[4] || "").toLowerCase();
    if (c) out.currency = CURS[c] || c.toUpperCase();
    rest = rest.replace(am[0], " ");
  }
  // When.
  const dm = rest.match(/\b(today|hari ini|yesterday|semalam|kelmarin|(\d+) days? ago|last (sunday|monday|tuesday|wednesday|thursday|friday|saturday)|(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?)\b/);
  if (dm) {
    const d = new Date();
    if (/yesterday|semalam/.test(dm[1])) d.setDate(d.getDate() - 1);
    else if (/kelmarin/.test(dm[1])) d.setDate(d.getDate() - 2);
    else if (dm[2]) d.setDate(d.getDate() - Number(dm[2]));
    else if (dm[3]) { const want = DAYS.indexOf(dm[3]); do d.setDate(d.getDate() - 1); while (d.getDay() !== want); }
    else if (dm[4]) { const y = dm[6] ? (dm[6].length === 2 ? 2000 + Number(dm[6]) : Number(dm[6])) : d.getFullYear(); d.setFullYear(y, Number(dm[5]) - 1, Number(dm[4])); if (!dm[6] && d > new Date()) d.setFullYear(y - 1); }
    out.date = dayKey(d);
    rest = rest.replace(dm[0], " ");
  }
  // Who it's for.
  const p = store.partner?.display_name?.toLowerCase();
  if (/\b(shared|share|split|50\/50|together|both|kita)\b/.test(rest)) { out.split = "shared"; rest = rest.replace(/\b(shared|share|split|50\/50|together|both|kita)\b/, " "); }
  else if (p && new RegExp(`\\bfor ${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(rest)) { out.split = "for_partner"; rest = rest.replace(new RegExp(`\\bfor ${p}\\b`), " "); }
  // Accounts: "from maybank", "to tng", or just mentioned.
  const accs = accountMatchers(m);
  const find = (s) => accs.find(({ keys }) => keys.some((k) => new RegExp(`(^|\\s)${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`).test(s)))?.a || null;
  const toM = rest.match(/\b(?:to|into|ke)\s+([a-z0-9' &-]+?)(?=\s(?:from|via|with|using|on)\b|\s*$)/);
  const fromM = rest.match(/\b(?:from|via|with|using|on|guna|dari)\s+([a-z0-9' &-]+?)(?=\s(?:to|into)\b|\s*$)/);
  const toAcc = toM ? find(` ${toM[1]} `) : null, fromAcc = fromM ? find(` ${fromM[1]} `) : null;
  // "reload tng 50 from maybank": a move word, a from-account and another account named.
  const other = !toAcc && fromAcc && MOVE.test(rest) ? find(rest.replace(fromM[0], " ")) : null;
  if (toAcc && (MOVE.test(rest) || fromAcc)) { out.type = "transfer"; out.to_account = toAcc.id; out.account = fromAcc?.id ?? null; rest = rest.replace(toM[0], " ").replace(fromM?.[0] || "\u0000", " "); }
  else if (other && other.id !== fromAcc.id) { out.type = "transfer"; out.to_account = other.id; out.account = fromAcc.id; rest = rest.replace(fromM[0], " "); }
  else {
    const acc = fromAcc || find(rest);
    if (acc) { out.account = acc.id; if (fromM) rest = rest.replace(fromM[0], " "); }
  }
  // Income or spending, and the category.
  if (out.type !== "transfer" && INCOME.test(rest)) {
    out.type = "income";
    out.cat = INCOME_CAT.find(([re]) => re.test(rest))?.[1] || "Other income";
    rest = rest.replace(/(^|\s)(in|\+)(\s|$)/, " ");
  } else if (out.type === "expense") {
    // Your own remembered rules first (from statement imports), then common words, then a category you named.
    const rule = (cfgOf(m).import_rules || []).find((r) => r.match && r.cat && rest.toUpperCase().includes(String(r.match).toUpperCase()));
    out.cat = rule?.cat || WORDS.find(([re]) => re.test(rest))?.[1] || categories(m, "expense").find((c) => rest.includes(` ${c.name.toLowerCase()} `))?.name || null;
  }
  if (out.type === "transfer") out.cat = "Savings";
  // No account named: the one your latest transaction of this kind used (shown before saving).
  if (!out.account && out.type !== "transfer") {
    const last = [...m.expense].filter((x) => mine(x) && (x.type || "expense") === out.type && x.account && m.account.some((a) => a.id === x.account && canEdit(a) && !a.archived))
      .sort((a, b) => (b.created_at || 0) - (a.created_at || 0))[0];
    if (last) { out.account = last.account; out.guessedAccount = true; }
  }
  const cur = out.currency || curOf(m.account.find((a) => a.id === out.account)) || fx.base;
  out.currency = cur;
  const words = rest.replace(/\b(from|via|with|using|on|for|to|into|spent|paid|bayar|beli|buy|bought)\b/g, " ").replace(/\s+/g, " ").trim();
  out.title = words ? words.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 80) : out.cat || (out.type === "income" ? "Income" : "Spending");
  return out;
}

export function quickAdd(m) {
  sheet("Add money in or out", (close) => {
    const input = h("input.quick-input", { placeholder: "e.g. grab 12.50 · lunch 18 shared · salary 5000 in", autocomplete: "off", enterkeyhint: "done" });
    const preview = h("div.quick-preview");
    let parsed = null;
    const show = () => {
      parsed = input.value.trim() ? parse(m, input.value) : null;
      if (!parsed) return preview.replaceChildren(h("small.muted", "Type what happened: the amount, what for, and optionally the account, who it's for, and when."));
      const acc = m.account.find((a) => a.id === parsed.account), to = m.account.find((a) => a.id === parsed.to_account);
      const chips = [
        [parsed.type === "income" ? "Income" : parsed.type === "transfer" ? "Transfer" : "Spending", ""],
        [parsed.amount ? money(parsed.amount, parsed.currency) : "amount?", parsed.amount ? "" : "warn"],
        [parsed.cat || "category?", parsed.cat ? "" : "warn"],
        [parsed.title, ""],
        parsed.type === "transfer" ? [`${acc?.name || "outside Meowfee"} → ${to?.name}`, ""] : [acc ? `${parsed.type === "income" ? "into" : "from"} ${acc.name}${parsed.guessedAccount ? " (as last time)" : ""}` : "no account", acc ? "" : "dim"],
        [parsed.date === dayKey() ? "today" : dateLabel(parsed.date), ""],
        parsed.type === "expense" ? [parsed.split === "shared" ? "50/50" : parsed.split === "for_partner" ? `for ${store.partner?.display_name}` : "just me", ""] : null,
      ].filter(Boolean);
      preview.replaceChildren(h("div.chips", chips.map(([t, tone]) => h("span.mpill" + (tone ? "." + tone : ""), t))));
    };
    const save = async () => {
      if (!parsed?.amount) return toast("Add the amount, e.g. “grab 12.50”");
      const out = { type: parsed.type, amount: parsed.amount, currency: parsed.currency, title: parsed.title, cat: parsed.cat || (parsed.type === "income" ? "Other income" : "Other"),
        date: parsed.date, account: parsed.account, to_account: parsed.to_account, split: parsed.type === "expense" ? parsed.split : "mine", tags: [], fields: {} };
      out.private = false;
      if (out.type === "transfer" && out.account === out.to_account) return toast("Pick two different accounts");
      try {
        await services.finance.recordTransaction({ type: out.type, amount: out.amount, currency: out.currency || fx.base, date: out.date, wallet: out.account,
          toWallet: out.to_account, category: out.cat, title: out.title, split: out.split, extra: { private: false, fields: {} } });
        toast(`Added ${money(out.amount, out.currency)} · ${out.cat}`); close();
      } catch (e) { fail(e); }
    };
    input.addEventListener("input", show);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); save(); } });
    const scan = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true });
    scan.addEventListener("change", async () => {
      const f = scan.files?.[0];
      if (!f) return;
      preview.replaceChildren(h("small.muted", "Reading the receipt…"));
      try {
        const r = await api("/api/finance/receipt", { method: "POST", raw: await f.arrayBuffer(), type: f.type || "image/jpeg", label: f.name || "Receipt" });
        if (!r.amount) { preview.replaceChildren(h("small.warn-text", "Couldn't find the total on that photo. Type it instead.")); return; }
        input.value = [r.merchant || "", r.amount, r.date ? r.date.split("-").reverse().slice(0, 2).join("/") + (r.date.slice(0, 4) !== String(new Date().getFullYear()) ? `/${r.date.slice(0, 4)}` : "") : ""].filter(Boolean).join(" ");
        show();
        preview.append(h("small.muted", ` From the receipt${r.tax ? ` (incl. tax ${r.tax})` : ""}. Check it, then Add.`));
      } catch (e) { preview.replaceChildren(h("small.warn-text", e.message)); }
    });
    show();
    return h("div.stack",
      input, preview,
      h("div.grid2",
        h("button.btn.block", { onclick: save }, "Add"),
        h("button.btn.ghost.block", { onclick: () => { close(); transactionForm(m, parsed ? { type: parsed.type, amount: parsed.amount, currency: parsed.currency, title: parsed.title, cat: parsed.cat,
          account: parsed.account, to_account: parsed.to_account, split: parsed.split, date: parsed.date } : {}); } }, "More details")),
      h("button.btn.small.ghost", { onclick: () => scan.click() }, glyph("photos"), " Scan a receipt"), scan);
  });
}

