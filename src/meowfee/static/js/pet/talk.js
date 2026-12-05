// pet/talk — Talking Meowfee: your pet listens and repeats whatever you say in its own
// voice (a squeaky cat, a gruff bear, a woofy dog…), and reacts when you poke its head,
// tickle its tummy, pull its tail, stroke it, feed it or throw it a toy. Type something
// and it says that too. It is the pet you chose (Pet → Style): same animal, coat,
// accessory, outfit and name, and it changes as soon as you change your pet.
// Nothing you say leaves the phone: the microphone is only used to play it back.
import { h, toast, store, bus } from "../core.js";
import { looksOf } from "./state.js";
import { coatOf, accSVG, outfitSVG, baseOf, extrasOf } from "../fx/pets.js";
import { upgrade3D, full3D } from "../fx/pet3d.js";
import { catSound } from "../fx/sound.js";
import { devicePrefs } from "../application/prefs.js";
import { shiftVoice, envelope } from "../fx/voiceshift.js";

const PREF = "meowfee.talk";
const prefs = () => { try { return { listen: true, pitches: {}, ...(JSON.parse(devicePrefs.getItem(PREF)) || {}) }; } catch { return { listen: true, pitches: {} }; } };
const savePrefs = (p) => { try { devicePrefs.setItem(PREF, JSON.stringify(p)); } catch {} };

// ── each species' voice and manners ──────────────────────────────────────────
// rate: playback speed (pitch) of your recorded voice; hp / lp / peak: filters that
// give it the animal's character; speech: speed of the typed voice; word: its "meow".
const KIND = {
  cat: { rate: 1.65, peak: [2600, 4], speech: 1.05, word: "Meow", hi: ["Mew?", "Purr…"], food: ["🐟", "Fish", "Nom nom nom"], drink: ["🥛", "Milk", "Slurp!"], toy: ["🧶", "Yarn"] },
  dog: { rate: 1.25, peak: [900, 6], lp: 3600, speech: 1.05, word: "Woof", hi: ["Woof?", "Pat me more!"], food: ["🦴", "Bone", "Chomp chomp!"], drink: ["💧", "Water", "Lap lap lap"], toy: ["🎾", "Ball"] },
  bear: { rate: 0.82, peak: [380, 6], lp: 2000, speech: 0.85, word: "Rawr", hi: ["Grr?", "Hmmm…"], food: ["🍯", "Honey", "Mmm, honey!"], drink: ["🐟", "Fish", "Nom nom nom"], toy: ["⚽", "Ball"] },
  bunny: { rate: 1.9, hp: 300, speech: 1.15, word: "Squeak", hi: ["Eep?", "Boop!"], food: ["🥕", "Carrot", "Crunch crunch!"], drink: ["🥬", "Lettuce", "Munch munch"], toy: ["🎾", "Ball"] },
  panda: { rate: 1.05, peak: [700, 5], lp: 3000, speech: 0.95, word: "Mweh", hi: ["Mweh?", "More bamboo?"], food: ["🎋", "Bamboo", "Crunch crunch!"], drink: ["🍎", "Apple", "Nom nom nom"], toy: ["⚽", "Ball"] },
  fox: { rate: 1.5, peak: [1800, 6], speech: 1.1, word: "Yip", hi: ["Yip?", "What does the fox say?"], food: ["🍗", "Chicken", "Nom nom nom"], drink: ["🫐", "Berries", "Yum!"], toy: ["🧶", "Yarn"] },
  hamster: { rate: 2.15, hp: 500, speech: 1.3, word: "Squeak", hi: ["Squeak?", "My cheeks are full!"], food: ["🌻", "Seeds", "Nom nom nom"], drink: ["🥕", "Carrot", "Crunch crunch!"], toy: ["🎡", "Wheel"] },
  penguin: { rate: 1.3, peak: [1100, 8], lp: 3200, speech: 1.0, word: "Honk", hi: ["Honk?", "Brrr…"], food: ["🐟", "Fish", "Gulp!"], drink: ["🦐", "Shrimp", "Nom nom nom"], toy: ["❄️", "Snowball"] },
  mouse: { rate: 2.3, hp: 600, speech: 1.35, word: "Squeak", hi: ["Eek?", "Cheese please!"], food: ["🧀", "Cheese", "Nibble nibble"], drink: ["💧", "Water", "Sip sip"], toy: ["🧶", "Yarn"] },
  pig: { rate: 1.1, peak: [600, 7], lp: 2800, speech: 0.95, word: "Oink", hi: ["Oink?", "*snort*"], food: ["🍎", "Apple", "Crunch munch!"], drink: ["🥬", "Lettuce", "Munch munch"], toy: ["⚽", "Ball"] },
  frog: { rate: 0.95, peak: [500, 9], lp: 2400, speech: 0.9, word: "Ribbit", hi: ["Ribbit?", "Croak…"], food: ["🪰", "Fly", "Gulp!"], drink: ["💧", "Puddle", "Splish!"], toy: ["🪷", "Lily pad"] },
  tiger: { rate: 0.9, peak: [450, 6], lp: 2200, speech: 0.9, word: "Rawr", hi: ["Grrr?", "*purrs loudly*"], food: ["🥩", "Steak", "Chomp!"], drink: ["💧", "Water", "Lap lap"], toy: ["🧶", "Yarn"] },
  raccoon: { rate: 1.55, peak: [1500, 5], speech: 1.15, word: "Chitter", hi: ["Chrr?", "Got snacks?"], food: ["🍇", "Grapes", "Nom nom!"], drink: ["💧", "Water", "*washes paws*"], toy: ["🥫", "Shiny can"] },
  koala: { rate: 0.85, peak: [350, 6], lp: 1800, speech: 0.8, word: "Grunt", hi: ["Mmm?", "*sleepy yawn*"], food: ["🌿", "Eucalyptus", "Munch…"], drink: ["💧", "Dew", "Sip…"], toy: ["🪵", "Branch"] },
  owl: { rate: 1.2, peak: [800, 8], lp: 3000, speech: 0.95, word: "Hoot", hi: ["Hoo?", "Whooo's there?"], food: ["🐭", "Snack", "Gulp!"], drink: ["💧", "Water", "Sip"], toy: ["🪶", "Feather"] },
  lion: { rate: 0.78, peak: [300, 6], lp: 1800, speech: 0.85, word: "Roar", hi: ["Rrr?", "I'm the king!"], food: ["🍖", "Meat", "Chomp chomp!"], drink: ["💧", "Water", "Lap lap"], toy: ["⚽", "Ball"] },
  unicorn: { rate: 1.45, peak: [2200, 5], speech: 1.1, word: "Neigh", hi: ["Neigh?", "✨ Sparkle!"], food: ["🌈", "Rainbow", "Yum, sparkly!"], drink: ["🥛", "Moon milk", "Slurp!"], toy: ["⭐", "Star"] },
  dragon: { rate: 0.88, peak: [420, 7], lp: 2100, speech: 0.88, word: "Rawr", hi: ["Rawr?", "*puff of smoke*"], food: ["🌶️", "Chilli", "Fire breath!"], drink: ["🔥", "Lava tea", "Sizzle!"], toy: ["💎", "Gem"] },
};
// How each voice is played back: tempo (small animals chatter a little faster, big ones take
// their time), sub (an octave-down layer under the voice: a dragon's rumble), growl (a soft
// saturation for the big cats and the dragon).
const VOICE = { cat: { tempo: 1.08 }, dog: { tempo: 1.04 }, bear: { tempo: 0.94, sub: 0.25 }, bunny: { tempo: 1.14 }, panda: { tempo: 0.98, sub: 0.12 },
  fox: { tempo: 1.08 }, hamster: { tempo: 1.18 }, penguin: { tempo: 1.02 }, mouse: { tempo: 1.2 }, pig: { tempo: 1, growl: 0.2 }, frog: { tempo: 0.96, sub: 0.2, growl: 0.25 },
  tiger: { tempo: 0.95, sub: 0.25, growl: 0.35 }, raccoon: { tempo: 1.1 }, koala: { tempo: 0.92, sub: 0.15 }, owl: { tempo: 0.98 }, lion: { tempo: 0.93, sub: 0.32, growl: 0.4 },
  unicorn: { tempo: 1.06 }, dragon: { tempo: 0.92, sub: 0.4, growl: 0.45 } };
const kindOf = (sp) => ({ ...(KIND[sp] || KIND.cat), ...(VOICE[sp] || VOICE.cat) });

// ── the pet, facing you ────────────────────────────────────────────────────
// A front view of the same pet the room shows: its coat's colours and markings, its
// species' ears, nose and tail, and the very same accessory and outfit drawings (fx/pets),
// scaled onto the big head and body. Class names drive the moods and the moving mouth.
let uid = 0;
function petFace(looks) {
  const real = looks.species, sp = baseOf(real), X = extrasOf(real), c = coatOf(real, looks.coat) || {}, id = `tc${++uid}`;
  const fur = c.fur || "#fff", line = c.line || "#d9a7b8", inner = c.ear || "#ffb3c8";
  const eye = !c.eye || c.eye === "#ffffff" ? "#2b2b2b" : c.eye;
  const leg = c.leg || c.points || fur, earFill = c.points || fur;
  const S = `stroke="${line}" stroke-width="5"`, J = `${S} stroke-linejoin="round"`;
  const round = ["bear", "panda", "hamster", "bunny"].includes(sp) && !(sp === "panda" && c.stripes);
  const swish = (w) => `<path d="M222 288c46-6 62-50 48-86" fill="none" stroke="${line}" stroke-width="${w + 9}" stroke-linecap="round"/><path d="M222 288c46-6 62-50 48-86" fill="none" stroke="${fur}" stroke-width="${w}" stroke-linecap="round"/>`;
  const tail = {
    cat: `<path d="M222 288c46-6 62-50 48-86-6-16-24-14-22 2 4 30-6 56-36 62" fill="${c.points || fur}" ${S} stroke-linecap="round"/>`,
    dog: `<path d="M220 296c36-4 52-32 44-62-4-13-19-12-18 1 2 24-8 40-30 44" fill="${fur}" ${S} stroke-linecap="round"/>`,
    fox: `<path d="M212 304c56 8 86-36 70-92-5-17-25-20-32-4 12 30 2 64-42 72z" fill="${fur}" ${J}/><path d="M250 214c6-14 22-16 30-4 3 12-1 24-8 30-8-6-18-14-22-26z" fill="${c.tip || "#fff"}"/>`,
    bear: `<circle cx="232" cy="306" r="18" fill="${fur}" ${S}/>`,
    panda: c.stripes ? swish(24) + `<path d="M222 288c46-6 62-50 48-86" fill="none" stroke="${c.patch || line}" stroke-width="24" stroke-dasharray="14 14"/>` : `<circle cx="232" cy="306" r="18" fill="${c.leg || fur}" ${S}/>`,
    bunny: `<circle cx="236" cy="300" r="26" fill="#fff" ${S}/>`,
    hamster: `<circle cx="236" cy="320" r="12" fill="${fur}" ${S}/>`,
    penguin: `<path d="M212 330l40 14-34 8z" fill="${fur}" ${J}/>`,
  };
  const ears = {
    cat: `<path class="tc-ear tc-ear-l" d="M70 92 62 18l62 40z" fill="${earFill}" ${J}/><path d="M78 76 74 38l32 22z" fill="${inner}"/>
      <path class="tc-ear tc-ear-r" d="M230 92l8-74-62 40z" fill="${earFill}" ${J}/><path d="M222 76l4-38-32 22z" fill="${inner}"/>`,
    fox: `<path class="tc-ear tc-ear-l" d="M66 100 56 0l70 52z" fill="${fur}" ${J}/><path d="M74 80 66 24l38 28z" fill="${inner}"/>
      <path class="tc-ear tc-ear-r" d="M234 100l10-100-70 52z" fill="${fur}" ${J}/><path d="M226 80l8-56-38 28z" fill="${inner}"/>`,
    bear: `<g class="tc-ear tc-ear-l"><circle cx="70" cy="52" r="34" fill="${fur}" ${S}/><circle cx="70" cy="52" r="17" fill="${inner}"/></g>
      <g class="tc-ear tc-ear-r"><circle cx="230" cy="52" r="34" fill="${fur}" ${S}/><circle cx="230" cy="52" r="17" fill="${inner}"/></g>`,
    panda: `<circle class="tc-ear tc-ear-l" cx="70" cy="52" r="34" fill="${inner}" ${S}/><circle class="tc-ear tc-ear-r" cx="230" cy="52" r="34" fill="${inner}" ${S}/>`,
    hamster: `<g class="tc-ear tc-ear-l"><circle cx="76" cy="54" r="26" fill="${fur}" ${S}/><circle cx="76" cy="54" r="13" fill="#ffb3c8"/></g>
      <g class="tc-ear tc-ear-r"><circle cx="224" cy="54" r="26" fill="${fur}" ${S}/><circle cx="224" cy="54" r="13" fill="#ffb3c8"/></g>`,
    bunny: `<g class="tc-ear tc-ear-l"><ellipse cx="106" cy="4" rx="25" ry="62" fill="${earFill}" ${S} transform="rotate(-10 106 4)"/><ellipse cx="106" cy="10" rx="11" ry="46" fill="#ffb3c8" transform="rotate(-10 106 10)"/></g>
      <g class="tc-ear tc-ear-r"><ellipse cx="194" cy="4" rx="25" ry="62" fill="${earFill}" ${S} transform="rotate(10 194 4)"/><ellipse cx="194" cy="10" rx="11" ry="46" fill="#ffb3c8" transform="rotate(10 194 10)"/></g>`,
    dog: "", penguin: "",
  };
  // the newer animals' own features, on the skeleton they borrow
  if (X.has("curl")) tail[sp] = `<path d="M222 300q34-2 30-30q-4-22-22-12q-12 10 4 18" fill="none" stroke="${line}" stroke-width="16" stroke-linecap="round"/><path d="M222 300q34-2 30-30q-4-22-22-12q-12 10 4 18" fill="none" stroke="${fur}" stroke-width="8" stroke-linecap="round"/>`;
  if (X.has("thintail")) tail[sp] = `<path d="M222 300c50 10 70-40 40-70" fill="none" stroke="${inner}" stroke-width="8" stroke-linecap="round"/>`;
  if (X.has("tuft")) tail[sp] += `<circle cx="272" cy="204" r="18" fill="${c.mane}"/>`;
  if (real === "unicorn") tail[sp] = swish(22).replaceAll(`stroke="${fur}"`, `stroke="${c.mane}"`);
  if (X.has("noears")) ears[sp] = "";
  if (X.has("bigears")) {
    const r = real === "koala" ? 54 : 46, x = real === "koala" ? 58 : 70, y = real === "koala" ? 62 : 46;
    ears[sp] = `<g class="tc-ear tc-ear-l"><circle cx="${x}" cy="${y}" r="${r}" fill="${fur}" ${S}/><circle cx="${x}" cy="${y}" r="${r * 0.55}" fill="${inner}"/></g>
      <g class="tc-ear tc-ear-r"><circle cx="${300 - x}" cy="${y}" r="${r}" fill="${fur}" ${S}/><circle cx="${300 - x}" cy="${y}" r="${r * 0.55}" fill="${inner}"/></g>`;
  }
  let behind = "", front = "";
  if (X.has("mane")) behind += `<circle cx="150" cy="124" r="128" fill="${c.mane}" ${S}/>`;
  if (X.has("eyebumps")) behind += `<circle cx="104" cy="54" r="42" fill="${fur}" ${S}/><circle cx="196" cy="54" r="42" fill="${fur}" ${S}/>`;
  if (X.has("tufts")) behind += `<path d="M72 74 48 6l56 40z" fill="${fur}" ${J}/><path d="M228 74l24-68-56 40z" fill="${fur}" ${J}/>`;
  if (X.has("forelock")) behind += `<path d="M66 64c-40 50-34 110-6 150 14-30 18-60 12-90 0-24 6-44 20-60z" fill="${c.mane}" ${S}/>`;
  if (X.has("wings")) behind += `<path d="M78 236C30 150-14 190 2 222c26-6 36 18 36 40 14-14 30-16 44-12z" fill="${c.wing}" ${J}/><path d="M222 236c48-86 92-46 76-14-26-6-36 18-36 40-14-14-30-16-44-12z" fill="${c.wing}" ${J}/>`;
  if (X.has("snout")) front += `<ellipse cx="150" cy="150" rx="38" ry="27" fill="${c.ear || "#ff9fb5"}" ${S}/><ellipse cx="137" cy="150" rx="6" ry="10" fill="#7a3a4a"/><ellipse cx="163" cy="150" rx="6" ry="10" fill="#7a3a4a"/>`;
  if (X.has("bignose")) front += `<ellipse cx="150" cy="140" rx="24" ry="28" fill="#2b2326"/><ellipse cx="141" cy="128" rx="7" ry="4" fill="#fff" opacity=".45"/>`;
  if (X.has("horn")) front += `<path d="M134 42 150 -18l16 60z" fill="${c.horn}" stroke="#c99a35" stroke-width="4" stroke-linejoin="round"/>`;
  if (X.has("forelock")) front += `<path d="M150 36c-40 2-66 24-70 58 30-6 56-22 70-44z" fill="${c.mane}"/>`;
  if (X.has("horns")) front += `<path d="M96 50 76-6l46 38z" fill="${c.horn}" ${J}/><path d="M204 50l20-56-46 38z" fill="${c.horn}" ${J}/>`;
  const bandit = X.has("bandit") ? `<path d="M62 96q88-44 176 0v38q-88-28-176 0z" fill="${c.mask}"/>` : "";
  // floppy dog ears hang over the sides of the head
  const dogEars = sp === "dog" ? `<ellipse class="tc-ear tc-ear-l" cx="58" cy="112" rx="28" ry="60" fill="${inner}" ${S} transform="rotate(16 58 112)"/><ellipse class="tc-ear tc-ear-r" cx="242" cy="112" rx="28" ry="60" fill="${inner}" ${S} transform="rotate(-16 242 112)"/>` : "";
  // markings
  const headStripes = c.stripes ? `<g stroke="${c.patch}" stroke-width="9" stroke-linecap="round" opacity=".85"><path d="M128 40v26M150 36v30M172 40v26"/><path d="M52 112h22M226 112h22"/></g>` : "";
  const bodyStripes = c.stripes ? `<g stroke="${c.patch}" stroke-width="9" stroke-linecap="round" opacity=".85"><path d="M70 246l22 10M66 276l24 6M230 246l-22 10M234 276l-24 6"/></g>` : "";
  const spots = c.spots ? `<g fill="${c.patch}"><circle cx="96" cy="58" r="9"/><circle cx="206" cy="66" r="7"/><circle cx="88" cy="240" r="12"/><circle cx="214" cy="256" r="10"/><circle cx="118" cy="314" r="8"/><circle cx="190" cy="214" r="7"/></g>` : "";
  const patch = c.patch && !c.stripes && !c.spots ? `<path d="M118 44c10 10 22 14 32 14s22-4 32-14" fill="none" stroke="${c.patch}" stroke-width="10" stroke-linecap="round" opacity=".9"/>` : "";
  const bodyPatch = c.patch && !c.stripes && !c.spots ? `<path d="M76 236c20-16 46-14 58 4-16 18-42 20-58-4z" fill="${c.patch}"/>` : "";
  const patch2 = c.patch2 ? `<ellipse cx="196" cy="98" rx="40" ry="34" fill="${c.patch2}" opacity=".9"/>` : "";
  const bodyPatch2 = c.patch2 ? `<circle cx="206" cy="280" r="24" fill="${c.patch2}"/>` : "";
  const points = c.points && sp === "cat" ? `<ellipse cx="150" cy="148" rx="58" ry="42" fill="${c.points}" opacity=".75"/>` : "";
  const mask = bandit || !c.mask ? bandit : sp === "panda"
    ? `<ellipse cx="106" cy="114" rx="30" ry="36" fill="${c.mask}" transform="rotate(24 106 114)"/><ellipse cx="194" cy="114" rx="30" ry="36" fill="${c.mask}" transform="rotate(-24 194 114)"/>`
    : `<path d="M78 128q72-70 144 0q-8 60-72 66q-64-6-72-66z" fill="${c.mask}"/>`;
  const pengFace = sp === "penguin" ? `<path d="M68 122q82-96 164 0q4 70-82 84q-86-14-82-84z" fill="${c.muzzle || c.belly || "#fff"}"/>` : "";
  const muzzle = c.muzzle && ["dog", "bear", "fox", "bunny", "cat"].includes(sp) ? `<ellipse cx="150" cy="152" rx="${sp === "fox" ? 38 : 46}" ry="32" fill="${c.muzzle}"/>` : "";
  const cheeks = !c.cheeks ? "" : sp === "penguin"
    ? `<ellipse cx="80" cy="132" rx="14" ry="20" fill="${c.cheeks}"/><ellipse cx="220" cy="132" rx="14" ry="20" fill="${c.cheeks}"/>`
    : `<circle cx="76" cy="152" r="34" fill="${c.cheeks}" ${S}/><circle cx="224" cy="152" r="34" fill="${c.cheeks}" ${S}/>`;
  const blush = sp === "penguin" || sp === "hamster" ? "" : `<ellipse cx="82" cy="146" rx="16" ry="9" fill="#ff9fb5" opacity=".45"/><ellipse cx="218" cy="146" rx="16" ry="9" fill="#ff9fb5" opacity=".45"/>`;
  // nose & mouth line
  const dark = "#2b2326";
  const smile = (col) => `<path d="M150 150v5M150 155q-12 9-22 2M150 155q12 9 22 2" fill="none" stroke="${col}" stroke-width="4" stroke-linecap="round"/>`;
  const nose = {
    cat: `<path d="M141 136h18l-9 10z" fill="#f08aa4" stroke="#d96f8c" stroke-width="2" stroke-linejoin="round"/><path d="M150 146v6M150 152q-12 10-22 2M150 152q12 10 22 2" fill="none" stroke="${line}" stroke-width="4" stroke-linecap="round"/>`,
    dog: `<ellipse cx="150" cy="138" rx="17" ry="12" fill="${dark}"/><ellipse cx="145" cy="134" rx="5" ry="3" fill="#fff" opacity=".5"/>${smile(dark)}`,
    bear: `<ellipse cx="150" cy="138" rx="16" ry="11" fill="${dark}"/>${smile(dark)}`,
    panda: `<ellipse cx="150" cy="140" rx="14" ry="10" fill="${dark}"/>${smile(dark)}`,
    fox: `<ellipse cx="150" cy="140" rx="12" ry="9" fill="${dark}"/>${smile(dark)}`,
    bunny: `<path d="M143 138h14l-7 8z" fill="#ff8aa3"/>${smile("#8a5a6b")}`,
    hamster: `<path d="M144 138h12l-6 7z" fill="#ff8aa3"/>${smile("#5a3a3a")}`,
    penguin: "",
  };
  const beak = sp === "penguin" ? `<path d="M124 134h52l-26 24z" fill="${c.beak || "#f08a24"}" stroke="${line}" stroke-width="3" stroke-linejoin="round"/>` : "";
  const whiskers = ["cat", "fox", "bunny", "hamster"].includes(sp)
    ? `<path d="${sp === "hamster" ? "M84 150 54 146M84 160 54 164M216 150l30-4M216 160l30 4" : "M60 140 18 132M60 152 16 156M240 140l42-8M240 152l44 4"}" stroke="${line}" stroke-width="3" stroke-linecap="round"/>` : "";
  const outfit = looks.outfit && looks.outfit !== "none" ? looks.outfit : "";
  const belly = sp === "penguin" || c.belly ? `<ellipse class="tc-belly" cx="150" cy="${sp === "penguin" ? 276 : 282}" rx="${sp === "penguin" ? 66 : 52}" ry="${sp === "penguin" ? 64 : 50}" fill="${c.belly || "#fff"}"/>`
    : `<ellipse class="tc-belly" cx="150" cy="282" rx="52" ry="50" fill="#fff" opacity=".75"/>`;
  const feet = sp === "penguin" ? c.beak || "#f08a24" : leg;
  // the accessory and outfit drawings, scaled from the sprite's head and body onto these
  const accLayer = looks.acc && looks.acc !== "none" ? `<g class="tc-acc" transform="matrix(8.8 0 0 6.5 -265.8 -44)">${accSVG(looks.acc)}</g>` : "";
  const outfitLayer = outfit ? `<g class="tc-outfit" transform="matrix(5.2 0 0 7.1 -6 -8.9)"><defs><clipPath id="body-${id}"><ellipse cx="30" cy="39" rx="17" ry="11"/></clipPath></defs>${outfitSVG(outfit, id)}</g>` : "";
  const cape = outfit === "cape" ? `<path d="M86 196 40 350q110 26 220 0L214 196z" style="fill:var(--me)" opacity=".95"/>` : "";
  return `<svg viewBox="0 0 300 360" class="tc-svg sp-${sp} sp-${real}" aria-hidden="true">
  ${cape}${X.has("wings") ? behind.slice(behind.indexOf('<path d="M78 236')) : ""}
  <g class="tc-tail${round ? " puff" : ""}">${tail[sp] || tail.cat}</g>
  <g class="tc-body"><ellipse cx="150" cy="268" rx="88" ry="78" fill="${fur}" ${S}/>${bodyPatch}${bodyStripes}${bodyPatch2}
    ${belly}${outfitLayer}
    <ellipse class="tc-paw tc-paw-l" cx="112" cy="338" rx="26" ry="16" fill="${feet}" ${S}/>
    <ellipse class="tc-paw tc-paw-r" cx="188" cy="338" rx="26" ry="16" fill="${feet}" ${S}/></g>
  <g class="tc-head">
    ${X.has("wings") ? behind.slice(0, behind.indexOf('<path d="M78 236')) : behind}${ears[sp] ?? ears.cat}
    <ellipse cx="150" cy="118" rx="${sp === "hamster" ? 108 : 100}" ry="84" fill="${fur}" ${S}/>
    ${patch}${headStripes}${patch2}${points}${pengFace}${mask}${cheeks}${muzzle}
    <g class="tc-eyes"><g class="tc-eye tc-eye-l"><ellipse cx="108" cy="112" rx="17" ry="21" fill="${eye}"/><circle cx="114" cy="104" r="6" fill="#fff"/></g>
      <g class="tc-eye tc-eye-r"><ellipse cx="192" cy="112" rx="17" ry="21" fill="${eye}"/><circle cx="198" cy="104" r="6" fill="#fff"/></g>
      <path class="tc-happy" d="M90 116q18-20 36 0M174 116q18-20 36 0" fill="none" stroke="${eye}" stroke-width="7" stroke-linecap="round"/></g>
    ${blush}
    ${X.has("snout") || X.has("bignose") ? "" : nose[sp] ?? nose.cat}${front}
    <ellipse class="tc-mouth" cx="150" cy="166" rx="14" ry="12" fill="#7a2c45"/>
    ${beak}${whiskers}${dogEars}${accLayer}
  </g>
  <g class="tc-zz"><text x="226" y="40" font-size="28">z</text><text x="250" y="18" font-size="20">z</text></g>
</svg>`;
}

export function renderTalk(view) {
  let looks = looksOf(store.me), K = kindOf(looks.species);
  const chosen = () => !!store.me?.profile?.cat_species;
  const P = prefs();
  if (P.pitch && !P.pitches.cat) { P.pitches.cat = P.pitch; delete P.pitch; savePrefs(P); }   // the old single (cat) pitch
  const rate = () => P.pitches[looks.species] || K.rate;
  const stage = h("div.tc-stage");
  const host3d = h("div.tc-3d.sit", { "aria-hidden": "true" });
  let cat = null, mouth = null, p3 = null, moodWatch = null;
  const bubble = h("div.tc-bubble.hidden");
  const fx = h("div.tc-fx");
  const status = h("small.tc-status.muted");
  const listenBtn = h("button.btn.tc-listen", { type: "button" });
  const say = h("input.no-i18n", { maxlength: 160, enterkeyhint: "send", "aria-label": "Something to say" });
  const pitch = h("input", { type: "range", min: 0.7, max: 2.3, step: 0.05, "aria-label": "Voice pitch" });
  pitch.addEventListener("input", () => { P.pitches[looks.species] = Number(pitch.value); savePrefs(P); });
  const acts = h("div.tc-acts");
  const choose = h("div.tc-choose.card", h("span", "This is the default pet. Choose your own animal, look and name, and it will talk here."),
    h("a.btn.ghost", { href: "#/pet/style" }, "Choose your pet"));
  const hint = h("small.muted.center");
  const sound = (kind) => catSound(kind, looks.species);
  const idleText = () => (L.on ? "Say something!" : `Tap ${looks.name}, or tap “Talk to me”`);

  // ── moods and moves ──
  let moodT = 0;
  const mood = (cls, ms = 1200) => {
    cat.classList.remove("happy", "tilt", "bounce", "puff", "jump", "chew", "sleep", "listening", "shy");
    void cat.getBoundingClientRect();
    cat.classList.add(cls);
    clearTimeout(moodT); moodT = setTimeout(() => cat?.classList.remove(cls), ms);
  };
  const pop = (emoji, x = 50, y = 30) => { const e = h("span.tc-pop", { style: { left: `${x}%`, top: `${y}%` } }, emoji); fx.append(e); setTimeout(() => e.remove(), 1400); };
  const speak = (text, ms = 1800) => { bubble.textContent = text; bubble.classList.remove("hidden"); clearTimeout(bubble.t); bubble.t = setTimeout(() => bubble.classList.add("hidden"), ms); };
  const blink = () => { cat.classList.add("blink"); setTimeout(() => cat.classList.remove("blink"), 160); };
  const blinker = setInterval(() => { if (!stage.isConnected) return clearInterval(blinker); if (Math.random() < 0.5) blink(); }, 2600);

  const where = (e) => {
    const r = cat.getBoundingClientRect(); const x = ((e.clientX - r.left) / r.width) * 300, y = ((e.clientY - r.top) / r.height) * 360;
    if (x > 205 && y > 190) return "tail";
    if (y < 200) return "head";
    if (y > 318) return "feet";
    return "belly";
  };
  // stroking: drag across the pet (listeners on the stage, so they survive a new look)
  let stroke = 0, lastX = 0, lastY = 0, down = false, purring = 0;
  stage.addEventListener("pointerdown", (e) => { down = true; stroke = 0; lastX = e.clientX; lastY = e.clientY; stage.setPointerCapture?.(e.pointerId); });
  stage.addEventListener("pointermove", (e) => {
    if (!down) return;
    stroke += Math.hypot(e.clientX - lastX, e.clientY - lastY); lastX = e.clientX; lastY = e.clientY;
    if (stroke > 160 && Date.now() - purring > 1500) { purring = Date.now(); sound("purr"); mood("happy", 1600); pop("💗", 35 + Math.random() * 30, 20); }
  });
  stage.addEventListener("pointerup", (e) => {
    down = false;
    if (stroke > 30) return;   // that was a stroke, not a tap
    const part = where(e);
    if (part === "head") { sound("mew"); mood("tilt"); blink(); speak([...K.hi, "Hehe!", "Ow!", "Hello!"][Math.floor(Math.random() * (K.hi.length + 3))]); }
    else if (part === "belly") { sound("trill"); mood("bounce"); pop(looks.species === "cat" ? "😹" : "😆", 50, 55); speak("Hahaha, that tickles!"); }
    else if (part === "tail") { sound("hiss"); mood("puff", 900); pop("💢", 75, 45); speak("HEY! Not the tail!"); }
    else { sound("mrrow"); mood("jump", 700); speak("Wheee!"); }
    navigator.vibrate?.(15);
  });
  const feed = () => { sound("munch"); mood("chew", 1800); pop(K.food[0], 50, 48); speak(K.food[2], 1800); };
  const drink = () => { sound("munch"); mood("chew", 1600); pop(K.drink[0], 50, 48); speak(K.drink[2], 1400); };
  const toy = () => { mood("jump", 800); pop(K.toy[0], 20 + Math.random() * 60, 70); sound("trill"); speak("Gotcha!"); };
  const nap = () => { cat.classList.toggle("sleep"); if (cat.classList.contains("sleep")) { sound("purr"); speak("Zzz…", 1500); } };
  const call = () => { sound("meow"); mood("tilt"); speak(`${K.word}!`); };

  // ── say what you typed (speech synthesis, in the pet's pitch) ──
  const sayIt = () => {
    const t = say.value.trim(); if (!t) return;
    say.value = ""; speak(t, 3000);
    if (!("speechSynthesis" in window)) { sound("meow"); return; }
    const u = new SpeechSynthesisUtterance(t); u.pitch = Math.max(0.1, Math.min(2, rate() * 1.15)); u.rate = K.speech;
    let on = true; const flap = () => { if (!on) return; const v = 0.3 + Math.random() * 0.7; mouth.style.setProperty("--open", String(v * 1.1)); p3?.setTalk(v); setTimeout(flap, 90); };
    u.onstart = () => { cat.classList.add("talking"); flap(); };
    u.onend = u.onerror = () => { on = false; cat.classList.remove("talking"); mouth.style.setProperty("--open", "0"); p3?.setTalk(0); };
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  };
  say.addEventListener("keydown", (e) => { if (e.key === "Enter") sayIt(); });

  // ── listen and repeat ──
  const L = { ctx: null, stream: null, proc: null, on: false, speaking: false, playing: false, chunks: [], pre: [], quietSince: 0, floor: 0.01, startedAt: 0, held: false, released: false };
  async function startListening() {
    if (!navigator.mediaDevices?.getUserMedia) { toast("This browser can't use the microphone"); return; }
    try { L.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch { toast("Allow the microphone so I can hear you"); P.listen = false; savePrefs(P); paintListen(); return; }
    L.ctx = new AudioContext();
    const src = L.ctx.createMediaStreamSource(L.stream);
    L.proc = L.ctx.createScriptProcessor(2048, 1, 1);
    const silent = L.ctx.createGain(); silent.gain.value = 0;
    src.connect(L.proc); L.proc.connect(silent).connect(L.ctx.destination);
    L.proc.onaudioprocess = (e) => {
      if (L.playing) return;
      const d = e.inputBuffer.getChannelData(0);
      let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] * d[i];
      const rms = Math.sqrt(sum / (d.length / 4));
      const copy = new Float32Array(d);
      if (!L.speaking) {
        L.floor = L.floor * 0.97 + Math.min(rms, 0.05) * 0.03;
        L.pre.push(copy); if (L.pre.length > 6) L.pre.shift();   // keep ~0.25 s before you start
        if (L.held || rms > Math.max(0.02, L.floor * 3.2)) { L.speaking = true; L.chunks = [...L.pre]; L.startedAt = performance.now(); L.quietSince = 0; cat.classList.add("listening"); p3?.setListening(true); status.textContent = "Listening…"; }
      } else {
        L.chunks.push(copy);
        const loud = rms > Math.max(0.015, L.floor * 2.2);
        if (loud) L.quietSince = 0; else if (!L.quietSince) L.quietSince = performance.now();
        const long = performance.now() - L.startedAt > 12000;
        // done: a pause (unless the talk button is held down), or 12 s, or the button let go
        if ((!L.held && L.quietSince && performance.now() - L.quietSince > 650) || long || L.released) { L.speaking = false; L.released = false; cat.classList.remove("listening"); p3?.setListening(false); repeat(L.chunks, L.ctx.sampleRate); L.chunks = []; }
      }
    };
    L.on = true; paintListen();
    status.textContent = idleText();
    if (L.ctx.state === "suspended") L.ctx.resume().catch(() => {});
  }
  function stopListening() {
    L.on = false; L.speaking = false;
    try { L.proc?.disconnect(); } catch {}
    L.stream?.getTracks().forEach((t) => t.stop());
    L.ctx?.close().catch(() => {});
    Object.assign(L, { ctx: null, stream: null, proc: null });
    cat?.classList.remove("listening"); p3?.setListening(false); paintListen(); status.textContent = idleText();
  }
  // Your voice, shifted and filtered to sound like this animal.
  function voiceChain(ctx) {
    const nodes = [];
    if (K.hp) { const f = ctx.createBiquadFilter(); f.type = "highpass"; f.frequency.value = K.hp; nodes.push(f); }
    if (K.peak) { const f = ctx.createBiquadFilter(); f.type = "peaking"; f.frequency.value = K.peak[0]; f.Q.value = 1.2; f.gain.value = K.peak[1]; nodes.push(f); }
    if (K.lp) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = K.lp; nodes.push(f); }
    if (nodes.length) nodes.reduce((a, b) => (a.connect(b), b));
    return nodes;
  }
  // Your voice in the pet's: pitch moved without the tape speed-up (fx/voiceshift), an octave-down
  // layer and a little growl for the big ones, the species' filters, and the mouth (2D and 3D)
  // following how loud it is, slice by slice.
  function repeat(chunks, sr) {
    const n = chunks.reduce((s2, c) => s2 + c.length, 0);
    if (n < sr * 0.35) { status.textContent = "Say something!"; return; }
    const x = new Float32Array(n);
    let o = 0; for (const c of chunks) { x.set(c, o); o += c.length; }
    L.playing = true; status.textContent = `${looks.name} is thinking…`;
    setTimeout(() => play(x, sr), 30);   // let the status paint before the (short) number crunching
  }
  function play(x, sr) {
    if (!L.ctx) { L.playing = false; return; }
    const pitchR = rate();
    let voice = shiftVoice(x, sr, { pitch: pitchR, tempo: K.tempo || 1 });
    if (K.sub) {
      const low = shiftVoice(x, sr, { pitch: pitchR * 0.5, tempo: K.tempo || 1 }), mixd = new Float32Array(voice.length);
      for (let i = 0; i < voice.length; i++) mixd[i] = voice[i] * (1 - K.sub * 0.4) + (low[i] || 0) * K.sub;
      voice = mixd;
    }
    const env = envelope(voice, sr, 60);
    const buf = L.ctx.createBuffer(1, voice.length, sr); buf.getChannelData(0).set(voice);
    const srcNode = L.ctx.createBufferSource(); srcNode.buffer = buf;
    const gain = L.ctx.createGain(); gain.gain.value = 1.5;
    const chain = voiceChain(L.ctx);
    if (K.growl) {
      const sh = L.ctx.createWaveShaper(), curve = new Float32Array(1024), k = K.growl * 12;
      for (let i = 0; i < 1024; i++) { const v = (i / 1023) * 2 - 1; curve[i] = ((1 + k) * v) / (1 + k * Math.abs(v)); }
      sh.curve = curve; sh.oversample = "2x"; chain.push(sh);
      if (chain.length > 1) chain[chain.length - 2].connect(sh);
    }
    if (chain.length) { srcNode.connect(chain[0]); chain[chain.length - 1].connect(gain); } else srcNode.connect(gain);
    gain.connect(L.ctx.destination);
    cat.classList.add("talking"); status.textContent = `${looks.name} is talking…`;
    p3?.setListening(false);
    let raf = 0;
    const start = L.ctx.currentTime;
    const move = () => {
      const v = env[Math.min(env.length - 1, Math.floor((L.ctx.currentTime - start) * 60))] || 0;
      const open = v < 0.08 ? 0 : Math.min(1, v * 1.25);
      mouth.style.setProperty("--open", String(open * 1.2)); p3?.setTalk(open);
      raf = requestAnimationFrame(move);
    };
    move();
    srcNode.onended = () => {
      cancelAnimationFrame(raf); mouth.style.setProperty("--open", "0"); p3?.setTalk(0); cat.classList.remove("talking");
      if (Math.random() < 0.4) sound("mew");   // and a little woof / squeak / meow of its own
      setTimeout(() => { L.playing = false; if (L.on) status.textContent = "Say something!"; }, 450);
    };
    srcNode.start();
  }
  const paintListen = () => { listenBtn.textContent = L.on ? "🎤 Listening: on" : "🎤 Talk to me"; listenBtn.classList.toggle("ghost", !L.on); };
  listenBtn.addEventListener("click", () => { if (L.on) { stopListening(); P.listen = false; } else { startListening(); P.listen = true; } savePrefs(P); });
  // Hold to talk: everything said while it's held is repeated when you let go (no waiting
  // for a pause; handy in a noisy room). Tap "Talk to me" instead for hands-free.
  const holdBtn = h("button.btn.tc-hold", { type: "button", "aria-label": "Hold to talk" }, "🎙️ Hold to talk");
  const press = async (e) => {
    e.preventDefault(); holdBtn.setPointerCapture?.(e.pointerId);
    if (!L.on) await startListening();
    if (!L.on || L.playing) return;
    L.held = true; L.released = false; holdBtn.classList.add("on"); navigator.vibrate?.(10);
  };
  const letGo = () => { if (!L.held) return; L.held = false; holdBtn.classList.remove("on"); if (L.speaking) L.released = true; };
  holdBtn.addEventListener("pointerdown", press);
  holdBtn.addEventListener("pointerup", letGo); holdBtn.addEventListener("pointercancel", letGo); holdBtn.addEventListener("lostpointercapture", letGo);
  holdBtn.addEventListener("contextmenu", (e) => e.preventDefault());

  // ── draw (and redraw whenever you change your pet) ──
  function paint() {
    looks = looksOf(store.me); K = kindOf(looks.species);
    const wasTalking = cat?.classList.contains("talking");
    stage.innerHTML = petFace(looks);
    cat = stage.firstElementChild;
    // At full effects the pet is 3D: the drawing stays (invisible) for the taps and as the fallback.
    if (full3D()) {
      if (p3) p3.setLooks(looks); else p3 = upgrade3D(host3d, looks);
      moodWatch?.disconnect();
      moodWatch = new MutationObserver(() => {
        const cl = cat.classList, st = cl.contains("sleep") ? "sleep" : cl.contains("chew") ? "eat" : ["happy", "bounce", "jump", "puff"].some((k) => cl.contains(k)) ? "happy"
          : cl.contains("talking") || cl.contains("listening") ? "sit" : cl.contains("tilt") ? "groom" : "sit";
        host3d.className = `tc-3d ${st}`;
      });
      moodWatch.observe(cat, { attributes: true, attributeFilter: ["class"] });
    } else if (p3) { p3.destroy(); p3 = null; }
    mouth = cat.querySelector(".tc-mouth");
    if (wasTalking) cat.classList.add("talking");
    say.placeholder = `Make ${looks.name} say something…`;
    pitch.value = String(rate());
    choose.classList.toggle("hidden", chosen());
    hint.textContent = `Tap ${looks.name}'s head, tummy, tail or paws. Drag to stroke. What you say is played back on this phone only, never saved or sent.`;
    acts.replaceChildren(listenBtn, holdBtn,
      h("button.tc-act", { type: "button", onclick: feed }, K.food[0], h("small", K.food[1])),
      h("button.tc-act", { type: "button", onclick: drink }, K.drink[0], h("small", K.drink[1])),
      h("button.tc-act", { type: "button", onclick: toy }, K.toy[0], h("small", K.toy[1])),
      h("button.tc-act", { type: "button", onclick: call }, "🐾", h("small", K.word)),
      h("button.tc-act", { type: "button", onclick: nap }, "😴", h("small", "Nap")));
    if (!L.playing && !L.speaking) status.textContent = idleText();
    const title = document.querySelector(".appbar .title");
    if (title && stage.isConnected && location.hash.startsWith("#/pet/talk")) title.textContent = `Talk to ${looks.name}`;
  }
  paintListen();
  paint();
  const off = bus.on("profile", paint);

  view.append(h("div.tc",
    choose,
    h("div.tc-wrap", stage, host3d, fx, bubble),
    status,
    acts,
    h("div.tc-say", say, h("button.btn", { type: "button", onclick: sayIt }, "Say it")),
    h("label.tc-pitch", h("span", { title: "Deeper" }, "🐻"), pitch, h("span", { title: "Squeakier" }, "🐭"), h("small.muted", "voice")),
    hint));
  // Leaving: the drawing stays hidden while the 3D pet lets go, so it never flashes up before the next page's 3D pet.
  return () => { off(); stopListening(); clearInterval(blinker); moodWatch?.disconnect(); if (p3) stage.style.visibility = "hidden"; p3?.destroy(); try { speechSynthesis.cancel(); } catch {} };
}
