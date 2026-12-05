// life/money/live — a live market board: currencies against your base, stock
// indices, gold and oil, crypto, the investments you hold, and your own
// watchlist with price alerts. Prices refresh every minute while you look;
// some exchanges are delayed by about 15 minutes. Also where tax-rule updates
// are checked and applied.
import { h, store, money, sheet, toast, fail, scope, pageScope } from "../../core.js";
import { mine } from "../common.js";
import {
  fx,
  market,
  loadQuotes,
  quotePrice,
  convert,
  livePrice,
  position,
  curOf,
  inView,
  pct,
  kpi,
  ruleState,
  saveCfg,
  cfgOf,
  ASSETS,
  trackOf,
  canEdit,
  isLiability,
  assetIcon,
  assetLead,
} from "./shared.js";
import { card, kicon, glyph, segmented, button, banner, disclosure, empty } from "../../ui/kit.js";
import { addItem, saveItem } from "../../ui/items.js";
import { api } from "../../application/remote.js";

// ── what the boards show ───────────────────────────────────────────────────
const CURS = ["USD", "SGD", "EUR", "GBP", "JPY", "CNY", "AUD", "HKD", "IDR", "THB", "KRW", "INR", "MYR", "CHF", "NZD", "TWD"];
const INDICES = [["^KLSE", "FBM KLCI", "🇲🇾"], ["^STI", "Straits Times", "🇸🇬"], ["^JKSE", "Jakarta Composite", "🇮🇩"], ["^GSPC", "S&P 500", "🇺🇸"],
  ["^IXIC", "Nasdaq", "🇺🇸"], ["^DJI", "Dow Jones", "🇺🇸"], ["^N225", "Nikkei 225", "🇯🇵"], ["^HSI", "Hang Seng", "🇭🇰"], ["000001.SS", "Shanghai", "🇨🇳"], ["^FTSE", "FTSE 100", "🇬🇧"]];
const COMMODITIES = [["GC=F", "Gold", "coins"], ["SI=F", "Silver", "coins"], ["CL=F", "Crude oil (WTI)", "glass"], ["BZ=F", "Brent crude", "glass"], ["NG=F", "Natural gas", "sparkle"], ["HG=F", "Copper", "coins"]];
const CRYPTO = [["BTC-USD", "Bitcoin", "₿"], ["ETH-USD", "Ethereum", "Ξ"], ["SOL-USD", "Solana", "◎"], ["XRP-USD", "XRP", "✕"], ["BNB-USD", "BNB", "◆"], ["USDT-USD", "Tether", "₮"]];
const TABS = [["watch", "Watchlist", "star"], ["fx", "Currencies", "swap"], ["indices", "Indices", "report"], ["commod", "Gold & oil", "coins"], ["crypto", "Crypto", "coins"], ["mine", "My investments", "briefcase"], ["rules", "Tax rules", "doc"]];
const OZ = 31.1034768; // grams in a troy ounce
const REFRESH = 60_000;

const pairOf = (c) => `${c}${fx.base}=X`; // 1 c = price in base
const fxRows = () => CURS.filter((c) => c !== fx.base).map((c) => ({ symbol: pairOf(c), name: `${c} → ${fx.base}`, kicon: "swap", sub: `1 ${c} in ${fx.base}`, fx: c }));
// [symbol, name, flag or symbol glyph | icon name]
const listRows = (list) => list.map(([symbol, name, icon]) => (/^[a-z-]+$/.test(icon) ? { symbol, name, kicon: icon } : { symbol, name, icon }));

// ── my watchlist (one private document each) ───────────────────────────────
const myWatch = (m) => (m.watch || []).find(mine) || null;
async function saveWatch(m, patch) {
  const w = myWatch(m);
  const out = { symbols: w?.symbols || [], names: w?.names || {}, alerts: w?.alerts || [], ...patch };
  return w ? saveItem("watch", w.id, out) : addItem("watch", { ...out, private: true });
}
export async function toggleWatch(m, symbol, name) {
  const w = myWatch(m), list = w?.symbols || [];
  const on = list.includes(symbol);
  try {
    await saveWatch(m, { symbols: on ? list.filter((s) => s !== symbol) : [...list, symbol].slice(-60), names: { ...(w?.names || {}), ...(name ? { [symbol]: name.slice(0, 120) } : {}) } });
    toast(on ? "Removed from your watchlist" : "Added to your watchlist");
  } catch (e) { fail(e); }
}

// ── drawing helpers ────────────────────────────────────────────────────────
const SVG = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
function sparkline(values, prev, w = 84, hgt = 28) {
  const svg = svgEl("svg", { viewBox: `0 0 ${w} ${hgt}`, class: "spark", "aria-hidden": "true" });
  const v = (values || []).filter((x) => x != null);
  if (v.length < 2) return svg;
  const lo = Math.min(...v, prev ?? Infinity), hi = Math.max(...v, prev ?? -Infinity), span = hi - lo || 1;
  const y = (x) => hgt - 2 - ((x - lo) / span) * (hgt - 4);
  if (prev != null) svg.append(svgEl("line", { x1: 0, x2: w, y1: y(prev), y2: y(prev), class: "spark-base" }));
  svg.append(svgEl("polyline", { points: v.map((x, i) => `${(i / (v.length - 1)) * w},${y(x)}`).join(" "), class: v[v.length - 1] >= (prev ?? v[0]) ? "up" : "down" }));
  return svg;
}
const digits = (p) => (p == null ? 2 : p >= 1000 ? 2 : p >= 1 ? 4 : 6);
const num = (p) => (p == null ? "—" : Number(p).toLocaleString(undefined, { minimumFractionDigits: Math.min(2, digits(p)), maximumFractionDigits: digits(p) }));
// Indices are points, not money; currency pairs are a rate.
const isIndex = (q) => q?.type === "INDEX" || String(q?.symbol || "").startsWith("^");
const priceText = (q) => (q?.price == null ? "—" : `${num(q.price)}${q.currency && !String(q.symbol).endsWith("=X") && !isIndex(q) ? ` ${q.currency}` : isIndex(q) ? " pts" : ""}`);
const changeText = (q) => (q?.change_pct == null ? "" : `${q.change >= 0 ? "▲" : "▼"} ${num(Math.abs(q.change))} (${Math.abs(q.change_pct).toFixed(2)}%)`);
const timeText = (t) => (t ? new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
function stateBadge(q) {
  if (!q) return null;
  if (q.stale) return h("span.mkt.old", "not updated");
  if (q.open === true) return h("span.mkt.open", "open");
  if (q.open === false) return h("span.mkt.closed", "closed");
  return null;
}

function quoteRow(m, row, onOpen) {
  const q = market.quotes[row.symbol];
  const up = (q?.change ?? 0) >= 0;
  const base = row.fx || isIndex(q) || !q?.currency || q.currency === fx.base ? null : quotePrice(q, fx.base);
  return h("li.qrow", { tabindex: 0, onclick: () => onOpen(row), onkeydown: (e) => e.key === "Enter" && onOpen(row) },
    h("span.tx-i", row.icon ? h("span.k-emoji", { "aria-hidden": "true" }, row.icon) : kicon(row.kicon || "trending", { emoji: row.emoji })),
    h("div.grow.q-name", h("b", row.name || q?.short || row.symbol), h("small.muted", [row.sub || row.symbol, q?.exchange && !row.fx ? q.exchange : null].filter(Boolean).join(" · ")), stateBadge(q)),
    sparkline(q?.spark, q?.prev_close),
    h("div.q-price", h("b", q?.price == null ? (q?.unknown ? "unknown" : "…") : row.fx ? num(q.price) : priceText(q)),
      h("small." + (q?.change_pct == null ? "muted" : up ? "up" : "down"), changeText(q)),
      base ? h("small.muted", `≈ ${money(base)}`) : null));
}

// ── the Live section ───────────────────────────────────────────────────────
// The board's refresh, one per page: ended with the page, the next draw or another Money tab.
const boards = new WeakMap();
export const stopLiveBoard = () => boards.get(pageScope() || boards)?.end();
export async function live(m, state, draw, ctx) {
  state.liveTab ||= (myWatch(m)?.symbols?.length ? "watch" : "fx");
  state.liveSort ||= "default";
  state.liveFilter ??= "";
  const w = myWatch(m);
  // Every investment you hold (or can see): with a ticker it's priced live;
  // shares and funds without one can be linked; EPF / FD / value-tracked ones
  // have no market price and are shown at their current value.
  const allHoldings = (m.holding || []).filter((hd) => inView(hd) && !hd.closed && !hd.archived);
  const holdings = allHoldings.filter((hd) => hd.symbol && trackOf(hd, m) !== "value");
  const unlinked = allHoldings.filter((hd) => !holdings.includes(hd));
  const rowsFor = (tab) => tab === "fx" ? fxRows() : tab === "indices" ? listRows(INDICES) : tab === "commod" ? listRows(COMMODITIES) : tab === "crypto" ? listRows(CRYPTO)
    : tab === "mine" ? holdings.map((hd) => ({ symbol: hd.symbol.toUpperCase(), name: hd.name, kicon: assetIcon(hd.asset), emoji: ASSETS[hd.asset]?.[0], hd }))
    : tab === "watch" ? (w?.symbols || []).map((s) => ({ symbol: s, name: w.names?.[s] || "", kicon: "star" })) : [];
  const tab = state.liveTab;
  let rows = rowsFor(tab);
  // Load the shown tab's prices (plus gold & USD for the derived rows).
  const need = [...rows.map((r) => r.symbol), ...(tab === "commod" ? ["USD" + fx.base + "=X"] : [])];
  // Show the tab at once; prices fill in as soon as they arrive.
  if (need.length && need.some((s) => !market.quotes[s])) loadQuotes(need).then((changed) => { if (changed && state.liveTab === tab) draw(); });
  else if (need.length && Date.now() - market.checked > 20_000) loadQuotes(need).then((changed) => { if (changed && state.liveTab === tab) draw(); });

  // Keep it live: refresh while this section is open and visible.
  const page = pageScope();
  boards.get(page || boards)?.end();
  const mine = scope(page);
  boards.set(page || boards, mine);
  mine.every(REFRESH, async () => {
    if (document.hidden || state.livePaused || document.querySelector(".sheet-bg")) return;
    if (await loadQuotes(need)) { if (!mine.ended) draw(); }
    else document.querySelector(".live-status .when")?.replaceChildren(`updated ${new Date(market.checked).toLocaleTimeString()}`);
  });

  // Filter and sort.
  const f = state.liveFilter.trim().toLowerCase();
  if (f) rows = rows.filter((r) => [r.symbol, r.name, market.quotes[r.symbol]?.name].some((x) => String(x || "").toLowerCase().includes(f)));
  const ch = (r) => market.quotes[r.symbol]?.change_pct ?? -Infinity;
  if (state.liveSort === "gain") rows = [...rows].sort((a, b) => ch(b) - ch(a));
  else if (state.liveSort === "drop") rows = [...rows].sort((a, b) => ch(a) - ch(b));
  else if (state.liveSort === "name") rows = [...rows].sort((a, b) => (a.name || a.symbol).localeCompare(b.name || b.symbol));
  if (state.liveOpen) rows = rows.filter((r) => market.quotes[r.symbol]?.open);

  const open = (row) => detailSheet(m, row, draw);
  const searchBox = h("input.tool-search", { type: "search", placeholder: "Search any stock, fund, currency or coin: Maybank, VWRA, BBCA, gold…", value: state.liveQuery || "" });
  const results = h("ul.list.q-results");
  let t = null;
  searchBox.addEventListener("input", () => {
    state.liveQuery = searchBox.value; clearTimeout(t);
    t = setTimeout(async () => {
      const q = searchBox.value.trim();
      if (q.length < 2) return results.replaceChildren();
      try {
        const { results: found } = await api(`/api/market/search?q=${encodeURIComponent(q)}`);
        const ws = myWatch(m)?.symbols || [];
        results.replaceChildren(...(found.length ? found.slice(0, 8).map((x) => h("li", h("div.grow", { onclick: () => open({ symbol: x.symbol, name: x.name, kicon: "search" }), style: { cursor: "pointer" } },
          h("b", x.name), h("br"), h("small.muted", [x.symbol, x.exchange, x.type].filter(Boolean).join(" · "))),
          button(ws.includes(x.symbol) ? "Watching" : "Watch", async () => { await toggleWatch(m, x.symbol, x.name); state.liveTab = "watch"; }, { icon: "star", kind: ws.includes(x.symbol) ? "ghost" : "" })))
          : [h("li.muted", "Nothing found. Try the company name or its ticker.")]));
      } catch (e) { results.replaceChildren(h("li.muted", e.message)); }
    }, 300);
  });

  const extra = tab === "fx" ? converter() : tab === "commod" ? goldInBase() : tab === "mine" ? holdingsSummary(m, holdings, allHoldings) : null;
  const body = tab === "rules" ? await rulesCard(m, draw)
    : card({},
      extra,
      tab === "mine" && rows.length ? h("small.muted", "Priced live") : null,
      rows.length ? h("ul.list.q-list", rows.map((r) => quoteRow(m, r, open)))
        : tab === "watch" ? empty({ icon: "star", title: "Your watchlist is empty", text: "Search above, or tap any price and watch it. You can set alerts for each one." })
        : tab === "mine" ? (unlinked.length ? null : empty({ icon: "trending", title: "No investments yet", text: "Give shares and funds a ticker to price them live.", action: { label: "Open Investments", icon: "chevron", onclick: () => ctx?.go("invest") } }))
        : h("p.muted", f ? "Nothing matches that filter." : "No prices yet."),
      tab === "mine" && unlinked.length ? unlinkedList(m, unlinked, draw, f) : null);

  return h("div.live-board",
    h("div.live-status",
      h("span.dot" + (market.on && !state.livePaused ? ".on" : "")), h("b", state.livePaused ? "Paused" : market.on ? "Live" : "Off"),
      h("small.muted.when", market.checked ? `updated ${new Date(market.checked).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : ""),
      button(state.livePaused ? "Resume" : "Pause", () => { state.livePaused = !state.livePaused; draw(); })),
    !market.on ? banner({ icon: "alert", tone: "warn", text: "Live prices are switched off on this server (MEOWFEE_MARKET_URL is empty)." }) : null,
    searchBox, results,
    segmented(TABS.map(([k, l, ic]) => [k, l, k === "watch" && w?.alerts?.some((a) => !a.fired) ? "bell" : ic]), tab, (k) => { state.liveTab = k; draw(); }, { label: "Markets" }),
    tab !== "rules" ? h("div.row.live-tools",
      (() => { const i = h("input", { type: "search", placeholder: "Filter this list", value: state.liveFilter, "aria-label": "Filter" }); i.addEventListener("input", () => { state.liveFilter = i.value; clearTimeout(t); t = setTimeout(draw, 250); }); return i; })(),
      h("select", { "aria-label": "Sort", onchange: (e) => { state.liveSort = e.target.value; draw(); } },
        [["default", "Default order"], ["gain", "Biggest gain"], ["drop", "Biggest drop"], ["name", "Name"]].map(([v, l]) => h("option", { value: v, selected: state.liveSort === v }, l))),
      h("label.row", (() => { const c = h("input", { type: "checkbox", checked: !!state.liveOpen }); c.addEventListener("change", () => { state.liveOpen = c.checked; draw(); }); return c; })(), h("small", "Open now"))) : null,
    body,
    tab === "watch" && w?.alerts?.length ? alertsCard(m, w, draw) : null,
    h("p.muted.center", h("small", `Refreshes every minute. Prices from Yahoo Finance (some exchanges delayed about 15 minutes); exchange rates ${fx.live ? "live" : "from the ECB"}. For information, not trading advice.`)));
}

// Investments without a live price: link shares and funds to their ticker;
// EPF, fixed deposits and the like show their value and how it grows.
function unlinkedList(m, list, draw, f) {
  const shown = f ? list.filter((hd) => [hd.name, hd.platform].some((x) => String(x || "").toLowerCase().includes(f))) : list;
  if (!shown.length) return null;
  return [h("small.muted", { style: { display: "block", marginTop: "10px" } }, "Not priced live"),
    h("ul.list.q-list", shown.map((hd) => {
      const p = position(m, hd), cur = curOf(hd), byValue = trackOf(hd, m) === "value";
      const why = byValue ? `${ASSETS[hd.asset]?.[1] || "Tracked by value"}${hd.rate ? ` · grows ${hd.rate}% a year` : ""} · no market price`
        : hd.symbol ? `ticker ${hd.symbol} isn't found` : "no ticker yet";
      return h("li.qrow.unpriced", { tabindex: 0 },
        h("span.tx-i", assetLead(hd.asset)),
        h("div.grow.q-name", h("b", hd.name), h("small.muted", [hd.platform, why].filter(Boolean).join(" · "))),
        h("div.q-price", h("b", money(p.value, cur)), cur !== fx.base ? h("small.muted", `≈ ${money(convert(p.value, cur, fx.base))}`) : null,
          !byValue && canEdit(hd) ? button("Link ticker", () => linkTicker(m, hd, draw), { kind: "" }) : null));
    }))];
}

// Find an investment's ticker by its name and save it, so it's priced live.
function linkTicker(m, hd, draw) {
  sheet(`${hd.name}: find its ticker`, (close) => {
    const q = h("input", { type: "search", value: hd.symbol || hd.name || "", placeholder: "Company, fund or ticker" });
    const list = h("ul.list.q-results");
    let t = null;
    const look = async () => {
      const v = q.value.trim();
      if (v.length < 2) return list.replaceChildren();
      list.replaceChildren(h("li.muted", "Searching…"));
      try {
        const { results } = await api(`/api/market/search?q=${encodeURIComponent(v)}`);
        if (!results.length) return list.replaceChildren(h("li.muted", "Nothing found. Try a shorter name, or the ticker (Bursa codes end in .KL, SGX .SI, IDX .JK). Unit trusts and private funds usually have no ticker: keep updating their price by hand."));
        await loadQuotes(results.slice(0, 8).map((x) => x.symbol));
        list.replaceChildren(...results.slice(0, 8).map((x) => {
          const qq = market.quotes[x.symbol], cur = curOf(hd);
          const diff = qq?.currency && qq.currency !== cur && !/^(GBp|GBX|ILA|ZAc)$/.test(qq.currency);
          return h("li", h("div.grow", h("b", x.name), h("br"), h("small.muted", [x.symbol, x.exchange, x.type, qq?.price != null ? priceText(qq) : null].filter(Boolean).join(" · ")),
            diff ? h("small.warn-text", h("br"), `Priced in ${qq.currency}; your investment is in ${cur}. It will be converted at the live rate.`) : null),
            h("button.btn.small", { onclick: async () => {
              try { await saveItem("holding", hd.id, { symbol: x.symbol }); toast(`${hd.name} is now priced live`); close(); draw(); } catch (e) { fail(e); }
            } }, "Use this"));
        }));
      } catch (e) { list.replaceChildren(h("li.muted", e.message)); }
    };
    q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(look, 350); });
    look();
    return h("div.stack", h("p.muted", "Pick the listing you actually bought (the same stock can trade on several exchanges)."), q, list);
  });
}

// 1 [amount] [currency] = … in base, at the live rate.
function converter() {
  const amt = h("input", { type: "number", value: 100, min: 0, step: "any", inputmode: "decimal", "aria-label": "Amount" });
  const from = h("select", { "aria-label": "From currency" }, CURS.filter((c) => c !== fx.base).map((c) => h("option", { value: c }, c)));
  const to = h("select", { "aria-label": "To currency" }, [fx.base, ...CURS.filter((c) => c !== fx.base)].map((c) => h("option", { value: c }, c)));
  const out = h("b.conv-out");
  const calc = () => { const v = convert(Number(amt.value) || 0, from.value, to.value); out.textContent = v ? `= ${money(v, to.value)}` : "no rate"; };
  for (const e of [amt, from, to]) e.addEventListener("input", calc);
  calc();
  return h("div.converter", h("div.conv-row", amt, from, h("span", "→"), to), out);
}
function goldInBase() {
  const g = quotePrice(market.quotes["GC=F"], fx.base);
  return g ? h("div.kpis", kpi(`Gold per gram (${fx.base})`, money(g / OZ)), kpi("Per 10 g", money((g / OZ) * 10)), kpi("Per troy ounce", money(g)),
    h("small.muted", "Spot price; jewellers and gold accounts add a spread.")) : null;
}
function holdingsSummary(m, holdings, all) {
  let today = 0, value = 0, live = 0;
  for (const hd of all) value += convert(position(m, hd).value, curOf(hd), fx.base);
  for (const hd of holdings) {
    const q = market.quotes[hd.symbol.toUpperCase()], p = position(m, hd);
    live += convert(p.value, curOf(hd), fx.base);
    if (q?.change != null && p.units) today += convert(p.units * (quotePrice({ ...q, price: q.change }, curOf(hd)) || 0), curOf(hd), fx.base);
  }
  return all.length ? h("div.kpis", kpi("All investments", money(value)), kpi("Priced live", money(live), { sub: `${holdings.length} of ${all.length}` }),
    holdings.length ? kpi("Today", `${today >= 0 ? "+" : "−"}${money(Math.abs(today))}`, { tone: today >= 0 ? "in" : "out" }) : null) : null;
}

// ── one symbol: chart, details, watch and alerts ───────────────────────────
function detailSheet(m, row, draw) {
  const sym = row.symbol;
  sheet(row.name || sym, (close) => {
    const head = h("div.q-head"), chartBox = h("div.q-chart"), info = h("div.kpis");
    let range = "1d";
    const ranges = h("div");
    const drawRanges = () => ranges.replaceChildren(segmented([["1d", "1D"], ["5d", "5D"], ["1mo", "1M"], ["6mo", "6M"], ["1y", "1Y"], ["5y", "5Y"]], range,
      (k) => { range = k; drawRanges(); loadChart(); }, { label: "Chart range", small: true }));
    drawRanges();
    // "I own this" appears once the live price is in (it pre-fills the price).
    const ownBox = h("div");
    const drawOwn = () => {
      const q = market.quotes[sym];
      ownBox.replaceChildren(q?.price > 0 && !String(sym).endsWith("=X") && !isIndex(q)
        ? button((m.holding || []).some((x) => (x.symbol || "").toUpperCase() === sym && canEdit(x)) ? "I bought more" : "I own this: add to my investments",
          () => { close(); ownForm(m, sym, row.name || q.name || sym, draw); }, { kind: "", small: false, block: true, icon: "briefcase" }) : "");
    };
    const drawHead = () => {
      drawOwn();
      const q = market.quotes[sym];
      head.replaceChildren(h("div.q-big", priceText(q)), h("div." + ((q?.change ?? 0) >= 0 ? "up" : "down"), changeText(q)),
        h("small.muted", [sym, q?.exchange, q?.time ? `last trade ${timeText(q.time)}` : null].filter(Boolean).join(" · ")), stateBadge(q));
    };
    const loadChart = async () => {
      chartBox.replaceChildren(h("small.muted", "Loading…"));
      try {
        const c = await api(`/api/market/chart?s=${encodeURIComponent(sym)}&range=${range}`);
        chartBox.replaceChildren(lineChart(c.points, range === "1d" ? market.quotes[sym]?.prev_close : c.points[0]?.[1], range));
        const first = c.points[0]?.[1], last = c.points[c.points.length - 1]?.[1];
        info.replaceChildren(
          kpi(range === "1d" ? "Previous close" : "Start of period", num(range === "1d" ? market.quotes[sym]?.prev_close : first)),
          kpi("High", num(c.high)), kpi("Low", num(c.low)),
          first && last ? kpi("Change", `${last >= first ? "+" : "−"}${pct(Math.abs(last / first - 1), 2)}`, { tone: last >= first ? "in" : "out" }) : null);
        if (c.stale) chartBox.append(h("small.muted", "Couldn't refresh: showing the last chart."));
      } catch (e) { chartBox.replaceChildren(h("small.muted", e.message)); }
    };
    loadQuotes([sym]).then(drawHead); drawHead(); loadChart();
    const watching = (myWatch(m)?.symbols || []).includes(sym);
    const hd = row.hd;
    return h("div.stack",
      head, ranges, chartBox, info,
      hd ? h("p.muted", (() => { const p = position(m, hd); return `You hold ${p.units} units, worth ${money(p.value, curOf(hd))} at ${livePrice(hd) != null ? "the live price" : "your last price"}.`; })()) : null,
      h("div.row",
        button(watching ? "Remove from watchlist" : "Add to watchlist", async () => { await toggleWatch(m, sym, row.name || market.quotes[sym]?.name); close(); }, { icon: "star", kind: watching ? "ghost" : "" }),
        button("Price alert", () => { close(); alertForm(m, sym, row.name || market.quotes[sym]?.short || sym); }, { icon: "bell" })),
      ownBox);
  });
}

// A line chart you can scrub with a finger to read any point.
function lineChart(points, ref, range) {
  const W = 340, H = 160;
  if (!points?.length) return h("small.muted", "No data for this range.");
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const lo = Math.min(...ys, ref ?? Infinity), hi = Math.max(...ys, ref ?? -Infinity), span = hi - lo || 1;
  const X = (i) => (i / Math.max(1, points.length - 1)) * W, Y = (v) => H - 8 - ((v - lo) / span) * (H - 16);
  const up = ys[ys.length - 1] >= (ref ?? ys[0]);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "q-svg " + (up ? "up" : "down"), role: "img", "aria-label": "Price chart" });
  const line = ys.map((v, i) => `${X(i)},${Y(v)}`).join(" ");
  svg.append(svgEl("polygon", { points: `0,${H} ${line} ${W},${H}`, class: "area" }), svgEl("polyline", { points: line, class: "line" }));
  if (ref != null) svg.append(svgEl("line", { x1: 0, x2: W, y1: Y(ref), y2: Y(ref), class: "ref" }));
  const cursor = svgEl("line", { x1: 0, x2: 0, y1: 0, y2: H, class: "cursor", visibility: "hidden" });
  svg.append(cursor);
  const label = h("small.q-read", "Touch the chart to read a price");
  const when = (t) => new Date(t * 1000).toLocaleString([], range === "1d" || range === "5d" ? { weekday: "short", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric" });
  const read = (e) => {
    const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left) / r.width) * (points.length - 1))));
    cursor.setAttribute("x1", X(i)); cursor.setAttribute("x2", X(i)); cursor.setAttribute("visibility", "visible");
    label.textContent = `${num(ys[i])} · ${when(xs[i])}`;
  };
  svg.addEventListener("pointermove", read); svg.addEventListener("pointerdown", read);
  return h("div", svg, h("div.row.between", h("small.muted", when(xs[0])), label, h("small.muted", when(xs[xs.length - 1]))));
}

// ── "I own this": an investment linked to this ticker from the start ──────
const KIND = { EQUITY: "stock", ETF: "etf", MUTUALFUND: "fund", CRYPTOCURRENCY: "crypto" };
const MINOR = { GBp: ["GBP", 100], GBX: ["GBP", 100], ILA: ["ILS", 100], ZAc: ["ZAR", 100] };
function ownForm(m, sym, name, draw) {
  const q = market.quotes[sym];
  // Its own currency (London quotes in pence: shown in pounds).
  const [cur, div] = MINOR[q.currency] ? MINOR[q.currency] : [q.currency || fx.base, 1];
  const live = q.price / div;
  const existing = (m.holding || []).find((x) => (x.symbol || "").toUpperCase() === sym && canEdit(x));
  const asset = /^(GC|SI)=F$/.test(sym) ? "gold" : KIND[q.type] || (/REIT/i.test(name) ? "reit" : "stock");
  const fromAccounts = m.account.filter((a) => canEdit(a) && !a.archived && !isLiability(a));
  sheet(existing ? `Bought more ${existing.name}` : name, (close) => {
    const units = h("input", { type: "number", min: 0, step: "any", inputmode: "decimal", placeholder: "e.g. 100" });
    const price = h("input", { type: "number", min: 0, step: "any", inputmode: "decimal", value: +live.toFixed(6) });
    const day = h("input", { type: "date", value: new Date().toLocaleDateString("en-CA"), max: new Date().toLocaleDateString("en-CA") });
    const fees = h("input", { type: "number", min: 0, step: "any", inputmode: "decimal", placeholder: "0" });
    const platform = h("input", { value: existing?.platform || "", placeholder: "Moomoo, Rakuten Trade, M+, IBKR…" });
    const from = h("select", [h("option", { value: "" }, "Not from an account here"), ...fromAccounts.map((a) => h("option", { value: a.id }, a.name))]);
    const share = h("select", [["private", "Just me"], ["visible", `Mine, ${store.partner?.display_name || "partner"} can see`], ["joint", "Shared (ours)"]].map(([v, l]) => h("option", { value: v, selected: v === "visible" }, l)));
    const total = h("small.muted");
    const calc = () => { const u = Number(units.value) || 0, p = Number(price.value) || 0, f = Number(fees.value) || 0; total.textContent = u && p ? `Cost ${money(u * p + f, cur)} · worth ${money(u * live, cur)} now` : ""; };
    for (const e of [units, price, fees]) e.addEventListener("input", calc);
    return h("div.stack",
      h("p.muted", `${sym} · live ${num(live)} ${cur}. Its price will update by itself and move your net worth.`),
      h("label.field", h("span", "Units / shares you bought"), units),
      h("div.grid2", h("label.field", h("span", `Price per unit (${cur})`), price), h("label.field", h("span", "Bought on"), day)),
      h("div.grid2", h("label.field", h("span", "Fees (brokerage, stamp duty…)"), fees), h("label.field", h("span", "Paid from"), from)),
      existing ? null : h("div.grid2", h("label.field", h("span", "Held with"), platform), h("label.field", h("span", "Whose"), share)),
      total,
      h("button.btn.block", { onclick: async (e) => {
        const u = Number(units.value), p = Number(price.value);
        if (!(u > 0)) return toast("Enter how many units you bought");
        if (!(p > 0)) return toast("Enter the price you paid");
        e.target.disabled = true;
        try {
          let hd = existing;
          if (!hd) {
            const sh = share.value;
            hd = await addItem("holding", { name: name.slice(0, 120), symbol: sym, asset, track: "units", currency: cur, platform: platform.value.trim(),
              price: +live.toFixed(6), price_date: new Date().toLocaleDateString("en-CA"), private: sh === "private", joint: sh === "joint" });
          }
          await addItem("itx", { holding: hd.id, type: "buy", date: day.value, units: u, price: p, fees: Number(fees.value) || 0, account: from.value ? Number(from.value) : null,
            private: !!hd.private && !hd.joint && !from.value });
          toast(existing ? `Added ${u} more to ${hd.name}` : `${hd.name} added to your investments, priced live`);
          close(); draw();
        } catch (err) { fail(err); e.target.disabled = false; }
      } }, existing ? "Add this buy" : "Add to my investments"));
  });
}

// ── price alerts ───────────────────────────────────────────────────────────
function alertForm(m, symbol, name) {
  const q = market.quotes[symbol];
  sheet(`Alert for ${name}`, (close) => {
    let op = "above";
    const ops = h("div");
    const drawOps = () => ops.replaceChildren(segmented([["above", "Goes above"], ["below", "Drops below"]], op, (k) => { op = k; drawOps(); }, { label: "When" }));
    drawOps();
    const price = h("input", { type: "number", step: "any", min: 0, inputmode: "decimal", placeholder: q?.price ? `now ${num(q.price)}` : "price" });
    const note = h("input", { maxlength: 120, placeholder: "Note (optional): e.g. time to buy more" });
    return h("div.stack",
      h("p.muted", `Now ${priceText(q)}. Meowfee checks every couple of minutes, even with the app closed, and sends you a notification once.`),
      ops, h("label.field", h("span", `Price${q?.currency ? ` (${q.currency})` : ""}`), price), note,
      h("button.btn.block", { onclick: async () => {
        const v = Number(price.value);
        if (!(v > 0)) return toast("Enter a price above zero");
        if (q?.price && (op === "above" ? q.price >= v : q.price <= v)) toast(`It's already ${op} ${num(v)}: you'll be notified on the next check.`);
        const w = myWatch(m);
        const alerts = [...(w?.alerts || []), { symbol, op, price: v, note: note.value.trim() }].slice(-50);
        const symbols = (w?.symbols || []).includes(symbol) ? w.symbols : [...(w?.symbols || []), symbol].slice(-60);
        try { await saveWatch(m, { alerts, symbols, names: { ...(w?.names || {}), [symbol]: name } }); toast(`Alert set: ${op} ${num(v)}`); close(); } catch (e) { fail(e); }
      } }, "Set alert"));
  });
}
function alertsCard(m, w, draw) {
  const list = w.alerts.map((a, i) => ({ ...a, i }));
  const update = async (alerts) => { try { await saveWatch(m, { alerts }); } catch (e) { fail(e); } };
  return card({ title: "Price alerts", icon: "bell" },
    h("ul.list", list.map((a) => h("li",
      h("div.grow", h("b", `${w.names?.[a.symbol] || a.symbol} ${a.op === "above" ? "above" : "below"} ${num(a.price)}`), h("br"),
        h("small.muted", a.fired ? `Hit ${num(a.fired_price)}${a.fired_at ? ` on ${new Date(a.fired_at * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}` : ""}` : `waiting · now ${priceText(market.quotes[a.symbol])}`),
        a.note ? h("small.muted", ` · ${a.note}`) : null),
      a.fired ? h("button.btn.small.ghost", { onclick: () => update(w.alerts.map((x, j) => (j === a.i ? { ...x, fired: false, fired_at: null, fired_price: null } : x))) }, "Re-arm") : null,
      h("button.icon-btn", { "aria-label": "Delete alert", onclick: () => update(w.alerts.filter((_, j) => j !== a.i)) }, glyph("close"))))),
    h("small.muted", "Turn on notifications in Settings to get them with the app closed."));
}

// ── tax rules: check for updates and apply them ────────────────────────────
const RULE_NAMES = { "reliefs": "relief", "tax_bands": "tax bands", "epf": "EPF", "socso": "SOCSO", "eis": "EIS", "cap": "limit" };
const pretty = (path) => path.split(".").map((p) => RULE_NAMES[p] || p.replaceAll("_", " ")).join(" › ");
const val = (v) => (v == null ? "—" : typeof v === "number" ? (v > 0 && v < 1 ? `${+(v * 100).toFixed(3)}%` : v.toLocaleString()) : JSON.stringify(v));
export async function rulesCard(m, draw) {
  let feed;
  try { feed = await api("/api/finance/rules-feed"); } catch (e) { return card({ title: "Tax rules", icon: "doc" }, h("p.muted", e.message)); }
  const applied = cfgOf(m).rules_feed_version || 0;
  const fresh = feed.version > applied && feed.changes.length;
  const apply = async () => {
    try {
      await saveCfg(m, { rules_official: feed.sets, rules_feed_version: feed.version });
      ruleState.official = feed.sets; ruleState.feedVersion = feed.version;
      toast("Tax rules updated. Pay & tax now uses them."); draw();
    } catch (e) { fail(e); }
  };
  return card({ title: "Tax rules", icon: "doc", cls: "rules-feed" },
    h("p.muted", `Checked ${feed.checked ? new Date(feed.checked * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—"} from ${feed.source}. ${feed.error || ""}`),
    fresh ? [
      h("div.alert-box", h("b", `New rules available${feed.title ? `: ${feed.title}` : ""}`), h("small.muted", ` (version ${feed.version}${feed.updated ? `, ${feed.updated}` : ""})`)),
      h("ul.list", feed.changes.map((c) => h("li", h("div.grow",
        h("b", `${c.country} ${c.year}`), c.note ? h("small.muted", ` · ${c.note}`) : null,
        h("ul.diff", c.diff.map((d) => h("li", `${pretty(d.path)}: ${val(d.from)} → `, h("b", val(d.to))))),
        c.source ? h("small", h("a", { href: c.source, target: "_blank", rel: "noopener" }, "Official source")) : null)))),
      h("button.btn.block", { onclick: apply }, "Apply these rules"),
      h("small.muted", "Your own changes in Settings › Rules still come first. You can undo by resetting there."),
    ] : h("p", glyph("check"), " ", applied ? `Up to date (version ${applied}).` : "You're on the rules built into this version of meowfee."),
    feed.problems?.length ? disclosure(`${feed.problems.length} change${feed.problems.length > 1 ? "s" : ""} couldn't be used`, {}, h("ul", feed.problems.map((p) => h("li", h("small", p))))) : null,
    applied && !fresh ? button("Go back to the built-in rules", async () => { await saveCfg(m, { rules_official: {}, rules_feed_version: 0 }).catch(fail); ruleState.official = {}; draw(); }, { icon: "undo" }) : null);
}

