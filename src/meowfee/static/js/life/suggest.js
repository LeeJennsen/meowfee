// life/suggest — friendly, practical suggestions for the body tools. General
// wellness guidance (WHO activity guidelines, Malaysian dietary guidelines' "suku
// suku separuh" plate), not medical advice.
import { EXERCISES, FOODS } from "../data.js";

// ── exercise: what it takes to burn a target, at your weight ────────────────
// kcal/min ≈ MET × 3.5 × kg / 200
export function burnIdeas(kg = 65, target = 300) {
  const picks = ["Walking", "Cycling", "Swimming", "Badminton", "Dancing", "Skipping", "Running", "HIIT"];
  return picks.map((name) => {
    const [icon, , met] = EXERCISES.find((e) => e[1] === name) || [];
    if (!met) return null;
    const perMin = (Math.max(met - 1, 0) * 3.5 * kg) / 200; // net of the calories you'd burn anyway
    return { icon, name, minutes: Math.round(target / perMin) };
  }).filter(Boolean);
}
export const WEEKLY_ACTIVE_MIN = 150;   // WHO: at least 150 min of moderate activity a week

// ── habits worth starting, and ones worth dropping ──────────────────────────
export const GOOD_HABITS = [
  ["💧", "Drink 2 L of water"], ["🚶", "Walk 8,000 steps"], ["🥗", "Eat vegetables at lunch"], ["📵", "No phone 30 min before bed"],
  ["😴", "In bed by 11 pm"], ["🧘", "5 minutes of stretching"], ["📖", "Read 10 pages"], ["🙏", "Write one thing you're grateful for"],
  ["🍎", "A fruit a day"], ["💬", "Ask your partner about their day"], ["🦷", "Floss"], ["☀️", "10 minutes of morning daylight"],
];
export const BAD_HABITS = [
  ["🥤", "No sugary drinks"], ["🚬", "No smoking"], ["🌙", "No late-night snacks"], ["📱", "Under 2 h of social media"],
  ["🍟", "No fried food on weekdays"], ["☕", "No coffee after 3 pm"], ["🛒", "No impulse online shopping"], ["🍺", "No alcohol on weeknights"],
];

// ── food: a healthier day that fits your calorie goal ───────────────────────
// Local options per meal, by name in FOODS (so calories and macros match the log).
const PLAN = {
  Breakfast: ["Oatmeal", "Wholemeal bread", "Thosai", "Idli", "Half-boiled eggs", "Egg (boiled)", "Greek yogurt", "Banana", "Apple"],
  Lunch: ["Brown rice", "Chicken breast", "Ikan bakar", "Soto ayam", "Yong tau foo (soup, 6 pcs)", "Kuey teow soup", "Tofu", "Broccoli", "Salad (no dressing)"],
  Dinner: ["Brown rice", "Salmon", "Ikan bakar", "Chicken breast", "Tofu", "Broccoli", "Kangkung belacan", "Bubur ayam", "Chapati", "Dhal curry"],
  Snack: ["Apple", "Banana", "Orange", "Greek yogurt", "Almonds", "Watermelon", "Mango", "Tau fu fah"],
};
const byName = new Map(FOODS.map((f) => [f[0], f]));
const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);

/** [{meal, items: [FOOD row]}] adding up to roughly `kcal` (±10%). */
export function planDay(kcal = 2000, allow = () => true) {
  const share = { Breakfast: 0.25, Lunch: 0.33, Dinner: 0.3, Snack: 0.12 };
  return Object.entries(PLAN).map(([meal, names]) => {
    const want = kcal * share[meal];
    const items = []; let total = 0;
    for (const n of shuffle(names)) {
      const f = byName.get(n); if (!f || items.includes(f) || !allow(n)) continue;
      if (total + f[2] <= want * 1.1) { items.push(f); total += f[2]; }
      if (total >= want * 0.85) break;
    }
    return { meal, items, kcal: Math.round(total) };
  });
}

// ── weight: what helps, by BMI band (Asian cut-offs) ────────────────────────
export function weightTips(bmi) {
  if (bmi == null) return ["Add your height in your profile to see your healthy range."];
  if (bmi < 18.5) return ["Add an extra snack: nuts, yogurt, milk, a banana with peanut butter.", "Strength training twice a week builds healthy weight.",
    "Eat regular meals; don't skip breakfast.", "If you're losing weight without trying, see a doctor."];
  if (bmi < 23) return ["You're in the healthy range: keep it steady.", "Keep 150 min of activity a week and strength training twice.",
    "Weigh in at the same time of day (morning, after the toilet) so the trend is honest."];
  if (bmi < 27.5) return ["A slow 0.25–0.5 kg a week lasts: about 300–500 kcal less a day.", "Half your plate vegetables, a quarter protein, a quarter rice (suku-suku-separuh).",
    "Swap sugary drinks (teh tarik, sirap) for kosong or teh-o kosong.", "Walk after dinner: 20–30 minutes helps blood sugar and weight.", "Sleep 7–8 hours: short sleep makes you hungrier."];
  return ["Losing 5–10% of your weight already lowers health risks a lot.", "Aim for 0.5 kg a week: about 500 kcal less a day, from food and activity.",
    "Cut sugary drinks and fried food first: the biggest, easiest wins.", "Start with daily walks and build up to 150–300 min a week.", "Consider a check-up: blood pressure, sugar and cholesterol."];
}
