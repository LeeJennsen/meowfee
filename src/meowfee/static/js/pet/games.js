// pet/games — tiny games with your pet. "Catch the treats": treats fall, your pet
// catches them. Move with a finger, the mouse, the arrow keys or the two buttons.
// No lives and no losing: every treat caught counts, and a few coins come out of it.
import { h } from "../core.js";
import { petSVG } from "../fx/pets.js";
import { petVoice, play as sfx } from "../fx/sound.js";
import { foodIcon } from "./catalog.js";

const GOOD = ["fish", "cookie", "berry", "milk", "onigiri", "carrot", "honey", "cake"];

/** Plays one round in `host`. Resolves with the score. */
export function catchTreats(host, looks, { seconds = 30 } = {}) {
  return new Promise((done) => {
    const W = 400, H = 300;
    const pet = h("div.ct-pet.rpet.walk"); pet.innerHTML = petSVG(looks.species, looks.coat, looks.acc, looks.outfit);
    const scoreEl = h("b", "0"), timeEl = h("b", String(seconds));
    const field = h("div.ct-field", { tabIndex: 0, role: "application", "aria-label": "Catch the treats: move with the arrow keys" }, pet);
    const left = h("button.btn.ghost.ct-btn", { type: "button", "aria-label": "Move left" }, "◀");
    const right = h("button.btn.ghost.ct-btn", { type: "button", "aria-label": "Move right" }, "▶");
    const box = h("div.ct", h("div.ct-top", h("span", "Caught ", scoreEl), h("span", "Time ", timeEl)), field, h("div.ct-pad", left, right));
    host.replaceChildren(box);
    let x = 200, target = 200, held = 0, score = 0, alive = true, last = performance.now(), spawn = 0;
    const treats = [];
    const start = performance.now();
    const place = () => { pet.style.left = `${((x - 32) / W) * 100}%`; };
    const toX = (clientX) => { const r = field.getBoundingClientRect(); return ((clientX - r.left) / r.width) * W; };
    field.addEventListener("pointerdown", (e) => { target = toX(e.clientX); field.setPointerCapture?.(e.pointerId); });
    field.addEventListener("pointermove", (e) => { if (e.buttons || e.pointerType === "mouse") target = toX(e.clientX); });
    field.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") { held = -1; e.preventDefault(); } if (e.key === "ArrowRight") { held = 1; e.preventDefault(); } });
    field.addEventListener("keyup", () => (held = 0));
    for (const [b, d] of [[left, -1], [right, 1]]) {
      b.addEventListener("pointerdown", () => (held = d)); b.addEventListener("pointerup", () => (held = 0)); b.addEventListener("pointerleave", () => (held = 0));
      b.addEventListener("click", () => { target = Math.max(32, Math.min(W - 32, target + d * 40)); });
    }
    field.focus({ preventScroll: true });
    function frame(t) {
      if (!alive) return;
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      const left = seconds - (t - start) / 1000;
      timeEl.textContent = String(Math.max(0, Math.ceil(left)));
      if (held) target = Math.max(32, Math.min(W - 32, target + held * 260 * dt));
      const dx = target - x;
      x += Math.sign(dx) * Math.min(Math.abs(dx), 300 * dt);
      pet.style.setProperty("--dir", dx < -1 ? -1 : 1);
      pet.className = `ct-pet rpet ${Math.abs(dx) > 2 ? "walk" : "sit"}`;
      place();
      spawn -= dt;
      if (spawn <= 0 && left > 1) {
        spawn = Math.max(0.45, 1.1 - (seconds - left) / 40);
        const k = GOOD[Math.floor(Math.random() * GOOD.length)];
        const el = h("div.ct-treat"); el.innerHTML = foodIcon(k);
        field.append(el);
        treats.push({ el, x: 20 + Math.random() * (W - 40), y: -20, v: 70 + Math.random() * 50 + (seconds - left) * 2 });
      }
      for (const tr of treats.slice()) {
        tr.y += tr.v * dt;
        tr.el.style.left = `${((tr.x - 12) / W) * 100}%`; tr.el.style.top = `${((tr.y - 12) / H) * 100}%`;
        if (tr.y > H - 64 && tr.y < H - 20 && Math.abs(tr.x - x) < 34) {
          score++; scoreEl.textContent = String(score); tr.el.classList.add("got"); setTimeout(() => tr.el.remove(), 300);
          treats.splice(treats.indexOf(tr), 1);
          if (score % 5 === 0) petVoice(looks.species, "trill"); else sfx("tap");
        } else if (tr.y > H + 10) { tr.el.remove(); treats.splice(treats.indexOf(tr), 1); }
      }
      if (left <= 0) { alive = false; petVoice(looks.species, "purr"); done(score); return; }
      requestAnimationFrame(frame);
    }
    place();
    requestAnimationFrame(frame);
  });
}
