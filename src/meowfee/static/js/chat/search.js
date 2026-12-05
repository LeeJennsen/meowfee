// chat/search — in-chat search like WhatsApp: a bar over the header with
// ▲ ▼ to step through matches (newest first), "3 of 12", highlighted words in
// the bubbles, filters (who sent it, what kind) and jump to a date.
import { h, store, sheet, toast } from "../core.js";
import { threadQs } from "./thread.js";
import { api } from "../application/remote.js";
import { backLayer } from "../ui/shell/history.js";
import { backButton } from "../ui/primitives/icons.js";

const FILTERS = [["", "All"], ["me", "From me"], ["them", "From partner"], ["media", "📷 Photos"], ["link", "🔗 Links"], ["file", "📄 Docs"], ["event", "📅 Events"], ["checklist", "📝 Lists"]];

// Search is forgiving (any order, no accents, no formatting marks), so the
// highlight is too: each word is marked wherever it appears, accent-blind.
const foldChar = (c) => c.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const words = (term) => [...new Set(foldChar(term).replace(/[*_~`|]+/g, " ").split(/\s+/).filter(Boolean))].sort((x, y) => y.length - x.length);
export function markTerm(root, term) {
  const ws = term ? words(term) : [];
  if (!ws.length) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest("time,.meta,button.reply,mark") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
  for (const node of nodes) {
    const text = node.nodeValue;
    // Folded copy with a map back to the original positions.
    let folded = ""; const map = [];
    let at = 0;
    for (const ch of text) { for (const c of foldChar(ch)) { folded += c; map.push(at); } at += ch.length; }
    const ranges = [];
    for (const w of ws) {
      let j = 0;
      while ((j = folded.indexOf(w, j)) !== -1) {
        const start = map[j], endIdx = j + w.length - 1, end = map[endIdx] + (text.codePointAt(map[endIdx]) > 0xffff ? 2 : 1);
        if (!ranges.some(([s0, e0]) => start < e0 && end > s0)) ranges.push([start, end]);
        j += w.length;
      }
    }
    if (!ranges.length) continue;
    ranges.sort((x, y) => x[0] - y[0]);
    const frag = document.createDocumentFragment();
    let i = 0;
    for (const [s0, e0] of ranges) { if (s0 > i) frag.append(text.slice(i, s0)); frag.append(h("mark.hit", text.slice(s0, e0))); i = e0; }
    if (i < text.length) frag.append(text.slice(i));
    node.replaceWith(frag);
  }
}

// ctx: { header, jump(id), setTerm(term), nameOf(uid) }
// ctx: { header, jump(id, opts), nameOf(uid), setTerm(t) } and, for a chat other than
// your partner's: find({ q, kind, sender }) → messages (oldest first), findDate(ts) → id,
// themLabel ("From them").
export function openSearch(ctx) {
  let results = [], pos = -1, filter = "", timer = null, seq = 0, dirty = false;
  const input = h("input", { type: "search", placeholder: "Search words, numbers, files…", "aria-label": "Search messages", enterkeyhint: "search" });
  const count = h("small.s-count", { "aria-live": "polite" });
  const up = h("button.icon-btn", { "aria-label": "Older match", title: "Older (Enter)", disabled: true, onclick: () => step(1) }, "▲");
  const down = h("button.icon-btn", { "aria-label": "Newer match", title: "Newer (Shift+Enter)", disabled: true, onclick: () => step(-1) }, "▼");
  const listBtn = h("button.icon-btn", { "aria-label": "Show all results", title: "All results", onclick: showList }, "☰");
  const chips = h("div.chips.s-filters", FILTERS.filter(([k]) => ctx.find || store.partner || !["me", "them"].includes(k)).map(([k, l]) => h("button.chip" + (k === "" ? ".on" : ""), { onclick: (e) => {
    filter = k; chips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === e.currentTarget)); run();
  } }, k === "them" && ctx.themLabel ? ctx.themLabel : l)), h("button.chip", { onclick: jumpToDate }, "Go to date"));
  const bar = h("div.search-bar",
    h("div.s-row", backButton({ cls: "icon-btn", aria: "Close search", onclick: close }), input, count, up, down, listBtn),
    chips);

  function paint() {
    count.textContent = !input.value.trim() && !filter ? "" : results.length ? `${pos + 1} of ${results.length}${results.length >= 200 ? "+" : ""}` : "No results";
    up.disabled = pos >= results.length - 1; down.disabled = pos <= 0;
  }
  async function run() {
    clearTimeout(timer); dirty = false;
    const term = input.value.trim();
    const kindFilter = ["media", "link", "file", "event", "checklist"].includes(filter) ? filter : "";
    const sender = ["me", "them"].includes(filter) ? filter : "";
    ctx.setTerm(term);
    if (!term && !kindFilter && !sender) { results = []; pos = -1; paint(); return; }
    const mine = ++seq;
    const qs = new URLSearchParams({ limit: "200" });
    if (term) qs.set("q", term);
    if (kindFilter) qs.set("kind", kindFilter);
    if (sender) qs.set("sender", sender);
    try {
      if (threadQs()) qs.set("thread", "notes");
      const rows = ctx.find ? await ctx.find({ q: term, kind: kindFilter, sender }) : await api(`/api/messages?${qs}`);
      if (mine !== seq) return; // a newer search started
      results = rows.reverse(); // newest first
      pos = results.length ? 0 : -1;
      paint();
      if (results.length) ctx.jump(results[0].id);
    } catch (e) { if (mine === seq) { results = []; pos = -1; count.textContent = "Search failed"; } }
  }
  function step(d) {
    if (!results.length) return;
    pos = Math.max(0, Math.min(results.length - 1, pos + d));
    paint(); ctx.jump(results[pos].id);
  }
  function showList() {
    if (!results.length) return toast(input.value.trim() ? "No results" : "Type something to search");
    const term = input.value.trim();
    sheet(`${results.length} result${results.length === 1 ? "" : "s"}`, (closeSheet) => h("ul.list", results.map((m, i) => {
      const body = m.body || { photo: "📷 Photo", video: "🎥 Video", file: `📄 ${m.meta?.name || "Document"}`, gif: "GIF" }[m.kind] || "";
      const li = h("li.hit", { onclick: () => { closeSheet(); pos = i; paint(); ctx.jump(m.id); } },
        h("div.grow", h("small", `${ctx.nameOf(m.user_id)} · ${new Date(m.created_at * 1000).toLocaleString()}`), h("br"), h("span", body.slice(0, 160))));
      markTerm(li, term);
      return li;
    })));
  }
  async function jumpToDate() {
    sheet("Go to date", (closeSheet) => {
      const d = h("input", { type: "date", max: new Date().toISOString().slice(0, 10), value: new Date().toISOString().slice(0, 10) });
      return h("div.stack", d, h("button.btn.block", { onclick: async () => {
        if (!d.value) return;
        const ts = new Date(d.value + "T00:00").getTime() / 1000;
        const id = ctx.findDate ? await ctx.findDate(ts) : (await api(`/api/messages/date?ts=${ts}${threadQs()}`)).id;
        closeSheet();
        if (id) ctx.jump(id, { top: true }); else toast("No messages yet");
      } }, "Go"));
    });
  }
  let closed = false;
  const release = backLayer(() => close(true));   // Back closes the search bar, not the chat
  function close(fromBack) {
    if (closed) return; closed = true;
    ctx.setTerm(""); bar.remove(); ctx.header.classList.remove("hidden"); ctx.onClose?.();
    if (fromBack !== true) release();
  }
  input.addEventListener("input", () => { dirty = true; clearTimeout(timer); timer = setTimeout(run, 300); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); if (dirty) run(); else step(e.shiftKey ? -1 : 1); }
    if (e.key === "Escape") close();
  });
  ctx.header.classList.add("hidden");
  ctx.header.after(bar);
  input.focus();   // in the page already; doing it inside the tap lets phones open the keyboard
  return { close, bar };
}
