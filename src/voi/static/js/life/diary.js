// life/diary — a journal for each of you: private unless you share an entry.
// A daily writing prompt, mood, tags and a photo; the day it's about; your
// partner can react 💞 to what you share; a writing streak and month
// heatmap; "on this day"; search and filters by tag and mood; word counts.
import { h, store, fail, sheet, confirmBox, loadItems, addItem, saveItem, removeItem, dayKey, dateLabel, toast } from "../core.js";
import { MOODS } from "../data.js";
import { uploadPhoto, viewPhoto } from "../chat.js";
import { empty, fab, forPerson, itemDay, mine, personChips, who } from "./common.js";
import { streak, bestStreak, heatmap, monthNav, tile, multiChips } from "./kit.js";

const PROMPTS = ["Three things you're grateful for today", "What made you smile today?", "Something you learned this week", "What's been on your mind lately?",
  "A moment with your partner you want to remember", "What would make tomorrow great?", "Something you're proud of", "What drained you today, and what filled you up?",
  "A small win from today", "What do you want more of this month?", "Describe today in five words", "Who helped you recently, and how?",
  "What are you looking forward to?", "A worry you can let go of", "Something kind you did or saw"];
const TAGS = ["Work", "Us", "Family", "Friends", "Health", "Travel", "Dreams", "Gratitude", "Goals", "Money", "Faith", "Ideas"];
const REACTIONS = ["💞", "🤗", "😂", "🥹", "💪"];
const words = (t) => (t || "").trim().split(/\s+/).filter(Boolean).length;
export const todaysPrompt = () => PROMPTS[Math.floor(Date.parse(dayKey()) / 864e5) % PROMPTS.length];

export async function diary(_, state, draw) {
  const all = (await loadItems("diary")).map((x) => ({ ...x, day: itemDay(x) }));
  state.person ||= "both";
  const term = (state.q || "").toLowerCase();
  const shown = all.filter(forPerson(state)).filter((x) => (!term || `${x.title} ${x.text} ${(x.tags || []).join(" ")}`.toLowerCase().includes(term))
    && (!state.tag || (x.tags || []).includes(state.tag)) && (!state.mood || x.mood === state.mood)).sort((a, b) => b.day.localeCompare(a.day) || b.created_at - a.created_at);
  const search = h("input.tool-search", { type: "search", placeholder: "Search your diary…", value: state.q || "" });
  search.addEventListener("change", () => { state.q = search.value; draw(); });
  const myDays = new Set(all.filter(mine).map((x) => x.day));
  const onThisDay = all.filter((x) => mine(x) && x.day.slice(5) === dayKey().slice(5) && x.day.slice(0, 4) < dayKey().slice(0, 4));
  const usedTags = [...new Set(all.flatMap((x) => x.tags || []))];
  const monthWords = all.filter((x) => mine(x) && x.day.startsWith(dayKey().slice(0, 7))).reduce((t, x) => t + words(x.text), 0);
  return h("div.life-tool.diary",
    h("section.card.diary-prompt", h("small.muted", "Today's prompt"), h("p", h("b", todaysPrompt())), h("button.btn.small", { onclick: () => diaryForm({ prompt: todaysPrompt() }) }, "Write about it")),
    h("div.kpis", tile("Writing streak", `🔥 ${streak((k) => myDays.has(k))}`, `best ${bestStreak([...myDays])} days`), tile("This month", `${monthWords.toLocaleString()} words`),
      tile("Entries", all.filter(mine).length, `${all.filter((x) => mine(x) && !x.private).length} shared`)),
    onThisDay.length ? h("section.card", h("h3", "📆 On this day"), h("ul.list", onThisDay.map((x) => h("li", { onclick: () => diaryView(x), style: { cursor: "pointer" } },
      h("div.grow", h("b", `${x.mood || ""} ${x.title || x.text.slice(0, 60)}`), h("br"), h("small.muted", `${Number(dayKey().slice(0, 4)) - Number(x.day.slice(0, 4))} year(s) ago`)))))) : null,
    personChips(state, draw), search,
    usedTags.length || all.some((x) => x.mood) ? h("div.chips", h("button.chip" + (!state.tag && !state.mood ? ".on" : ""), { onclick: () => { state.tag = null; state.mood = null; draw(); } }, "All"),
      usedTags.map((t) => h("button.chip" + (state.tag === t ? ".on" : ""), { onclick: () => { state.tag = state.tag === t ? null : t; draw(); } }, `#${t}`)),
      [...new Set(all.map((x) => x.mood).filter(Boolean))].map((m) => h("button.chip" + (state.mood === m ? ".on" : ""), { onclick: () => { state.mood = state.mood === m ? null : m; draw(); } }, m))) : null,
    shown.length ? shown.map((x) => h("section.card.diary-entry", { onclick: () => (mine(x) ? diaryForm(x) : diaryView(x)), style: { cursor: "pointer" } },
      h("div.row.between", h("h3", `${x.mood || ""} ${x.title || dateLabel(x.day)}`), h("span.tag", x.private ? "🔒 Private" : "💞 Shared")),
      h("small.muted", [who(x), dateLabel(x.day), `${words(x.text)} words`, ...(x.tags || []).map((t) => `#${t}`)].join(" · ")),
      x.prompt ? h("small.muted", h("br"), h("i", x.prompt)) : null,
      h("p", { style: { whiteSpace: "pre-wrap" } }, (x.text || "").length > 260 ? x.text.slice(0, 260) + "…" : x.text),
      x.file ? h("img.thumb", { src: `/media/${x.file}`, alt: "", loading: "lazy" }) : null,
      Object.keys(x.reactions || {}).length ? h("div.reactions", Object.values(x.reactions).join(" ")) : null))
      : empty("📔", "Write about your day. Entries are private unless you share them."),
    h("section.card", monthNav(state, "diaryMonth", draw), heatmap(state.diaryMonth, (k) => (myDays.has(k) ? 3 : null), { onPick: (k) => { const e = all.find((x) => mine(x) && x.day === k); e ? diaryForm(e) : diaryForm({ day: k }); } })),
    fab(() => diaryForm()));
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
    const pic = h("div.moment-photo", file ? h("img", { src: `/media/${file}`, alt: "" }) : h("span", "📷 Add a photo"));
    const fileIn = h("input", { type: "file", accept: "image/*", class: "hidden" });
    pic.addEventListener("click", () => fileIn.click());
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files[0]; if (!f) return;
      pic.replaceChildren(h("span", "Uploading…"));
      try { const ph = await uploadPhoto(f, { caption: "", album: "Diary", priv: true }); file = ph.file; pic.replaceChildren(h("img", { src: `/media/${file}`, alt: "" })); } catch (e) { fail(e); pic.replaceChildren(h("span", "📷 Add a photo")); }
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


