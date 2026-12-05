// adapters/system/clock — ClockPort from the device clock, in the phone's time zone.
import { dayKey } from "../../domain/dates.js";

/** @returns {import("../../application/ports.js").ClockPort} */
export const systemClock = () => ({ now: () => Date.now(), today: () => dayKey(new Date()), hour: () => new Date().getHours() });
