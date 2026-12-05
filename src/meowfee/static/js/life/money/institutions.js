// life/money/institutions — banks, e-wallets and platforms with their official
// logos (read from each one's website by your own Meowfee server), the picker in
// the account form, and linking transactions that were saved before an account
// existed ("eWallet Cash Out … to GO+" imported as spending, before GO+ was added).
import { h, sheet, toast, fail, money, dateLabel, bus } from "../../core.js";
import { fx } from "./shared.js";
import { loadItems } from "../../ui/items.js";
import { api } from "../../application/remote.js";

const COUNTRY = { MYR: "MY", SGD: "SG", IDR: "ID", THB: "TH", PHP: "PH", VND: "VN", BND: "BN", HKD: "HK", INR: "IN", AUD: "AU", GBP: "GB", USD: "US", CNY: "CN" };
export const COUNTRIES = {
  MY: ["🇲🇾", "Malaysia"], SG: ["🇸🇬", "Singapore"], ID: ["🇮🇩", "Indonesia"], TH: ["🇹🇭", "Thailand"], PH: ["🇵🇭", "Philippines"], VN: ["🇻🇳", "Vietnam"],
  BN: ["🇧🇳", "Brunei"], HK: ["🇭🇰", "Hong Kong"], IN: ["🇮🇳", "India"], CN: ["🇨🇳", "China"], AU: ["🇦🇺", "Australia"], GB: ["🇬🇧", "United Kingdom"], US: ["🇺🇸", "United States"],
};
const ORDER = Object.keys(COUNTRIES);
let listP = null;
export const institutions = () => (listP ||= api("/api/finance/institutions").then((r) => r.institutions).catch(() => { listP = null; return []; }));

/** Initials on a colour of its own, for anyone without a logo (nothing is loaded from elsewhere). */
export function initials(name = "?", cls = "inst-logo") {
  const words = String(name).replace(/\(.*?\)/g, "").split(/[\s/&+-]+/).filter((w) => /\w/.test(w));
  const txt = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "?").slice(0, 2)).toUpperCase();
  let hue = 0;
  for (const c of String(name)) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  return h("span." + cls + ".inst-initials", { style: { background: `hsl(${hue} 55% 46%)` }, "aria-hidden": "true" }, txt);
}

/** The official logo, falling back to `fallback` (a node) if there's none. */
export function logo(id, fallback = null, cls = "inst-logo") {
  const img = h("img." + cls, { src: `/api/finance/logo/${encodeURIComponent(id)}`, alt: "", loading: "lazy", decoding: "async" });
  img.addEventListener("error", () => { if (fallback) img.replaceWith(fallback); else img.style.visibility = "hidden"; }, { once: true });
  return img;
}

const norm = (t) => String(t || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f'’.]/g, "");
/** Search the list: name, id, type ("e-wallet") or country name; your country first. */
export function searchInstitutions(all, query, mine = "") {
  const q = norm(query).trim();
  const words = q.split(/\s+/).filter(Boolean);
  const hay = (x) => norm(`${x.name} ${x.id} ${x.type === "ewallet" ? "e-wallet ewallet wallet" : x.type} ${COUNTRIES[x.country]?.[1] || "worldwide global"}`);
  const rank = (x) => (x.country === mine ? 0 : !x.country ? 1 : 2 + ORDER.indexOf(x.country) / 100);
  return all.filter((x) => words.every((w) => hay(x).includes(w)))
    .sort((a, b) => rank(a) - rank(b) || (norm(a.name).startsWith(q) ? 0 : 1) - (norm(b.name).startsWith(q) ? 0 : 1) || a.name.localeCompare(b.name));
}

/**
 * The "Bank / provider" field: type to search, pick from the list (grouped by country, with
 * logos or initials), or choose "Other" to keep what you typed for one that isn't listed.
 * get() -> the name; .inst -> the picked id. onPick(inst) lets the form fill in the name and type.
 */
export function instPicker(a, onPick) {
  let inst = a.inst || null, all = [];
  const input = h("input", { type: "search", name: "institution", placeholder: "Search: Maybank, Touch 'n Go, DANA, GCash, DBS…", autocomplete: "off", value: a.institution || "",
    role: "combobox", "aria-expanded": "false", "aria-autocomplete": "list" });
  const badge = h("span.inst-badge");
  const list = h("ul.inst-list", { role: "listbox", hidden: true });
  const nameOf = (id) => all.find((x) => x.id === id)?.name || input.value;
  const showBadge = () => badge.replaceChildren(inst ? logo(inst, initials(nameOf(inst))) : h("span.inst-none", "🏦"));
  const mine = COUNTRY[fx.base] || "";
  const opt = (x) => h("li", h("button.inst-opt", { type: "button", role: "option", onmousedown: (e) => e.preventDefault(), onclick: () => choose(x) },
    logo(x.id, initials(x.name)), h("span.grow", x.name, x.parent ? h("small.muted", ` in ${all.find((p) => p.id === x.parent)?.name || ""}`) : null),
    h("small.muted", x.type === "ewallet" ? "e-wallet" : x.type)));
  const head = (c) => h("li.inst-group", { role: "presentation" }, h("small", c ? `${COUNTRIES[c]?.[0] || ""} ${COUNTRIES[c]?.[1] || c}` : "🌐 Worldwide"));
  const draw = () => {
    const typed = input.value.trim();
    const hits = searchInstitutions(all, typed, mine);
    const rows = [];
    let last;
    for (const x of hits) { const c = x.country || ""; if (c !== last) { rows.push(head(c)); last = c; } rows.push(opt(x)); }
    const exact = hits.some((x) => norm(x.name) === norm(typed));
    list.replaceChildren(
      ...(typed && !exact ? [h("li", h("button.inst-opt.inst-other", { type: "button", role: "option", onmousedown: (e) => e.preventDefault(), onclick: () => keepTyped() },
        initials(typed), h("span.grow", `Other: use “${typed}”`), h("small.muted", "not listed")))] : []),
      ...rows,
      !hits.length ? h("li", h("small.muted", "Nothing listed by that name: choose Other to keep it as typed.")) : null);
    list.hidden = false; input.setAttribute("aria-expanded", "true");
  };
  const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); };
  const choose = (x) => { inst = x.id; input.value = x.name; close(); showBadge(); onPick?.(x); };
  const keepTyped = () => { inst = null; close(); showBadge(); toast(`Kept “${input.value.trim()}”`); };
  input.addEventListener("focus", async () => { all = await institutions(); draw(); });
  input.addEventListener("input", () => { inst = null; showBadge(); draw(); });
  input.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); if (e.key === "Enter") { e.preventDefault(); const first = list.querySelector(".inst-opt:not(.inst-other)"); if (first && input.value.trim()) first.click(); else keepTyped(); } });
  // pressing a suggestion keeps the focus in the box, so leaving the box closes the list at once
  list.addEventListener("pointerdown", (e) => e.preventDefault());
  input.addEventListener("blur", close);
  institutions().then((x) => { all = x; showBadge(); });
  showBadge();
  const node = h("div.inst-pick", h("div.inst-field", badge, input), list);
  node.get = () => input.value.trim();
  Object.defineProperty(node, "inst", { get: () => (input.value.trim() ? inst : null) });
  return node;
}

/**
 * Transactions already in Meowfee that moved money to or from `acc` but were saved as
 * spending or income elsewhere: offer to turn them into transfers. Resolves with how many
 * were linked. `quiet`: say nothing if there are none.
 */
export async function relinkPrompt(acc, { quiet = true } = {}) {
  let found;
  try { found = await api(`/api/finance/relink?account=${acc.id}`); } catch (e) { if (!quiet) fail(e); return 0; }
  if (!found.count) { if (!quiet) toast(`No transactions elsewhere look like moves to or from ${acc.name}`); return 0; }
  return new Promise((resolve) => {
    let done = false;
    sheet(`Link to ${acc.name}?`, (close) => {
      const go = h("button.btn.block", `Link all ${found.count} as transfers`);
      go.addEventListener("click", async () => {
        go.disabled = true; go.textContent = "Linking…";
        try {
          const r = await api("/api/finance/relink", { method: "POST", body: { account: acc.id, ids: found.ids } });
          await loadItems("expense", true); bus.emit("items", { kind: "expense" });
          toast(`Linked ${r.linked} to ${acc.name}`); done = true; close(); resolve(r.linked);
        } catch (e) { fail(e); go.disabled = false; }
      });
      return h("div.stack",
        h("p", `${found.count} transaction${found.count > 1 ? "s" : ""} already in Meowfee moved money to or from ${acc.name}, but ${found.count > 1 ? "were" : "was"} saved as spending or income in another account (probably imported before ${acc.name} was added).`),
        h("ul.list", found.examples.map((x) => h("li.row.between", h("div.grow", h("small.muted", dateLabel(x.date)), h("br"), h("span", x.title || "")),
          h("b.tx-amt" + (x.type === "income" ? ".in" : ""), `${x.type === "income" ? "+" : "−"}${money(x.amount)}`)))),
        found.count > found.examples.length ? h("small.muted", `…and ${found.count - found.examples.length} more like these.`) : null,
        h("small.muted", "Linking turns each into a transfer between the two accounts, so it stops counting as spending or income and both balances are right."),
        go,
        h("button.btn.ghost.block", { onclick: () => close() }, "Not now"));
    }, { onClose: () => { if (!done) resolve(0); } });
  });
}
