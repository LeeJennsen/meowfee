// application/life/toggleDailyRoutine — tick a habit off for a day (or untick it).
import { toggleDone } from "../../domain/life/habits.js";

/** @param {{ items: import("../ports.js").ItemRepository, clock: import("../ports.js").ClockPort, haptics?: import("../ports.js").HapticsPort }} ports */
export function makeToggleDailyRoutine({ items, clock, haptics }) {
  /** @returns {Promise<{ on: boolean, habit: Object }>} */
  return async function toggleDailyRoutine(habit, userId, day = clock.today()) {
    const { done, on } = toggleDone(habit, userId, day);
    const saved = await items.update("habit", habit.id, { done });
    if (on) haptics?.impactLight();
    return { on, habit: saved };
  };
}
