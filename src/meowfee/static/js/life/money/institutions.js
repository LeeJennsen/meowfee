// life/money/institutions — banks, e-wallets and platforms with their official
// logos (read from each one's website by your own Meowfee server), the picker in
// the account form, and linking transactions that were saved before an account
// existed ("eWallet Cash Out … to GO+" imported as spending, before GO+ was added).
import { h, api, sheet, toast, fail, money, dateLabel, loadItems, bus } from "../../core.js";
import { fx } from "./shared.js";

const COUNTRY = { MYR: "MY", SGD: "SG", IDR: "ID" };
const FLAG = { MY: "🇲🇾", SG: "🇸🇬", ID: "🇮🇩" };
let listP = null;
export const institutions = () => (listP ||= api("/api/finance/institutions").then((r) => r.institutions).catch(() => { listP = null; return []; }));

/** The official logo, falling back to `fallback` (a node) if there's none. */
export function logo(id, fallback = null, cls = "inst-logo") {
  const img = h("img." + cls, { src: `/api/finance/logo/${encodeURIComponent(id)}`, alt: "", loading: "lazy", decoding: "async" });
  img.addEventListener("error", () => { if (fallback) img.replaceWith(fallback); else img.style.visibility = "hidden"; }, { once: true });
  return img;
}

/**
 * The "Bank / provider" field: type to search, pick from the list with logos, or keep
 * what you typed for one that isn't listed. get() -> the name; .inst -> the picked id.
 * onPick(inst) lets the form fill in the name and type.
 */
export function instPicker(a, onPick) {
  let inst = a.inst || null, all = [];
  const input = h("input", { type: "text", name: "institution", placeholder: "Search: Maybank, Touch 'n Go, GO+, DBS, BCA…", autocomplete: "off", value: a.institution || "" });
  const badge = h("span.inst-badge");
  const list = h("ul.inst-list", { role: "listbox", hidden: true });
  const showBadge = () => badge.replaceChildren(inst ? logo(inst) : h("span.inst-none", "🏦"));
  const mine = COUNTRY[fx.base] || "";
  const draw = () => {
    const q = input.value.trim().toLowerCase().replace(/['’]/g, "");
    const hits = all.filter((x) => !q || x.name.toLowerCase().replace(/['’]/g, "").includes(q) || x.id.includes(q))
      .sort((x, y) => (y.country === mine) - (x.country === mine) || (!x.country) - (!y.country))
      .slice(0, q ? 12 : 40);
    list.replaceChildren(...hits.map((x) => h("li", h("button.inst-opt", { type: "button", role: "option", onmousedown: (e) => e.preventDefault(), onclick: () => choose(x) },
      logo(x.id), h("span.grow", x.name, x.parent ? h("small.muted", ` in ${all.find((p) => p.id === x.parent)?.name || ""}`) : null),
      h("small.muted", `${FLAG[x.country] || "🌐"} ${x.type === "ewallet" ? "e-wallet" : x.type}`)))),
      q && !hits.some((x) => x.name.toLowerCase() === q) ? h("li", h("small.muted", `Not listed? Keep “${input.value.trim()}” as you typed it.`)) : null);
    list.hidden = false;
  };
  const choose = (x) => {
    inst = x.id; input.value = x.name; list.hidden = true; showBadge();
    onPick?.(x);
  };
  input.addEventListener("focus", async () => { all = await institutions(); draw(); });
  input.addEventListener("input", () => { inst = null; showBadge(); draw(); });
  input.addEventListener("blur", () => setTimeout(() => { list.hidden = true; }, 150));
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
