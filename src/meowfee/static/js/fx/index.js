// fx — motion: small celebrations (bursts, confetti), the pets on screen, and the effects setting.
// The holiday layer is ui/ambient.js.
import { apply } from "./state.js";
import { initParticles } from "./particles.js";
import { initCats } from "./shimeji.js";

export function initFx() {
  apply();
  initParticles();
  initCats();
}
export { burstAt, confetti } from "./particles.js";
export { startCats, stopCats, COATS, ACCESSORIES } from "./shimeji.js";
export { fxGet, fxSet } from "./state.js";
