// life/letters — "open when…" letters: pick a prompt or write your own, lock
// one until a date, write to your future self, edit it until it's opened,
// reply to one you received, and see when yours were opened.
import { h, store, toast, fail, sheet, formSheet, loadItems, addItem, saveItem, removeItem, dayKey, fromKey, ago, burst, dateLabel, confirmBox } from "../core.js";
import { LETTER_PROMPTS } from "../data.js";
import { empty, fab, mine } from "./common.js";

const MORE_PROMPTS = ["Open when you need a hug", "Open when you're stressed about work", "Open when you're far away", "Open on a rainy day", "Open when you doubt yourself", "Open on our wedding day", "Open in one year"];
const PROMPTS = [...LETTER_PROMPTS, ...MORE_PROMPTS];
const locked = (l) => l.unlock && l.unlock > dayKey();
const p = () => store.partner?.display_name || "your partner";

export async function letters(_, state, draw) {
  const all = await loadItems("letter");
  const toMe = all.filter((x) => !mine(x) && !x.to_self), fromMe = all.filter((x) => mine(x) && !x.to_self), toSelf = all.filter((x) => mine(x) && x.to_self);
  const unread = toMe.filter((l) => !l.opened_at && !locked(l));
  const openLetter = async (l) => {
    if (locked(l)) return toast(`This one unlocks on ${fromKey(l.unlock).toLocaleDateString()} 🔒`);
    if (!l.opened_at && !mine(l)) await saveItem("letter", l.id, { opened_at: Date.now() / 1000 }).catch(() => {});
    if (l.to_self && !l.opened_at) await saveItem("letter", l.id, { opened_at: Date.now() / 1000 }).catch(() => {});
    burst("💌", 8);
    const reply = all.find((x) => x.reply_to === l.id);
    sheet(l.prompt, (close) => h("div.letter-paper",
      h("p", { style: { whiteSpace: "pre-wrap", fontSize: "1.05rem" } }, l.text),
      h("p.muted", `— ${l.to_self ? "you, " + dateLabel(new Date(l.created_at * 1000).toLocaleDateString("en-CA")) : mine(l) ? "you" : store.partner?.display_name}`),
      l.reply_to ? h("small.muted", `In reply to: ${all.find((x) => x.id === l.reply_to)?.prompt || "a letter"}`) : null,
      !mine(l) && !l.to_self ? (reply ? h("p.muted", "You replied 💌") : h("button.btn.block", { onclick: () => { close(); write({ prompt: `Re: ${l.prompt}`, reply_to: l.id }); } }, "Write back")) : null));
  };
  const envelope = (l) => h("button.card.envelope" + (l.opened_at ? ".opened" : locked(l) ? ".locked" : ""), { onclick: () => openLetter(l) },
    h("div.env-icon", l.opened_at ? "📖" : locked(l) ? "🔒" : "💌"), h("b", l.prompt),
    h("small.muted", locked(l) ? `unlocks ${dateLabel(l.unlock)}` : l.opened_at ? `opened ${ago(l.opened_at)}` : "unopened"));
  return h("div.life-tool.letters",
    h("div.kpis", h("div.kpi", h("small", "For you"), h("b", toMe.length), h("span", unread.length ? `${unread.length} unopened 💌` : "all opened")),
      h("div.kpi", h("small", "You wrote"), h("b", fromMe.length), h("span", `${fromMe.filter((l) => l.opened_at).length} opened`)),
      h("div.kpi", h("small", "To future you"), h("b", toSelf.length), h("span", `${toSelf.filter(locked).length} still sealed`))),
    h("h3", `For you from ${p()}`),
    toMe.length ? h("div.grid2", [...toMe].sort((a, b) => (!!a.opened_at - !!b.opened_at) || (locked(a) - locked(b))).map(envelope)) : empty("💌", "No letters yet."),
    h("h3", "You wrote"),
    fromMe.length ? h("ul.list", fromMe.map((l) => h("li", h("div.grow", h("b", l.prompt), h("br"),
      h("small.muted", [l.opened_at ? `💌 Opened ${ago(l.opened_at)}` : locked(l) ? `🔒 Locked until ${dateLabel(l.unlock)}` : "Not opened yet", l.reply_to ? "a reply" : null].filter(Boolean).join(" · "))),
      !l.opened_at ? h("button.btn.small.ghost", { onclick: () => write(l) }, "Edit") : h("button.btn.small.ghost", { onclick: () => openLetter(l) }, "Read"),
      h("button.icon-btn", { onclick: async () => { if (await confirmBox("Delete this letter?", { danger: true, ok: "Delete" })) removeItem("letter", l.id).catch(fail); }, "aria-label": "Delete" }, "✕"))))
      : h("small.muted", `Write one ${p()} can open when they need it.`),
    h("h3", "To your future self"),
    toSelf.length ? h("div.grid2", toSelf.map(envelope)) : h("small.muted", "Seal a letter to yourself for a date: a birthday, next year, a big day."),
    h("div.row", { style: { gap: "8px", marginTop: "12px" } },
      h("button.btn.ghost.grow", { onclick: () => write({ to_self: true, prompt: "Open in one year", unlock: new Date(Date.now() + 365 * 864e5).toLocaleDateString("en-CA") }) }, "✉️ To future me")),
    fab(() => write()));
}

function write(l = {}) {
  formSheet(l.id ? "Edit letter" : l.to_self ? "A letter to future you" : `A letter for ${p()}`, [
    { name: "prompt", label: "Open when…", value: l.prompt || PROMPTS[0], datalist: PROMPTS, required: true, hint: "Pick one or write your own." },
    { name: "text", label: "Your letter", type: "textarea", rows: 9, value: l.text || "", required: true },
    { name: "unlock", label: l.to_self ? "Open on" : "Lock until (optional)", type: "date", value: l.unlock || "", required: !!l.to_self },
  ], async (d) => {
    if (d.unlock && d.unlock <= dayKey() && l.to_self) { toast("Pick a day in the future"); return false; }
    const out = { prompt: d.prompt, text: d.text, unlock: d.unlock || null, ...(l.reply_to ? { reply_to: l.reply_to } : {}), ...(l.to_self ? { to_self: true, private: true } : {}) };
    l.id ? await saveItem("letter", l.id, out) : await addItem("letter", out);
    toast(l.id ? "Saved" : "Sealed 💌");
  }, { submit: l.id ? "Save" : "Seal it" });
}
