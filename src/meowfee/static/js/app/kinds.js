// app/kinds — how each kind of item is named, linked and described in search
// results and the activity feed. One table, so both read the same.
export const KIND_META = {
  event: { icon: "📅", label: "Calendar", route: "life/calendar", verb: "added a plan" },
  expense: { icon: "💰", label: "Finance", route: "finance/tx", verb: "logged money" },
  goal: { icon: "🎯", label: "Goals", route: "finance/goals", verb: "added a savings goal" },
  recurring: { icon: "📆", label: "Bills", route: "finance/bills", verb: "added a repeating bill" },
  account: { icon: "🏦", label: "Accounts", route: "finance/accounts", verb: "added an account" },
  salary: { icon: "🧾", label: "Pay & tax", route: "finance/pay", verb: "updated their pay" },
  holding: { icon: "📈", label: "Investments", route: "finance/invest", verb: "added an investment" },
  asset: { icon: "🏡", label: "Things you own", route: "finance/accounts", verb: "added something they own" },
  watch: { icon: "📡", label: "Watchlist", route: "finance/live", verb: "updated their watchlist" },
  food: { icon: "🍱", label: "Food", route: "life/food", verb: "logged a meal" },
  exercise: { icon: "🏃", label: "Exercise", route: "life/exercise", verb: "worked out" },
  sleep: { icon: "😴", label: "Sleep", route: "life/sleep", verb: "logged sleep" },
  weight: { icon: "⚖️", label: "Weight", route: "life/weight", verb: "logged weight" },
  mood: { icon: "🌈", label: "Moods", route: "life/moods", verb: "checked in" },
  countdown: { icon: "⏳", label: "Countdowns", route: "life/calendar/countdowns", verb: "started a countdown" },
  diary: { icon: "📔", label: "Diary", route: "life/notes/diary", verb: "wrote in the diary" },
  memo: { icon: "🗒️", label: "Memos", route: "life/notes/memos", verb: "left a memo" },
  list: { icon: "✅", label: "Lists", route: "life/lists", verb: "updated a list" },
  letter: { icon: "💌", label: "Letters", route: "life/memories/letters", verb: "wrote you a letter" },
  habit: { icon: "🔥", label: "Habits", route: "life/habits", verb: "updated a habit" },
  wish: { icon: "🎁", label: "Wishlist", route: "life/lists/wishes", verb: "added a wish" },
  answer: { icon: "💭", label: "Questions", route: "home", verb: "answered today's question" },
  photo: { icon: "📸", label: "Photos", route: "life/memories/photos", verb: "added a photo" },
  moment: { icon: "💞", label: "Our story", route: "life/memories", verb: "added to your story" },
};

export const metaOf = (kind) => KIND_META[kind] || { icon: "•", label: kind, route: "tools", verb: "added something" };

// The line people recognise an item by.
export function titleOf(x) {
  if (x.kind === "letter") return x.prompt || "A letter";
  if (x.kind === "mood") return `${x.emoji || ""} ${x.label || ""}`.trim();
  if (x.kind === "sleep") return `${x.hours ?? "?"} hours`;
  if (x.kind === "exercise") return `${x.type} · ${x.minutes} min`;
  if (x.kind === "water") return x.ml != null ? `${(x.ml / 1000).toFixed(1)} L` : `${x.glasses} glasses`;
  const t = x.title || x.name || x.caption || x.text || "";
  return t.length > 80 ? t.slice(0, 79) + "…" : t;
}
