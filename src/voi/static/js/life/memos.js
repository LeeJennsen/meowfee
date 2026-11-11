// life/memos
import { h, fail, formSheet, loadItems, addItem, saveItem, removeItem, ago } from "../core.js";
import { empty, fab, who } from "./common.js";

// ── memos ──────────────────────────────────────────────────────────────────
export const MEMO_COLORS = ["#fff4a8", "#ffd6e0", "#d7f5dd", "#d6e8ff", "#eadcff", "#ffe2c6"];
export async function memos(_, state, draw) {
  const all = await loadItems("memo");
  const sorted = [...all].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated_at - a.updated_at);
  const renderBody = (m) => (m.text || "").split("\n").map((line) => {
    const t = line.match(/^- \[( |x)\] (.*)/);
    return t ? h("div", { onclick: async (e) => { e.stopPropagation(); const lines = m.text.split("\n"); const i = lines.indexOf(line); lines[i] = `- [${t[1] === "x" ? " " : "x"}] ${t[2]}`; await saveItem("memo", m.id, { text: lines.join("\n") }).catch(fail); } },
      t[1] === "x" ? "☑ " : "☐ ", t[1] === "x" ? h("s", t[2]) : t[2]) : h("div", line);
  });
  return h("div",
    sorted.length ? h("div.memos", sorted.map((m) => h("div.memo", { style: { background: m.color || MEMO_COLORS[0] }, onclick: () => memoForm(m) },
      m.pinned ? h("span.pin", "📌") : null, m.title ? h("h3", m.title) : null, renderBody(m),
      h("small", { style: { color: "#555", display: "block", marginTop: "6px" } }, `${who(m)}${m.private ? " · 🔒" : ""} · ${ago(m.updated_at)}`)))) : empty("🗒️", "Notes for both of you. Tip: start a line with “- [ ] ” for a checkbox."),
    fab(() => memoForm()));
}
export function memoForm(m = {}) {
  formSheet(m.id ? "Edit memo" : "New memo", [
    { name: "title", label: "Title", value: m.title || "" },
    { name: "text", label: "Note", type: "textarea", value: m.text || "", rows: 7, placeholder: "- [ ] Checkbox item" },
    { name: "color", label: "Colour", type: "chips", value: m.color || MEMO_COLORS[0], options: MEMO_COLORS.map((c) => [c, "●"]) },
    { name: "pinned", label: "Pin to top", type: "checkbox", value: m.pinned },
    { name: "private", label: "Only for me", type: "checkbox", value: m.private },
  ], async (d) => { m.id ? await saveItem("memo", m.id, d) : await addItem("memo", d); },
  { extra: m.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { await removeItem("memo", m.id).catch(fail); close(); } }, "Delete") : null });
}
