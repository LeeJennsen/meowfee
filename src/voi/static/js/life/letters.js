// life/letters
import {
  h,
  store,
  toast,
  fail,
  sheet,
  formSheet,
  loadItems,
  addItem,
  saveItem,
  removeItem,
  dayKey,
  fromKey,
  ago,
  burst,
} from "../core.js";
import { LETTER_PROMPTS } from "../data.js";
import { empty, fab, mine } from "./common.js";

// ── letters ("open when…") ─────────────────────────────────────────────────
export async function letters() {
  const all = await loadItems("letter");
  const toMe = all.filter((x) => !mine(x)), fromMe = all.filter(mine);
  const openLetter = async (l) => {
    if (l.unlock && l.unlock > dayKey()) return toast(`This one unlocks on ${fromKey(l.unlock).toLocaleDateString()} 🔒`);
    if (!l.opened_at) await saveItem("letter", l.id, { opened_at: Date.now() / 1000 }).catch(() => {});
    burst("💌", 8);
    sheet(l.prompt, () => h("div", h("p", { style: { whiteSpace: "pre-wrap", fontSize: "1.05rem" } }, l.text), h("p.muted", `— ${store.partner.display_name}`)));
  };
  return h("div",
    h("h3", `For you from ${store.partner.display_name}`),
    toMe.length ? h("div.grid2", toMe.map((l) => h("button.card", { style: { cursor: "pointer", textAlign: "center", marginBottom: 0 }, onclick: () => openLetter(l) },
      h("div", { style: { fontSize: "2.4rem" } }, l.opened_at ? "📖" : l.unlock && l.unlock > dayKey() ? "🔒" : "💌"), h("b", l.prompt)))) : empty("💌", "No letters yet."),
    h("div.spacer"),
    h("h3", "You wrote"),
    fromMe.length ? h("ul.list", fromMe.map((l) => h("li", h("div.grow", h("b", l.prompt), h("br"), h("small", l.opened_at ? `Opened ${ago(l.opened_at)}` : "Not opened yet")),
      h("button.icon-btn", { onclick: () => removeItem("letter", l.id).catch(fail) }, "✕")))) : h("small.muted", "Write one they can open when they need it."),
    fab(() => formSheet("Write a letter", [
      { name: "prompt", label: "Open when…", type: "select", value: LETTER_PROMPTS[0], options: LETTER_PROMPTS },
      { name: "text", label: "Your letter", type: "textarea", rows: 8, required: true },
      { name: "unlock", label: "Lock until (optional)", type: "date" },
    ], async (d) => { await addItem("letter", d); toast("Sealed 💌"); })));
}
