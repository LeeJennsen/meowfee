// life/facts — Fun facts, tons of them: a fact of the day, hundreds of built-in facts by
// topic (data/funfacts.js), what happened on any day of the year and random discoveries
// from Wikipedia (fetched by the server: services/learn.py), and the ones you saved.
import { h, toast, dayKey } from "../core.js";
import { toolPage, sectionKey, card, empty, button, segmented } from "../ui/kit.js";
import { FACTS, FACT_TOPICS, ALL_FACTS } from "../data/funfacts.js";
import { api } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";
import { navigate } from "../ui/shell/history.js";

const SECTIONS = [
  { key: "today", label: "Today", icon: "sparkle", cat: "fun" },
  { key: "topics", label: "Topics", icon: "list", cat: "fun" },
  { key: "discover", label: "Discover", icon: "globe", cat: "fun" },
  { key: "saved", label: "Saved", icon: "heart", cat: "fun" },
];
const SAVED = "meowfee.facts.saved";
const saved = () => { try { return JSON.parse(devicePrefs.getItem(SAVED)) || []; } catch { return []; } };
const setSaved = (v) => { try { devicePrefs.setItem(SAVED, JSON.stringify(v.slice(0, 500))); } catch {} };
const topicOf = (k) => FACT_TOPICS.find((t) => t[0] === k) || [k, "✨", k];
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
// the same fact for everyone on a given day
const dayIndex = (n) => { const d = dayKey(); let x = 0; for (const c of d) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x % n; };

function heart(fact) {
  const on = () => saved().some((x) => x.text === fact.text);
  const b = h("button.icon-btn.fact-heart", { type: "button", "aria-label": "Save this fact", "aria-pressed": String(on()) }, on() ? "♥" : "♡");
  b.addEventListener("click", () => {
    const s = saved();
    if (on()) setSaved(s.filter((x) => x.text !== fact.text)); else { setSaved([{ ...fact, at: Date.now() }, ...s]); toast("Saved"); }
    b.textContent = on() ? "♥" : "♡"; b.setAttribute("aria-pressed", String(on()));
  });
  return b;
}
async function shareFact(text) {
  try { if (navigator.share) await navigator.share({ text: `Did you know? ${text}` }); else { await navigator.clipboard.writeText(text); toast("Copied"); } } catch {}
}
function factCard(f, { big = false } = {}) {
  const [, emoji, name] = topicOf(f.topic);
  return h("article.fact" + (big ? ".big" : ""),
    h("div.fact-top", h("span.fact-topic", emoji, " ", name), h("span.grow"), heart(f), h("button.icon-btn", { type: "button", "aria-label": "Share", onclick: () => shareFact(f.text) }, "↗")),
    h("p.fact-text", f.text),
    f.url ? h("a.fact-src", { href: f.url, target: "_blank", rel: "noopener" }, "Read more on Wikipedia") : null);
}

export async function facts(params, state, draw) {
  const key = sectionKey(params, SECTIONS);
  const page = { today: todayPage, topics: topicsPage, discover: discoverPage, saved: savedPage }[key];
  return toolPage({ tool: "facts", sections: SECTIONS, current: key, cls: "life-tool facts" }, await page(state, draw));
}

async function todayPage(state) {
  const fod = ALL_FACTS[dayIndex(ALL_FACTS.length)];
  const randomBox = h("div");
  const another = () => randomBox.replaceChildren(factCard(pick(ALL_FACTS)));
  another();
  const d = new Date(), otd = h("div.stack", h("div.chat-loading", h("span.spinner"), "Loading what happened today in history…"));
  const view = state.otd || "births";
  api(`/api/learn/onthisday?month=${d.getMonth() + 1}&day=${d.getDate()}`, { quiet: true }).then((r) => {
    const kinds = [["births", "Born today"], ["holidays", "Holidays"], ["selected", "Highlights"], ["events", "Events"]].filter(([k]) => r[k]?.length);
    const show = (k) => {
      state.otd = k;
      const rows = (r[k] || []).slice(0, 40);
      otd.replaceChildren(segmented(kinds.map(([v, l]) => [v, l]), k, show, { label: "On this day", small: true }),
        h("ul.otd", rows.map((x) => h("li", x.year ? h("b.otd-year", String(x.year)) : null,
          h("div.grow", h("span.no-i18n", x.text), x.page?.url ? h("a.otd-more", { href: x.page.url, target: "_blank", rel: "noopener" }, " ↗") : null),
          x.page?.image ? h("img.otd-img", { src: x.page.image, alt: "", loading: "lazy" }) : null))));
    };
    show(kinds.some(([k]) => k === view) ? view : kinds[0]?.[0] || "events");
  }).catch(() => otd.replaceChildren(h("p.muted", "Couldn't reach Wikipedia right now. The facts above still work offline.")));
  return h("div.stack",
    card({ title: "Fact of the day", icon: "sparkle", cls: "fod" }, factCard(fod, { big: true })),
    card({ title: "Random fact", icon: "dice" }, randomBox, button("Another one", another, { icon: "refresh", kind: "" })),
    card({ title: `On this day · ${d.toLocaleDateString([], { day: "numeric", month: "long" })}`, icon: "calendar" }, otd,
      h("small.muted", "From Wikipedia")));
}

function topicsPage(state, draw) {
  const t = state.topic || "cats";
  const list = FACTS[t] || [];
  const order = state.order || "list";
  return h("div.stack",
    h("div.fact-topics", FACT_TOPICS.map(([k, e, name]) => h("button.chip" + (k === t ? ".on" : ""), { type: "button", onclick: () => { state.topic = k; draw(); } }, `${e} ${name}`))),
    h("div.row.between", h("b", `${topicOf(t)[1]} ${topicOf(t)[2]} · ${list.length} facts`),
      button(order === "shuffle" ? "In order" : "Shuffle", () => { state.order = order === "shuffle" ? "list" : "shuffle"; draw(); }, { icon: "refresh" })),
    h("div.stack", (order === "shuffle" ? [...list].sort(() => Math.random() - 0.5) : list).map((text) => factCard({ topic: t, text }))));
}

async function discoverPage() {
  const box = h("div.stack", h("div.chat-loading", h("span.spinner"), "Finding something interesting…"));
  const load = async () => {
    try {
      const r = await api("/api/learn/discover?n=6");
      box.replaceChildren(...r.items.map((p) => h("article.fact.discover",
        p.image ? h("img.disc-img", { src: p.image, alt: "", loading: "lazy" }) : null,
        h("div.fact-top", h("b.no-i18n", p.title), h("span.grow"), heart({ topic: "discover", text: `${p.title}: ${p.text.split(". ")[0]}.`, url: p.url })),
        h("p.fact-text.no-i18n", p.text),
        p.url ? h("a.fact-src", { href: p.url, target: "_blank", rel: "noopener" }, "Read more on Wikipedia") : null)),
      button("Discover more", () => { box.prepend(h("div.chat-loading", h("span.spinner"), "Finding more…")); load(); scrollTo({ top: 0, behavior: "smooth" }); }, { icon: "refresh", kind: "" }));
    } catch (e) { box.replaceChildren(empty({ icon: "globe", title: "Couldn't reach Wikipedia", text: e.message, action: { label: "Try again", onclick: load } })); }
  };
  load();
  return h("div.stack", h("p.muted", "Random articles from Wikipedia: places, people, animals and things you never knew existed."), box);
}

function savedPage(state, draw) {
  const s = saved();
  if (!s.length) return empty({ icon: "heart", title: "No saved facts yet", text: "Tap ♡ on any fact to keep it here.", action: { label: "See today's fact", onclick: () => { navigate("#/play/facts"); } } });
  return h("div.stack", h("small.muted", `${s.length} saved on this device`), s.map((f) => factCard(f)),
    button("Clear all", () => { if (confirm("Remove all saved facts?")) { setSaved([]); draw(); } }));
}

/** One fact for Home and elsewhere. */
export const factOfTheDay = () => ALL_FACTS[dayIndex(ALL_FACTS.length)];
