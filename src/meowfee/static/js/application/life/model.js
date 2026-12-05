// application/life/model — Life's rules for its screens (habits, alarms), from domain/life/.
export * from "../../domain/life/habits.js";
export { nextRing, ringingLaterToday } from "../../domain/life/alarms.js";
export { ALARM_BASE, ALARM_SPAN, MED_BASE, MED_SPAN, noteId } from "../../domain/life/notifyIds.js";
