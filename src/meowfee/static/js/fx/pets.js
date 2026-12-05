// fx/pets — the little animals that live on the screen: 18 species, each with its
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
  // The newer animals borrow one of the skeletons above (base) and add their own
  // features (extra), so every animation, outfit and accessory fits them too.
  mouse: { name: "Mouse", icon: "🐭", base: "hamster", extra: ["bigears", "thintail"], coats: {
    grey: C("Squeak", "#bdb7c0", "#8a838e", { ear: "#ffc2d0", belly: "#f1eef2" }),
    white: C("Snowdrop", "#ffffff", "#d9c7cd", { ear: "#ffc2d0", eye: "#c2364f" }),
    brown: C("Pip", "#a77b58", "#76533a", { ear: "#f6c2b0", belly: "#f3e3d3" }),
  } },
  pig: { name: "Piglet", icon: "🐷", base: "bear", extra: ["snout", "curl"], coats: {
    pink: C("Peaches", "#ffc2cf", "#e08aa0", { ear: "#ff9fb5" }),
    spotted: C("Domino", "#ffd6de", "#d8a0ae", { patch: "#5a4048", spots: true, ear: "#ff9fb5" }),
    black: C("Truffle", "#4a3c40", "#2b2125", { ear: "#7a5a62", belly: "#ffc2cf" }),
  } },
  frog: { name: "Frog", icon: "🐸", base: "hamster", extra: ["noears", "eyebumps"], coats: {
    green: C("Lily", "#8fcf7a", "#5a9a4a", { belly: "#f3f8d8", eye: "#2b2b2b" }),
    tree: C("Treetop", "#6fd08a", "#3f9a5a", { belly: "#e8f6c8", eye: "#e34b3b" }),
    dart: C("Berry", "#4a8fe0", "#2a5fa8", { patch: "#1b1f27", spots: true, belly: "#9fd0ff" }),
    pink: C("Bubble", "#ffb3c8", "#e08aa0", { belly: "#ffffff" }),
  } },
  tiger: { name: "Tiger", icon: "🐯", base: "cat", coats: {
    bengal: C("Bengal", "#f2a03d", "#b4651f", { patch: "#3a2a24", stripes: true, belly: "#fff6ea", muzzle: "#fff6ea" }),
    white: C("Snow tiger", "#f7f3ee", "#c9c2bb", { patch: "#3a3a40", stripes: true, eye: "#5fb2ff" }),
    golden: C("Golden", "#f6cf8a", "#d1a050", { patch: "#d98a3a", stripes: true, muzzle: "#fff6ea" }),
  } },
  raccoon: { name: "Raccoon", icon: "🦝", base: "cat", extra: ["bandit", "rings"], coats: {
    grey: C("Bandit", "#9a959c", "#5f5a62", { mask: "#2b2b30", patch: "#3a363c", muzzle: "#ffffff", belly: "#d8d4da" }),
    rusty: C("Rusty", "#b98a6a", "#7d5a40", { mask: "#3a2a24", patch: "#4a3428", muzzle: "#ffffff" }),
  } },
  koala: { name: "Koala", icon: "🐨", base: "bear", extra: ["bigears", "bignose"], coats: {
    grey: C("Eucalyptus", "#a9a6ad", "#77737b", { ear: "#f4f1f6", muzzle: "#e8e5ea", belly: "#ffffff" }),
    brown: C("Wattle", "#a08670", "#6e5848", { ear: "#efe2d4", belly: "#f6ece2" }),
    pink: C("Blossom", "#e9c3cf", "#c3909f", { ear: "#ffffff", belly: "#ffffff" }),
  } },
  owl: { name: "Owl", icon: "🦉", base: "penguin", extra: ["tufts"], coats: {
    brown: C("Hoot", "#a87a52", "#74502f", { belly: "#f3e3cc", muzzle: "#f3e3cc", beak: "#f2b84a", eye: "#2b2b2b" }),
    snowy: C("Snowy", "#ffffff", "#c9cdd2", { belly: "#ffffff", muzzle: "#ffffff", patch: "#3a3a40", spots: true, beak: "#3a3a3a", eye: "#f2b84a" }),
    barn: C("Barney", "#e8b878", "#b88540", { belly: "#ffffff", muzzle: "#ffffff", beak: "#f2d6c0" }),
  } },
  lion: { name: "Lion", icon: "🦁", base: "cat", extra: ["mane", "tuft"], coats: {
    leo: C("Leo", "#e8b46a", "#b88540", { mane: "#a8642a", muzzle: "#fff1d8", belly: "#fff1d8", tip: "#a8642a" }),
    ivory: C("Ivory", "#f6eee0", "#cfc2ad", { mane: "#e8d9bd", tip: "#e8d9bd", eye: "#5fb2ff" }),
    shadow: C("Shadow", "#c99a5a", "#8a6436", { mane: "#3a2a24", tip: "#3a2a24" }),
  } },
  unicorn: { name: "Unicorn", icon: "🦄", base: "cat", extra: ["horn", "forelock"], coats: {
    stardust: C("Stardust", "#ffffff", "#d6c2e6", { mane: "#f29ab8", horn: "#f6cf52", ear: "#ffd0e0", eye: "#7a4ab0" }),
    rainbow: C("Rainbow", "#fdf2ff", "#d0b3e3", { mane: "#8fd3ff", horn: "#ffb3c8", eye: "#5a6ad0" }),
    midnight: C("Midnight", "#3b2f66", "#251d47", { mane: "#ff8ad8", horn: "#ffe680", eye: "#ffe680" }),
  } },
  dragon: { name: "Dragon", icon: "🐲", base: "cat", extra: ["horns", "wings"], coats: {
    ember: C("Ember", "#e86a4a", "#a8402a", { belly: "#ffd28a", horn: "#fff1d0", wing: "#ffb070" }),
    jade: C("Jade", "#5fbf8a", "#3a8a5a", { belly: "#f3f0b8", horn: "#fff8e0", wing: "#a8e6c0" }),
    frost: C("Frost", "#8fc8f0", "#5a90c0", { belly: "#ffffff", horn: "#ffffff", wing: "#d6ecff" }),
    shadow: C("Night", "#4a4058", "#2b2533", { belly: "#8a7aa0", horn: "#e8d9ff", wing: "#7a5aa8", eye: "#ffe680" }),
  } },
};
/** The skeleton an animal is drawn on (the newer animals borrow one). */
export const baseOf = (k) => SPECIES[k]?.base || (SPECIES[k] ? k : "cat");
/** An animal's own features on top of its skeleton (mane, horn, wings…). */
export const extrasOf = (k) => new Set(SPECIES[k]?.extra || []);

// ── a coat made from a photo ─────────────────────────────────────────────────
// "x:<pattern>:<fur>:<marking>:<belly>:<eyes>" (hex without #). Patterns: s solid,
// t two-tone, b tabby stripes, d spots, x tuxedo. Saved like any coat key, so
// your partner's phone and the 3D pet draw it too.
const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16), f = (v) => Math.max(0, Math.min(255, Math.round(v * k))); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => f(v).toString(16).padStart(2, "0")).join("")}`; };
export const CUSTOM_RE = /^x:([stbdx]):([0-9a-f]{6}):([0-9a-f]{6}):([0-9a-f]{6}):([0-9a-f]{6})$/;
// The animal's own feature colours (mane, horn, beak…) come from its first coat.
const KEEP = ["mane", "horn", "wing", "mask", "beak", "ear", "tip", "leg", "cheeks"];
export function customCoat(k, name = "My pet", like = {}) {
  const m = CUSTOM_RE.exec(k || "");
  if (!m) return null;
  const [, p, fur, mark, belly, eye] = m.map((x, i) => (i > 1 ? `#${x}` : x));
  const more = { eye };
  for (const f of KEEP) if (like[f]) more[f] = like[f];
  if (p === "t") more.patch = mark;
  if (p === "b") Object.assign(more, { patch: mark, stripes: true });
  if (p === "d") Object.assign(more, { patch: mark, spots: true });
  if (p === "x") Object.assign(more, { belly, muzzle: belly });
  else if (belly !== fur) more.belly = belly;
  return C(name, fur, shade(fur, 0.68), more);
}
export const makeCoat = ({ pattern = "s", fur, mark, belly, eye }) => `x:${pattern}:${[fur, mark || fur, belly || fur, eye || "#4a2a35"].map((c) => c.replace("#", "").toLowerCase()).join(":")}`;
export const speciesOf = (k) => SPECIES[k] || SPECIES.cat;
export const coatOf = (species, k) => { const sp = speciesOf(species); return sp.coats[k] || customCoat(k, sp.name, Object.values(sp.coats)[0]) || Object.values(sp.coats)[0]; };
/** Is `k` a coat this animal can wear (one of its own, or one made from a photo)? */
export const validCoat = (species, k) => !!k && (!!speciesOf(species).coats[k] || CUSTOM_RE.test(k));
export const firstCoat = (species) => Object.keys(speciesOf(species).coats)[0];

// ── accessories (head) and outfits (body): one set for every animal ─────────
export const ACCESSORIES = {
  none: "No accessory", bow: "Bow", bell: "Bell collar", flower: "Flower", scarf: "Scarf", beret: "Beret", crown: "Crown",
  glasses: "Round glasses", shades: "Sunglasses", headphones: "Headphones", party: "Party hat", bandana: "Bandana", halo: "Halo", songkok: "Songkok",
  cap: "Baseball cap", beanie: "Beanie", bowtie: "Bow tie", eyepatch: "Pirate patch", flowercrown: "Flower crown", cowboy: "Cowboy hat", chef: "Chef's hat",
  devil: "Little horns", monocle: "Monocle", tophat: "Top hat", grad: "Graduation cap", witch: "Witch hat", pearls: "Pearl necklace", tiara: "Tiara",
  santahat: "Santa hat", lantern: "Red lantern", sakura: "Sakura blossom", pumpkin: "Pumpkin cap", ketupat: "Ketupat charm",
};
export const OUTFITS = {
  none: "No outfit", tee: "T-shirt", hoodie: "Hoodie", sweater: "Striped sweater", raincoat: "Raincoat", dress: "Dress", kimono: "Kimono",
  cape: "Hero cape", sailor: "Sailor suit", baju: "Baju Melayu", overalls: "Overalls", pajamas: "Pajamas", tuxedo: "Tuxedo", santa: "Santa suit",
  jersey: "Sports jersey", apron: "Apron", tutu: "Tutu", hawaiian: "Hawaiian shirt", labcoat: "Lab coat", puffer: "Puffer jacket", bee: "Bee costume",
  jacket: "Leather jacket", ninja: "Ninja suit", cheongsam: "Cheongsam", wizard: "Wizard robe", gown: "Ball gown", armor: "Knight armour", astronaut: "Space suit",
  wintercozy: "Winter cozy knit", tangsuit: "Tang suit", bajumelayu: "Baju Melayu & sampin", yukata: "Sakura yukata", vampire: "Vampire cloak",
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
  cap: `<g class="acc"><path d="M36 14q11-11 22 0z" style="${A}"/><path d="M56 13q5 0 8 2.2l-8 .4z" style="${A2}"/><circle cx="47" cy="5.5" r="1" style="${A2}"/></g>`,
  beanie: `<g class="acc"><path d="M35.5 16q11.5-15 23 0z" style="${A}"/><rect x="35" y="14" width="24" height="3.2" rx="1.6" style="${A2}"/><circle cx="47" cy="4.3" r="2.3" style="${A2}"/></g>`,
  bowtie: `<g class="acc"><path d="M47 36l-5.5-3.2v6.4zM47 36l5.5-3.2v6.4z" style="${A}"/><circle cx="47" cy="36" r="1.4" style="${A2}"/></g>`,
  eyepatch: `<g class="acc"><path d="M35.5 17.5l21 11" stroke="#1d1d24" stroke-width=".9"/><ellipse cx="52" cy="24" rx="3.7" ry="3.3" fill="#1d1d24"/></g>`,
  flowercrown: `<g class="acc"><path d="M35 15.5q12-9 24 0" stroke="#5a9f6e" stroke-width="1.5" fill="none"/>${[[37, 14, A], [41.5, 11.5, A2], [47, 10.5, A], [52.5, 11.5, A2], [57, 14, A]].map(([x, y, st]) => `<circle cx="${x}" cy="${y}" r="2" style="${st}"/><circle cx="${x}" cy="${y}" r=".7" fill="#f6cf52"/>`).join("")}</g>`,
  cowboy: `<g class="acc"><ellipse cx="47" cy="12.5" rx="15" ry="3" fill="#b8742f"/><path d="M40 12q0-9 7-9t7 9z" fill="#c98a3c"/><path d="M40.3 10.2h13.4" stroke-width="1.5" style="stroke:var(--me)"/></g>`,
  chef: `<g class="acc" fill="#fff" stroke="#d9d4cf" stroke-width=".6"><rect x="40.5" y="6.5" width="13" height="6.5"/><circle cx="42.5" cy="5.5" r="3.4"/><circle cx="47" cy="3.8" r="3.9"/><circle cx="51.5" cy="5.5" r="3.4"/></g>`,
  devil: `<g class="acc"><path d="M39.5 13.5l-2.5-8 5.5 5zM54.5 13.5l2.5-8-5.5 5z" fill="#e34b5b" stroke="#b5303f" stroke-width=".6"/></g>`,
  monocle: `<g class="acc"><circle cx="52" cy="24" r="3.9" fill="#fff" fill-opacity=".25" stroke="#c99a35" stroke-width="1.1"/><path d="M55.6 25.6q2 6-1 10" stroke="#c99a35" stroke-width=".6" fill="none"/></g>`,
  tophat: `<g class="acc"><ellipse cx="47" cy="12.5" rx="11" ry="2.3" fill="#1f1f26"/><rect x="41" y="0.5" width="12" height="11.5" rx="1" fill="#1f1f26"/><rect x="41" y="8.3" width="12" height="2.2" style="${A}"/></g>`,
  grad: `<g class="acc"><path d="M41 10v3.5q6 3 12 0V10" fill="#1f1f26"/><path d="M34.5 9l12.5-5 12.5 5-12.5 5z" fill="#2b2b33"/><path d="M59.5 9v6.5" stroke="#f6cf52" stroke-width=".9"/><circle cx="59.5" cy="16" r="1.1" fill="#f6cf52"/></g>`,
  witch: `<g class="acc"><ellipse cx="47" cy="13" rx="14" ry="2.7" fill="#3b2f55"/><path d="M40 13 51 -4 54 13z" fill="#3b2f55"/><path d="M40.8 10.8h12.6" stroke-width="1.6" style="stroke:var(--me)"/></g>`,
  pearls: `<g class="acc" fill="#fbf7f2" stroke="#d9cfc4" stroke-width=".5">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => { const a = Math.PI * (0.15 + i * 0.0875); return `<circle cx="${(47 - 11 * Math.cos(a)).toFixed(1)}" cy="${(30 + 6 * Math.sin(a)).toFixed(1)}" r="1.3"/>`; }).join("")}</g>`,
  tiara: `<g class="acc"><path d="M39 12.5l2-4 3 2.5 3-5.5 3 5.5 3-2.5 2 4z" fill="#e3e9f2" stroke="#a8b4c8" stroke-width=".7"/><circle cx="47" cy="8" r="1.3" style="${A}"/></g>`,
  // limited-time holiday pieces
  santahat: `<g class="acc"><path d="M37 14q9-15 19-3z" fill="#d63b3b"/><path d="M51 6q7-3 9 4" stroke="#d63b3b" stroke-width="3.2" fill="none" stroke-linecap="round"/><circle cx="60" cy="10.5" r="2.3" fill="#fff"/><path d="M35.5 14.5q11.5-5 23 0v3q-11.5-5-23 0z" fill="#fff"/></g>`,
  lantern: `<g class="acc"><path d="M57.5 3v4" stroke="#c99a35" stroke-width=".8"/><rect x="55.3" y="6.4" width="4.4" height="1.5" rx=".4" fill="#f6cf52"/><ellipse cx="57.5" cy="11.6" rx="4.3" ry="4.4" fill="#e8473b"/><path d="M57.5 7.4v8.4M54.6 8.6q-1.4 3 0 6M60.4 8.6q1.4 3 0 6" stroke="#b5303f" stroke-width=".5" fill="none"/><rect x="55.3" y="15.4" width="4.4" height="1.5" rx=".4" fill="#f6cf52"/><path d="M57.5 17v4" stroke="#f6cf52" stroke-width=".9"/></g>`,
  sakura: `<g class="acc">${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="${(39 + 3.2 * Math.cos(a * Math.PI / 180)).toFixed(1)}" cy="${(12 + 3.2 * Math.sin(a * Math.PI / 180)).toFixed(1)}" rx="2.4" ry="1.7" transform="rotate(${a} ${(39 + 3.2 * Math.cos(a * Math.PI / 180)).toFixed(1)} ${(12 + 3.2 * Math.sin(a * Math.PI / 180)).toFixed(1)})" fill="#ffc4d8"/>`).join("")}<circle cx="39" cy="12" r="1.3" fill="#e88aa8"/></g>`,
  pumpkin: `<g class="acc"><ellipse cx="47" cy="9" rx="7.5" ry="5" fill="#e8862e"/><path d="M44 4.5q-1.5 4.5 0 9M50 4.5q1.5 4.5 0 9M47 4v10" stroke="#c76a1c" stroke-width=".7" fill="none"/><path d="M47 4.3q0-2.4 2-3.2" stroke="#4f7a3a" stroke-width="1.6" fill="none" stroke-linecap="round"/></g>`,
  ketupat: `<g class="acc"><path d="M57 6l5 5-5 5-5-5z" fill="#7fae4a" stroke="#5a8a34" stroke-width=".6"/><path d="M54.5 8.5l5 5M59.5 8.5l-5 5" stroke="#c8d86a" stroke-width=".8"/><path d="M57 16v4" stroke="#7fae4a" stroke-width=".8"/></g>`,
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
    jersey: `<rect x="12" y="27" width="40" height="24" fill="${M}" ${clip}/><rect x="12" y="31" width="40" height="2.4" fill="#fff" ${clip}/><text x="24" y="46" font-size="8" font-weight="800" fill="#fff">7</text>`,
    apron: `<rect x="12" y="38" width="40" height="1.8" fill="${M}" ${clip}/><path d="M26 30h13v21H26z" fill="#fff" ${clip}/><path d="M26 30q6.5-4 13 0" stroke="${M}" stroke-width="1.4" fill="none"/><rect x="29" y="40" width="7" height="5" rx="1" fill="${M}" opacity=".5"/>`,
    tutu: `<rect x="12" y="27" width="40" height="11" fill="${M}" ${clip}/><path d="M12 38l4 6 4-6 4 6 4-6 4 6 4-6 4 6 4-6 4 6 4-6z" fill="${Y}" opacity=".9"/>`,
    hawaiian: `<rect x="12" y="27" width="40" height="24" fill="#2fb3a8" ${clip}/>${[[18, 33], [30, 38], [42, 32], [24, 45], [38, 46]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="${M}" ${clip}/><circle cx="${x}" cy="${y}" r=".8" fill="#fff" ${clip}/>`).join("")}`,
    labcoat: `<rect x="12" y="27" width="40" height="26" fill="#fbfbfd" ${clip}/><path d="M33 28l3 8 3-8" stroke="#c9ccd6" stroke-width="1" fill="none"/><path d="M36 36v14" stroke="#c9ccd6" stroke-width=".8"/><rect x="40" y="38" width="5" height="4" fill="none" stroke="#c9ccd6" stroke-width=".7"/><path d="M41.5 37v2" stroke="${M}" stroke-width=".8"/>`,
    puffer: `<rect x="12" y="27" width="40" height="26" fill="${M}" ${clip}/>${[32, 38, 44].map((y) => `<rect x="12" y="${y}" width="40" height="1.3" fill="#000" opacity=".12" ${clip}/>`).join("")}<path d="M34 28v22" stroke="#fff" stroke-width=".9" opacity=".7"/>`,
    bee: `<rect x="12" y="27" width="40" height="26" fill="#f6cf3a" ${clip}/>${[18, 26, 34].map((x) => `<rect x="${x}" y="27" width="4" height="26" fill="#2b2b2b" ${clip}/>`).join("")}<ellipse cx="25" cy="27" rx="5" ry="3.2" fill="#e8f4ff" opacity=".85" stroke="#bcd3e8" stroke-width=".5"/><ellipse cx="32" cy="26.5" rx="4" ry="2.8" fill="#e8f4ff" opacity=".85" stroke="#bcd3e8" stroke-width=".5"/>`,
    jacket: `<rect x="12" y="27" width="40" height="25" fill="#3a3036" ${clip}/><path d="M36 28v22" stroke="#c9c2c6" stroke-width=".8" stroke-dasharray="1 1"/><path d="M31 28l5 6 5-6" fill="none" stroke="#5a4e55" stroke-width="1.4"/>`,
    ninja: `<rect x="12" y="27" width="40" height="26" fill="#22222a" ${clip}/><rect x="12" y="39" width="40" height="3" fill="${M}" ${clip}/><path d="M33 28l4 9 4-9" fill="none" stroke="#3a3a46" stroke-width="1.2"/>`,
    cheongsam: `<rect x="12" y="27" width="40" height="26" fill="${M}" ${clip}/><path d="M34 28q2 5 7 6" stroke="${Y}" stroke-width="1.6" fill="none"/>${[31, 35, 39].map((y) => `<path d="M38 ${y}h3" stroke="#f6cf52" stroke-width="1"/>`).join("")}<circle cx="22" cy="40" r="2.5" fill="${Y}" opacity=".6" ${clip}/>`,
    wizard: `<rect x="12" y="27" width="40" height="26" fill="#4b3a8f" ${clip}/>${[[18, 34], [28, 44], [40, 35], [22, 46], [44, 45]].map(([x, y]) => `<path d="M${x} ${y - 1.6}l.6 1.1 1.2.2-.9.8.2 1.2-1.1-.6-1.1.6.2-1.2-.9-.8 1.2-.2z" fill="#f6cf52" ${clip}/>`).join("")}<rect x="12" y="40" width="40" height="1.6" fill="#f6cf52" ${clip}/>`,
    gown: `<rect x="12" y="27" width="40" height="12" fill="${M}" ${clip}/><path d="M12 38q19 9 38 0l4 11q-23 8-46 0z" fill="${M}"/><path d="M26 29l14 9" stroke="${Y}" stroke-width="2"/><path d="M13 44q19 7 38 0" stroke="#fff" stroke-width=".9" fill="none" opacity=".7"/>`,
    armor: `<rect x="12" y="27" width="40" height="26" fill="#b9c2cc" ${clip}/>${[33, 39, 45].map((y) => `<path d="M12 ${y}h40" stroke="#8a96a3" stroke-width="1" ${clip}/>`).join("")}${[[20, 36], [30, 36], [40, 36], [25, 42], [35, 42]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".8" fill="#6f7b88"/>`).join("")}<rect x="12" y="29" width="40" height="2" fill="${M}" ${clip}/>`,
    wintercozy: `<rect x="12" y="27" width="40" height="26" fill="#c8483f" ${clip}/><rect x="12" y="31" width="40" height="3" fill="#ffffff" ${clip}/><rect x="12" y="44" width="40" height="2.6" fill="#2f6b4a" ${clip}/>${[[18, 39], [28, 38], [38, 40], [46, 37]].map(([x, y]) => `<path d="M${x - 1.6} ${y}h3.2M${x} ${y - 1.6}v3.2M${x - 1.1} ${y - 1.1}l2.2 2.2M${x + 1.1} ${y - 1.1}l-2.2 2.2" stroke="#fff" stroke-width=".6" ${clip}/>`).join("")}`,
    tangsuit: `<rect x="12" y="27" width="40" height="26" fill="#c0282d" ${clip}/><path d="M33 28q3 3 7 2" stroke="#f6cf52" stroke-width="1.4" fill="none"/>${[32, 36, 40, 44].map((y) => `<path d="M35 ${y}h5M37.5 ${y - 1}v2" stroke="#f6cf52" stroke-width=".9"/>`).join("")}${[[19, 36], [25, 46]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.4" fill="none" stroke="#f6cf52" stroke-width=".6" opacity=".7" ${clip}/>`).join("")}`,
    bajumelayu: `<rect x="12" y="27" width="40" height="26" fill="#2f8a6a" ${clip}/><rect x="12" y="41" width="40" height="9" fill="#1f5a44" ${clip}/>${[0, 1, 2, 3, 4, 5].map((i) => `<path d="M${13 + i * 7} 41l3.5 9" stroke="#f6cf52" stroke-width=".6" opacity=".8" ${clip}/>`).join("")}<rect x="12" y="41" width="40" height="1" fill="#f6cf52" ${clip}/><circle cx="37" cy="31" r=".9" fill="#f6cf52"/><circle cx="37" cy="34.5" r=".9" fill="#f6cf52"/>`,
    yukata: `<rect x="12" y="27" width="40" height="26" fill="#f3d5e2" ${clip}/><path d="M32 28l6 12M38 28l-6 12" stroke="#7a4f9a" stroke-width="1.3"/><rect x="12" y="38" width="40" height="5" fill="#7a4f9a" ${clip}/>${[[18, 32], [26, 47], [44, 33], [41, 48], [20, 46]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="#e88aa8" ${clip}/>`).join("")}`,
    vampire: `<rect x="12" y="27" width="40" height="26" fill="#1f1a24" ${clip}/><path d="M28 27l4 7 4-7 4 7 4-7" fill="#8a1f2b"/><path d="M36 30v18" stroke="#8a1f2b" stroke-width=".8"/><circle cx="36" cy="33" r="1" fill="#f6cf52"/>`,
    astronaut: `<rect x="12" y="27" width="40" height="26" fill="#f4f4f6" ${clip}/><rect x="30" y="32" width="9" height="7" rx="1.5" fill="#d9dde6" stroke="#a8afbd" stroke-width=".6"/><circle cx="32.5" cy="35.5" r="1" fill="${M}"/><circle cx="36.5" cy="35.5" r="1" fill="${Y}"/><rect x="12" y="44" width="40" height="2" fill="${M}" ${clip}/>`,
  };
  return o[k] || "";
}
const CAPE = `<path class="cape" d="M38 30 C20 28 8 38 6 50 L20 46 L26 52 L34 42 Z" style="fill:var(--me)" opacity=".95"/>`;

// ── drawing ─────────────────────────────────────────────────────────────────
let uid = 0;
export function petSVG(species = "cat", coatKey, acc = "none", outfit = "none") {
  const real = species in SPECIES ? species : "cat", sp = baseOf(real), X = extrasOf(real);
  const c = coatOf(real, coatKey), id = `p${++uid}`;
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
  const catTail = "M15 40 C4 37 3 24 9 18";
  if (X.has("curl")) tails[sp] = `<path class="tail" d="M14 37q-6-1-5.5-5.5q.8-3.6 3.8-2.2q2 1.4-.6 3.6" fill="none" stroke="${c.line}" stroke-width="3.6" stroke-linecap="round"/><path class="tail" d="M14 37q-6-1-5.5-5.5q.8-3.6 3.8-2.2q2 1.4-.6 3.6" fill="none" stroke="${c.fur}" stroke-width="1.8" stroke-linecap="round"/>`;
  if (X.has("thintail")) tails[sp] = `<path class="tail" d="M13.5 40C2 43 1 31 7 28" fill="none" stroke="${c.ear}" stroke-width="1.6" stroke-linecap="round"/>`;
  if (X.has("rings")) tails[sp] += `<path class="tail" d="${catTail}" fill="none" stroke="${c.patch || c.line}" stroke-width="4.4" stroke-dasharray="2.6 2.6" stroke-linecap="butt"/>`;
  if (X.has("tuft")) tails[sp] += `<circle class="tail" cx="9" cy="17" r="3.2" fill="${c.mane || c.line}"/>`;
  if (real === "unicorn") tails[sp] = `<path class="tail" d="${catTail}" fill="none" stroke="${c.line}" stroke-width="7.5" stroke-linecap="round"/><path class="tail" d="${catTail}" fill="none" stroke="${c.mane}" stroke-width="5" stroke-linecap="round"/>`;
  const wings = X.has("wings") ? `<path d="M30 31C22 15 7 16 4 24c6 0 8 4 8 8 4-4 10-2 14 3z" fill="${c.wing}" ${`stroke="${c.line}" stroke-width="1.4"`} stroke-linejoin="round"/><path d="M27 31 10 22M24 33l-9-4" stroke="${c.line}" stroke-width=".8" fill="none"/>` : "";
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
  if (X.has("noears")) ears[sp] = innerEars[sp] = "";
  if (X.has("bigears")) {
    const r = real === "koala" ? 7.5 : 6.5, y = real === "koala" ? 15 : 12, dx = real === "koala" ? 12.5 : 10;
    ears[sp] = `<circle cx="${47 - dx}" cy="${y}" r="${r}" fill="${c.fur}" ${s}/><circle cx="${47 + dx}" cy="${y}" r="${r}" fill="${c.fur}" ${s}/>`;
    innerEars[sp] = `<circle cx="${47 - dx}" cy="${y}" r="${r * 0.55}" fill="${c.ear}"/><circle cx="${47 + dx}" cy="${y}" r="${r * 0.55}" fill="${c.ear}"/>`;
  }
  let behindHead = "";
  if (X.has("mane")) behindHead += `<circle cx="47" cy="24" r="17.5" fill="${c.mane}" ${s}/>`;
  if (X.has("eyebumps")) behindHead += `<circle cx="41.5" cy="15" r="5" fill="${c.fur}" ${s}/><circle cx="52.5" cy="15" r="5" fill="${c.fur}" ${s}/>`;
  if (X.has("tufts")) behindHead += `<path d="M37.5 16 35 5l8 7z" fill="${c.fur}" ${s} stroke-linejoin="round"/><path d="M56.5 16 59 5l-8 7z" fill="${c.fur}" ${s} stroke-linejoin="round"/>`;
  if (X.has("forelock")) behindHead += `<path d="M39 12c-7 5-8 13-5 21l5-4c-2-6-1-11 3-15z" fill="${c.mane}" ${s}/>`;
  let onFace = "";
  if (X.has("snout")) onFace += `<ellipse cx="47" cy="29.2" rx="4.6" ry="3.3" fill="${c.ear}" stroke="${c.line}" stroke-width="1"/><ellipse cx="45.4" cy="29.2" rx=".8" ry="1.1" fill="#7a3a4a"/><ellipse cx="48.6" cy="29.2" rx=".8" ry="1.1" fill="#7a3a4a"/>`;
  if (X.has("bignose")) onFace += `<ellipse cx="47" cy="28" rx="3.2" ry="3.9" fill="#2b2326"/><ellipse cx="46" cy="26.6" rx=".9" ry=".6" fill="#fff" opacity=".5"/>`;
  if (X.has("horn")) onFace += `<path d="M44.6 12.5 47 -1l2.4 13.5z" fill="${c.horn}" stroke="#c99a35" stroke-width=".7" stroke-linejoin="round"/><path d="M45.4 8l3-1.2M45.8 4.5l2.4-1" stroke="#c99a35" stroke-width=".5"/>`;
  if (X.has("forelock")) onFace += `<path d="M47 11.5c-5 0-9 3-10 8 4-1 8-3 10-6z" fill="${c.mane}"/>`;
  if (X.has("horns")) onFace += `<path d="M40.5 13.5 38 4.5l5.5 7z" fill="${c.horn}" ${s} stroke-linejoin="round"/><path d="M53.5 13.5 56 4.5l-5.5 7z" fill="${c.horn}" ${s} stroke-linejoin="round"/>`;
  const bandit = X.has("bandit") ? `<path d="M34.5 21.5q12.5-6 25 0v5.5q-12.5-4-25 0z" fill="${c.mask}"/>` : "";
  // floppy dog ears go over the head
  const dogEars = sp === "dog" ? `<ellipse cx="35.5" cy="22" rx="4.6" ry="9.5" fill="${c.ear}" ${s} transform="rotate(18 35.5 22)"/><ellipse cx="58.5" cy="22" rx="4.6" ry="9.5" fill="${c.ear}" ${s} transform="rotate(-18 58.5 22)"/>` : "";
  // markings
  const stripes = c.stripes ? `<g stroke="${c.patch}" stroke-width="1.6" stroke-linecap="round" opacity=".85"><path d="M43 12v4M47 11v5M51 12v4"/><path d="M22 31l2 6M28 29l1 6M34 30l0 6" /></g>` : "";
  const spots = c.spots ? `<g fill="${c.patch}"><circle cx="22" cy="36" r="2.2"/><circle cx="31" cy="33" r="1.6"/><circle cx="36" cy="42" r="2"/><circle cx="25" cy="44" r="1.4"/><circle cx="53" cy="17" r="1.6"/><circle cx="40" cy="19" r="1.2"/></g>` : "";
  const patch = c.patch && !c.stripes && !c.spots ? `<path d="M22 30c5-4 12-4 16 1-4 5-11 6-16-1z" fill="${c.patch}"/>` : "";
  const patch2 = c.patch2 ? `<path d="M41 13l5 6-6 2z" fill="${c.patch2}"/><circle cx="24" cy="40" r="4" fill="${c.patch2}"/>` : "";
  const belly = c.belly ? `<ellipse cx="34" cy="42" rx="9" ry="6" fill="${c.belly}" ${isPeng ? "" : 'opacity=".95"'}/>` : "";
  const mask = bandit || !c.mask ? bandit : (sp === "panda"
    ? `<ellipse cx="42" cy="24.5" rx="3.6" ry="4.6" fill="${c.mask}" transform="rotate(20 42 24.5)"/><ellipse cx="52.5" cy="24.5" rx="3.6" ry="4.6" fill="${c.mask}" transform="rotate(-20 52.5 24.5)"/>`
    : `<path d="M37 26q10-7 20 0q-2 10-10 11q-8-1-10-11z" fill="${c.mask}"/>`);
  const pointsFace = c.points && sp === "cat" ? `<ellipse cx="47" cy="28" rx="7" ry="5.5" fill="${c.points}" opacity=".75"/>` : "";
  const pengFace = isPeng ? `<path d="M37 22q10-10 20 0q1 9-10 13q-11-4-10-13z" fill="${c.muzzle || c.belly || "#ffffff"}"/>` : "";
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
  return `<svg viewBox="0 0 64 56" aria-hidden="true" data-sp="${real}">
    <defs><clipPath id="body-${id}"><ellipse cx="30" cy="39" rx="17" ry="11"/></clipPath></defs>
    ${outfit === "cape" ? CAPE : ""}${wings}
    ${tails[sp] || tails.cat}
    <rect class="leg back a" x="17" y="43" width="6" height="10" rx="3" fill="${pointsLegs}" ${s}/>
    <rect class="leg back b" x="24" y="43" width="6" height="10" rx="3" fill="${pointsLegs}" ${s}/>
    <g class="body-g">
      <ellipse cx="30" cy="39" rx="17" ry="11" fill="${c.fur}" ${s}/>${patch}${stripes.includes("M22") ? `<g clip-path="url(#body-${id})">${stripes}</g>` : ""}${spots}${belly}
      ${outfitSVG(outfit, id)}
      ${behindHead}${ears[sp] ?? ears.cat}${innerEars[sp] || ""}
      <circle cx="47" cy="24" r="13" fill="${c.fur}" ${s}/>${patch2}${pointsFace}${pengFace}${mask}${cheeks}${muzzle}
      ${eyes}
      ${blush}
      ${X.has("bignose") || X.has("snout") ? "" : nose[sp] || nose.cat}${onFace}
      ${dogEars}
      <rect class="paw-up" x="40" y="30" width="6" height="9" rx="3" fill="${pointsLegs}" ${s}/>
      <text class="zzz" x="56" y="6" font-size="9" font-weight="800" fill="#9b6b7d">z z</text>
      ${ACC_SVG[acc] || ""}
    </g>
    <rect class="leg front a" x="35" y="43" width="6" height="10" rx="3" fill="${pointsLegs}" ${s}/>
    <rect class="leg front b" x="42" y="43" width="6" height="10" rx="3" fill="${pointsLegs}" ${s}/>
  </svg>`;
}
