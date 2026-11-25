// fx/overlay — the Android app's screen pets over other apps (ShimejiOverlay.java). Each pet is
// its own small window; native code moves it and decides what it does (ShimejiCat.java, the
// same behaviour as fx/shimeji), and this draws it exactly like the in-app pet: the same
// sprite, 3D model, name, bubbles, particles and voice. Or, held, the pet's commands.
import { petSVG, speciesOf } from "./pets.js";
import { upgrade3D, full3D } from "./pet3d.js";
import { burstAt, initParticles } from "./particles.js";
import { petVoice } from "./sound.js";

const P = window.PET || {};
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

if (P.menu) menu(P.menu);
else if (P.pet) pet(P.pet);

function pet(L) {
  initParticles({ ambient: false });
  const cat = el("div", "cat sit");
  cat.setAttribute("role", "img");
  cat.setAttribute("aria-label", `${L.name} the ${speciesOf(L.species).name.toLowerCase()}`);
  cat.dataset.species = L.species;
  cat.innerHTML = petSVG(L.species, L.coat, L.acc || "none", L.outfit || "none");
  cat.append(el("span", "cat-name", L.name || ""));
  document.body.append(cat);
  if (full3D()) upgrade3D(cat, { species: L.species, coat: L.coat, acc: L.acc || "none", outfit: L.outfit || "none" });
  // where the pet is in its window: bottom centre, or wherever native code says (near a screen edge
  // the window stops and the pet moves inside it)
  let at = null;
  const place = () => { const [x, y] = at || [(innerWidth - 64) / 2, innerHeight - 56]; cat.style.transform = `translate(${x}px, ${y}px)`; };
  place();
  addEventListener("resize", place);
  window.pet = {
    at(x, y) { at = [x, y]; place(); },
    state(cls, dir) { cat.className = `cat ${cls}`; cat.style.setProperty("--dir", dir); },
    say(text, ms = 1800) {
      cat.querySelector(".cat-bubble")?.remove();
      const b = el("span", "cat-bubble", text);
      cat.append(b);
      setTimeout(() => b.remove(), ms);
    },
    burst(kind, n, power, size, x, y) { burstAt(x, y, { kind, n, power, size }); },
    voice(kind) { petVoice(L.species, kind); },
  };
  Native.ready();
}

// Hold a pet: what should it do? (the same commands as fx/shimeji's menu)
function menu(m) {
  const wrap = el("div", "pet-menu"), card = el("div", "card");
  const grid = el("div", "cat-cmds");
  const cmd = (icon, label, key) => {
    const b = el("button", "cat-cmd");
    b.append(el("span", null, icon), label);
    b.onclick = (e) => { e.stopPropagation(); Native.cmd(key); };
    return b;
  };
  const main = () => {
    card.replaceChildren(el("h3", null, `${m.name} 🐾`), grid, el("small", "muted", "Tip: throw the pet at the side of the screen and it'll hang on. Double-tap for a quick treat."));
    grid.replaceChildren(...[
      ["🏡", "Its room", "room"], ["🍽️", "Feed", null], ["🪑", "Sit", "sit"], ["💤", "Nap", "nap"], ["💃", "Dance", "dance"],
      ["🔄", "Roll over", "roll"], ["⚡", "Zoomies", "zoomies"], ["👆", "Chase my finger", "chase"], ["🧶", "Play with yarn", "yarn"],
      ["🙋", "Come here", "come"], ["🧗", "Climb", "climb"], m.other ? ["💞", "Visit the other cat", "visit"] : null, ["🙈", "Hide for a bit", "hide"],
    ].filter(Boolean).map(([i, l, k]) => {
      if (k) return cmd(i, l, k);
      const b = cmd(i, l, "");
      b.onclick = (e) => { e.stopPropagation(); feed(); };
      return b;
    }));
  };
  const feed = () => {
    const foods = el("div", "cat-cmds");
    foods.append(...[["🐟", "Fish"], ["🥛", "Milk"], ["🍗", "Chicken"], ["🍪", "Cookie"], ["🍰", "Cake"], ["🍣", "Sushi"]].map(([e, l]) => cmd(e, l, `feed:${e}`)));
    card.replaceChildren(el("h3", null, `Feed ${m.name}`), foods);
  };
  main();
  card.onclick = (e) => e.stopPropagation();
  wrap.onclick = () => Native.cmd("close");
  wrap.append(card);
  document.body.append(wrap);
}
