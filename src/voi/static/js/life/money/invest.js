// life/money/invest — what you own, what it cost, what it earns, what it costs to hold.
import { h, toast, fail, sheet, formSheet, confirmBox, addItem, saveItem, removeItem, dayKey, money, donut, PALETTE, dateLabel, bars } from "../../core.js";
import { portfolio, position, curOf, fx, toBase, pct, kpi, pill, currencyOptions, futureValue } from "./shared.js";

export const ASSETS = {
  stock: ["📊", "Shares"], etf: ["🧺", "ETF / index fund"], fund: ["🏛️", "Unit trust / mutual fund"], bond: ["📜", "Bond / sukuk"],
  fd: ["🏦", "Fixed deposit"], reit: ["🏢", "REIT"], gold: ["🪙", "Gold"], crypto: ["🪙", "Crypto"], pension: ["🧓", "Pension / ASB / SRS"],
  property: ["🏡", "Property"], cash: ["💵", "Money market / cash fund"], other: ["📦", "Other"],
};
const TX_TYPES = [["buy", "Buy"], ["sell", "Sell"], ["dividend", "Dividend"], ["interest", "Interest"], ["fee", "Fee"], ["tax", "Tax"], ["split", "Split"]];

export function investments(m, state, draw) {
  const pf = portfolio(m);
  const byAsset = {}, byCur = {};
  for (const { hd, p, cur } of pf.rows) {
    const v = toBase(p.value, cur);
    byAsset[hd.asset] = (byAsset[hd.asset] || 0) + v;
    byCur[cur] = (byCur[cur] || 0) + v;
  }
  const assets = Object.entries(byAsset).sort((a, b) => b[1] - a[1]);
  const weighted = pf.value ? pf.rows.reduce((s, r) => s + toBase(r.p.value, r.cur) * ((r.hd.expected_return || 0) - (r.hd.fee_rate || 0)), 0) / pf.value : 0;
  state.years ||= 10; state.add ??= 500;
  const proj = [0, 1, 2, 3, 5, 10, 15, 20, 30].filter((y) => y <= Math.max(state.years, 5)).map((y) => ({ label: `${y}y`, a: Math.round(futureValue(pf.value, state.add, weighted, y * 12)) }));
  const total = pf.unrealized + pf.realized + pf.income;

  return h("div",
    h("section.card.networth",
      h("small", "Portfolio value"), h("div.net", money(pf.value)),
      h("div.kpis",
        kpi("Invested (cost)", money(pf.cost)),
        kpi("Gain / loss", `${total >= 0 ? "+" : ""}${money(total)}`, { tone: total >= 0 ? "in" : "out", sub: pf.cost ? pct(total / pf.cost, 1) : "" }),
        kpi("Dividends & interest", money(pf.income), { tone: "in" }),
        kpi("Fees & taxes paid", money(pf.fees + pf.taxes), { tone: pf.fees + pf.taxes ? "out" : "" }),
        kpi("Yearly holding fees", money(pf.annualFee), { sub: pf.value ? `${pct(pf.annualFee / pf.value, 2)} of value` : "" })),
      Object.keys(byCur).length > 1 ? h("small.muted", `Shown in ${fx.base} at today's rates. Currency moves change these numbers too.`) : null),

    assets.length ? h("section.card", h("h3", "What you own"), h("div.row.wrap",
      donut(assets.map(([, v], i) => ({ value: v, color: PALETTE[i % PALETTE.length] })), pf.value ? `${assets.length} types` : ""),
      h("ul.legend-list", assets.map(([k, v], i) => h("li", h("i", { style: { background: PALETTE[i % PALETTE.length] } }),
        h("span.grow", `${ASSETS[k]?.[0] || ""} ${ASSETS[k]?.[1] || k}`), h("b", pct(v / pf.value)))))),
      Object.keys(byCur).length > 1 ? h("p.muted", "By currency: " + Object.entries(byCur).map(([c, v]) => `${c} ${pct(v / pf.value)}`).join(" · ")) : null) : null,

    h("section.card", h("div.row.between", h("h3", "Holdings"), h("button.btn.small", { onclick: () => holdingForm(m) }, "+ Add")),
      pf.rows.length ? h("ul.list", pf.rows.sort((a, b) => toBase(b.p.value, b.cur) - toBase(a.p.value, a.cur)).map(({ hd, p, cur }) => {
        const g = p.unrealized + p.realized + p.income;
        return h("li.tx", { onclick: () => holdingSheet(m, hd), tabindex: 0 },
          h("span.tx-i", ASSETS[hd.asset]?.[0] || "📈"),
          h("div.grow", h("b", hd.name), h("br"), h("small.muted", [hd.symbol, hd.platform, p.units ? `${+p.units.toFixed(4)} units` : null, hd.fee_rate ? `fee ${hd.fee_rate}%/yr` : null,
            hd.price_date ? `price ${dateLabel(hd.price_date)}` : null].filter(Boolean).join(" · "))),
          h("div.acc-r", h("b", money(p.value, cur)),
            h("small.tx-amt" + (g >= 0 ? ".in" : ".out"), `${g >= 0 ? "+" : ""}${p.cost ? pct(g / p.cost, 1) : money(g, cur)}${p.xirr != null ? ` · ${pct(p.xirr, 1)}/yr` : ""}`)));
      })) : h("p.muted", "Add your shares, ETFs, unit trusts, fixed deposits, gold, crypto or pension funds. Record buys, sells and dividends to see your real return after fees.")),

    h("section.card",
      h("h3", "🔭 Where it could be"),
      h("div.grid2",
        (() => { const i = h("input", { type: "number", min: 0, value: state.add }); i.addEventListener("change", () => { state.add = Number(i.value) || 0; draw(); }); return h("label.field", h("span", `Add each month (${fx.base})`), i); })(),
        (() => { const i = h("select", [5, 10, 15, 20, 30].map((y) => h("option", { value: y, selected: state.years === y }, `${y} years`))); i.addEventListener("change", () => { state.years = Number(i.value); draw(); }); return h("label.field", h("span", "Look ahead"), i); })()),
      bars(proj, { fmt: (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}m` : v >= 1000 ? `${Math.round(v / 1000)}k` : v) }),
      h("small.muted", `Uses each holding's expected return minus its yearly fee (weighted: ${weighted.toFixed(1)}% a year). Real returns vary and can be negative.`)),
  );
}

export function holdingForm(m, hd = {}) {
  formSheet(hd.id ? "Edit holding" : "Add an investment", [
    { name: "name", label: "Name", value: hd.name || "", required: true, placeholder: "Vanguard FTSE All-World, Maybank shares, BCA deposit…" },
    { name: "asset", label: "Type", type: "chips", value: hd.asset || "etf", options: Object.entries(ASSETS).map(([k, [e, l]]) => [k, `${e} ${l}`]) },
    { name: "symbol", label: "Ticker / code (optional)", value: hd.symbol || "", placeholder: "VWRA, 1155.KL, D05.SI, BBCA.JK" },
    { name: "currency", label: "Currency", type: "select", value: hd.currency || fx.base, options: currencyOptions() },
    { name: "platform", label: "Where you hold it", value: hd.platform || "", placeholder: "IBKR, Moomoo, Rakuten, StashAway, Bibit, bank…" },
    { name: "price", label: "Current price per unit (blank for deposits)", type: "number", value: hd.price || "", step: "any", inputmode: "decimal" },
    { name: "fee_rate", label: "Yearly fee / expense ratio (%)", type: "number", value: hd.fee_rate ?? "", step: "0.01", hint: "Index ETFs often 0.03–0.3%; unit trusts often 1–2%; robo-advisers 0.2–0.9% on top." },
    { name: "expected_return", label: "Expected return before fees (% a year, for projections)", type: "number", value: hd.expected_return ?? "", step: "0.1" },
    { name: "rate", label: "Deposit / bond interest (% a year)", type: "number", value: hd.rate ?? "", step: "0.01" },
    { name: "maturity", label: "Matures on (deposits, bonds)", type: "date", value: hd.maturity || "" },
    ...(hd.id ? [{ name: "archived", label: "Archived (sold everything)", type: "checkbox", value: hd.archived }] : []),
  ], async (d) => {
    const out = { ...d, price: d.price || 0, fee_rate: d.fee_rate || 0, expected_return: d.expected_return || 0, maturity: d.maturity || null, private: true,
      price_date: d.price && d.price !== hd.price ? dayKey() : hd.price_date || null };
    if (hd.id) await saveItem("holding", hd.id, out);
    else { const created = await addItem("holding", out); toast("Added. Now record what you bought."); setTimeout(() => txForm(m, created), 300); }
  }, { extra: hd.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => {
    if (await confirmBox("Delete this holding and its history?", { danger: true, ok: "Delete" })) {
      for (const t of m.itx.filter((x) => x.holding === hd.id)) await removeItem("itx", t.id, { undo: false }).catch(() => {});
      await removeItem("holding", hd.id, { undo: false }).catch(fail); close();
    }
  } }, "Delete holding") : null });
}

export function txForm(m, hd, t = {}) {
  const cur = curOf(hd);
  formSheet(t.id ? "Edit" : `${hd.name}: record`, [
    { name: "type", label: "What happened", type: "chips", value: t.type || "buy", options: TX_TYPES },
    { name: "date", label: "Date", type: "date", value: t.date || dayKey(), required: true },
    { name: "units", label: "Units (buy, sell)", type: "number", value: t.units ?? "", step: "any" },
    { name: "price", label: `Price per unit (${cur})`, type: "number", value: t.price ?? "", step: "any" },
    { name: "amount", label: `Amount (${cur}) for dividends, interest, fees, tax`, type: "number", value: t.amount ?? "", step: "any" },
    { name: "fees", label: "Fees on this (brokerage, sales charge, platform)", type: "number", value: t.fees ?? "", step: "any" },
    { name: "tax", label: "Tax on this (stamp duty, withholding tax)", type: "number", value: t.tax ?? "", step: "any" },
    { name: "ratio", label: "Split: new units for each old unit", type: "number", value: t.ratio ?? "", step: "any" },
  ], async (d) => {
    const out = { holding: hd.id, type: d.type, date: d.date, units: d.units || 0, price: d.price || 0, amount: d.amount || 0, fees: d.fees || 0, tax: d.tax || 0, ratio: d.ratio || null, private: true };
    if ((out.type === "buy" || out.type === "sell") && !(out.units > 0 && out.price >= 0)) { toast("Enter units and price"); return false; }
    if (["dividend", "interest", "fee", "tax"].includes(out.type) && !(out.amount > 0)) { toast("Enter the amount"); return false; }
    if (out.type === "split" && !(out.ratio > 0)) { toast("Enter the split ratio"); return false; }
    t.id ? await saveItem("itx", t.id, out) : await addItem("itx", out);
    if ((out.type === "buy" || out.type === "sell") && out.price && !hd.price) await saveItem("holding", hd.id, { price: out.price, price_date: out.date }).catch(() => {});
  }, { extra: t.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { await removeItem("itx", t.id).catch(fail); close(); } }, "Delete") : null });
}

function holdingSheet(m, hd) {
  const p = position(m, hd), cur = curOf(hd), M = (v) => money(v, cur);
  sheet(`${ASSETS[hd.asset]?.[0] || ""} ${hd.name}`, (close) => {
    const price = h("input", { type: "number", step: "any", value: hd.price || "", placeholder: "Latest price" });
    return h("div.stack",
      h("div.kpis",
        kpi("Value", M(p.value)), kpi("Units", String(+p.units.toFixed(6))), kpi("Average cost", p.units ? M(p.cost / p.units) : "—"),
        kpi("Unrealised", `${p.unrealized >= 0 ? "+" : ""}${M(p.unrealized)}`, { tone: p.unrealized >= 0 ? "in" : "out" }),
        kpi("Realised", M(p.realized)), kpi("Dividends / interest", M(p.income), { tone: "in" }),
        kpi("Fees & taxes", M(p.fees + p.taxes), { tone: "out" }), kpi("Return per year", p.xirr != null ? pct(p.xirr, 1) : "—", { sub: "money-weighted" })),
      hd.fee_rate ? h("p.muted", `Holding fee ${hd.fee_rate}% a year ≈ ${M(p.annualFee)} at today's value. It's taken from the fund, so it never shows on a statement.`) : null,
      h("div.row", price, h("button.btn.small", { onclick: async () => { const v = Number(price.value); if (!(v >= 0)) return; await saveItem("holding", hd.id, { price: v, price_date: dayKey() }).catch(fail); close(); } }, "Update price")),
      h("div.row", h("button.btn.small", { onclick: () => { close(); txForm(m, hd); } }, "+ Record"), h("button.btn.small.ghost", { onclick: () => { close(); holdingForm(m, hd); } }, "Edit")),
      p.txs.length ? h("ul.list", [...p.txs].reverse().map((t) => h("li.tx", { onclick: () => { close(); txForm(m, hd, t); } },
        h("div.grow", h("b", TX_TYPES.find((x) => x[0] === t.type)?.[1] || t.type), h("br"), h("small.muted", `${dateLabel(t.date)}${t.units ? ` · ${t.units} @ ${M(t.price)}` : ""}${t.fees ? ` · fee ${M(t.fees)}` : ""}${t.tax ? ` · tax ${M(t.tax)}` : ""}`)),
        h("b", t.type === "split" ? `×${t.ratio}` : M(t.units ? t.units * t.price : t.amount))))) : h("p.muted", "No history yet."),
      pill(cur !== fx.base ? `${cur} · ≈ ${money(toBase(p.value, cur))}` : cur));
  });
}

