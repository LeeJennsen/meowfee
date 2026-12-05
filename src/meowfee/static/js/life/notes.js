// life/notes — Notes: your diary entries, memos and voice memos in one list, by type
// (text or voice) and by who sees them (private or shared). Each opens in its own tool
// (#/life/notes/diary, …/memos, …/voice); the items keep their kinds.
import { h, store, ago } from "../core.js";
import { diaryForm, diaryView } from "./diary.js";
import { memoForm } from "./memos.js";
import { toolPath } from "../ui/shell/sections.js";
import { us } from "../app/solo.js";
import { loadItems } from "../ui/items.js";
import { navigate } from "../ui/shell/history.js";

const TYPES = [["all", "All"], ["text", "Text"], ["checklist", "Checklist"], ["voice", "Voice"]];
// A memo with "- [ ]" lines is a checklist (Memos draws them as checkboxes).
const typeOf = (x) => (x.kind === "recording" ? "voice" : x.kind === "memo" && /^\s*- \[[ xX]\]/m.test(x.text || "") ? "checklist" : "text");
const KIND_LABEL = { diary: "Diary", memo: "Memo", recording: "Voice memo" };
const SEEN = [["all", "Everyone's"], ["private", "Private"], ["shared", "Shared"]];
const ICON = { diary: "📔", memo: "🗒️", recording: "🎙️" };
const TOOL = { diary: "diary", memo: "memos", recording: "voice" };

export async function notes(_params, state, draw) {
  state.type ||= "all"; state.seen ||= "all";
  const [diary, memos, recs] = await Promise.all([loadItems("diary"), loadItems("memo"), loadItems("recording").catch(() => [])]);
  const all = [...diary, ...memos.filter((m) => !m.archived), ...recs.filter((r) => r.user_id === store.me?.id)]
    .map((x) => ({ ...x, private: x.kind === "recording" ? true : !!x.private }))
    .sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
  const shown = all.filter((x) => (state.type === "all" || typeOf(x) === state.type)
    && (state.seen === "all" || (state.seen === "private" ? x.private : !x.private)));
  const chips = (opts, key) => h("div.chips", { role: "group" }, opts.map(([k, l]) => h("button.chip.small" + (state[key] === k ? ".on" : ""), {
    type: "button", "aria-pressed": String(state[key] === k), onclick: () => { state[key] = k; draw(); } }, l)));
  const open = (x) => {
    if (x.kind === "diary") return diaryView(x);
    if (x.kind === "memo") return memoForm(x);
    navigate(toolPath("voice"));
  };
  const title = (x) => x.title || (x.kind === "recording" ? "Voice memo" : (x.text || "").split("\n")[0].slice(0, 80) || "Untitled");
  return h("div.notes-hub",
    h("div.row.wrap.notes-new",
      h("button.btn.small", { type: "button", onclick: () => diaryForm() }, "Diary entry"),
      h("button.btn.small.ghost", { type: "button", onclick: () => memoForm() }, "Memo"),
      h("a.btn.small.ghost", { href: toolPath("voice") }, "Voice memo"),
      h("button.btn.small.ghost", { type: "button", onclick: () => memoForm({ text: "- [ ] " }) }, "✅ Checklist")),
    chips(TYPES, "type"),
    store.partner ? chips(SEEN, "seen") : null,
    shown.length ? h("ul.list.card.notes-list", shown.slice(0, 200).map((x) => h("li", { role: "button", tabindex: "0", onclick: () => open(x), onkeydown: (e) => { if (e.key === "Enter") open(x); } },
      h("span.e", { "aria-hidden": "true" }, ICON[x.kind]),
      h("div.grow", h("b.no-i18n", title(x)), h("br"),
        h("small.muted", `${typeOf(x) === "checklist" ? "Checklist" : KIND_LABEL[x.kind]} · ${x.private ? "Private" : us("Shared", "Yours")} · ${ago(x.created_at)}`)),
      h("a.dl-more", { href: toolPath(TOOL[x.kind]), onclick: (e) => e.stopPropagation(), "aria-label": "Open in its tool" }, "›"))))
      : h("p.center.muted", all.length ? "No notes like that." : "No notes yet. Write a diary entry, a quick memo or record a voice memo."));
}
