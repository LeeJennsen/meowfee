// life/diary
import {
  h,
  store,
  fail,
  sheet,
  formSheet,
  confirmBox,
  loadItems,
  addItem,
  saveItem,
  removeItem,
  dayKey,
  dateLabel,
} from "../core.js";
import { MOODS } from "../data.js";
import { empty, fab, forPerson, itemDay, mine, personChips, who } from "./common.js";

// ── diary ──────────────────────────────────────────────────────────────────
export async function diary(_, state, draw) {
  const all = await loadItems("diary");
  state.person ||= "both";
  const term = (state.q || "").toLowerCase();
  const shown = all.filter(forPerson(state)).filter((x) => !term || `${x.title} ${x.text}`.toLowerCase().includes(term));
  const search = h("input", { type: "search", placeholder: "Search your diary…", value: state.q || "" });
  search.addEventListener("change", () => { state.q = search.value; draw(); });
  const onThisDay = all.filter((x) => mine(x) && itemDay(x).slice(5) === dayKey().slice(5) && itemDay(x) !== dayKey());
  return h("div",
    personChips(state, draw), h("div.spacer"), search, h("div.spacer"),
    onThisDay.length ? h("div.card", h("h3", "📆 On this day"), onThisDay.map((x) => h("p", h("small", itemDay(x).slice(0, 4) + ": "), x.title || x.text.slice(0, 80)))) : null,
    shown.length ? shown.map((x) => h("div.card", { onclick: () => mine(x) ? diaryForm(x) : diaryView(x), style: { cursor: "pointer" } },
      h("div.row.between", h("h3", `${x.mood || ""} ${x.title || dateLabel(itemDay(x))}`), h("span.tag", x.private ? "🔒 Private" : "💞 Shared")),
      h("small", `${who(x)} · ${new Date(x.created_at * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`),
      h("p", { style: { whiteSpace: "pre-wrap" } }, (x.text || "").length > 260 ? x.text.slice(0, 260) + "…" : x.text))) : empty("📔", "Write about your day. Entries are private unless you share them."),
    fab(() => diaryForm()));
}
export function diaryView(x) { sheet(`${x.mood || ""} ${x.title || ""}`, () => h("div", h("small", `${who(x)} · ${dateLabel(itemDay(x))}`), h("p", { style: { whiteSpace: "pre-wrap" } }, x.text))); }
export function diaryForm(x = {}) {
  formSheet(x.id ? "Edit entry" : "Dear diary…", [
    { name: "title", label: "Title", value: x.title || "" },
    { name: "mood", label: "Mood", type: "chips", value: x.mood || "", options: [["", "—"], ...MOODS.slice(0, 9).map(([e]) => [e, e])] },
    { name: "text", label: "Entry", type: "textarea", value: x.text || "", rows: 9, required: true },
    { name: "share", label: `Share with ${store.partner?.display_name}`, type: "checkbox", value: x.id ? !x.private : false },
  ], async (d) => {
    const data = { title: d.title, mood: d.mood, text: d.text, private: !d.share };
    x.id ? await saveItem("diary", x.id, data) : await addItem("diary", data);
  }, { extra: x.id ? (_, close) => h("button.btn.line.block", { type: "button", style: { marginBottom: "10px" }, onclick: async () => { if (await confirmBox("Delete this entry?", { danger: true, ok: "Delete" })) { await removeItem("diary", x.id).catch(fail); close(); } } }, "Delete") : null });
}
