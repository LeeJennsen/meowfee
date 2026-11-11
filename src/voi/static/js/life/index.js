// life/index
import { h, clear, bus } from "../core.js";
import { calendar } from "./calendar.js";
import { budget } from "./budget.js";
import { food } from "./food.js";
import { exercise } from "./exercise.js";
import { sleep } from "./sleep.js";
import { water } from "./water.js";
import { weight } from "./weight.js";
import { diary } from "./diary.js";
import { memos } from "./memos.js";
import { lists } from "./lists.js";
import { photos } from "./photos.js";
import { moods } from "./moods.js";
import { countdowns } from "./countdowns.js";
import { letters } from "./letters.js";
import { habits } from "./habits.js";
import { wishes } from "./wishes.js";

export const TOOLS = [
  { key: "calendar", icon: "📅", name: "Calendar", desc: "Plans, dates, birthdays", render: calendar },
  { key: "budget", icon: "💰", name: "Budget", desc: "Spending, budgets, who owes who", render: budget },
  { key: "food", icon: "🍱", name: "Food", desc: "Meals & calories", render: food },
  { key: "exercise", icon: "🏃", name: "Exercise", desc: "Workouts & timer", render: exercise },
  { key: "sleep", icon: "😴", name: "Sleep", desc: "Bedtime & sleep quality", render: sleep },
  { key: "water", icon: "💧", name: "Water", desc: "Daily glasses", render: water },
  { key: "weight", icon: "⚖️", name: "Weight", desc: "Body weight & BMI", render: weight },
  { key: "diary", icon: "📔", name: "Diary", desc: "Private or shared entries", render: diary },
  { key: "memos", icon: "🗒️", name: "Memos", desc: "Sticky notes for both", render: memos },
  { key: "lists", icon: "✅", name: "Lists", desc: "Shopping, to-do, bucket list", render: lists },
  { key: "photos", icon: "📸", name: "Photos", desc: "Your shared album", render: photos },
  { key: "moods", icon: "🌈", name: "Moods", desc: "How you've both felt", render: moods },
  { key: "countdowns", icon: "⏳", name: "Countdowns", desc: "Days until…", render: countdowns },
  { key: "letters", icon: "💌", name: "Letters", desc: "“Open when…” notes", render: letters },
  { key: "habits", icon: "🔥", name: "Habits", desc: "Build streaks together", render: habits },
  { key: "wishes", icon: "🎁", name: "Wishlist", desc: "Gift ideas for each other", render: wishes },
];

export const lifeRoutes = {
  life: { title: () => "Life", render: hub },
  ...Object.fromEntries(TOOLS.map((t) => [`life/${t.key}`, { title: () => t.name, back: "#/life", render: (v, p) => withRefresh(v, p, t) }])),
};

export const KINDS = { calendar: ["event"], budget: ["expense", "budget"], food: ["food", "exercise"], exercise: ["exercise"], sleep: ["sleep"],
  water: ["water"], weight: ["weight"], diary: ["diary"], memos: ["memo"], lists: ["list"], photos: ["photo"], moods: ["mood"],
  countdowns: ["countdown"], letters: ["letter"], habits: ["habit"], wishes: ["wish"] };

// Re-render a tool when its data changes (also when the partner changes it).
export async function withRefresh(view, params, tool) {
  let state = {};
  const draw = async () => {
    try { const content = await tool.render(params, state, draw); clear(view).append(content); }
    catch (e) { console.error(e); clear(view).append(h("p", "Couldn't load: " + e.message)); }
  };
  await draw();
  const off = bus.on("items", ({ kind }) => { if (KINDS[tool.key]?.includes(kind)) draw(); });
  return () => { off(); state.cleanup?.(); };
}

// Tools grouped by what they're about, so the hub reads as three short lists.
export const TOOL_GROUPS = [
  ["Together", ["calendar", "budget", "lists", "countdowns", "photos", "letters", "habits", "wishes"]],
  ["Body", ["food", "exercise", "sleep", "water", "weight"]],
  ["Words & feelings", ["diary", "memos", "moods"]],
];
export const toolsIn = (keys) => keys.map((k) => TOOLS.find((t) => t.key === k)).filter(Boolean);

export function hub(view) {
  view.append(...TOOL_GROUPS.map(([title, keys]) => h("section",
    h("h2.section-title", title),
    h("ul.list.card", toolsIn(keys).map((t) => h("li", { style: { padding: 0 } },
      h("a.row.grow", { href: `#/life/${t.key}`, style: { textDecoration: "none", color: "inherit", padding: "12px 0" } },
        h("span", { style: { fontSize: "1.7rem", width: "36px", textAlign: "center" } }, t.icon),
        h("div.grow", h("b", t.name), h("br"), h("small", t.desc)),
        h("span.muted", { "aria-hidden": "true" }, "›"))))))));
}
