// domain/life/exercise — the Exercise tool's pure maths (no DOM, tested with node in tests/js):
// activity types and their METs (Compendium of Physical Activities), calories,
// pace and speed, strength volume / estimated 1RM / records, weekly minutes vs
// WHO, muscle balance, and a weekly plan built from your body and your goal.
// General fitness guidance only, not medical advice.

// ── activities ──────────────────────────────────────────────────────────────
// cat: strength (sets × reps × weight) · cardio (distance, pace) · sport (duration + intensity) · flex (duration + holds).
// met: [light, moderate, vigorous] from the Compendium (2011/2024). `speed` tables (km/h → MET) refine cardio.
export const ACTIVITIES = [
  { type: "Weights", emoji: "🏋️", cat: "strength", met: [3.5, 5, 6] },
  { type: "Machines", emoji: "🦾", cat: "strength", met: [3.5, 5, 6] },
  { type: "Bodyweight", emoji: "💪", cat: "strength", met: [2.8, 3.8, 8] },
  { type: "Kettlebell", emoji: "🔔", cat: "strength", met: [4, 6, 9.8] },
  { type: "Walking", emoji: "🚶", cat: "cardio", met: [2.8, 3.5, 5], speed: [[3.2, 2.8], [4, 3], [4.8, 3.5], [5.6, 4.3], [6.4, 5], [7.2, 7], [8, 8.3]] },
  { type: "Running", emoji: "🏃", cat: "cardio", met: [7, 9.8, 11.8], speed: [[6.4, 6], [8, 8.3], [9.7, 9.8], [10.8, 10.5], [11.3, 11], [12.9, 11.8], [14.5, 12.8], [16.1, 14.5], [17.7, 16], [19.3, 19]] },
  { type: "Cycling", emoji: "🚴", cat: "cardio", met: [4, 7.5, 10], speed: [[12, 4], [17.7, 6.8], [20.9, 8], [24.1, 10], [28, 12], [32.2, 15.8]] },
  { type: "Swimming", emoji: "🏊", cat: "cardio", met: [5.8, 7, 9.8], swim: true },
  { type: "Rowing", emoji: "🚣", cat: "cardio", met: [4.8, 7, 8.5] },
  { type: "Hiking", emoji: "🥾", cat: "cardio", met: [5.3, 6, 7.8] },
  { type: "Badminton", emoji: "🏸", cat: "sport", met: [4.5, 5.5, 7] },
  { type: "Football", emoji: "⚽", cat: "sport", met: [5, 7, 10] },
  { type: "Futsal", emoji: "🥅", cat: "sport", met: [5, 7, 10] },
  { type: "Basketball", emoji: "🏀", cat: "sport", met: [4.5, 6.5, 8] },
  { type: "Tennis", emoji: "🎾", cat: "sport", met: [4.5, 7.3, 8] },
  { type: "HIIT", emoji: "🤸", cat: "sport", met: [4.3, 8, 9] },
  { type: "Dancing", emoji: "💃", cat: "sport", met: [4.5, 5.5, 7.3] },
  { type: "Martial arts", emoji: "🥋", cat: "sport", met: [4, 5.3, 10.3] },
  { type: "Climbing", emoji: "🧗", cat: "sport", met: [5.8, 8, 9.5] },
  { type: "Skipping", emoji: "🪢", cat: "sport", met: [8.8, 11, 12.3] },
  { type: "Other sport", emoji: "🤾", cat: "sport", met: [4, 6, 8] },
  { type: "Yoga", emoji: "🧘", cat: "flex", met: [2, 2.5, 4] },
  { type: "Pilates", emoji: "🤍", cat: "flex", met: [2.8, 3, 3.8] },
  { type: "Stretching", emoji: "🙆", cat: "flex", met: [2.3, 2.3, 2.8] },
  { type: "Housework", emoji: "🧹", cat: "sport", met: [2.5, 3.3, 4] },
];
export const CATS = { strength: "Strength", cardio: "Cardio", sport: "Sports & classes", flex: "Yoga & stretching", other: "Other" };
export const INTENSITY = [["light", "Light"], ["moderate", "Moderate"], ["vigorous", "Vigorous"]];
const LEVEL = { light: 0, moderate: 1, vigorous: 2 };
export const activityOf = (type) => ACTIVITIES.find((a) => a.type === type) || null;

// ── strength library ────────────────────────────────────────────────────────
export const MUSCLES = ["chest", "back", "shoulders", "biceps", "triceps", "forearms", "core", "glutes", "quads", "hamstrings", "calves"];
export const MUSCLE_LABEL = { chest: "Chest", back: "Back", shoulders: "Shoulders", biceps: "Biceps", triceps: "Triceps", forearms: "Forearms", core: "Core", glutes: "Glutes", quads: "Quads", hamstrings: "Hamstrings", calves: "Calves" };
// m: muscles, primary first (the first counts fully, the rest half). bw: bodyweight. hold: timed (seconds, not reps).
// lower: a leg lift (bigger jumps in weight). start: rough beginner start as a share of body weight [women, men].
export const LIBRARY = [
  { id: "squat", name: "Back squat", m: ["quads", "glutes", "hamstrings", "core"], lower: true, start: [0.3, 0.4] },
  { id: "goblet_squat", name: "Goblet squat", m: ["quads", "glutes", "core"], lower: true, start: [0.12, 0.16] },
  { id: "deadlift", name: "Deadlift", m: ["hamstrings", "glutes", "back", "forearms"], lower: true, start: [0.4, 0.5] },
  { id: "rdl", name: "Romanian deadlift", m: ["hamstrings", "glutes", "back"], lower: true, start: [0.3, 0.4] },
  { id: "leg_press", name: "Leg press", m: ["quads", "glutes"], lower: true, start: [0.6, 0.8] },
  { id: "lunge", name: "Lunge", m: ["quads", "glutes", "hamstrings"], lower: true, start: [0.08, 0.1] },
  { id: "hip_thrust", name: "Hip thrust", m: ["glutes", "hamstrings"], lower: true, start: [0.3, 0.4] },
  { id: "calf_raise", name: "Calf raise", m: ["calves"], lower: true, start: [0.2, 0.3] },
  { id: "bench", name: "Bench press", m: ["chest", "triceps", "shoulders"], start: [0.25, 0.4] },
  { id: "db_bench", name: "Dumbbell bench press", m: ["chest", "triceps", "shoulders"], start: [0.08, 0.12] },
  { id: "ohp", name: "Overhead press", m: ["shoulders", "triceps", "core"], start: [0.15, 0.25] },
  { id: "row", name: "Bent-over row", m: ["back", "biceps", "forearms"], start: [0.25, 0.35] },
  { id: "db_row", name: "Dumbbell row", m: ["back", "biceps"], start: [0.1, 0.14] },
  { id: "lat_pulldown", name: "Lat pulldown", m: ["back", "biceps"], start: [0.3, 0.4] },
  { id: "pullup", name: "Pull-up", m: ["back", "biceps", "forearms"], bw: true },
  { id: "inverted_row", name: "Inverted row", m: ["back", "biceps"], bw: true },
  { id: "pushup", name: "Push-up", m: ["chest", "triceps", "shoulders", "core"], bw: true },
  { id: "dip", name: "Dip", m: ["triceps", "chest", "shoulders"], bw: true },
  { id: "bw_squat", name: "Bodyweight squat", m: ["quads", "glutes"], bw: true, lower: true },
  { id: "glute_bridge", name: "Glute bridge", m: ["glutes", "hamstrings"], bw: true, lower: true },
  { id: "curl", name: "Biceps curl", m: ["biceps", "forearms"], start: [0.05, 0.08] },
  { id: "triceps_ext", name: "Triceps extension", m: ["triceps"], start: [0.05, 0.08] },
  { id: "lateral_raise", name: "Lateral raise", m: ["shoulders"], start: [0.03, 0.05] },
  { id: "kb_swing", name: "Kettlebell swing", m: ["glutes", "hamstrings", "core", "back"], lower: true, start: [0.12, 0.16] },
  { id: "plank", name: "Plank", m: ["core", "shoulders"], bw: true, hold: true },
  { id: "side_plank", name: "Side plank", m: ["core"], bw: true, hold: true },
  { id: "crunch", name: "Crunch", m: ["core"], bw: true },
];
export const exById = (id) => LIBRARY.find((e) => e.id === id) || null;

// ── calories ────────────────────────────────────────────────────────────────
// Net of resting: the day's calorie goal already includes what you burn sitting still, so only the extra counts.
// kcal = (MET − 1) × 3.5 × kg × minutes / 200 (≈ (MET − 1) × kg × hours).
export const kcalFor = (met, minutes, kg) => Math.round((Math.max(met - 1, 0) * 3.5 * (kg || 65) * minutes) / 200);

/** Linear interpolation in a [[x, y]] table, clamped at both ends. */
export function interp(table, x) {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i], [x0, y0] = table[i - 1];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return table[table.length - 1][1];
}

/** MET for an activity: from speed when its table allows (and you gave distance), else from intensity. */
export function metFor(type, { intensity = "moderate", km = null, minutes = null, climb = null } = {}) {
  const a = activityOf(type);
  if (!a) return [4, 6, 8][LEVEL[intensity] ?? 1];
  let met = a.met[LEVEL[intensity] ?? 1];
  const kmh = speedKmh(minutes, km);
  if (a.speed && kmh) met = interp(a.speed, kmh);
  if (type === "Hiking" && km > 0 && climb > 0) met += Math.min(2.5, climb / km / 40); // steep trails cost more
  return Math.round(met * 10) / 10;
}

// ── pace and speed ──────────────────────────────────────────────────────────
export const speedKmh = (minutes, km) => (minutes > 0 && km > 0 ? (km / minutes) * 60 : null);
export const paceMinKm = (minutes, km) => (minutes > 0 && km > 0 ? minutes / km : null);
export const pacePer100m = (minutes, km) => (minutes > 0 && km > 0 ? minutes / (km * 10) : null);
export function fmtPace(p) {
  if (!(p > 0) || !isFinite(p)) return "";
  let m = Math.floor(p), s = Math.round((p - m) * 60);
  if (s === 60) { m++; s = 0; }
  return `${m}:${String(s).padStart(2, "0")}`;
}

// ── strength ────────────────────────────────────────────────────────────────
export const LB = 0.45359237;
export const toKg = (v, unit) => (v == null || v === "" ? null : unit === "lb" ? Number(v) * LB : Number(v));
export const fromKg = (kg, unit) => (kg == null ? null : unit === "lb" ? kg / LB : kg);
export const roundTo = (v, step = 2.5) => Math.round(v / step) * step;

/** Epley: w × (1 + reps/30). One rep is the 1RM itself. */
export const epley = (w, r) => (r > 0 && w > 0 ? (r === 1 ? w : w * (1 + r / 30)) : 0);
/** Brzycki: w × 36 / (37 − reps); unreliable past ~12 reps. */
export const brzycki = (w, r) => (r > 0 && w > 0 && r < 37 ? (r === 1 ? w : (w * 36) / (37 - r)) : 0);
/** Estimated 1RM: Epley and Brzycki averaged (they agree near 10 reps), only for 1–12 reps. */
export const e1rm = (w, r) => (r >= 1 && r <= 12 && w > 0 ? (epley(w, r) + brzycki(w, r)) / 2 : 0);
/** Weight for `reps` with `rir` reps left in the tank, from a 1RM (inverse Epley). */
export const weightFor = (oneRm, reps, rir = 2) => oneRm / (1 + (reps + rir) / 30);

/** sets: [{ex, reps, kg, secs}] → total kg lifted (sets × reps × weight). Bodyweight moves add no external load. */
export const volume = (sets = []) => sets.reduce((t, s) => t + (Number(s.reps) || 0) * (Number(s.kg) || 0), 0);

/** Group a flat set list by exercise, keeping order: [{ex, sets: [...]}]. */
export function groupSets(sets = []) {
  const out = [], at = new Map();
  for (const s of sets) {
    if (!at.has(s.ex)) { at.set(s.ex, out.length); out.push({ ex: s.ex, sets: [] }); }
    out[at.get(s.ex)].sets.push(s);
  }
  return out;
}

/** The best set (highest estimated 1RM, then most weight, then most reps). */
export function bestSet(sets = []) {
  let best = null, score = -1;
  for (const s of sets) {
    const sc = e1rm(s.kg, s.reps) * 1e6 + (s.kg || 0) * 1e3 + (s.reps || 0) + (s.secs || 0);
    if (sc > score) { best = s; score = sc; }
  }
  return best;
}

/** Records per exercise over entries: {ex: {kg, e1rm, reps, secs, vol, day}} each with its day. */
export function records(entries = []) {
  const out = {};
  for (const x of entries) for (const s of x.sets || []) {
    const r = (out[s.ex] ||= { kg: 0, e1rm: 0, reps: 0, secs: 0, vol: 0 });
    const est = e1rm(s.kg, s.reps), v = (s.reps || 0) * (s.kg || 0);
    if ((s.kg || 0) > r.kg) { r.kg = s.kg; r.kgDay = x.day; }
    if (est > r.e1rm) { r.e1rm = est; r.e1rmDay = x.day; }
    if ((s.reps || 0) > r.reps) { r.reps = s.reps; r.repsDay = x.day; }
    if ((s.secs || 0) > r.secs) { r.secs = s.secs; r.secsDay = x.day; }
    if (v > r.vol) { r.vol = v; r.volDay = x.day; }
  }
  return out;
}

/** Which sets in `entry` beat every earlier entry (new PRs): [{ex, what}]. */
export function newRecords(entry, earlier = []) {
  const before = records(earlier), out = [];
  for (const { ex, sets } of groupSets(entry.sets)) {
    const r = before[ex]; if (!r) continue; // a first time isn't a record
    const b = bestSet(sets), est = Math.max(...sets.map((s) => e1rm(s.kg, s.reps)));
    if (Math.max(...sets.map((s) => s.kg || 0)) > r.kg) out.push({ ex, what: "heaviest" });
    else if (est > r.e1rm + 0.01) out.push({ ex, what: "est. 1RM" });
    else if (!b?.kg && Math.max(...sets.map((s) => s.reps || 0)) > r.reps) out.push({ ex, what: "most reps" });
    else if (Math.max(...sets.map((s) => s.secs || 0)) > r.secs) out.push({ ex, what: "longest hold" });
  }
  return out;
}

/** Per-session progress for one exercise: [{day, best, e1rm, vol}] in date order. */
export function exerciseHistory(entries, ex) {
  const out = [];
  for (const x of entries) {
    const sets = (x.sets || []).filter((s) => s.ex === ex);
    if (!sets.length) continue;
    const b = bestSet(sets);
    out.push({ day: x.day, best: b, e1rm: Math.max(...sets.map((s) => e1rm(s.kg, s.reps))), vol: volume(sets), reps: sets.reduce((t, s) => t + (s.reps || 0), 0), secs: Math.max(...sets.map((s) => s.secs || 0)) });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

/** Sets and kg per muscle over entries (primary muscle counts a full set, helpers half). */
export function muscleLoad(entries = []) {
  const out = Object.fromEntries(MUSCLES.map((m) => [m, { sets: 0, vol: 0 }]));
  for (const x of entries) for (const s of x.sets || []) {
    const e = exById(s.ex); if (!e) continue;
    e.m.forEach((m, i) => { const w = i === 0 ? 1 : 0.5; out[m].sets += w; out[m].vol += w * (s.reps || 0) * (s.kg || 0); });
  }
  return out;
}

/** Double progression: hit the top of the rep range on every set → add weight; else add reps. */
export function nextTarget(sets, { lo = 8, hi = 12, lower = false, unit = "kg" } = {}) {
  const work = sets.filter((s) => s.reps > 0);
  if (!work.length) return null;
  const kg = Math.max(...work.map((s) => s.kg || 0));
  const top = work.filter((s) => (s.kg || 0) === kg);
  if (!kg) { // bodyweight: add reps until 3 × 15–20, then a harder version
    const r = Math.min(...top.map((s) => s.reps));
    return r >= 20 ? { kg: 0, reps: r, text: "Move to a harder version (or add weight)" } : { kg: 0, reps: r + 1, text: `${top.length} × ${r + 1}` };
  }
  const step = unit === "lb" ? (lower ? 10 : 5) * LB : lower ? 5 : 2.5;
  if (top.every((s) => s.reps >= hi)) return { kg: kg + step, reps: lo, text: "add weight" };
  return { kg, reps: Math.min(hi, Math.min(...top.map((s) => s.reps)) + 1), text: "add a rep" };
}

/** Rough minutes for a strength session: ~40 s per set plus rest between sets. */
export const strengthMinutes = (sets = [], rest = 90) => Math.max(5, Math.round((sets.length * (40 + rest)) / 60));

// ── entries: new and old ────────────────────────────────────────────────────
/** Category of any entry; old entries (before types had their own fields) fall back to their activity. */
export const catOf = (x) => x.cat || activityOf(x.type)?.cat || "other";
/** Intensity MET for an entry, also for old ones (activity average, nudged by how hard it felt). */
export function entryMet(x) {
  if (x.met > 0) return x.met;
  const a = activityOf(x.type);
  const base = a ? a.met[1] : 5;
  return base * (x.effort ? 0.7 + Number(x.effort) * 0.06 : 1);
}

// ── WHO week ────────────────────────────────────────────────────────────────
// WHO 2020: 150–300 min moderate or 75–150 min vigorous (or a mix: a vigorous minute counts double),
// plus muscle-strengthening on 2+ days. Moderate ≈ 3–6 MET, vigorous ≥ 6.
export const WHO = { min: 150, max: 300, strengthDays: 2 };
export function whoWeek(entries = []) {
  let moderate = 0, vigorous = 0;
  const strength = new Set();
  for (const x of entries) {
    const met = entryMet(x), m = Number(x.minutes) || 0;
    if (met >= 6) vigorous += m; else if (met >= 3) moderate += m;
    if (catOf(x) === "strength" || x.type === "Climbing") strength.add(x.day);
  }
  const equivalent = moderate + 2 * vigorous;
  return { moderate, vigorous, equivalent, strengthDays: strength.size, meets: equivalent >= WHO.min && strength.size >= WHO.strengthDays };
}

// ── weekly plan ─────────────────────────────────────────────────────────────
export const GOALS = [["lose", "Lose fat"], ["muscle", "Build muscle"], ["fit", "Get fitter"], ["healthy", "Stay healthy"]];
export const LEVELS = [["beginner", "New to it"], ["intermediate", "Some months in"], ["advanced", "A year or more"]];
const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Spread n days across the week, avoiding back-to-back where possible. */
export function spreadDays(n) {
  const sets = { 0: [], 1: [2], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5], 7: [0, 1, 2, 3, 4, 5, 6] };
  return sets[Math.max(0, Math.min(7, n | 0))];
}

/** Suggested starting weight (kg) for a lift: from your own best if logged, else a light share of body weight. */
export function startWeight(ex, { kg = 65, sex = "", level = "beginner", best = 0, reps = 10, rir = 2 } = {}) {
  const e = exById(ex);
  if (!e || e.bw) return 0;
  const step = e.start && e.start[0] < 0.1 ? 1 : 2.5; // dumbbells go up in smaller steps
  if (best > 0) return Math.max(step, roundTo(weightFor(best, reps, rir), step));
  const share = e.start ? e.start[sex === "f" ? 0 : sex === "m" ? 1 : 0] : 0.1;
  const mult = { beginner: 1, intermediate: 1.5, advanced: 2 }[level] || 1;
  return Math.max(step, roundTo(kg * share * mult, step));
}

// Exercise picks per session (A/B alternate), by equipment.
const PICKS = {
  gym: { A: ["squat", "bench", "row", "plank"], B: ["rdl", "ohp", "lat_pulldown", "lunge"], upper: ["bench", "row", "ohp", "lat_pulldown", "curl", "triceps_ext"], lower: ["squat", "rdl", "leg_press", "lunge", "calf_raise", "plank"] },
  none: { A: ["bw_squat", "pushup", "inverted_row", "plank"], B: ["lunge", "pushup", "glute_bridge", "side_plank"], upper: ["pushup", "inverted_row", "dip", "plank"], lower: ["bw_squat", "lunge", "glute_bridge", "side_plank"] },
};
// Beginner bodyweight progressions, easiest first.
export const PROGRESSIONS = {
  pushup: "Wall push-up → incline (hands on a table) → knee push-up → full push-up",
  bw_squat: "Sit-to-stand from a chair → box squat → full squat → split squat",
  inverted_row: "Towel row on a door → table/bar row with bent knees → straight legs",
  pullup: "Dead hang → slow lowering (negatives) → band-assisted → full pull-up",
  plank: "Knee plank 20 s → full plank 30 s → 60 s",
  lunge: "Supported split squat → reverse lunge → walking lunge",
  dip: "Bench dip with bent knees → straight legs → parallel-bar dip",
};
const SCHEME = {
  lose: { beginner: [2, 12, 15], intermediate: [3, 10, 15], advanced: [3, 10, 12] },
  muscle: { beginner: [3, 8, 12], intermediate: [3, 8, 12], advanced: [4, 6, 10] },
  fit: { beginner: [2, 12, 15], intermediate: [3, 12, 15], advanced: [3, 10, 15] },
  healthy: { beginner: [2, 10, 15], intermediate: [3, 10, 12], advanced: [3, 8, 12] },
};
const CARDIO_TYPES = ["Walking", "Running", "Cycling", "Swimming", "Rowing", "Hiking"];
const SPORTY = ["Badminton", "Football", "Futsal", "Basketball", "Tennis", "Dancing", "Martial arts", "HIIT", "Climbing", "Skipping"];

/** One cardio session's prescription. */
export function cardioSession(type, minutes, level = "beginner", vigorous = false) {
  const speed = { Walking: { beginner: 5, intermediate: 5.5, advanced: 6 }, Running: { beginner: 7.5, intermediate: 9, advanced: 10.5 }, Cycling: { beginner: 15, intermediate: 18, advanced: 22 }, Hiking: { beginner: 3.5, intermediate: 4, advanced: 4.5 } }[type]?.[level];
  const km = speed ? Math.round(((speed * minutes) / 60) * 10) / 10 : null;
  const tip = {
    Walking: `Walk ${minutes} min at about ${speed} km/h (brisk: you can talk, not sing) ≈ ${km} km. Build towards 5 km, then add hills.`,
    Running: level === "beginner" ? `Run/walk: 1 min easy jog, 2 min walk, repeat for ${minutes} min. Each week jog a little longer until you run 30 min non-stop.`
      : vigorous ? `Intervals: 10 min easy, then 6 × 2 min hard / 2 min easy, cool down. About ${km} km.` : `Easy run ${minutes} min at a pace you could chat at (≈ ${km} km).`,
    Cycling: `Ride ${minutes} min at about ${speed} km/h (≈ ${km} km), steady breathing.${vigorous ? " Add 5 × 1 min hard efforts." : ""}`,
    Swimming: `Swim ${minutes} min: rest at the wall as needed; aim for ${level === "beginner" ? "10–16" : level === "intermediate" ? "20–30" : "40+"} lengths of a 25 m pool.`,
    Rowing: `Row ${minutes} min at a steady 20–24 strokes a minute; legs, then body, then arms.${vigorous ? " Add 4 × 500 m harder." : ""}`,
    Hiking: `Hike ${minutes} min (≈ ${km} km); poles help on descents.`,
  }[type] || `${type} for ${minutes} min at a pace that leaves you a little out of breath.`;
  return { type, minutes, km, speed, intensity: vigorous ? "vigorous" : "moderate", tip };
}

/**
 * A week of training from who you are and what you want.
 * p: {goal, level, days (sessions/week), minutes (per session), equipment ("gym"|"none"), kg, sex, age, likes: [types], best: {ex: e1rm}}
 * → {days: [{day, label, kind, minutes, strength?: [...], cardio?: {...}}], targets, notes, progression}
 */
export function weeklyPlan(p = {}) {
  const goal = p.goal || "healthy", level = p.level || "beginner", equipment = p.equipment === "none" ? "none" : "gym";
  const n = Math.max(2, Math.min(6, Number(p.days) || 3));
  const minutes = Math.max(20, Math.min(120, Number(p.minutes) || 45));
  const likes = p.likes || [];
  const kg = Number(p.kg) || 65, age = Number(p.age) || null;
  // How many of the sessions are strength.
  const sDays = goal === "muscle" ? Math.min(n, n >= 5 ? 4 : n === 4 ? 4 : 3) : goal === "fit" ? Math.min(2, n - 1) : Math.min(n >= 4 ? 3 : 2, n);
  const cDays = n - sDays;
  // Weekly moderate-minute target (vigorous counts double).
  const target = { lose: 250, muscle: 150, fit: 300, healthy: 150 }[goal];
  const cardioType = likes.find((t) => CARDIO_TYPES.includes(t)) || (level !== "beginner" && goal === "fit" ? "Running" : "Walking");
  const sport = likes.find((t) => SPORTY.includes(t));
  const [sets, lo, hi] = SCHEME[goal][level] || SCHEME.healthy.beginner;
  const rest = goal === "muscle" ? (level === "advanced" ? 120 : 90) : 60;
  const split = goal === "muscle" && sDays >= 4;
  const picks = PICKS[equipment];
  const order = spreadDays(n);
  // Strength sessions evenly spaced among the training days, cardio in between.
  const sAt = new Set(Array.from({ length: sDays }, (_, k) => Math.round((k * n) / sDays)));
  const kinds = order.map((_, i) => (sAt.has(i) ? "strength" : "cardio"));
  let si = 0, ci = 0;
  const strengthMinutesEach = Math.min(minutes, 60);
  const cardioEach = cDays ? Math.max(20, Math.round(Math.max(0, target - sDays * 15) / cDays / 5) * 5) : 0;
  const days = DAY.map((label, d) => {
    const at = order.indexOf(d);
    if (at < 0) return { day: d, label, kind: "rest", minutes: 0, tip: age >= 65 ? "Rest, or 10 min of balance work (stand on one leg, heel-to-toe walk)." : "Rest or an easy walk; sleep well, muscles grow on rest days." };
    if (kinds[at] === "strength") {
      const which = split ? ["upper", "lower"][si % 2] : ["A", "B"][si % 2];
      si++;
      const list = picks[which].map((ex) => {
        const e = exById(ex), hold = e?.hold;
        const bw = e?.bw || equipment === "none";
        const w = bw ? 0 : startWeight(ex, { kg, sex: p.sex, level, best: p.best?.[ex] || 0, reps: hi - 2 });
        return { ex, name: e?.name || ex, sets, reps: hold ? null : `${lo}–${hi}`, lo, hi, secs: hold ? (level === "beginner" ? 20 : level === "intermediate" ? 40 : 60) : null, rest, kg: w,
          guide: bw ? PROGRESSIONS[ex] || "Use a version you can do for the target reps with good form." : `Start around ${w} kg: a weight you can lift for ${hi - 2} reps with 2–3 reps still in reserve. Go lighter if form slips.` };
      });
      const title = split ? (which === "upper" ? "Upper body" : "Lower body") : `Full body ${which}`;
      return { day: d, label, kind: "strength", title, minutes: strengthMinutesEach, strength: list };
    }
    const vig = goal === "fit" && ci % 2 === 1 && level !== "beginner";
    const useSport = sport && ci % 2 === 1;
    ci++;
    if (useSport) return { day: d, label, kind: "sport", title: sport, minutes: Math.max(cardioEach, 45), sport: { type: sport, minutes: Math.max(cardioEach, 45), intensity: "moderate", tip: `${sport}: warm up 5–10 min first; play at a pace you can keep.` } };
    const c = cardioSession(cardioType, Math.min(cardioEach || 30, level === "beginner" && cardioType === "Running" ? 30 : 90), level, vig);
    return { day: d, label, kind: "cardio", title: `${cardioType}${vig ? " intervals" : ""}`, minutes: c.minutes, cardio: c };
  });
  // Also nudge daily walking for fat loss.
  const planned = days.reduce((t, x) => t + (x.kind === "cardio" ? (x.cardio.intensity === "vigorous" ? 2 : 1) * x.minutes : x.kind === "sport" ? x.minutes : 0), 0);
  const notes = [
    "Warm up 5–10 min first (easy cardio, then lighter sets of your first lift); cool down and stretch after.",
    "Form before weight: slow, controlled reps through a comfortable range. Stop if you feel sharp pain, dizziness or chest pain.",
    "If you have a heart condition, high blood pressure, diabetes, an injury, are pregnant, or haven't exercised in a long time, check with a doctor first.",
  ];
  if (goal === "lose") notes.push("Fat loss mostly comes from eating a little less; training keeps the weight you lose coming from fat, not muscle. Walk daily (7,000–10,000 steps).");
  if (goal === "muscle") notes.push(`Eat enough protein (about ${Math.round(kg * 1.6)} g a day) and sleep 7–9 h; muscle is built on rest days.`);
  if (age >= 65) notes.push("Over 65: add balance and strength work 3 days a week to prevent falls.");
  if (age && age < 18) notes.push("Under 18: WHO suggests 60 minutes of activity every day.");
  return {
    goal, level, equipment,
    days,
    targets: { minutes: target, planned, strengthDays: sDays, who: `WHO: ${WHO.min}–${WHO.max} min moderate (or 75–150 vigorous) a week + strength on 2+ days.` },
    notes,
    progression: progression(goal, level),
  };
}

/** How to build up over the weeks. */
export function progression(goal = "healthy", level = "beginner") {
  return [
    level === "beginner" ? "Weeks 1–2: learn the moves with light weights; finish every set with 3 reps in reserve." : "Week 1: find working weights that leave 2 reps in reserve.",
    "Each session, add a rep to each set until you reach the top of the range on every set.",
    "Then add weight (≈ 2.5 kg upper body, 5 kg legs) and drop back to the bottom of the range.",
    "Cardio: add at most 10% distance or time a week (e.g. 3 km → 3.3 km); keep most of it easy.",
    level === "beginner" ? "Bodyweight: move to the next version in the progression when you can do 3 × 15." : "Every 4th–6th week, take it easier (half the sets) to recover.",
    goal === "fit" ? "One harder session a week (intervals) is enough; the rest should feel conversational." : goal === "lose" ? "Add minutes before intensity: walk longer before you walk faster." : null,
  ].filter(Boolean);
}

/** Next week's cardio distance: no more than +10%. */
export const nextDistance = (km) => Math.round(km * 1.1 * 10) / 10;
