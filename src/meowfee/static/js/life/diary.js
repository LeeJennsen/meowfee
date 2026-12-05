// life/diary — a journal for each of you: private unless you share an entry.
// A daily writing prompt, mood, tags and a photo; the day it's about; your
// partner can react to what you share; a writing streak and month
// heatmap; "on this day"; search and filters by tag and mood; word counts.
import { h, store, fail, sheet, confirmBox, dayKey, dateLabel, toast } from "../core.js";
import { MOODS } from "../data.js";
import { uploadPhoto, viewPhoto } from "../chat/media.js";
import { forPerson, itemDay, mine, who } from "./common.js";
import { streak, bestStreak, heatmap, multiChips, monthOf } from "./kit.js";
import {
  toolPage,
  sectionKey,
  keep,
  card,
  list,
  row,
  stats,
  stat,
  empty,
  fab,
  segmented,
  monthSwitch,
  button,
  incremental,
} from "../ui/kit.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";

// Entries (write, search) · Streak (your writing streak, month, on this day). See ui/kit.js.
const SECTIONS = [
  { key: "entries", label: "Entries", icon: "diary", cat: "words" },
  { key: "streak", label: "Streak", icon: "habits", cat: "words" },
];

const PROMPTS = ["Three things you're grateful for today", "What made you smile today?", "Something you learned this week", "What's been on your mind lately?",
  "A moment with your partner you want to remember", "What would make tomorrow great?", "Something you're proud of", "What drained you today, and what filled you up?",
  "A small win from today", "What do you want more of this month?", "Describe today in five words", "Who helped you recently, and how?",
  "What are you looking forward to?", "A worry you can let go of", "Something kind you did or saw"];
const TAGS = ["Work", "Us", "Family", "Friends", "Health", "Travel", "Dreams", "Gratitude", "Goals", "Money", "Faith", "Ideas"];
const REACTIONS = ["💞", "🤗", "😂", "🥹", "💪"];
const words = (t) => (t || "").trim().split(/\s+/).filter(Boolean).length;
export const todaysPrompt = () => PROMPTS[Math.floor(Date.parse(dayKey()) / 864e5) % PROMPTS.length];

export async function diary(params, state, draw) {
  keep("diary", state, ["person", "diaryMonth"]);
  state.diaryMonth ||= monthOf();
  const all = (await loadItems("diary")).map((x) => ({ ...x, day: itemDay(x) }));
  state.person ||= "both";
  const term = (state.q || "").toLowerCase();
  const shown = all.filter(forPerson(state)).filter((x) => (!term || `${x.title} ${x.text} ${(x.tags || []).join(" ")}`.toLowerCase().includes(term))
    && (!state.tag || (x.tags || []).includes(state.tag)) && (!state.mood || x.mood === state.mood)).sort((a, b) => b.day.localeCompare(a.day) || b.created_at - a.created_at);
  const myDays = new Set(all.filter(mine).map((x) => x.day));
  const onThisDay = all.filter((x) => mine(x) && x.day.slice(5) === dayKey().slice(5) && x.day.slice(0, 4) < dayKey().slice(0, 4));
  const usedMoods = [...new Set(all.map((x) => x.mood).filter(Boolean))];
  const usedTags = [...new Set(all.flatMap((x) => x.tags || []))];
  const monthWords = all.filter((x) => mine(x) && x.day.startsWith(dayKey().slice(0, 7))).reduce((t, x) => t + words(x.text), 0);
  const key = sectionKey(params, SECTIONS);
  const entries = () => [
    card({ title: "Today's prompt", icon: "bulb", action: { label: "Write about it", icon: "edit", onclick: () => diaryForm({ prompt: todaysPrompt() }) } }, h("p", h("b", todaysPrompt()))),
    store.partner ? segmented([["me", "You"], ["partner", store.partner.display_name], ["both", "Both"]], state.person, (v) => { state.person = v; draw(); }, { label: "Whose entries" }) : null,
    h("input.tool-search", { type: "search", placeholder: "Search your diary", value: state.q || "", "aria-label": "Search your diary", onchange: (e) => { state.q = e.target.value; draw(); } }),
    usedTags.length || usedMoods.length ? h("div.row", { style: { gap: "8px" } },
      usedTags.length ? h("select.grow", { "aria-label": "Tag", onchange: (e) => { state.tag = e.target.value || null; draw(); } }, [["", "Any tag"], ...usedTags.map((t) => [t, `#${t}`])].map(([v, l]) => h("option", { value: v, selected: (state.tag || "") === v }, l))) : null,
      usedMoods.length ? h("select.grow", { "aria-label": "Mood", onchange: (e) => { state.mood = e.target.value || null; draw(); } }, [["", "Any mood"], ...usedMoods.map((m) => [m, m])].map(([v, l]) => h("option", { value: v, selected: (state.mood || "") === v }, l))) : null) : null,
    // drawn 15 entries at a time as you scroll
    shown.length ? incremental(shown, (x) => card({ cls: "diary-entry", title: `${x.mood || ""} ${x.title || dateLabel(x.day)}`.trim(), icon: x.private ? "lock" : "heart", note: x.private ? "Private" : "Shared" },
      h("div", { onclick: () => (mine(x) ? diaryForm(x) : diaryView(x)), style: { cursor: "pointer" } },
        h("small.muted", [who(x), dateLabel(x.day), `${words(x.text)} words`, ...(x.tags || []).map((t) => `#${t}`)].join(" · ")),
        x.prompt ? h("small.muted", h("br"), h("i", x.prompt)) : null,
        h("p", { style: { whiteSpace: "pre-wrap" } }, (x.text || "").length > 260 ? x.text.slice(0, 260) + "…" : x.text),
        x.file ? h("img.thumb", { src: `/media/${x.file}`, alt: "", loading: "lazy" }) : null,
        Object.keys(x.reactions || {}).length ? h("div.reactions", Object.values(x.reactions).join(" ")) : null)), { first: 15, step: 15 })
      : empty({ icon: "diary", title: "No entries yet", text: "Write about your day. Entries are private unless you share them.", action: { label: "Write an entry", onclick: () => diaryForm() } }),
  ];
  const streakPage = () => [
    stats([stat("Writing streak", `${streak((k) => myDays.has(k))} days`, { icon: "habits", sub: `best ${bestStreak([...myDays])} days` }), stat("This month", `${monthWords.toLocaleString()} words`),
      stat("Entries", all.filter(mine).length, { sub: `${all.filter((x) => mine(x) && !x.private).length} shared` })]),
    onThisDay.length ? card({ title: "On this day", icon: "calendar" }, list(onThisDay.map((x) => row({ title: `${x.mood || ""} ${x.title || x.text.slice(0, 60)}`.trim(),
      sub: `${Number(dayKey().slice(0, 4)) - Number(x.day.slice(0, 4))} year(s) ago`, chevron: true, onclick: () => diaryView(x) })))) : null,
    card({ title: "Days you wrote", icon: "calendar" }, monthSwitch(state.diaryMonth, (k) => { state.diaryMonth = k; draw(); }),
      heatmap(state.diaryMonth, (k) => (myDays.has(k) ? 3 : null), { onPick: (k) => { const e = all.find((x) => mine(x) && x.day === k); e ? diaryForm(e) : diaryForm({ day: k }); } })),
  ];
  return toolPage({ tool: "diary", sections: SECTIONS, current: key, cls: "life-tool diary", action: fab({ label: "Write an entry", icon: "edit", onclick: () => diaryForm() }) },
    { entries, streak: streakPage }[key]());
}

export function diaryView(x) {
  sheet(`${x.mood || ""} ${x.title || dateLabel(itemDay(x))}`, (close) => h("div.stack",
    h("small.muted", `${who(x)} · ${dateLabel(itemDay(x))}${(x.tags || []).length ? " · " + x.tags.map((t) => `#${t}`).join(" ") : ""}`),
    x.prompt ? h("i.muted", x.prompt) : null,
    h("p", { style: { whiteSpace: "pre-wrap" } }, x.text),
    x.file ? h("img.thumb", { src: `/media/${x.file}`, alt: "", onclick: () => viewPhoto(`/media/${x.file}`, x.title) }) : null,
    !mine(x) ? h("div.chips", REACTIONS.map((r) => h("button.chip" + (x.reactions?.[store.me.id] === r ? ".on" : ""), { onclick: async () => {
      const mineR = x.reactions?.[store.me.id] === r ? undefined : r;
      const reactions = { ...(x.reactions || {}) }; mineR ? (reactions[store.me.id] = mineR) : delete reactions[store.me.id];
      await saveItem("diary", x.id, { reactions }).catch(fail); close(); toast(mineR ? `Reacted ${r}` : "Reaction removed");
    } }, r))) : null));
}

export function diaryForm(x = {}) {
  sheet(x.id ? "Edit entry" : "Dear diary…", (close) => {
    let file = x.file || null;
    const title = h("input", { value: x.title || "", placeholder: "Title (optional)" });
    const day = h("input", { type: "date", value: x.day || itemDay(x) || dayKey(), max: dayKey() });
    const text = h("textarea", { rows: 9, placeholder: x.prompt || "How was today?" }); text.value = x.text || "";
    const count = h("small.muted", `${words(text.value)} words`);
    text.addEventListener("input", () => { count.textContent = `${words(text.value)} words`; });
    const mood = multiChips(MOODS.slice(0, 10).map(([e]) => [e, e]), x.mood ? [x.mood] : []);
    const tags = multiChips(TAGS, x.tags || []);
    const share = h("input", { type: "checkbox", checked: x.id ? !x.private : false });
    const pic = h("div.moment-photo", file ? h("img", { src: `/media/${file}`, alt: "" }) : h("span", "Add a photo"));
    const fileIn = h("input", { type: "file", accept: "image/*", class: "hidden" });
    pic.addEventListener("click", () => fileIn.click());
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files[0]; if (!f) return;
      pic.replaceChildren(h("span", "Uploading…"));
      try { const ph = await uploadPhoto(f, { caption: "", album: "Diary", priv: true }); file = ph.file; pic.replaceChildren(h("img", { src: `/media/${file}`, alt: "" })); } catch (e) { fail(e); pic.replaceChildren(h("span", "Add a photo")); }
    });
    return h("div.stack",
      x.prompt ? h("p.muted", h("i", x.prompt)) : null,
      h("div.grid2", title, day), text, count,
      h("small.muted", "Mood (pick one)"), mood, h("small.muted", "Tags"), tags,
      fileIn, pic,
      h("label.row", share, h("span", `Share with ${store.partner?.display_name || "your partner"}`)),
      h("button.btn.block", { onclick: async () => {
        if (!text.value.trim()) return toast("Write something first");
        const data = { title: title.value.trim(), mood: mood.value.slice(-1)[0] || "", text: text.value, day: day.value || dayKey(), tags: tags.value, file, prompt: x.prompt || "", private: !share.checked };
        try { x.id ? await saveItem("diary", x.id, data) : await addItem("diary", data); close(); } catch (e) { fail(e); }
      } }, x.id ? "Save" : "Save entry"),
      x.id ? h("button.btn.line.block", { onclick: async () => { if (await confirmBox("Delete this entry?", { danger: true, ok: "Delete" })) { await removeItem("diary", x.id).catch(fail); close(); } } }, "Delete") : null);
  });
}

