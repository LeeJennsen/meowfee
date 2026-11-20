// fx — the café's motion layer: particles, tap feedback, 3D tilt, cats.
import { apply } from "./state.js";
import { initParticles } from "./particles.js";
import { initInteract } from "./interact.js";
import { initPressKinds } from "./presskind.js";
import { initCats } from "./shimeji.js";

export function initFx() {
  apply();
  initParticles();
  initInteract();
  initPressKinds();
  initCats();
}
export { enter } from "./interact.js";
export { burstAt, confetti } from "./particles.js";
export { startCats, stopCats, COATS, ACCESSORIES } from "./shimeji.js";
export { fxGet, fxSet } from "./state.js";
export { mountCafe } from "./cafe3d.js";
