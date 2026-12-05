// life/letters — "open when…" letters: pick a prompt or write your own, lock
// one until a date, write to your future self, edit it until it's opened,
// reply to one you received, and see when yours were opened.
import { h, store, toast, fail, sheet, formSheet, dayKey, fromKey, ago, burst, dateLabel, confirmBox } from "../core.js";
import { LETTER_PROMPTS } from "../data.js";
import { mine } from "./common.js";
import { toolPage, sectionKey, card, list, row, stats, stat, empty, fab, button, kicon, glyph } from "../ui/kit.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";

const MORE_PROMPTS = ["Open when you need a hug", "Open when you're stressed about work", "Open when you're far away", "Open on a rainy day", "Open when you doubt yourself", "Open on our wedding day", "Open in one year"];
const PROMPTS = [...LETTER_PROMPTS, ...MORE_PROMPTS];
// For you · You wrote · To future you. On your own only the letters to yourself.
const SECTIONS = [
  { key: "inbox", label: "For you", icon: "letters", cat: "us", show: () => !!store.partner },
  { key: "sent", label: "You wrote", icon: "edit", cat: "us", show: () => !!store.partner },
  { key: "future", label: "Future me", icon: "clock", cat: "us" },
];
const locked = (l) => l.unlock && l.unlock > dayKey();
const p = () => store.partner?.display_name || "your partner";

export async function letters(params, state, draw) {
  const all = await loadItems("letter");
  const toMe = all.filter((x) => !mine(x) && !x.to_self), fromMe = all.filter((x) => mine(x) && !x.to_self), toSelf = all.filter((x) => mine(x) && x.to_self);
  const unread = toMe.filter((l) => !l.opened_at && !locked(l));
  const openLetter = async (l) => {
    if (locked(l)) return toast(`This one unlocks on ${fromKey(l.unlock).toLocaleDateString()}`);
    if (!l.opened_at && !mine(l)) await saveItem("letter", l.id, { opened_at: Date.now() / 1000 }).catch(() => {});
    if (l.to_self && !l.opened_at) await saveItem("letter", l.id, { opened_at: Date.now() / 1000 }).catch(() => {});
    burst("💌", 8);
    const reply = all.find((x) => x.reply_to === l.id);
    sheet(l.prompt, (close) => h("div.letter-paper",
      h("p", { style: { whiteSpace: "pre-wrap", fontSize: "1.05rem" } }, l.text),
      h("p.muted", `— ${l.to_self ? "you, " + dateLabel(new Date(l.created_at * 1000).toLocaleDateString("en-CA")) : mine(l) ? "you" : store.partner?.display_name}`),
      l.reply_to ? h("small.muted", `In reply to: ${all.find((x) => x.id === l.reply_to)?.prompt || "a letter"}`) : null,
      !mine(l) && !l.to_self ? (reply ? h("p.muted", "You replied") : h("button.btn.block", { onclick: () => { close(); write({ prompt: `Re: ${l.prompt}`, reply_to: l.id }); } }, "Write back")) : null));
  };
  const envelope = (l) => row({
    lead: kicon(l.opened_at ? "doc" : locked(l) ? "lock" : "letters", { cat: "us" }), title: l.prompt, cls: "envelope" + (l.opened_at ? " opened" : locked(l) ? " locked" : ""),
    sub: locked(l) ? `unlocks ${dateLabel(l.unlock)}` : l.opened_at ? `opened ${ago(l.opened_at)}` : "unopened", chevron: true, onclick: () => openLetter(l) });
  const key = sectionKey(params, SECTIONS);
  const inbox = () => [
    stats([stat("For you", toMe.length, { sub: unread.length ? `${unread.length} unopened` : "all opened" }), stat("You wrote", fromMe.length, { sub: `${fromMe.filter((l) => l.opened_at).length} opened` })]),
    toMe.length ? card({ title: `For you from ${p()}`, icon: "letters" }, list([...toMe].sort((a, b) => (!!a.opened_at - !!b.opened_at) || (locked(a) - locked(b))).map(envelope)))
      : empty({ icon: "letters", title: "No letters yet", text: `When ${p()} writes one, it waits here.` }),
  ];
  const sent = () => [
    fromMe.length ? card({ title: "You wrote", icon: "edit" }, list(fromMe.map((l) => row({
      icon: l.opened_at ? "doc" : locked(l) ? "lock" : "letters", cat: "us", title: l.prompt,
      sub: [l.opened_at ? `Opened ${ago(l.opened_at)}` : locked(l) ? `Locked until ${dateLabel(l.unlock)}` : "Not opened yet", l.reply_to ? "a reply" : null].filter(Boolean).join(" · "),
      trailing: [!l.opened_at ? button("Edit", () => write(l), { icon: "edit" }) : button("Read", () => openLetter(l), { icon: "doc" }),
        h("button.icon-btn", { onclick: async () => { if (await confirmBox("Delete this letter?", { danger: true, ok: "Delete" })) removeItem("letter", l.id).catch(fail); }, "aria-label": "Delete" }, glyph("delete"))] }))))
      : empty({ icon: "edit", title: "Nothing written yet", text: `Write one ${p()} can open when they need it.`, action: { label: "Write a letter", onclick: () => write() } }),
  ];
  const future = () => [
    store.partner ? null : stats([stat("To future you", toSelf.length, { sub: `${toSelf.filter(locked).length} still sealed` })]),
    toSelf.length ? card({ title: "To your future self", icon: "clock" }, list(toSelf.map(envelope)))
      : empty({ icon: "clock", title: "No letters to future you", text: "Seal a letter to yourself for a date: a birthday, next year, a big day.", action: { label: "Write to future me", onclick: () => write(futureLetter()) } }),
  ];
  const futureLetter = () => ({ to_self: true, prompt: "Open in one year", unlock: new Date(Date.now() + 365 * 864e5).toLocaleDateString("en-CA") });
  const toFuture = key === "future" || !store.partner;
  return toolPage({ tool: "letters", sections: SECTIONS, current: key, cls: "life-tool letters",
    action: fab({ label: toFuture ? "Write to future me" : "Write a letter", icon: "edit", onclick: () => write(toFuture ? futureLetter() : undefined) }) },
    { inbox, sent, future }[key]());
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
    toast(l.id ? "Saved" : "Sealed");
  }, { submit: l.id ? "Save" : "Seal it" });
}
