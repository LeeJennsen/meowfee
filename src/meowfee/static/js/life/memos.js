// life/memos — sticky notes for both of you: colours, pins, checklists you
// tick right on the note (with progress), a due date, search, filters
// (pinned, checklists, yours, theirs, due), archive and duplicate.
import { h, fail, formSheet, ago, dayKey, dateLabel, confirmBox, store } from "../core.js";
import { mine, who } from "./common.js";
import { toolPage, list, row, empty, fab, banner, disclosure, button, glyph } from "../ui/kit.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";

const SECTIONS = [{ key: "all", label: "Memos", icon: "memos", cat: "words" }];

export const MEMO_COLORS = ["#fff4a8", "#ffd6e0", "#d7f5dd", "#d6e8ff", "#eadcff", "#ffe2c6"];
const CHECK = /^- \[( |x)\] (.*)/;
const progress = (m) => { const lines = (m.text || "").split("\n").map((l) => l.match(CHECK)).filter(Boolean); return lines.length ? [lines.filter((t) => t[1] === "x").length, lines.length] : null; };

export async function memos(_params, state, draw) {
  const all = await loadItems("memo");
  state.mf ||= "all";
  const q = (state.q || "").toLowerCase();
  const live = all.filter((m) => !m.archived), archived = all.filter((m) => m.archived);
  const shown = live.filter((m) => (!q || `${m.title} ${m.text}`.toLowerCase().includes(q))
    && (state.mf === "all" || (state.mf === "pinned" ? m.pinned : state.mf === "lists" ? progress(m) : state.mf === "due" ? m.due : state.mf === "mine" ? mine(m) : !mine(m))))
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (a.due && b.due ? a.due.localeCompare(b.due) : a.due ? -1 : b.due ? 1 : 0) || b.updated_at - a.updated_at);
  const renderBody = (m) => (m.text || "").split("\n").map((line, i) => {
    const t = line.match(CHECK);
    return t ? h("div.memo-check", { onclick: async (e) => { e.stopPropagation(); const lines = m.text.split("\n"); lines[i] = `- [${t[1] === "x" ? " " : "x"}] ${t[2]}`; await saveItem("memo", m.id, { text: lines.join("\n") }).catch(fail); } },
      h("input", { type: "checkbox", checked: t[1] === "x", tabindex: "-1", "aria-label": t[2] }), " ", t[1] === "x" ? h("s", t[2]) : t[2]) : h("div", line);
  });
  const dueSoon = live.filter((m) => m.due && m.due <= dayKey());
  const filters = [["all", "All notes"], ["pinned", "Pinned"], ["lists", "Checklists"], ["due", "With a date"], ...(store.partner ? [["mine", "Mine"], ["theirs", `${store.partner.display_name}'s`]] : [])];
  const add = () => memoForm();
  return toolPage({ tool: "memos", sections: SECTIONS, current: "all", cls: "life-tool memos-tool", action: fab({ label: "New memo", onclick: add }) },
    dueSoon.length ? banner({ icon: "bell", tone: "warn", text: `${dueSoon.length} note${dueSoon.length > 1 ? "s" : ""} due: ${dueSoon.map((m) => m.title || m.text.split("\n")[0].slice(0, 20)).join(", ")}` }) : null,
    live.length ? h("div.row", { style: { gap: "8px" } },
      h("input.tool-search.grow", { type: "search", placeholder: "Search notes", value: state.q || "", "aria-label": "Search notes", onchange: (e) => { state.q = e.target.value; draw(); } }),
      h("select", { "aria-label": "Show", onchange: (e) => { state.mf = e.target.value; draw(); } }, filters.map(([v, l]) => h("option", { value: v, selected: state.mf === v }, l)))) : null,
    shown.length ? h("div.memos", shown.map((m) => {
      const pr = progress(m), overdue = m.due && m.due < dayKey();
      return h("div.memo", { style: { background: m.color || MEMO_COLORS[0] }, onclick: () => memoForm(m) },
        m.pinned ? h("span.pin", glyph("pin")) : null, m.title ? h("h3", m.title) : null, renderBody(m),
        pr ? h("div.progress.thin", { style: { marginTop: "6px" } }, h("i", { style: { width: `${(100 * pr[0]) / pr[1]}%` } })) : null,
        h("small", { style: { color: "#555", display: "block", marginTop: "6px" } }, [who(m), m.private ? "private" : null, pr ? `${pr[0]}/${pr[1]}` : null, m.due ? `${overdue ? "overdue " : ""}${dateLabel(m.due)}` : null, ago(m.updated_at)].filter(Boolean).join(" · ")));
    })) : empty({ icon: "memos", title: q || state.mf !== "all" ? "No notes match" : "No notes yet",
      text: q || state.mf !== "all" ? "Try another search or filter." : "Quick notes. Tip: start a line with “- [ ] ” for a checkbox.", action: q || state.mf !== "all" ? null : { label: "New memo", onclick: add } }),
    archived.length ? disclosure(`Archived (${archived.length})`, { icon: "doc" }, list(archived.map((m) => row({ title: m.title || (m.text || "").split("\n")[0].slice(0, 40),
      trailing: button("Restore", () => saveItem("memo", m.id, { archived: false }).catch(fail), { icon: "undo" }) })))) : null);
}

export function memoForm(m = {}) {
  formSheet(m.id ? "Edit memo" : "New memo", [
    { name: "title", label: "Title", value: m.title || "" },
    { name: "text", label: "Note", type: "textarea", value: m.text || "", rows: 7, placeholder: "- [ ] Checkbox item" },
    { name: "color", label: "Colour", type: "chips", value: m.color || MEMO_COLORS[0], options: MEMO_COLORS.map((c) => [c, "●"]) },
    { name: "due", label: "Remind me on (optional)", type: "date", value: m.due || "" },
    { name: "pinned", label: "Pin to top", type: "checkbox", value: m.pinned },
    { name: "private", label: "Only for me", type: "checkbox", value: m.private },
  ], async (d) => { const out = { ...d, due: d.due || null }; m.id ? await saveItem("memo", m.id, out) : await addItem("memo", out); },
  { extra: m.id ? (_, close) => h("div",
    h("div.row", { style: { gap: "6px", marginBottom: "8px" } },
      h("button.btn.ghost.grow", { type: "button", onclick: async () => { await addItem("memo", { title: `${m.title || "Note"} (copy)`, text: (m.text || "").replace(/- \[x\]/g, "- [ ]"), color: m.color, private: m.private }).catch(fail); close(); } }, "Duplicate"),
      h("button.btn.ghost.grow", { type: "button", onclick: async () => { await saveItem("memo", m.id, { archived: true, pinned: false }).catch(fail); close(); } }, "Archive")),
    h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { if (await confirmBox("Delete this note?", { danger: true, ok: "Delete" })) { await removeItem("memo", m.id).catch(fail); close(); } } }, "Delete")) : null });
}
