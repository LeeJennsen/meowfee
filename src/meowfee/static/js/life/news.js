// life/news — headlines for your country or the world, from Google News RSS
// fetched by the server (/api/news), so your phone never contacts Google.
// Top · World · your country · Topics · Search. The news itself is not translated.
import { h, ago, store, pageScope } from "../core.js";
import { lang } from "../core/i18n.js";
import { toolPage, sectionKey, keep, list, row, empty, segmented, button, banner } from "../ui/kit.js";
import { api } from "../application/remote.js";
import { devicePrefs } from "../application/prefs.js";
import { REGIONS, regionName } from "../core/regions.js";   // (a leaf: no import cycle through Settings)

// Your country (a two-letter code from Settings), else Malaysia.
const home = () => { const c = String(store.me?.profile?.country || "").toUpperCase(); return /^[A-Z]{2}$/.test(c) ? c : "MY"; };
const SECTIONS = [
  { key: "top", label: "Top", icon: "news", cat: "day" },
  { key: "world", label: "World", icon: "news", cat: "day" },
  { key: "local", get label() { return regionName(home()); }, tab: "Local", icon: "news", cat: "day" },
  { key: "topics", label: "Topics", icon: "news", cat: "day" },
  { key: "search", label: "Search", icon: "search", cat: "day" },
];
const TOPICS = [["BUSINESS", "Business"], ["TECHNOLOGY", "Tech"], ["SPORTS", "Sports"], ["ENTERTAINMENT", "Entertainment"], ["SCIENCE", "Science"], ["HEALTH", "Health"]];
const LS = "meowfee.news";
const saved = () => { try { return JSON.parse(devicePrefs.getItem(LS)) || {}; } catch { return {}; } };
const remember = (patch) => { try { devicePrefs.setItem(LS, JSON.stringify({ ...saved(), ...patch })); } catch {} };
const newsLang = () => (["ms", "zh"].includes(lang()) ? lang() : "en");
// fresh: Refresh was tapped, so ask Google again instead of using the server's recent copy.
let fresh = false;
// place: the country's English name, for countries Google News has no edition for (the
// server then searches for stories about it).
const enName = (c) => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(c); } catch { return c; } };
const feed = ({ region, topic = "", q = "" }) =>
  api(`/api/news?${new URLSearchParams({ region, lang: newsLang(), ...(topic ? { topic } : {}), ...(q ? { q } : {}), ...(fresh ? { fresh: "1" } : {}),
    ...(region !== "WORLD" ? { place: enName(region) } : {}) })}`,
    // headlines change slowly: reuse them for 5 minutes (unless you asked for fresh ones); stop if you leave
    { ttl: fresh ? 0 : 300_000, signal: pageScope()?.signal });
const langName = (code) => { try { return new Intl.DisplayNames([lang() || "en"], { type: "language" }).of(code); } catch { return code; } };

// Home summary: the top headline for the remembered region.
// Newest first, whatever order a feed came in (stories without a date go last).
const newestFirst = (items) => [...items].sort((a, b) => String(b.published || "").localeCompare(String(a.published || "")));

export async function newsSummary() {
  const r = await feed({ region: saved().region || home() });
  return newestFirst(r.items || [])[0]?.title || "";
}

const when = (iso) => { const t = Date.parse(iso); return t ? ago(t / 1000) : ""; };
const story = (x) => row({ title: x.title, sub: [x.source, when(x.published)].filter(Boolean).join(" · "), href: x.url, chevron: true });
// Articles open in a new tab, without handing over the referrer.
const safeLinks = (el) => { el.querySelectorAll("a[href^='http']").forEach((a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; }); return el; };

export async function news(params, state, draw) {
  keep("news", state, ["region", "topic", "q"]);
  const s = saved();
  state.region ||= s.region || home();
  state.topic ||= s.topic || TOPICS[0][0];
  state.q ??= "";
  const key = sectionKey(params, SECTIONS);
  const refresh = () => { fresh = true; draw(); };
  const lines = (r, none) => r.error
    ? [banner({ icon: "alert", tone: "warn", text: r.error, action: { label: "Try again", onclick: refresh } })]
    : [r.stale ? banner({ icon: "info", text: "Couldn't reach the news just now: showing the last stories we got." }) : null,
      r.about && r.items.length ? h("small.muted", `Google News has no ${r.about} edition, so these are stories about ${r.about} from around the world.`) : null,
      r.lang && r.lang !== newsLang() && r.items.length ? h("small.muted", `These stories are in ${langName(r.lang)}: it's the language this edition is published in.`) : null,
      r.items.length ? list(newestFirst(r.items).map(story)) : empty({ icon: "news", title: "Nothing to show", text: none }),
      r.fetched ? h("small.muted.center", { style: "display:block;margin-top:8px" }, `Updated ${ago(r.fetched)} · Google News`) : null];

  const picker = h("label", { style: "display:flex;gap:8px;align-items:center" }, h("span.muted", "Edition"),
    h("select", { "aria-label": "Edition", onchange: (e) => { state.region = e.target.value; remember({ region: state.region }); draw(); } },
      [["WORLD", "World"], ...REGIONS.map((c) => [c, regionName(c)]).sort((a, b) => a[1].localeCompare(b[1]))]
        .map(([v, l]) => h("option", { value: v, selected: v === state.region }, l))));
  const bar = (pick) => h("div", { style: "display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:0 0 10px" },
    pick || h("span"), button("Refresh", refresh, { icon: "repeat", small: true }));

  let body;
  try {
    if (key === "top") body = [bar(picker), ...lines(await feed({ region: state.region }), "No top stories for this edition right now.")];
    else if (key === "world") body = [bar(), ...lines(await feed({ region: "WORLD", topic: "WORLD" }), "No world news right now.")];
    else if (key === "local") {
      const c = state.region === "WORLD" ? home() : state.region;
      body = [bar(), ...lines(await feed({ region: c, topic: "NATION" }), "No national news right now.")];
    } else if (key === "topics") {
      body = [segmented(TOPICS, state.topic, (v) => { state.topic = v; remember({ topic: v }); draw(); }, { label: "Topic" }),
        bar(picker), ...lines(await feed({ region: state.region, topic: state.topic }), "No stories in this topic right now.")];
    } else {
      const input = h("input", { type: "search", value: state.q, placeholder: "Search the news", "aria-label": "Search the news", maxlength: 100, style: "flex:1" });
      const go = () => { state.q = input.value.trim(); draw(); };
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
      body = [h("div", { style: "display:flex;gap:8px;margin-bottom:10px" }, input, button("Search", go, { small: true, kind: "" })), bar(picker),
        ...(state.q ? lines(await feed({ region: state.region, q: state.q }), "Try other words.")
          : [empty({ icon: "search", title: "Search the news", text: "Type a word or a name, then press Search." })])];
    }
  } catch {
    body = [banner({ icon: "alert", tone: "warn", text: "Couldn't load the news. Check your connection.", action: { label: "Try again", onclick: refresh } })];
  }
  fresh = false;
  return safeLinks(toolPage({ tool: "news", sections: SECTIONS, current: key, cls: "life-tool news" }, ...body.filter(Boolean)));
}
