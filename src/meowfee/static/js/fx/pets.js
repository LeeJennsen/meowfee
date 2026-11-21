// fx/pets — the little animals that live on the screen: 8 species, each with its
// own looks (coats) and voice, plus accessories and outfits that fit all of them.
// Every sprite shares one skeleton (same body, head, legs and class names), so the
// walking, sleeping, climbing and throwing animations work for every animal.

// ── species & their looks ───────────────────────────────────────────────────
// fur, line (outline), patch / patch2 (markings), eye, ear (inner ear), muzzle,
// belly, leg, tip (tail tip); flags: stripes, spots, points (dark ears/face/legs),
// mask (husky / panda eye patches), cheeks.
const C = (name, fur, line, more = {}) => ({ name, fur, line, eye: "#4a2a35", ear: "#ffb3c8", ...more });
export const SPECIES = {
  cat: { name: "Cat", icon: "🐱", coats: {
    white: C("Snow", "#ffffff", "#e9b5c6"),
    caramel: C("Caramel", "#f6c690", "#d29a60", { patch: "#e7a25c" }),
    black: C("Midnight", "#3c3137", "#251d21", { eye: "#ffd36b" }),
    grey: C("Cloud", "#cdc6d4", "#9d95a7", { patch: "#aaa1b5" }),
    calico: C("Calico", "#ffffff", "#e2b49a", { patch: "#f2a65a", patch2: "#4d3c40" }),
    tabby: C("Tiger", "#f2a65a", "#c9773a", { patch: "#c9773a", stripes: true }),
    greytabby: C("Smokey", "#b9b4bd", "#7d7682", { patch: "#7d7682", stripes: true }),
    tuxedo: C("Tux", "#2f2a2e", "#1c181b", { belly: "#ffffff", muzzle: "#ffffff", eye: "#9ee07a" }),
    siamese: C("Mochi", "#f4e6d4", "#b89a7c", { points: "#6b4a3a", eye: "#4f8fe0" }),
    tortie: C("Toffee", "#5a3d33", "#3a2621", { patch: "#e08a3c", patch2: "#2b1d19", eye: "#ffcf5a" }),
    cream: C("Butter", "#fbe7c6", "#e0c08f", { patch: "#f3d29b" }),
    sphynx: C("Peach", "#f3c9b8", "#d69c88", { ear: "#e89a8f", eye: "#6dbb88" }),
    sakura: C("Sakura", "#ffd6e5", "#eaa1bd", { patch: "#ffb7d0", eye: "#8a4a6b" }),
    galaxy: C("Nova", "#5b4b8a", "#3b2f66", { patch: "#8f7dd6", spots: true, eye: "#ffe680" }),
  } },
  dog: { name: "Dog", icon: "🐶", coats: {
    shiba: C("Shiba", "#e9a35a", "#b8743a", { muzzle: "#fff6ea", belly: "#fff6ea", ear: "#f6c99b" }),
    golden: C("Goldie", "#e8bd6c", "#bf9244", { muzzle: "#f5dca5", ear: "#d9a54f" }),
    husky: C("Husky", "#8d929c", "#5f646d", { muzzle: "#ffffff", belly: "#ffffff", mask: "#ffffff", eye: "#5fb2ff", ear: "#c7cad1" }),
    corgi: C("Corgi", "#e8954a", "#b86a28", { muzzle: "#ffffff", belly: "#ffffff", ear: "#f6c08d" }),
    dalmatian: C("Dotty", "#ffffff", "#bdbdbd", { patch: "#2b2b2b", spots: true, ear: "#2b2b2b" }),
    lab: C("Shadow", "#3a3335", "#221d1f", { ear: "#2a2426", eye: "#c98a3c" }),
    pug: C("Pug", "#e6cfa8", "#b99b6f", { muzzle: "#3a2f2b", ear: "#3a2f2b" }),
    beagle: C("Biscuit", "#ffffff", "#c9a27c", { patch: "#b8742f", patch2: "#3d2c22", ear: "#b8742f", muzzle: "#ffffff" }),
    poodle: C("Fluffy", "#f6eadb", "#d2bfa5", { ear: "#efdcc5" }),
  } },
  bear: { name: "Bear", icon: "🐻", coats: {
    brown: C("Cocoa", "#9a6a4a", "#6c452d", { muzzle: "#d9b48f", ear: "#c48e66" }),
    honey: C("Honey", "#e3a85b", "#b77b33", { muzzle: "#f6d9a8", ear: "#f0c27d" }),
    polar: C("Polar", "#fbfbf8", "#c9cdd2", { muzzle: "#ffffff", ear: "#e6e9ec", eye: "#2c2c2c" }),
    moon: C("Moon", "#2f2a2b", "#1a1617", { muzzle: "#8a7663", belly: "#f4ead8", ear: "#4a4243", eye: "#c8a76b" }),
    teddy: C("Teddy", "#f2c2cf", "#d88ea3", { muzzle: "#ffe7ee", ear: "#ffd0dc" }),
    grizzly: C("Grizzly", "#7b5a43", "#4f3828", { muzzle: "#b89377", ear: "#a3805f", patch: "#9a7a5f" }),
  } },
  bunny: { name: "Bunny", icon: "🐰", coats: {
    white: C("Cotton", "#ffffff", "#e3b9c9"),
    grey: C("Dusty", "#c6c1c8", "#948e98", { muzzle: "#ece9ee" }),
    brown: C("Cinnamon", "#b98a63", "#8a6142", { muzzle: "#e7cfb7" }),
    dutch: C("Oreo", "#ffffff", "#c9c2c6", { points: "#3d3537" }),
    cream: C("Custard", "#f8e7c9", "#ddc59a"),
    sakura: C("Blossom", "#ffd9e6", "#eba6bf", { eye: "#8a4a6b" }),
  } },
  panda: { name: "Panda", icon: "🐼", coats: {
    classic: C("Bao", "#ffffff", "#c8c8c8", { mask: "#2b2b2b", ear: "#2b2b2b", leg: "#2b2b2b", eye: "#ffffff" }),
    brown: C("Qinling", "#f4ece4", "#c9b8a8", { mask: "#6b4c3b", ear: "#6b4c3b", leg: "#6b4c3b", eye: "#ffffff" }),
    red: C("Ember", "#c4562a", "#8c3a1a", { muzzle: "#ffffff", ear: "#ffffff", leg: "#3b2420", stripes: true, patch: "#8c3a1a", eye: "#2b2b2b" }),
  } },
  fox: { name: "Fox", icon: "🦊", coats: {
    red: C("Rusty", "#e8763a", "#b4521f", { muzzle: "#ffffff", belly: "#ffffff", tip: "#ffffff", ear: "#3a2a24", leg: "#3a2a24" }),
    arctic: C("Frost", "#ffffff", "#c9d3dc", { tip: "#eef3f7", ear: "#dfe6ec", eye: "#3a4a5a" }),
    fennec: C("Sandy", "#f1d3a1", "#c9a46b", { muzzle: "#fff7ea", ear: "#f6c2a8", tip: "#3a2a24" }),
    silver: C("Silver", "#4a4a52", "#2c2c33", { muzzle: "#d9d9de", tip: "#ffffff", ear: "#2c2c33", eye: "#ffcf5a" }),
  } },
  hamster: { name: "Hamster", icon: "🐹", coats: {
    golden: C("Nugget", "#f0b46a", "#c4853c", { belly: "#fff3e0", cheeks: "#fff3e0" }),
    white: C("Snowball", "#ffffff", "#e3c9cf", { cheeks: "#ffe9ef", eye: "#c2364f" }),
    grey: C("Pebble", "#b8b4b0", "#88837e", { belly: "#f3f1ee", cheeks: "#f3f1ee" }),
    dark: C("Bean", "#5a4a42", "#3a2f2a", { belly: "#d9cbbf", cheeks: "#d9cbbf" }),
    calico: C("Patch", "#ffffff", "#d6b39a", { patch: "#e69a4c", patch2: "#5a4a42", cheeks: "#ffffff" }),
  } },
  penguin: { name: "Penguin", icon: "🐧", coats: {
    emperor: C("Pingu", "#2e3440", "#1b1f27", { belly: "#ffffff", muzzle: "#ffffff", cheeks: "#ffc94a", beak: "#f08a24", eye: "#1b1f27" }),
    blue: C("Blueberry", "#4a73a8", "#2d4d78", { belly: "#ffffff", muzzle: "#ffffff", beak: "#3a3a3a", eye: "#1b1f27" }),
    gentoo: C("Gentoo", "#2a2f38", "#15181e", { belly: "#ffffff", muzzle: "#ffffff", beak: "#ff6a2b", patch: "#ffffff", eye: "#1b1f27" }),
    pink: C("Bubblegum", "#f29ab8", "#c86a8c", { belly: "#ffffff", muzzle: "#ffffff", beak: "#ffb347", eye: "#5a2a3b" }),
  } },
};
export const speciesOf = (k) => SPECIES[k] || SPECIES.cat;
export const coatOf = (species, k) => { const sp = speciesOf(species); return sp.coats[k] || Object.values(sp.coats)[0]; };
export const firstCoat = (species) => Object.keys(speciesOf(species).coats)[0];

// ── accessories (head) and outfits (body): one set for every animal ─────────
export const ACCESSORIES = {
  none: "No accessory", bow: "Bow", bell: "Bell collar", flower: "Flower", scarf: "Scarf", beret: "Beret", crown: "Crown",
  glasses: "Round glasses", shades: "Sunglasses", headphones: "Headphones", party: "Party hat", bandana: "Bandana", halo: "Halo", songkok: "Songkok",
};
export const OUTFITS = {
  none: "No outfit", tee: "T-shirt", hoodie: "Hoodie", sweater: "Striped sweater", raincoat: "Raincoat", dress: "Dress", kimono: "Kimono",
  cape: "Hero cape", sailor: "Sailor suit", baju: "Baju Melayu", overalls: "Overalls", pajamas: "Pajamas", tuxedo: "Tuxedo", santa: "Santa suit",
};
const A = "fill:var(--me)", A2 = "fill:var(--you)";
const ACC_SVG = {
  bow: `<g class="acc"><path d="M50 9l-5-4v8z" style="${A}"/><path d="M50 9l5-4v8z" style="${A}"/><circle cx="50" cy="9" r="1.8" style="${A2}"/></g>`,
  bell: `<g class="acc"><path d="M36 33q11 6 22 0" fill="none" stroke-width="3" stroke-linecap="round" style="stroke:var(--me)"/><circle cx="47" cy="37" r="2.6" fill="#f2cc6b" stroke="#c99a35" stroke-width=".8"/></g>`,
  flower: `<g class="acc">${[0, 72, 144, 216, 288].map((a) => `<circle cx="${(39 + 3 * Math.cos(a * Math.PI / 180)).toFixed(1)}" cy="${(12 + 3 * Math.sin(a * Math.PI / 180)).toFixed(1)}" r="2.3" style="${A}"/>`).join("")}<circle cx="39" cy="12" r="1.6" fill="#f2cc6b"/></g>`,
  scarf: `<g class="acc"><path d="M35 32q12 7 24-1l1 4q-12 8-26 1z" style="${A}"/><path d="M39 35l-3 9 5-1 1-7z" style="${A2}"/></g>`,
  beret: `<g class="acc"><ellipse cx="46" cy="12" rx="11" ry="4.5" style="${A}"/><circle cx="46" cy="7.5" r="1.6" style="${A}"/></g>`,
  crown: `<g class="acc"><path d="M39 13l1-8 4 4 3-6 3 6 4-4 1 8z" fill="#f6cf52" stroke="#c99a35" stroke-width=".8"/><circle cx="47" cy="9" r="1.2" style="${A}"/></g>`,
  glasses: `<g class="acc" fill="none" stroke="#3b2f33" stroke-width="1.2"><circle cx="42.5" cy="24" r="3.6"/><circle cx="52" cy="24" r="3.6"/><path d="M46 24h2.5"/></g>`,
  shades: `<g class="acc"><path d="M38.5 21.5h8l-.6 4.4q-3.6 2-6.8 0zM48 21.5h8l-.6 4.4q-3.6 2-6.8 0z" fill="#1d1d24"/><path d="M46.5 22.5h1.5" stroke="#1d1d24" stroke-width="1.2"/></g>`,
  headphones: `<g class="acc"><path d="M35 23a12 12 0 0 1 24 0" fill="none" stroke-width="2.6" style="stroke:var(--me)"/><rect x="32.5" y="21" width="5" height="8" rx="2.5" style="${A2}"/><rect x="56.5" y="21" width="5" height="8" rx="2.5" style="${A2}"/></g>`,
  party: `<g class="acc"><path d="M42 12l5-12 5 12z" style="${A}"/><circle cx="47" cy="0" r="1.8" style="${A2}"/><path d="M43.5 8l7-1M44.6 4.5l4.8-.7" stroke="#fff" stroke-width=".9"/></g>`,
  bandana: `<g class="acc"><path d="M35 17q12-8 24 0l-1 3q-11-6-22 0z" style="${A}"/><path d="M58 18l4 3-4 1z" style="${A}"/><circle cx="44" cy="15" r=".7" fill="#fff"/><circle cx="50" cy="14.5" r=".7" fill="#fff"/></g>`,
  halo: `<g class="acc"><ellipse cx="47" cy="4" rx="8" ry="2.4" fill="none" stroke="#f6cf52" stroke-width="1.8"/></g>`,
  songkok: `<g class="acc"><path d="M38 13l1-6h16l1 6z" fill="#1f1f24"/><path d="M38 12h18" stroke="#c99a35" stroke-width=".8"/></g>`,
};
/** An accessory's drawing, in the sprite's coordinates (head at 47,24, r13). */
export const accSVG = (k) => ACC_SVG[k] || "";
// Outfits are clipped to the body (cx30 cy39 rx17 ry11); the cape sits behind it.
export function outfitSVG(k, id) {
  const clip = `clip-path="url(#body-${id})"`, M = "var(--me)", Y = "var(--you)";
  const o = {
    tee: `<rect x="12" y="27" width="40" height="13" fill="${M}" ${clip}/><path d="M38 32q4 2 8 0" stroke="#fff" stroke-width="1.2" fill="none" opacity=".8"/>`,
    hoodie: `<rect x="12" y="27" width="40" height="24" fill="${M}" ${clip}/><path d="M24 44h12" stroke="#fff" stroke-width="1.2" opacity=".7"/><path d="M37 30q-3 6 0 10" stroke="${Y}" stroke-width="1.4" fill="none"/>`,
    sweater: `<rect x="12" y="27" width="40" height="22" fill="${M}" ${clip}/>${[33, 38, 43].map((y) => `<rect x="12" y="${y}" width="40" height="2.2" fill="#fff" opacity=".85" ${clip}/>`).join("")}`,
    raincoat: `<rect x="12" y="27" width="40" height="26" fill="#f6cf3a" ${clip}/><path d="M30 29v20" stroke="#c99a1a" stroke-width="1"/><circle cx="32" cy="35" r=".9" fill="#c99a1a"/><circle cx="32" cy="41" r=".9" fill="#c99a1a"/>`,
    dress: `<rect x="12" y="27" width="40" height="11" fill="${M}" ${clip}/><path d="M13 38q17 8 34 0l3 8q-20 7-40 0z" fill="${M}" opacity=".95"/><path d="M14 38q16 6 32 0" stroke="#fff" stroke-width="1.1" fill="none" stroke-dasharray="2 2"/>`,
    kimono: `<rect x="12" y="27" width="40" height="26" fill="${M}" ${clip}/><path d="M32 28l6 12M38 28l-6 12" stroke="#fff" stroke-width="1.6"/><rect x="12" y="38" width="40" height="4" fill="${Y}" ${clip}/>${[18, 26, 44].map((x) => `<circle cx="${x}" cy="33" r="1.2" fill="#fff" opacity=".8" ${clip}/>`).join("")}`,
    cape: "",
    sailor: `<rect x="12" y="27" width="40" height="24" fill="#ffffff" ${clip}/><path d="M30 28l7 8 7-8" fill="#2f5aa8"/><path d="M36 36l1 4 1-4z" fill="#e34b5b"/><rect x="12" y="45" width="40" height="2" fill="#2f5aa8" ${clip}/>`,
    baju: `<rect x="12" y="27" width="40" height="26" fill="${M}" ${clip}/><rect x="12" y="42" width="40" height="6" fill="${Y}" ${clip}/>${[0, 1, 2, 3, 4].map((i) => `<path d="M${15 + i * 7} 42l3 6" stroke="#fff" stroke-width=".8" opacity=".7"/>`).join("")}<circle cx="37" cy="31" r=".8" fill="#f6cf52"/><circle cx="37" cy="34" r=".8" fill="#f6cf52"/>`,
    overalls: `<rect x="12" y="36" width="40" height="16" fill="#4f74b3" ${clip}/><rect x="25" y="30" width="12" height="8" fill="#4f74b3"/><path d="M26 30l-3-3M36 30l3-3" stroke="#4f74b3" stroke-width="2"/><circle cx="27" cy="31" r=".9" fill="#f6cf52"/><circle cx="35" cy="31" r=".9" fill="#f6cf52"/>`,
    pajamas: `<rect x="12" y="27" width="40" height="26" fill="#cfe6ff" ${clip}/>${[[18, 32], [26, 38], [34, 33], [42, 40], [22, 45], [38, 46]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.3" fill="${M}" ${clip}/>`).join("")}`,
    tuxedo: `<rect x="12" y="27" width="40" height="26" fill="#1f1f26" ${clip}/><path d="M33 28l4 12 4-12z" fill="#ffffff"/><path d="M34 29.5l3 1.5 3-1.5-3 3z" fill="#e34b5b"/>`,
    santa: `<rect x="12" y="27" width="40" height="26" fill="#d63b3b" ${clip}/><rect x="12" y="40" width="40" height="3.5" fill="#2b2b2b" ${clip}/><rect x="28" y="39.5" width="5" height="4.5" fill="#f6cf52"/><rect x="12" y="49" width="40" height="3" fill="#ffffff" ${clip}/>`,
  };
  return o[k] || "";
}
const CAPE = `<path class="cape" d="M38 30 C20 28 8 38 6 50 L20 46 L26 52 L34 42 Z" style="fill:var(--me)" opacity=".95"/>`;

// ── drawing ─────────────────────────────────────────────────────────────────
let uid = 0;
export function petSVG(species = "cat", coatKey, acc = "none", outfit = "none") {
  const sp = species in SPECIES ? species : "cat";
  const c = coatOf(sp, coatKey), id = `p${++uid}`;
  const s = `stroke="${c.line}" stroke-width="1.6"`;
  const leg = c.leg || c.points || c.fur;
  const isPeng = sp === "penguin";
  // tail
  const tails = {
    cat: `<path class="tail" d="M15 40 C4 37 3 24 9 18" fill="none" stroke="${c.line}" stroke-width="7" stroke-linecap="round"/><path class="tail" d="M15 40 C4 37 3 24 9 18" fill="none" stroke="${c.points || c.fur}" stroke-width="4.4" stroke-linecap="round"/>`,
    dog: `<path class="tail" d="M15 38 C7 35 6 27 11 22" fill="none" stroke="${c.line}" stroke-width="7.5" stroke-linecap="round"/><path class="tail" d="M15 38 C7 35 6 27 11 22" fill="none" stroke="${c.fur}" stroke-width="5" stroke-linecap="round"/>`,
    bear: `<circle class="tail" cx="13" cy="36" r="4" fill="${c.fur}" ${s}/>`,
    panda: `<circle class="tail" cx="13" cy="36" r="4" fill="${c.leg || c.fur}" ${s}/>`,
    bunny: `<circle class="tail" cx="12.5" cy="36" r="5.5" fill="#ffffff" ${s}/>`,
    hamster: `<circle class="tail" cx="13.5" cy="38" r="2.5" fill="${c.fur}" ${s}/>`,
    penguin: `<path class="tail" d="M14 46l-5 3 6 1z" fill="${c.fur}" ${s}/>`,
    fox: `<path class="tail" d="M16 40 C2 42 -2 26 8 18 C9 26 12 32 18 34 Z" fill="${c.fur}" ${s}/><path class="tail" d="M8 18 C5 21 4 24 5 27 C7 24 9 21 8 18 Z" fill="${c.tip || "#fff"}"/>`,
  };
  if (sp === "panda" && c.stripes) tails.panda = `<path class="tail" d="M16 40 C4 40 2 28 9 20" fill="none" stroke="${c.line}" stroke-width="8" stroke-linecap="round"/><path class="tail" d="M16 40 C4 40 2 28 9 20" fill="none" stroke="${c.fur}" stroke-width="5.6" stroke-linecap="round" stroke-dasharray="3 3"/>`;
  // ears (behind the head)
  const earFill = c.points || c.fur;
  const ears = {
    cat: `<path d="M36 15 L38 3 L46 11 Z" fill="${earFill}" ${s} stroke-linejoin="round"/><path d="M50 11 L58 3 L59 16 Z" fill="${earFill}" ${s} stroke-linejoin="round"/>`,
    fox: `<path d="M35 16 L35 -1 L46 10 Z" fill="${c.fur}" ${s} stroke-linejoin="round"/><path d="M49 10 L60 -1 L60 16 Z" fill="${c.fur}" ${s} stroke-linejoin="round"/>`,
    dog: "",
    bear: `<circle cx="38" cy="13" r="5" fill="${c.fur}" ${s}/><circle cx="56" cy="13" r="5" fill="${c.fur}" ${s}/>`,
    panda: `<circle cx="38" cy="13" r="5" fill="${c.ear}" ${s}/><circle cx="56" cy="13" r="5" fill="${c.ear}" ${s}/>`,
    hamster: `<circle cx="38" cy="14" r="3.6" fill="${c.fur}" ${s}/><circle cx="56" cy="14" r="3.6" fill="${c.fur}" ${s}/>`,
    bunny: `<ellipse cx="41" cy="3" rx="3.6" ry="11" fill="${earFill}" ${s} transform="rotate(-10 41 3)"/><ellipse cx="53" cy="2" rx="3.6" ry="11" fill="${earFill}" ${s} transform="rotate(12 53 2)"/>`,
    penguin: "",
  };
  const innerEars = {
    cat: `<path d="M38.5 8 L40 13 L43 11 Z" fill="${c.ear}"/><path d="M53 11 L56.5 7 L57 13 Z" fill="${c.ear}"/>`,
    fox: `<path d="M37 5 L37.5 12 L43 10 Z" fill="${c.ear}"/><path d="M52 10 L58 4 L58 12 Z" fill="${c.ear}"/>`,
    bear: `<circle cx="38" cy="13" r="2.4" fill="${c.ear}"/><circle cx="56" cy="13" r="2.4" fill="${c.ear}"/>`,
    hamster: `<circle cx="38" cy="14" r="1.8" fill="#ffb3c8"/><circle cx="56" cy="14" r="1.8" fill="#ffb3c8"/>`,
    bunny: `<ellipse cx="41" cy="4" rx="1.6" ry="8" fill="#ffb3c8" transform="rotate(-10 41 4)"/><ellipse cx="53" cy="3" rx="1.6" ry="8" fill="#ffb3c8" transform="rotate(12 53 3)"/>`,
  };
  // floppy dog ears go over the head
  const dogEars = sp === "dog" ? `<ellipse cx="35.5" cy="22" rx="4.6" ry="9.5" fill="${c.ear}" ${s} transform="rotate(18 35.5 22)"/><ellipse cx="58.5" cy="22" rx="4.6" ry="9.5" fill="${c.ear}" ${s} transform="rotate(-18 58.5 22)"/>` : "";
  // markings
  const stripes = c.stripes ? `<g stroke="${c.patch}" stroke-width="1.6" stroke-linecap="round" opacity=".85"><path d="M43 12v4M47 11v5M51 12v4"/><path d="M22 31l2 6M28 29l1 6M34 30l0 6" /></g>` : "";
  const spots = c.spots ? `<g fill="${c.patch}"><circle cx="22" cy="36" r="2.2"/><circle cx="31" cy="33" r="1.6"/><circle cx="36" cy="42" r="2"/><circle cx="25" cy="44" r="1.4"/><circle cx="53" cy="17" r="1.6"/><circle cx="40" cy="19" r="1.2"/></g>` : "";
  const patch = c.patch && !c.stripes && !c.spots ? `<path d="M22 30c5-4 12-4 16 1-4 5-11 6-16-1z" fill="${c.patch}"/>` : "";
  const patch2 = c.patch2 ? `<path d="M41 13l5 6-6 2z" fill="${c.patch2}"/><circle cx="24" cy="40" r="4" fill="${c.patch2}"/>` : "";
  const belly = c.belly ? `<ellipse cx="34" cy="42" rx="9" ry="6" fill="${c.belly}" ${isPeng ? "" : 'opacity=".95"'}/>` : "";
  const mask = c.mask ? (sp === "panda"
    ? `<ellipse cx="42" cy="24.5" rx="3.6" ry="4.6" fill="${c.mask}" transform="rotate(20 42 24.5)"/><ellipse cx="52.5" cy="24.5" rx="3.6" ry="4.6" fill="${c.mask}" transform="rotate(-20 52.5 24.5)"/>`
    : `<path d="M37 26q10-7 20 0q-2 10-10 11q-8-1-10-11z" fill="${c.mask}"/>`) : "";
  const pointsFace = c.points && sp === "cat" ? `<ellipse cx="47" cy="28" rx="7" ry="5.5" fill="${c.points}" opacity=".75"/>` : "";
  const pengFace = isPeng ? `<path d="M37 22q10-10 20 0q1 9-10 13q-11-4-10-13z" fill="${c.muzzle}"/>` : "";
  const muzzle = c.muzzle && ["dog", "bear", "fox", "bunny"].includes(sp) ? `<ellipse cx="47" cy="29.5" rx="${sp === "fox" ? 5.5 : 6.5}" ry="4.6" fill="${c.muzzle}"/>`
    : c.muzzle && sp === "cat" ? `<ellipse cx="47" cy="29" rx="6" ry="4.4" fill="${c.muzzle}"/>` : "";
  const cheeks = c.cheeks ? (isPeng ? `<ellipse cx="38" cy="25" rx="2.2" ry="3" fill="${c.cheeks}"/><ellipse cx="56" cy="25" rx="2.2" ry="3" fill="${c.cheeks}"/>`
    : `<circle cx="39" cy="29" r="4.6" fill="${c.cheeks}" ${s}/><circle cx="55" cy="29" r="4.6" fill="${c.cheeks}" ${s}/>`) : "";
  const blush = isPeng || sp === "hamster" ? "" : `<circle cx="39.5" cy="29" r="2.6" fill="#ffb3c8" opacity=".7"/><circle cx="55" cy="29" r="2.6" fill="#ffb3c8" opacity=".7"/>`;
  // nose & mouth
  const nose = {
    cat: `<path d="M45 28.5q1.2 1.4 2.3 0q1.1 1.4 2.3 0" fill="none" stroke="${c.eye === "#ffffff" ? "#2b2b2b" : c.eye}" stroke-width="1.2" stroke-linecap="round"/>`,
    dog: `<ellipse cx="47" cy="27.6" rx="2.4" ry="1.7" fill="#2b2326"/><path d="M47 29.3v1.4M45 31q2 1.4 4 0" stroke="#2b2326" stroke-width="1" fill="none" stroke-linecap="round"/><path class="tongue" d="M46.2 31.2q.8 2.6 1.6 0z" fill="#ff8aa3"/>`,
    bear: `<ellipse cx="47" cy="27.8" rx="2.2" ry="1.6" fill="#2b2326"/><path d="M45.2 30.4q1.8 1.3 3.6 0" stroke="#2b2326" stroke-width="1" fill="none" stroke-linecap="round"/>`,
    panda: `<ellipse cx="47" cy="28" rx="2" ry="1.4" fill="#2b2326"/><path d="M45.3 30.2q1.7 1.2 3.4 0" stroke="#2b2326" stroke-width="1" fill="none" stroke-linecap="round"/>`,
    fox: `<ellipse cx="47" cy="28.6" rx="1.8" ry="1.3" fill="#2b2326"/><path d="M45.5 30.6q1.5 1 3 0" stroke="#2b2326" stroke-width=".9" fill="none" stroke-linecap="round"/>`,
    bunny: `<path d="M46 27.6h2l-1 1.2z" fill="#ff8aa3"/><path d="M47 28.8v1M45.4 30.4q1.6 1 3.2 0" stroke="#8a5a6b" stroke-width=".9" fill="none" stroke-linecap="round"/>`,
    hamster: `<path d="M46.2 27.6h1.6l-.8 1z" fill="#ff8aa3"/><path d="M45.6 29.6q1.4 1 2.8 0" stroke="#5a3a3a" stroke-width=".9" fill="none" stroke-linecap="round"/>`,
    penguin: `<path d="M44.5 27.5 L49.5 27.5 L47 31.5 Z" fill="${c.beak || "#f08a24"}" stroke="${c.line}" stroke-width=".6"/>`,
  };
  const eyeCol = c.eye === "#ffffff" ? "#2b2b2b" : c.eye;
  const eyes = `<g class="eye-open" fill="${eyeCol}"><ellipse cx="42.5" cy="24" rx="2" ry="2.6"/><ellipse cx="52" cy="24" rx="2" ry="2.6"/>
        <circle cx="43.2" cy="23" r=".7" fill="#fff"/><circle cx="52.7" cy="23" r=".7" fill="#fff"/></g>
      <g class="eye-closed" fill="none" stroke="${eyeCol}" stroke-width="1.6" stroke-linecap="round"><path d="M40.5 24.5q2 1.8 4 0"/><path d="M50 24.5q2 1.8 4 0"/></g>`;
  const pointsLegs = c.points ? c.points : leg;
  return `<svg viewBox="0 0 64 56" aria-hidden="true">
    <defs><clipPath id="body-${id}"><ellipse cx="30" cy="39" rx="17" ry="11"/></clipPath></defs>
    ${outfit === "cape" ? CAPE : ""}
    ${tails[sp] || tails.cat}
    <rect class="leg back a" x="17" y="43" width="6" height="10" rx="3" fill="${pointsLegs}" ${s}/>
    <rect class="leg back b" x="24" y="43" width="6" height="10" rx="3" fill="${pointsLegs}" ${s}/>
    <g class="body-g">
      <ellipse cx="30" cy="39" rx="17" ry="11" fill="${c.fur}" ${s}/>${patch}${stripes.includes("M22") ? `<g clip-path="url(#body-${id})">${stripes}</g>` : ""}${spots}${belly}
      ${outfitSVG(outfit, id)}
      ${ears[sp] ?? ears.cat}${innerEars[sp] || ""}
      <circle cx="47" cy="24" r="13" fill="${c.fur}" ${s}/>${patch2}${pointsFace}${pengFace}${mask}${cheeks}${muzzle}
      ${eyes}
      ${blush}
      ${nose[sp] || nose.cat}
      ${dogEars}
      <rect class="paw-up" x="40" y="30" width="6" height="9" rx="3" fill="${pointsLegs}" ${s}/>
      <text class="zzz" x="56" y="6" font-size="9" font-weight="800" fill="#9b6b7d">z z</text>
      ${ACC_SVG[acc] || ""}
    </g>
    <rect class="leg front a" x="35" y="43" width="6" height="10" rx="3" fill="${pointsLegs}" ${s}/>
    <rect class="leg front b" x="42" y="43" width="6" height="10" rx="3" fill="${pointsLegs}" ${s}/>
  </svg>`;
}
