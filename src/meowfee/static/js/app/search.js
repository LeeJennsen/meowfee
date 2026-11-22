// app/search — one box that finds anything: tools, plans, notes, messages.
import { h, api, sheet, ago, tsDay, dateLabel, nameOf } from "../core.js";
import { toolIcon } from "./icons.js";
import { TOOLS, toolHref } from "../life.js";
import { metaOf, titleOf } from "./kinds.js";

// Wrap the matched part in <mark>, built as nodes so nothing is parsed as HTML.
function highlight(text, q) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (!q || i < 0) return text;
  return [text.slice(0, i), h("mark", text.slice(i, i + q.length)), text.slice(i + q.length)];
}

export function openSearch() {
  sheet(null, (close) => {
    const input = h("input.search-input", { type: "search", placeholder: "Search plans, notes, messages…", "aria-label": "Search everything", autocomplete: "off" });
    const out = h("div.search-results", { "aria-live": "polite" }, hint());
    let timer = null, seq = 0;
    const go = (href) => { close(); location.hash = href; };

    input.addEventListener("input", () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) { out.replaceChildren(hint()); return; }
      const tools = TOOLS.filter((t) => `${t.name} ${t.desc}`.toLowerCase().includes(q.toLowerCase()));
      out.replaceChildren(toolGroup(tools, q, go), h("p.muted.center", "Searching…"));
      timer = setTimeout(async () => {
        const mine = ++seq;
        try {
          const r = await api(`/api/search?q=${encodeURIComponent(q)}`);
          if (mine !== seq) return;
          out.replaceChildren(...render(r, tools, q, go));
        } catch (e) { if (mine === seq) out.replaceChildren(h("p.muted.center", e.message)); }
      }, 250);
    });
    return h("div.search", input, out);
  });
}

const hint = () => h("div.search-hint", h("span", "🔎"), h("p", "Find anything you two have saved: a restaurant from a plan, a word from a letter, a message from last month."));

function toolGroup(tools, q, go) {
  if (!tools.length) return null;
  return h("section", h("h3", "Tools"), h("ul.list", tools.map((t) =>
    h("li.hit", { onclick: () => go(toolHref(t)) }, h("span.hit-i", toolIcon(t.key, t.icon)), h("div.grow", h("b", highlight(t.name, q)), h("br"), h("small", t.desc))))));
}

function render(r, tools, q, go) {
  const groups = {};
  for (const x of r.items) (groups[x.kind] ||= []).push(x);
  const sections = [toolGroup(tools, q, go)];
  for (const [kind, list] of Object.entries(groups)) {
    const m = metaOf(kind);
    sections.push(h("section", h("h3", `${m.icon} ${m.label}`), h("ul.list", list.map((x) =>
      h("li.hit", { onclick: () => go(`#/${m.route}`) },
        h("div.grow", h("b", highlight(titleOf(x) || m.label, q)), h("br"),
          h("small", x.match && x.match !== titleOf(x) ? highlight(x.match, q) : `${nameOf(x.user_id)} · ${dateLabel(x.date || x.day || tsDay(x.created_at))}`)))))));
  }
  if (r.messages.length) {
    sections.push(h("section", h("h3", "💬 Messages"), h("ul.list", r.messages.map((m) =>
      h("li.hit", { onclick: () => go(m.meta?.note ? "#/chat/notes" : "#/chat/partner") },
        h("div.grow", h("b", nameOf(m.user_id)), h("small", ` · ${ago(m.created_at)}`), h("br"), h("small", highlight(m.body, q))))))));
  }
  const any = sections.some(Boolean);
  return any ? sections.filter(Boolean) : [h("div.search-hint", h("span", "🍃"), h("p", `Nothing matches “${q}”. Try another word.`))];
}
