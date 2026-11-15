// life/money/invest — everything you've put money into, tracked the way it
// actually works:
//   • units × price  — shares, ETFs, unit trusts, gold, crypto
//   • just its value — FD, EPF/CPF, a broker or fund-manager account, robo,
//                      property: money in, money out, and what it's worth now
// Money moved in or out can come from / go to one of your accounts, so bank
// balances, net worth, Plan and Reports all move with it.
import { h, api, toast, fail, sheet, formSheet, confirmBox, addItem, saveItem, removeItem, dayKey, money, donut, PALETTE, dateLabel, bars } from "../../core.js";
import { mine } from "../common.js";
import { ASSETS, trackOf, portfolio, position, curOf, fx, toBase, pct, kpi, pill, currencyOptions, futureValue, cfgOf, isLiability, ACCOUNT_TYPES, hasRate, livePrice, market,
  canEdit, ownerPill, sharingField, applySharing, linkPrivate, inView, viewLabel, view } from "./shared.js";

export { ASSETS };
const UNIT_TX = [["buy", "Buy"], ["sell", "Sell"], ["dividend", "Dividend"], ["interest", "Interest"], ["fee", "Fee"], ["tax", "Tax"], ["split", "Split"]];
const VALUE_TX = [["deposit", "Add money"], ["withdraw", "Take money out"], ["value", "Update its value"], ["interest", "Interest / dividend"], ["fee", "Fee"]];
const TX_LABEL = Object.fromEntries([...UNIT_TX, ...VALUE_TX, ["interest", "Interest / dividend"]]);

// Monthly pension contributions (you + employer) from Pay & tax, if any.
export function pensionMonthly(pay) {
  if (!pay) return 0;
  const mine_ = (pay.monthly?.lines || []).filter((l) => ["epf", "cpf", "jht", "jp"].includes(l.key)).reduce((s, l) => s + l.amount, 0);
  const er = (pay.employer?.lines || []).filter((l) => /^(EPF|CPF|BPJS (JHT|JP))/.test(l.label)).reduce((s, l) => s + l.amount, 0);
  return Math.round((mine_ + er) * 100) / 100;
}

// Money can come from / go to my own or a joint everyday account.
const cashAccounts = (m) => m.account.filter((a) => canEdit(a) && !a.archived && !isLiability(a) && ACCOUNT_TYPES[a.type]?.[3]);
// An investment record is as private as its holding, and visible whenever it
// touches an account the partner can see (so both see the same balances).
const itxPrivate = (m, hd, account) => !!hd.private && !hd.joint && linkPrivate(m, [account], true);
const accountOptions = (m, none) => [["", none], ...cashAccounts(m).map((a) => [a.id, `${a.emoji || ACCOUNT_TYPES[a.type]?.[0] || ""} ${a.name}`])];

export function investments(m, state, draw, ctx) {
  const pf = portfolio(m);
  const cfg = cfgOf(m);
  const byAsset = {}, byCur = {};
  for (const { hd, p, cur } of pf.rows) {
    const v = toBase(p.value, cur);
    byAsset[hd.asset] = (byAsset[hd.asset] || 0) + v;
    byCur[cur] = (byCur[cur] || 0) + v;
  }
  // Keep EPF/CPF contributions in step with Pay & tax.
  const fromPay = pensionMonthly(ctx?.pay);
  for (const { hd } of pf.rows) {
    if (mine(hd) && hd.monthly_from_pay && fromPay && Math.abs((hd.monthly || 0) - fromPay) > 0.5) saveItem("holding", hd.id, { monthly: fromPay }).catch(() => {});
  }
  const assets = Object.entries(byAsset).sort((a, b) => b[1] - a[1]);
  const expected = (hd) => (hd.expected_return || (trackOf(hd, m) === "value" && hd.rate ? hd.rate : cfg.default_return ?? 5)) - (hd.fee_rate || 0);
  const weighted = pf.value ? pf.rows.reduce((s, r) => s + toBase(r.p.value, r.cur) * expected(r.hd), 0) / pf.value : cfg.default_return ?? 5;
  const regular = pf.rows.reduce((s, r) => s + toBase(r.hd.monthly || 0, r.cur), 0);
  state.years ||= 10;
  state.add ??= Math.round(regular) || 500;
  const proj = [0, 1, 2, 3, 5, 10, 15, 20, 30].filter((y) => y <= Math.max(state.years, 5)).map((y) => ({ label: `${y}y`, a: Math.round(futureValue(pf.value, state.add, weighted, y * 12)) }));

  return h("div",
    h("section.card.networth",
      h("small", `Investments · ${viewLabel()} (${fx.base})`), h("div.net", money(pf.value)),
      h("div.kpis",
        kpi("Put in (net)", money(pf.cost)),
        kpi("Gain / loss", `${pf.gain >= 0 ? "+" : "−"}${money(Math.abs(pf.gain))}`, { tone: pf.gain >= 0 ? "in" : "out", sub: pf.cost ? pct(pf.gain / pf.cost, 1) : "" }),
        kpi("Dividends & interest paid out", money(pf.income), { tone: "in" }),
        kpi("Fees & taxes paid", money(pf.fees + pf.taxes), { tone: pf.fees + pf.taxes ? "out" : "" }),
        regular ? kpi("Added every month", money(regular), { sub: "regular contributions" }) : kpi("Yearly holding fees", money(pf.annualFee), { sub: pf.value ? `${pct(pf.annualFee / pf.value, 2)} of value` : "" })),
      Object.keys(byCur).length > 1 ? h("small.muted", `Shown in ${fx.base} at today's rates; currency moves change these too.`) : null),

    h("section.card", h("div.row.between", h("h3", "Holdings"), h("button.btn.small", { onclick: () => holdingForm(m, {}, ctx) }, "+ Add")),
      pf.rows.length ? h("ul.list", [...pf.rows].sort((a, b) => toBase(b.p.value, b.cur) - toBase(a.p.value, a.cur)).map(({ hd, p, cur }) => {
        const value = trackOf(hd, m) === "value";
        const sub = [ASSETS[hd.asset]?.[1], hd.platform,
          value ? (hd.rate ? `${hd.rate}% a year` : null) : p.units ? `${+p.units.toFixed(4)} units` : null,
          hd.monthly ? `+${money(hd.monthly, cur)}/mo${hd.monthly_from_pay ? " from pay" : ""}` : null,
          hd.maturity ? `matures ${dateLabel(hd.maturity)}` : null].filter(Boolean).join(" · ");
        return h("li.tx", { onclick: () => holdingSheet(m, hd, ctx), tabindex: 0 },
          h("span.tx-i", ASSETS[hd.asset]?.[0] || "📈"),
          h("div.grow", h("b", hd.name), " ", ownerPill(hd), h("br"), h("small.muted", sub)),
          h("div.acc-r", h("b", money(p.value, cur)),
            hasRate(cur) && cur !== fx.base ? h("small.muted", `≈ ${money(toBase(p.value, cur))}`) : !hasRate(cur) ? h("small.bad-text", "no rate") : null,
            p.cost || p.gain ? h("small.tx-amt" + (p.gain >= 0 ? ".in" : ".out"), `${p.gain >= 0 ? "+" : "−"}${p.cost ? pct(Math.abs(p.gain) / p.cost, 1) : money(Math.abs(p.gain), cur)}${p.xirr != null ? ` · ${pct(p.xirr, 1)}/yr` : ""}`) : null));
      })) : h("div.empty-hint",
        h("p", "Add anything you've put money into:"),
        h("ul.small-list", h("li", "📊 Shares, ETFs, unit trusts, gold, crypto: track units and price"),
          h("li", "🏦 Fixed deposits, 🧓 EPF / CPF / ASB, 🤝 a broker, fund-manager or robo account: just what you put in and what it's worth")),
        h("button.btn.block", { onclick: () => holdingForm(m, {}, ctx) }, "+ Add an investment"))),

    assets.length ? h("section.card", h("h3", "What you own"), h("div.row.wrap",
      donut(assets.map(([, v], i) => ({ value: v, color: PALETTE[i % PALETTE.length] })), pf.value ? `${assets.length} type${assets.length > 1 ? "s" : ""}` : ""),
      h("ul.legend-list", assets.map(([k, v], i) => h("li", h("i", { style: { background: PALETTE[i % PALETTE.length] } }),
        h("span.lg-name", `${ASSETS[k]?.[0] || ""} ${ASSETS[k]?.[1] || k}`), h("b", pf.value ? pct(v / pf.value) : "—"))))),
      Object.keys(byCur).length > 1 ? h("p.muted", "By currency: " + Object.entries(byCur).map(([c, v]) => `${c} ${pf.value ? pct(v / pf.value) : "—"}`).join(" · ")) : null) : null,

    h("section.card",
      h("h3", "🔭 Where it could be"),
      h("div.grid2",
        (() => { const i = h("input", { type: "number", min: 0, value: state.add }); i.addEventListener("change", () => { state.add = Number(i.value) || 0; draw(); }); return h("label.field", h("span", `Add each month (${fx.base})`), i); })(),
        (() => { const i = h("select", [5, 10, 15, 20, 30].map((y) => h("option", { value: y, selected: state.years === y }, `${y} years`))); i.addEventListener("change", () => { state.years = Number(i.value); draw(); }); return h("label.field", h("span", "Look ahead"), i); })()),
      bars(proj, { fmt: (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}m` : v >= 1000 ? `${Math.round(v / 1000)}k` : v) }),
      h("small.muted", `Grows at ${weighted.toFixed(1)}% a year: each holding's expected return (or its interest rate, or your default of ${cfg.default_return ?? 5}% from Settings) minus its yearly fee. Real returns vary and can be negative.`)),
  );
}

// ── add / edit a holding ──────────────────────────────────────────────────
export function holdingForm(m, hd = {}, ctx = null, track = null) {
  track ||= hd.id ? trackOf(hd, m) : ASSETS[hd.asset || "etf"]?.[2] || "units";
  const asset = hd.asset || (track === "value" ? "managed" : "etf");
  const value = track === "value";
  const pay = pensionMonthly(ctx?.pay);
  const fields = [
    { name: "asset", label: "What is it", type: "chips", value: asset, options: Object.entries(ASSETS).map(([k, [e, l]]) => [k, `${e} ${l}`]),
      onPick: (v) => { if (!hd.id && ASSETS[v][2] !== track) { ref.close?.(); holdingForm(m, { ...hd, asset: v }, ctx, ASSETS[v][2]); } } },
    { name: "track", label: "How do you track it", type: "chips", value: track, options: [["value", "💰 Just its value"], ["units", "🔢 Units × price"]],
      onPick: (v) => { if (v !== track) { ref.close?.(); holdingForm(m, { ...hd, asset: hd.asset || asset }, ctx, v); } } },
    { name: "name", label: "Name", value: hd.name || "", required: true,
      placeholder: value ? "EPF, Maybank FD, StashAway, Kenanga fund…" : "VWRA, Maybank shares, Public Mutual…" },
    { name: "platform", label: value ? "With (bank, broker, fund manager)" : "Where you hold it", value: hd.platform || "", placeholder: "KWSP, Maybank, IBKR, Moomoo, StashAway…" },
    { name: "currency", label: "Currency", type: "select", value: hd.currency || fx.base, options: currencyOptions() },
  ];
  if (value) {
    if (!hd.id) fields.push(
      { type: "section", label: "Where it stands now" },
      { name: "put_in", label: "Total you've put in so far", type: "number", value: "", inputmode: "decimal", hint: "Used to work out your gain. Leave blank if you're starting now." },
      { name: "since", label: "Since (roughly)", type: "date", value: "" },
      { name: "worth", label: "What it's worth today", type: "number", value: "", inputmode: "decimal", hint: "From your statement or app. Blank = what you put in." },
      { name: "from_account", label: "Put in from (optional, moves your bank balance)", type: "select", value: "", options: accountOptions(m, "Not from an account here") });
    fields.push(
      { type: "section", label: "How it grows" },
      { name: "rate", label: hd.asset === "pension" || asset === "pension" ? "Dividend rate (% a year, EPF 2025: 6.15%)" : "Interest / dividend rate (% a year, optional)", type: "number", value: hd.rate ?? "", step: "0.01",
        hint: "If set, the value grows at this rate between your updates." },
      { name: "maturity", label: "Matures on (fixed deposits)", type: "date", value: hd.maturity || "" },
      { name: "monthly", label: "Added every month (optional)", type: "number", value: hd.monthly || "", inputmode: "decimal" },
      ...((hd.asset || asset) === "pension" && pay ? [{ name: "monthly_from_pay", label: `Use my EPF/CPF from Pay & tax (${money(pay, ctx.pay.currency)} a month, you + employer)`, type: "checkbox", value: hd.id ? hd.monthly_from_pay : true }] : []));
  } else {
    fields.push(
      { name: "symbol", label: "Ticker (type a name to search)", value: hd.symbol || "", placeholder: "Maybank, VWRA, 1155.KL, D05.SI, BBCA.JK", datalist: [],
        hint: "With a ticker the price updates live and your net worth moves with the market.",
        onInput: (v, inputs) => symbolSearch(v, inputs) },
      { name: "price", label: "Current price per unit (if there's no live price)", type: "number", value: hd.price || "", step: "any", inputmode: "decimal", hint: "Funds without a ticker: update it now and then." });
  }
  fields.push(sharingField(hd, "private"));
  fields.push(
    { type: "section", label: "Costs and expectations" },
    { name: "fee_rate", label: "Yearly fee (%)", type: "number", value: hd.fee_rate ?? "", step: "0.01", hint: "Index ETFs 0.03–0.3%; unit trusts 1–2%; robo-advisers 0.2–0.9%; FD/EPF 0." },
    { name: "expected_return", label: "Expected return before fees (% a year, for projections)", type: "number", value: hd.expected_return ?? "", step: "0.1" },
    ...(hd.id ? [{ name: "archived", label: "Archived (closed / sold everything)", type: "checkbox", value: hd.archived }] : []));

  const ref = {};
  ref.close = formSheet(hd.id ? `Edit ${hd.name}` : "Add an investment", fields, async (d) => {
    const n = (v) => (v === "" || v == null ? null : Number(v));
    const out = {
      name: d.name, asset: d.asset || asset, track: d.track || track, platform: d.platform || "", currency: d.currency || fx.base,
      fee_rate: n(d.fee_rate) || 0, expected_return: n(d.expected_return) || 0,
    };
    if (!hd.id) out.private = true;
    applySharing(out, d, hd);
    if (out.track === "value") {
      Object.assign(out, { rate: n(d.rate), maturity: d.maturity || null, price: 0 });
      out.monthly_from_pay = !!d.monthly_from_pay;
      out.monthly = out.monthly_from_pay ? pay : n(d.monthly) || 0;
      if (out.monthly && !hd.monthly_since) out.monthly_since = dayKey();
    } else {
      Object.assign(out, { symbol: d.symbol || "", price: n(d.price) || 0 });
      if (out.price && out.price !== hd.price) out.price_date = dayKey();
    }
    if (hd.id) {
      if (d.archived !== undefined) out.archived = !!d.archived;
      await saveItem("holding", hd.id, out);
      // Its history follows the new privacy (only records I wrote; the server allows no more).
      if ("private" in out && out.private !== !!hd.private) {
        const next = { ...hd, ...out };
        for (const t of m.itx.filter((x) => x.holding === hd.id && mine(x))) {
          const p = itxPrivate(m, next, t.account);
          if (p !== !!t.private) await saveItem("itx", t.id, { private: p }).catch(() => {});
        }
      }
      return;
    }
    const created = await addItem("holding", out);
    if (out.track === "value") {
      const putIn = n(d.put_in), worth = n(d.worth), since = d.since || dayKey();
      if (putIn > 0) await addItem("itx", { holding: created.id, type: "deposit", date: since, amount: putIn, account: n(d.from_account), private: itxPrivate(m, created, n(d.from_account)) });
      if (worth > 0 && worth !== putIn) await addItem("itx", { holding: created.id, type: "value", date: dayKey(), amount: worth, private: itxPrivate(m, created, null) });
      toast(putIn || worth ? "Added" : "Added. Now record what you put in.");
      if (!putIn && !worth) setTimeout(() => txForm(m, created, {}, "deposit"), 300);
    } else {
      toast("Added. Now record what you bought.");
      setTimeout(() => txForm(m, created, {}, "buy"), 300);
    }
  }, { submit: hd.id ? "Save" : "Add", extra: hd.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => {
    if (await confirmBox("Delete this investment and its history? Linked bank balances move back too.", { danger: true, ok: "Delete" })) {
      for (const t of m.itx.filter((x) => x.holding === hd.id)) await removeItem("itx", t.id, { undo: false }).catch(() => {});
      await removeItem("holding", hd.id, { undo: false }).catch(fail); close();
    }
  } }, "Delete investment") : null });
}

// ── record something that happened ────────────────────────────────────────
export function txForm(m, hd, t = {}, kind = null) {
  const cur = curOf(hd), value = trackOf(hd, m) === "value";
  const type = t.type || kind || (value ? "deposit" : "buy");
  const types = value ? VALUE_TX : UNIT_TX;
  const fields = [
    { name: "type", label: "What happened", type: "chips", value: type, options: types,
      onPick: (v) => { if (v !== type) { ref.close?.(); txForm(m, hd, { ...t, type: v }); } } },
    { name: "date", label: "Date", type: "date", value: t.date || dayKey(), required: true },
  ];
  if (["buy", "sell"].includes(type)) fields.push(
    { name: "units", label: "Units", type: "number", value: t.units ?? "", step: "any", required: true },
    { name: "price", label: `Price per unit (${cur})`, type: "number", value: t.price ?? "", step: "any", required: true });
  else if (type === "split") fields.push({ name: "ratio", label: "New units for each old unit", type: "number", value: t.ratio ?? "", step: "any", required: true });
  else fields.push({ name: "amount", label: type === "value" ? `What it's worth on that date (${cur})` : `Amount (${cur})`, type: "number", value: t.amount ?? "", step: "any", required: true,
    hint: type === "value" ? "From your statement or app. Gains are worked out from what you put in." : "" });
  if (["buy", "sell", "deposit", "withdraw"].includes(type)) fields.push({ name: "fees", label: "Fees on this (brokerage, sales charge)", type: "number", value: t.fees ?? "", step: "any" });
  if (["buy", "sell", "dividend", "interest"].includes(type) && !value) fields.push({ name: "tax", label: "Tax on this (stamp duty, withholding tax)", type: "number", value: t.tax ?? "", step: "any" });
  const moves = { buy: "Paid from", deposit: "Paid from", sell: "Money went to", withdraw: "Money went to", dividend: "Paid into", interest: value ? "Paid into (blank = added to it)" : "Paid into" }[type];
  if (moves) fields.push({ name: "account", label: `${moves} (moves that account's balance)`, type: "select", value: t.account ?? "", options: accountOptions(m, value && type === "interest" ? "Added to the investment" : "Not an account here") });

  const ref = {};
  ref.close = formSheet(t.id ? `Edit: ${hd.name}` : `${hd.name}: record`, fields, async (d) => {
    const n = (v) => (v === "" || v == null ? 0 : Number(v));
    const out = { holding: hd.id, type: d.type || type, date: d.date, units: n(d.units), price: n(d.price), amount: n(d.amount), fees: n(d.fees), tax: n(d.tax),
      ratio: d.ratio ? Number(d.ratio) : null, account: d.account ? Number(d.account) : null };
    out.private = itxPrivate(m, hd, out.account);
    if (["buy", "sell"].includes(out.type) && !(out.units > 0 && out.price >= 0)) { toast("Enter units and price"); return false; }
    if (out.type === "split" && !(out.ratio > 0)) { toast("Enter the split ratio"); return false; }
    if (!["buy", "sell", "split"].includes(out.type) && !(out.amount > 0)) { toast("Enter the amount"); return false; }
    t.id ? await saveItem("itx", t.id, out) : await addItem("itx", out);
    if (out.type === "buy" && out.price && !hd.price) await saveItem("holding", hd.id, { price: out.price, price_date: out.date }).catch(() => {});
    if (out.type === "value" && out.date === dayKey()) toast("Value updated");
  }, { extra: t.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { await removeItem("itx", t.id).catch(fail); close(); } }, "Delete") : null });
}

// Type a company or fund name: matching tickers appear as suggestions, and
// picking one fills in its live price.
let searchT = null;
function symbolSearch(v, inputs) {
  clearTimeout(searchT);
  const q = (v || "").trim();
  if (q.length < 2) return;
  searchT = setTimeout(async () => {
    const dl = document.getElementById("symbol-dl");
    try {
      const exact = /^[A-Z0-9.\-=^]{2,24}$/.test(q) ? (await api(`/api/market/quotes?s=${encodeURIComponent(q)}`)).quotes?.[q] : null;
      if (exact?.price > 0) {
        if (inputs.price && !inputs.price.value) inputs.price.value = exact.price;
        toast(`${exact.name || q}: ${exact.price} ${exact.currency || ""}`.trim());
        return;
      }
      const { results } = await api(`/api/market/search?q=${encodeURIComponent(q)}`);
      dl?.replaceChildren(...results.map((x) => h("option", { value: x.symbol }, `${x.name} · ${x.exchange || ""}`)));
    } catch {}
  }, 350);
}

// ── one holding ───────────────────────────────────────────────────────────
function holdingSheet(m, hd, ctx) {
  const p = position(m, hd), cur = curOf(hd), M = (v) => money(v, cur), value = p.track === "value";
  const acct = (id) => m.account.find((a) => a.id === id)?.name;
  const editable = canEdit(hd);
  sheet(`${ASSETS[hd.asset]?.[0] || ""} ${hd.name}`, (close) => {
    const act = (label, kind, cls = "") => h("button.btn.small" + cls, { onclick: () => { close(); txForm(m, hd, {}, kind); } }, label);
    const price = h("input", { type: "number", step: "any", value: hd.price || "", placeholder: "Latest price" });
    return h("div.stack",
      h("div.kpis",
        kpi("Worth now", M(p.value), { sub: cur !== fx.base && hasRate(cur) ? `≈ ${money(toBase(p.value, cur))}` : "" }),
        kpi(value ? "Put in (net)" : "Cost", M(p.cost)),
        kpi("Gain / loss", `${p.gain >= 0 ? "+" : "−"}${M(Math.abs(p.gain))}`, { tone: p.gain >= 0 ? "in" : "out", sub: p.cost ? pct(p.gain / p.cost, 1) : "" }),
        kpi("Return per year", p.xirr != null ? pct(p.xirr, 1) : "—", { sub: "money-weighted" }),
        value ? kpi("Rate", hd.rate ? `${hd.rate}%` : "—", { sub: hd.maturity ? `until ${dateLabel(hd.maturity)}` : "a year" })
          : kpi("Units", String(+p.units.toFixed(6)), { sub: p.units ? `avg cost ${M(p.cost / p.units)}` : "" }),
        kpi("Fees & taxes", M(p.fees + p.taxes), { tone: p.fees + p.taxes ? "out" : "" })),
      hd.monthly ? h("p.muted", `${M(hd.monthly)} is added every month${hd.monthly_from_pay ? " (your EPF/CPF from Pay & tax, you + employer)" : ""}, counted automatically since ${dateLabel(hd.monthly_since)}.`) : null,
      hd.fee_rate ? h("p.muted", `Holding fee ${hd.fee_rate}% a year ≈ ${M(p.annualFee)} at today's value. It's taken inside the fund, so it never shows on a statement.`) : null,
      ownerPill(hd),
      !editable ? h("small.muted", "View only: it's theirs to update.")
      : value
        ? h("div.row.wrap", act("+ Add money", "deposit"), act("Take out", "withdraw", ".ghost"), act("Update value", "value", ".ghost"), act("Interest", "interest", ".ghost"))
        : h("div.stack",
          livePrice(hd) != null
            ? h("p.muted", `📡 Live price ${M(livePrice(hd))}${market.quotes[hd.symbol.toUpperCase()]?.change_pct != null ? ` (${market.quotes[hd.symbol.toUpperCase()].change_pct >= 0 ? "+" : ""}${market.quotes[hd.symbol.toUpperCase()].change_pct.toFixed(2)}% today)` : ""}, updated automatically.`)
            : h("div.row", price, h("button.btn.small", { onclick: async () => { const v = Number(price.value); if (!(v >= 0)) return; await saveItem("holding", hd.id, { price: v, price_date: dayKey() }).catch(fail); close(); } }, "Update price")),
          h("div.row.wrap", act("+ Buy", "buy"), act("Sell", "sell", ".ghost"), act("Dividend", "dividend", ".ghost"))),
      editable ? h("button.btn.small.ghost", { onclick: () => { close(); holdingForm(m, hd, ctx); } }, "Edit details") : null,
      h("h3", "History"),
      p.txs.length ? h("ul.list", [...p.txs].reverse().slice(0, 60).map((t) => {
        const amount = t.type === "split" ? `×${t.ratio}` : M(t.units ? t.units * t.price : t.amount);
        const detail = [dateLabel(t.date), t.units ? `${t.units} @ ${M(t.price)}` : null, t.fees ? `fee ${M(t.fees)}` : null, t.tax ? `tax ${M(t.tax)}` : null,
          t.account ? (["buy", "deposit"].includes(t.type) ? `from ${acct(t.account)}` : `to ${acct(t.account)}`) : null, t.auto ? "automatic" : null].filter(Boolean).join(" · ");
        return h("li.tx", t.auto || !editable ? {} : { onclick: () => { close(); txForm(m, hd, t); }, tabindex: 0 },
          h("div.grow", h("b", TX_LABEL[t.type] || t.type), h("br"), h("small.muted", detail)), h("b", amount));
      })) : h("p.muted", "Nothing recorded yet."),
      pill(cur !== fx.base ? `${cur}${hasRate(cur) ? ` · ≈ ${money(toBase(p.value, cur))}` : " · no exchange rate"}` : cur));
  });
}
