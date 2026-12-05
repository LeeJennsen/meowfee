import { devicePrefs } from "../application/prefs.js";
// fx/sound — gentle sound effects and optional ambient music, made live with the
// Web Audio API (no audio files to download, nothing copyrighted). Soft, rounded
// tones in a pentatonic scale to match Meowfee's calm notebook look.
// Settings: meowfee.sound {effects, music, volume, style}, saved to your account (core/prefsync).
const KEY = "meowfee.sound";
// Until someone changes it: sound effects on, music on, lo-fi beats.
const DEFAULTS = { effects: true, music: true, volume: 0.7, style: "lofi", pack: "chimes",
  fx_vol: 0.8, pet_vol: 0.8, music_vol: 0.6, ring_vol: 0.9, call_vol: 1.5, ringtone: "classic", ringback: "soft" };
export function soundPrefs() {
  try { return { ...DEFAULTS, ...(JSON.parse(devicePrefs.getItem(KEY)) || {}) }; }
  catch { return { ...DEFAULTS }; }
}
export function setSound(p) {
  const next = { ...soundPrefs(), ...p };
  try { devicePrefs.setItem(KEY, JSON.stringify(next)); } catch {}
  applyLevels(next);
  if ("music" in p) next.music ? startMusic() : stopMusic();
  return next;
}

let ctx = null, master = null, reverb = null, fxBus = null, petBus = null, ringBus = null;
const musicLevel = () => soundPrefs().music_vol ?? 0.6;
function applyLevels(p) {
  if (!master) return;
  master.gain.value = p.volume;
  fxBus.gain.value = p.fx_vol ?? 0.8; petBus.gain.value = p.pet_vol ?? 0.8; ringBus.gain.value = p.ring_vol ?? 0.9;
  if (musicBus && current && !ducked) musicBus.gain.setTargetAtTime(musicLevel(), ctx.currentTime, 0.2);
}
function audio() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    // Phones crackle when the audio buffer runs dry: give them a bigger one.
    const phone = matchMedia?.("(pointer: coarse)").matches;
    try { ctx = new C(phone ? { latencyHint: "playback" } : undefined); } catch { ctx = new C(); }
    // A limiter at the end: many notes at once can't clip into static.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6; limiter.knee.value = 6; limiter.ratio.value = 12; limiter.attack.value = 0.003; limiter.release.value = 0.25;
    limiter.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = soundPrefs().volume; master.connect(limiter);
    // one channel each, so effects, pet sounds and music have their own volume
    fxBus = ctx.createGain(); fxBus.connect(master);
    petBus = ctx.createGain(); petBus.connect(master);
    ringBus = ctx.createGain(); ringBus.connect(master);
    applyLevels(soundPrefs());
    // a short soft room: a feedback delay, filtered
    const d = ctx.createDelay(); d.delayTime.value = 0.18;
    const fb = ctx.createGain(); fb.gain.value = 0.28;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2400;
    reverb = ctx.createGain(); reverb.gain.value = 0.35;
    reverb.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(master);
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}
// Browsers only allow sound after a tap: unlock on the first one.
// Music starts with your first tap once you're in the app (not on the sign-in screen).
addEventListener("pointerdown", () => {
  const p = soundPrefs();
  if (p.effects || p.music) audio();
  if (p.music && !current && document.querySelector(".appbar")) startMusic();
}, { passive: true });

// One soft note: sine + a quiet octave, quick attack, gentle decay.
function note(freq, at = 0, { dur = 0.35, vol = 0.18, type = "sine", wet = true } = {}) {
  const a = audio(); if (!a) return;
  const t = a.currentTime + at;
  const g = a.createGain(); g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  for (const [mult, lvl, ty] of [[1, 1, type], [2, 0.18, "sine"]]) {
    const o = a.createOscillator(); o.type = ty; o.frequency.value = freq * mult;
    const og = a.createGain(); og.gain.value = lvl; o.connect(og).connect(g);
    o.start(t); o.stop(t + dur + 0.05);
  }
  g.connect(fxBus); if (wet) g.connect(reverb);
}

const N = { C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5, E6: 1318.5, G4: 392, A4: 440, E4: 329.63 };

// ── cat voices: a little vocal-tract model (a buzzy source through moving formants)
function voice(t, { f0 = [600, 900, 500], dur = 0.6, formants = [[900, 1400], [1600, 2400]], vol = 0.12, type = "sawtooth" } = {}) {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0[0], t); o.frequency.exponentialRampToValueAtTime(f0[1], t + dur * 0.35); o.frequency.exponentialRampToValueAtTime(f0[2], t + dur);
  const vib = a.createOscillator(), vg = a.createGain(); vib.frequency.value = 7; vg.gain.value = f0[1] * 0.02; vib.connect(vg).connect(o.frequency);
  const g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.05); g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  for (const [from, to] of formants) {
    const bp = a.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 6;
    bp.frequency.setValueAtTime(from, t); bp.frequency.exponentialRampToValueAtTime(to, t + dur * 0.4); bp.frequency.exponentialRampToValueAtTime(from * 0.8, t + dur);
    o.connect(bp).connect(g);
  }
  g.connect(petBus);
  o.start(t); vib.start(t); o.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
}
function purr(t, dur = 1.6, vol = 0.12) {
  const a = audio(); if (!a) return;
  const len = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (0.5 + 0.5 * Math.sin((2 * Math.PI * 26 * i) / a.sampleRate)) ** 3;
  const n = a.createBufferSource(); n.buffer = buf;
  const lp = a.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 380;
  const g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.2); g.gain.setValueAtTime(vol, t + dur - 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(lp).connect(g).connect(petBus); n.start(t);
}
function hiss(t, dur = 0.5, vol = 0.07) {
  const a = audio(); if (!a) return;
  const len = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const n = a.createBufferSource(); n.buffer = buf; const hp = a.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 3500;
  const g = a.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(hp).connect(g).connect(petBus); n.start(t);
}
const CAT = {
  meow: () => { const t = audio()?.currentTime; if (t == null) return; voice(t, { f0: [520 + Math.random() * 120, 820 + Math.random() * 200, 460], dur: 0.55 + Math.random() * 0.2 }); },
  mew: () => { const t = audio()?.currentTime; if (t == null) return; voice(t, { f0: [900, 1300, 1000], dur: 0.22, vol: 0.09 }); },
  mrrow: () => { const t = audio()?.currentTime; if (t == null) return; voice(t, { f0: [380, 700, 420], dur: 0.7, formants: [[600, 1100], [1300, 2000]], vol: 0.13 }); },
  trill: () => { const t = audio()?.currentTime; if (t == null) return; voice(t, { f0: [500, 760, 700], dur: 0.35, vol: 0.08, type: "triangle" }); voice(t + 0.12, { f0: [700, 900, 820], dur: 0.25, vol: 0.06, type: "triangle" }); },
  purr: () => { const t = audio()?.currentTime; if (t != null) purr(t); },
  hiss: () => { const t = audio()?.currentTime; if (t != null) hiss(t); },
  munch: () => { const a = audio(); if (!a) return; for (let i = 0; i < 4; i++) { const t = a.currentTime + i * 0.16; const n = a.createBufferSource(); const len = Math.floor(a.sampleRate * 0.05), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0); for (let j = 0; j < len; j++) d[j] = (Math.random() * 2 - 1) * (1 - j / len); n.buffer = buf; const bp = a.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1500 + Math.random() * 800; const g = a.createGain(); g.gain.value = 0.12; n.connect(bp).connect(g).connect(petBus); n.start(t); } },
};

// Every species has its own voice for each kind of moment the pets use:
// meow (happy), mew (short), mrrow (loud / thrown), trill (playful), purr (content),
// hiss (annoyed), munch (eating).
const at0 = () => audio()?.currentTime;
function rumble(t, f = 90, dur = 0.6, vol = 0.12) {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(); o.type = "sawtooth"; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 0.8, t + dur);
  const lfo = a.createOscillator(), lg = a.createGain(); lfo.frequency.value = 18; lg.gain.value = vol * 0.6; lfo.connect(lg);
  const g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  lg.connect(g.gain);
  const lp = a.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 500;
  o.connect(lp).connect(g).connect(petBus); o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
}
function thump(t, vol = 0.25) { const a = audio(); if (!a) return; const o = a.createOscillator(), g = a.createGain(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2); o.connect(g).connect(petBus); o.start(t); o.stop(t + 0.25); }
const V = (f0, dur, extra = {}) => () => { const t = at0(); if (t != null) voice(t, { f0, dur, ...extra }); };
const twice = (fn, gap = 0.22) => () => { fn(); setTimeout(fn, gap * 1000); };
export const PET_VOICES = {
  cat: CAT,
  dog: {
    meow: twice(V([300, 380, 240], 0.16, { formants: [[700, 1100], [1500, 2200]], vol: 0.16 })),   // woof woof
    mew: V([900, 1300, 900], 0.12, { vol: 0.1 }),                                                     // yip
    mrrow: V([420, 640, 470], 1.1, { formants: [[700, 1000], [1400, 1900]], vol: 0.12 }),             // awoo
    trill: () => { const a = audio(); if (!a) return; for (let i = 0; i < 4; i++) setTimeout(() => CAT.hiss && hiss(a.currentTime, 0.12, 0.03), i * 180); },   // panting
    purr: V([700, 950, 800], 0.45, { type: "triangle", vol: 0.08 }),                                   // happy whine
    hiss: () => { const t = at0(); if (t != null) rumble(t, 110, 0.7, 0.14); },                        // growl
    munch: CAT.munch,
  },
  bear: {
    meow: V([160, 230, 140], 0.6, { formants: [[400, 700], [900, 1300]], vol: 0.18 }),                // rawr
    mew: V([200, 240, 190], 0.2, { formants: [[400, 650], [900, 1200]], vol: 0.14 }),                 // grunt
    mrrow: V([140, 260, 120], 1.0, { formants: [[350, 750], [800, 1400]], vol: 0.18 }),               // big yawn
    trill: V([260, 330, 300], 0.5, { type: "triangle", formants: [[500, 600], [1000, 1100]], vol: 0.1 }),   // hum
    purr: () => { const t = at0(); if (t != null) rumble(t, 70, 1.4, 0.12); },
    hiss: () => { const t = at0(); if (t != null) hiss(t, 0.4, 0.09); },                               // huff
    munch: CAT.munch,
  },
  bunny: {
    meow: V([1300, 1700, 1400], 0.14, { type: "triangle", vol: 0.07 }), mew: V([1600, 1900, 1700], 0.08, { type: "triangle", vol: 0.06 }),
    mrrow: V([1200, 1900, 1100], 0.3, { type: "triangle", vol: 0.08 }), trill: twice(V([1500, 1800, 1600], 0.08, { type: "triangle", vol: 0.06 }), 0.12),
    purr: () => { const a = audio(); if (!a) return; for (let i = 0; i < 6; i++) setTimeout(() => click(0.03), i * 70); },   // tooth purr
    hiss: () => { const t = at0(); if (t != null) { thump(t); thump(t + 0.25); } },                  // foot thump
    munch: CAT.munch,
  },
  panda: {
    meow: V([440, 540, 420], 0.4, { formants: [[700, 1100], [1300, 2000]], vol: 0.11 }),               // bleat
    mew: V([520, 600, 500], 0.16, { vol: 0.09 }), mrrow: V([360, 560, 330], 0.8, { formants: [[600, 1000], [1200, 1800]], vol: 0.13 }),
    trill: twice(V([600, 700, 640], 0.12, { type: "triangle", vol: 0.07 })), purr: () => { const t = at0(); if (t != null) rumble(t, 85, 1.1, 0.1); },
    hiss: () => { const t = at0(); if (t != null) hiss(t, 0.3, 0.07); }, munch: CAT.munch,
  },
  fox: {
    meow: V([800, 1200, 650], 0.22, { vol: 0.11 }), mew: V([1000, 1300, 1100], 0.1, { vol: 0.09 }),
    mrrow: V([700, 1500, 600], 0.6, { formants: [[1000, 1600], [2000, 3000]], vol: 0.12 }),            // fox scream
    trill: twice(V([900, 1150, 950], 0.1, { vol: 0.08 }), 0.14), purr: V([500, 600, 520], 0.5, { type: "triangle", vol: 0.07 }),
    hiss: () => { const t = at0(); if (t != null) hiss(t, 0.4, 0.07); }, munch: CAT.munch,
  },
  hamster: {
    meow: V([1800, 2300, 1900], 0.1, { type: "triangle", vol: 0.06 }), mew: V([2100, 2400, 2200], 0.06, { type: "triangle", vol: 0.05 }),
    mrrow: twice(V([1700, 2400, 1800], 0.12, { type: "triangle", vol: 0.06 }), 0.15), trill: twice(twice(V([2000, 2300, 2100], 0.05, { type: "triangle", vol: 0.05 }), 0.08), 0.2),
    purr: () => { const a = audio(); if (!a) return; for (let i = 0; i < 8; i++) setTimeout(() => click(0.02), i * 55); },
    hiss: V([2500, 2200, 2000], 0.2, { type: "sawtooth", vol: 0.05 }), munch: () => { const a = audio(); if (!a) return; for (let i = 0; i < 8; i++) setTimeout(() => click(0.03), i * 90); },
  },
  penguin: {
    meow: V([500, 650, 480], 0.35, { type: "square", formants: [[800, 1100], [1600, 2100]], vol: 0.09 }),   // honk
    mew: V([600, 700, 620], 0.12, { type: "square", vol: 0.07 }),
    mrrow: twice(V([450, 700, 420], 0.3, { type: "square", formants: [[800, 1200], [1600, 2300]], vol: 0.1 }), 0.32),   // trumpeting
    trill: twice(V([650, 800, 700], 0.1, { type: "square", vol: 0.06 }), 0.13), purr: V([380, 420, 400], 0.6, { type: "triangle", vol: 0.07 }),
    hiss: () => { const t = at0(); if (t != null) hiss(t, 0.35, 0.06); }, munch: CAT.munch,
  },
};
// The newer animals: their own call (meow) and a close relative's other sounds.
const like = (base, meow, more = {}) => ({ ...PET_VOICES[base], meow, ...more });
Object.assign(PET_VOICES, {
  mouse: like("hamster", V([1500, 1900, 1400], 0.12, { vol: 0.06 })),
  pig: like("bear", V([260, 340, 220], 0.28, { type: "sawtooth", formants: [[500, 800], [1200, 1700]], vol: 0.09 })),   // oink
  frog: like("penguin", twice(V([180, 240, 170], 0.14, { type: "square", vol: 0.08 }), 0.16)),   // ribbit
  tiger: like("bear", V([200, 320, 160], 0.6, { type: "sawtooth", formants: [[400, 700], [900, 1400]], vol: 0.1 })),
  raccoon: like("fox", twice(V([900, 1200, 1000], 0.08, { vol: 0.06 }), 0.1)),   // chitter
  koala: like("bear", V([150, 190, 140], 0.5, { type: "sawtooth", vol: 0.08 })),
  owl: like("penguin", twice(V([420, 440, 400], 0.25, { type: "sine", vol: 0.09 }), 0.35)),   // hoo-hoo
  lion: like("bear", V([140, 260, 110], 0.8, { type: "sawtooth", formants: [[350, 650], [800, 1300]], vol: 0.11 })),   // roar
  unicorn: like("cat", V([700, 1100, 900, 600], 0.45, { vol: 0.08 })),   // neigh
  dragon: like("bear", V([160, 280, 120], 0.7, { type: "sawtooth", formants: [[300, 600], [700, 1200]], vol: 0.1 })),
});
/** The talking pet's own sounds (Pet → Talk), in its species' voice: played whatever
 * the effects setting, because there you tapped the pet to hear it. */
export function catSound(kind, species = "cat") {
  if (document.visibilityState !== "visible") return;
  try { ((PET_VOICES[species] || CAT)[kind] || CAT[kind])?.(); } catch {}
}
/** A pet's voice: petVoice("dog", "meow") barks. */
export function petVoice(species, kind) {
  const p = soundPrefs();
  if (inCall || playingNow.size > 0 || p.pets === false || document.visibilityState !== "visible") return;
  try { ((PET_VOICES[species] || PET_VOICES.cat)[kind] || CAT[kind])?.(); } catch {}
}

// ── sound packs for the app's effects ────────────────────────────────────────
const blip = (f, at, o = {}) => note(f, at, o);
const PACKS = {
  chimes: {
    tap: () => blip(N.A5, 0, { dur: 0.08, vol: 0.05, wet: false }),
    send: () => { blip(N.E5, 0, { dur: 0.18, vol: 0.12 }); blip(N.A5, 0.07, { dur: 0.25, vol: 0.12 }); },
    receive: () => { blip(N.G5, 0, { dur: 0.3, vol: 0.14 }); blip(N.C6, 0.12, { dur: 0.45, vol: 0.12 }); },
    success: () => [N.C5, N.E5, N.G5, N.C6].forEach((f, i) => blip(f, i * 0.08, { dur: 0.5, vol: 0.12 })),
    error: () => { blip(N.E4, 0, { dur: 0.25, vol: 0.12, type: "triangle" }); blip(329.63 * 0.94, 0.12, { dur: 0.3, vol: 0.1, type: "triangle" }); },
    open: () => blip(N.D5, 0, { dur: 0.15, vol: 0.05 }),
  },
  bubbles: {
    tap: () => bubble(900, 0.06), send: () => { bubble(500, 0.1); bubble(900, 0.12, 0.08); }, receive: () => { bubble(1200, 0.1); bubble(700, 0.14, 0.09); },
    success: () => [400, 600, 900, 1300].forEach((f, i) => bubble(f, 0.12, i * 0.07)), error: () => bubble(250, 0.2), open: () => bubble(700, 0.07),
  },
  marimba: {
    tap: () => mar(N.G5, 0, 0.05), send: () => { mar(N.C5, 0); mar(N.G5, 0.08); }, receive: () => { mar(N.E5, 0); mar(N.C6, 0.1); },
    success: () => [N.C5, N.E5, N.G5, N.C6, N.E6].forEach((f, i) => mar(f, i * 0.07)), error: () => { mar(N.E4, 0); mar(N.E4 * 0.94, 0.14); }, open: () => mar(N.D5, 0, 0.06),
  },
  retro: {
    tap: () => sq(1200, 0, 0.03), send: () => { sq(660, 0, 0.06); sq(990, 0.06, 0.08); }, receive: () => { sq(990, 0, 0.06); sq(1320, 0.07, 0.1); },
    success: () => [523, 659, 784, 1046, 1318].forEach((f, i) => sq(f, i * 0.06, 0.07)), error: () => { sq(200, 0, 0.12); sq(150, 0.12, 0.2); }, open: () => sq(880, 0, 0.04),
  },
  kitty: {
    tap: () => blip(N.A5, 0, { dur: 0.06, vol: 0.04, wet: false }), send: () => CAT.mew(), receive: () => CAT.trill(), success: () => CAT.meow(), error: () => CAT.hiss(), open: () => blip(N.D5, 0, { dur: 0.12, vol: 0.04 }),
  },
  clicks: {
    tap: () => click(0.04), send: () => { click(0.07); click(0.05, 0.05); }, receive: () => { click(0.06); click(0.06, 0.09); }, success: () => [0, 0.06, 0.12].forEach((d) => click(0.07, d)), error: () => click(0.1), open: () => click(0.03),
  },
};
function bubble(f, dur, at = 0) { const a = audio(); if (!a) return; const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain(); o.type = "sine"; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.9, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.14, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(fxBus); o.start(t); o.stop(t + dur + 0.02); }
function mar(f, at, vol = 0.12) { const a = audio(); if (!a) return; const t = a.currentTime + at, g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5); for (const [m, l] of [[1, 1], [4, 0.25], [10, 0.06]]) { const o = a.createOscillator(), og = a.createGain(); o.frequency.value = f * m; og.gain.value = l; o.connect(og).connect(g); o.start(t); o.stop(t + 0.55); } g.connect(fxBus); g.connect(reverb); }
function sq(f, at, dur) { const a = audio(); if (!a) return; const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain(); o.type = "square"; o.frequency.value = f; g.gain.setValueAtTime(0.05, t); g.gain.setValueAtTime(0.0001, t + dur); o.connect(g).connect(fxBus); o.start(t); o.stop(t + dur + 0.01); }
function click(vol, at = 0) { const a = audio(); if (!a) return; const t = a.currentTime + at, len = Math.floor(a.sampleRate * 0.012), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2; const n = a.createBufferSource(); n.buffer = buf; const g = a.createGain(); g.gain.value = vol * 3; n.connect(g).connect(fxBus); n.start(t); }
export const SOUND_PACKS = [["chimes", "🎐 Soft chimes"], ["bubbles", "🫧 Bubbles"], ["marimba", "🪘 Marimba"], ["retro", "👾 8-bit"], ["kitty", "🐱 Kitty"], ["clicks", "⌨️ Clicks"]];
const SOUNDS = {
  pet: () => (Math.random() < 0.5 ? CAT.purr() : CAT.mew()),
  treat: () => CAT.munch(),
  ...Object.fromEntries(Object.keys(CAT).map((k) => [`cat:${k}`, CAT[k]])),
};
/** play("send" | "receive" | "success" | "error" | "tap" | "open" | "pet" | "treat" | "cat:meow" …) */
export function play(name) {
  if (inCall || !soundPrefs().effects || document.visibilityState !== "visible") return;
  const k = soundPrefs().custom_fx?.[name];   // your own sound for this moment
  if (k && isCustom(k)) { audio(); playCustomOnce(k); return; }
  const pack = PACKS[soundPrefs().pack] || PACKS.chimes;
  try { (pack[name] || SOUNDS[name])?.(); } catch {}
}
export function previewPack(k) { const p = PACKS[k]; if (!p) return; try { audio(); p.receive(); setTimeout(() => p.success(), 450); } catch {} }

// ── music: a little generative band ─────────────────────────────────────────
// Each style is a tempo, a chord loop and a pattern that plays synthesised
// instruments step by step. All made live, so it never repeats exactly and nothing
// is downloaded. Plays only while Meowfee is on screen.
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
let OUT = null;
const outNode = () => OUT || musicBus;
let musicBus = null, noiseBuf = null, seqTimer = 0, nextT = 0, stepN = 0, beds = [], current = null;
function bus2() {
  const a = audio(); if (!a) return null;
  if (!musicBus) { musicBus = a.createGain(); musicBus.gain.value = musicLevel(); musicBus.connect(master); }
  return a;
}
function noise() {
  const a = audio();
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const n = a.createBufferSource(); n.buffer = noiseBuf; return n;
}
function env(g, t, { a = 0.01, d = 0.3, v = 0.2, s = 0, r = 0.2, hold = 0 } = {}) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), t + a);
  if (s) { g.gain.exponentialRampToValueAtTime(Math.max(v * s, 0.0002), t + a + d); g.gain.setValueAtTime(Math.max(v * s, 0.0002), t + a + d + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d + hold + r); return t + a + d + hold + r; }
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); return t + a + d;
}
function osc(type, f, t, end, out, detune = 0) {
  const o = audio().createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune;
  o.connect(out); o.start(t); o.stop(end + 0.05); return o;
}
function filt(type, f, q = 0.7) { const x = audio().createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; }
const wet = (node, amount = 0.3) => { const g = audio().createGain(); g.gain.value = amount; node.connect(g); g.connect(reverb); };
// instruments: (time, midi note, length in seconds, volume)
const INST = {
  bell(t, m, len, v = 0.06) { const g = audio().createGain(); const end = env(g, t, { a: 0.005, d: Math.max(1.2, len), v }); osc("sine", mtof(m), t, end, g); osc("sine", mtof(m) * 2.01, t, end, g); g.connect(outNode()); wet(g, 0.5); },
  epiano(t, m, len, v = 0.05) {   // a soft Rhodes: sine with a little FM shimmer
    const a = audio(), g = a.createGain(), end = env(g, t, { a: 0.01, d: 0.4, s: 0.5, hold: len * 0.6, r: 0.6, v });
    const car = osc("sine", mtof(m), t, end, g), mod = a.createOscillator(), mg = a.createGain();
    mod.frequency.value = mtof(m) * 1; mg.gain.setValueAtTime(mtof(m) * 0.6, t); mg.gain.exponentialRampToValueAtTime(1, t + 0.6);
    mod.connect(mg).connect(car.frequency); mod.start(t); mod.stop(end + 0.05);
    const lp = filt("lowpass", 2400); g.connect(lp).connect(outNode()); wet(lp, 0.25);
  },
  piano(t, m, len, v = 0.07) {
    const g = audio().createGain(), end = env(g, t, { a: 0.004, d: 0.25, s: 0.35, hold: len * 0.5, r: 0.9, v });
    osc("triangle", mtof(m), t, end, g); osc("sine", mtof(m) * 2, t, end, g);
    const lp = filt("lowpass", 1800 + m * 12); g.connect(lp).connect(outNode()); wet(lp, 0.3);
  },
  pluck(t, m, len, v = 0.06) {   // nylon/steel guitar-ish: bright attack, filter closes fast
    const g = audio().createGain(), end = env(g, t, { a: 0.003, d: Math.min(1.4, 0.4 + len), v }), lp = filt("lowpass", 4000, 2);
    lp.frequency.setValueAtTime(5000, t); lp.frequency.exponentialRampToValueAtTime(500, t + 0.35);
    osc("sawtooth", mtof(m), t, end, g); osc("triangle", mtof(m) * 0.5, t, end, g);
    g.connect(lp).connect(outNode()); wet(lp, 0.2);
  },
  pad(t, m, len, v = 0.025) {
    const g = audio().createGain(), end = env(g, t, { a: Math.min(1.5, len * 0.4), d: 0.2, s: 0.9, hold: len * 0.5, r: 1.2, v }), lp = filt("lowpass", 900);
    for (const d of [-8, 8]) osc("sawtooth", mtof(m), t, end, g, d);
    g.connect(lp).connect(outNode()); wet(lp, 0.5);
  },
  strings(t, m, len, v = 0.022) {
    const g = audio().createGain(), end = env(g, t, { a: 0.6, d: 0.3, s: 0.85, hold: len * 0.6, r: 1, v }), lp = filt("lowpass", 1600);
    for (const d of [-12, 0, 11]) osc("sawtooth", mtof(m), t, end, g, d);
    g.connect(lp).connect(outNode()); wet(lp, 0.6);
  },
  square(t, m, len, v = 0.03) { const g = audio().createGain(), end = env(g, t, { a: 0.003, d: 0.05, s: 0.7, hold: len * 0.7, r: 0.05, v }); osc("square", mtof(m), t, end, g); g.connect(outNode()); },
  saw(t, m, len, v = 0.03) {
    const g = audio().createGain(), end = env(g, t, { a: 0.01, d: 0.2, s: 0.6, hold: len * 0.6, r: 0.3, v }), lp = filt("lowpass", 2600, 4);
    lp.frequency.setValueAtTime(3200, t); lp.frequency.exponentialRampToValueAtTime(900, t + len);
    osc("sawtooth", mtof(m), t, end, g, -5); osc("sawtooth", mtof(m), t, end, g, 5); g.connect(lp).connect(outNode()); wet(lp, 0.35);
  },
  bass(t, m, len, v = 0.09) { const g = audio().createGain(), end = env(g, t, { a: 0.01, d: 0.15, s: 0.6, hold: len * 0.6, r: 0.12, v }), lp = filt("lowpass", 500); osc("triangle", mtof(m), t, end, g); osc("sine", mtof(m), t, end, g); g.connect(lp).connect(outNode()); },
  gong(t, m, len, v = 0.05) {   // metallic: inharmonic partials, like a bonang/saron
    const g = audio().createGain(), end = env(g, t, { a: 0.002, d: 1.6, v });
    for (const [r, l] of [[1, 1], [2.76, 0.4], [5.4, 0.2]]) { const og = audio().createGain(); og.gain.value = l; og.connect(g); osc("sine", mtof(m) * r, t, end, og); }
    g.connect(outNode()); wet(g, 0.45);
  },
  musicbox(t, m, len, v = 0.05) { const g = audio().createGain(), end = env(g, t, { a: 0.002, d: 1.1, v }); osc("triangle", mtof(m + 12), t, end, g); osc("sine", mtof(m + 24) * 1.002, t, end, g); g.connect(outNode()); wet(g, 0.55); },
  // drums
  kick(t, _m, _l, v = 0.25) { const a = audio(), g = a.createGain(), o = a.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); env(g, t, { a: 0.002, d: 0.3, v }); o.connect(g).connect(outNode()); o.start(t); o.stop(t + 0.35); },
  snare(t, _m, _l, v = 0.08) { const n = noise(), g = audio().createGain(), bp = filt("bandpass", 1800, 0.8); env(g, t, { a: 0.002, d: 0.18, v }); n.connect(bp).connect(g).connect(outNode()); wet(g, 0.2); n.start(t); n.stop(t + 0.25); },
  brush(t, _m, _l, v = 0.035) { const n = noise(), g = audio().createGain(), bp = filt("bandpass", 3000, 0.5); env(g, t, { a: 0.03, d: 0.22, v }); n.connect(bp).connect(g).connect(outNode()); n.start(t); n.stop(t + 0.3); },
  hat(t, _m, _l, v = 0.03) { const n = noise(), g = audio().createGain(), hp = filt("highpass", 7500); env(g, t, { a: 0.001, d: 0.05, v }); n.connect(hp).connect(g).connect(outNode()); n.start(t); n.stop(t + 0.08); },
  rim(t, _m, _l, v = 0.05) { const g = audio().createGain(), bp = filt("bandpass", 2200, 6); env(g, t, { a: 0.001, d: 0.04, v }); osc("square", 800, t, t + 0.05, bp); bp.connect(g).connect(outNode()); },
  shaker(t, _m, _l, v = 0.02) { const n = noise(), g = audio().createGain(), hp = filt("highpass", 5000); env(g, t, { a: 0.02, d: 0.06, v }); n.connect(hp).connect(g).connect(outNode()); n.start(t); n.stop(t + 0.1); },
};
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];
const chance = (p) => Math.random() < p;
// Chords as MIDI notes (C4 = 60). Progressions loop one chord per bar.
const C = { C: [60, 64, 67], Cmaj7: [60, 64, 67, 71], Am: [57, 60, 64], Am7: [57, 60, 64, 67], F: [53, 57, 60], Fmaj7: [53, 57, 60, 64], G: [55, 59, 62], G7: [55, 59, 62, 65],
  Dm7: [62, 65, 69, 72], Em: [52, 55, 59], Em7: [52, 55, 59, 62], D: [50, 54, 57], Bb: [58, 62, 65], Ebmaj7: [63, 67, 70, 74], Fm7: [65, 68, 72, 75], Bb7: [58, 62, 65, 68], Gm7: [55, 58, 62, 65], C7: [60, 64, 67, 70] };
const prog = (...names) => names.map((n) => C[n]);
// pattern(step, bar, chord, t, stepDur): plays one step
export const MUSIC_STYLES = [
  { k: "chimes", g: "Calm", n: "🎐 Calm chimes", bpm: 60, steps: 8, prog: prog("Cmaj7", "Am7", "Fmaj7", "G"), p(s, _b, ch, t, d) {
    if (s === 0) ch.forEach((m) => INST.pad(t, m - 12, d * 8, 0.012));
    if (chance(0.45)) INST.bell(t, pick([...ch, ch[0] + 12, ch[1] + 12]) + 12, 2, 0.04);
  } },
  { k: "piano", g: "Calm", n: "🎹 Soft piano", bpm: 72, steps: 8, prog: prog("C", "G", "Am", "F"), p(s, _b, ch, t, d) {
    if (s === 0) INST.piano(t, ch[0] - 12, d * 8, 0.06);
    INST.piano(t, [ch[0], ch[1], ch[2], ch[1] + 12, ch[2] + 12, ch[1] + 12, ch[2], ch[1]][s], d * 2, 0.045);
    if (s === 4 && chance(0.5)) INST.piano(t + d * 0.5, ch[2] + 12, d * 3, 0.035);
  } },
  { k: "lofi", g: "Beats", n: "☕ Lo-fi beats", bpm: 78, steps: 16, swing: 0.12, prog: prog("Fmaj7", "Em7", "Dm7", "Cmaj7"), p(s, _b, ch, t, d) {
    if (s === 0 || s === 8) ch.forEach((m) => INST.epiano(t, m, d * 7, 0.03));
    if ([0, 7, 10].includes(s)) INST.kick(t, 0, 0, 0.2);
    if (s === 4 || s === 12) INST.snare(t, 0, 0, 0.05);
    if (s % 2 === 0) INST.hat(t, 0, 0, s % 4 ? 0.015 : 0.025);
    if (s === 0) INST.bass(t, ch[0] - 24, d * 6); if (s === 10) INST.bass(t, ch[2] - 24, d * 4);
    if (chance(0.08)) INST.epiano(t, pick(ch) + 12, d * 3, 0.02);
  } },
  { k: "jazz", g: "Café", n: "🎷 Jazz café", bpm: 112, steps: 8, swing: 0.18, prog: prog("Dm7", "G7", "Cmaj7", "Am7"), p(s, b, ch, t, d) {
    if (s % 2 === 0) INST.bass(t, (s === 0 ? ch[0] : pick(ch.concat(ch[0] + 2))) - 24, d * 1.8, 0.08);   // walking bass
    if (s === 0 || (s === 5 && chance(0.6))) ch.forEach((m) => INST.epiano(t, m, d * 2, 0.025));
    if (s % 2 === 0) INST.hat(t, 0, 0, 0.02); if (s % 2 === 1 && chance(0.6)) INST.hat(t, 0, 0, 0.012);
    if (s === 2 || s === 6) INST.brush(t);
    if (b % 2 && chance(0.35)) INST.piano(t, pick(ch) + 12 + pick([0, 2, -1]), d * 1.5, 0.035);
  } },
  { k: "bossa", g: "Café", n: "🌴 Bossa nova", bpm: 128, steps: 16, prog: prog("Cmaj7", "Dm7", "Em7", "Dm7"), p(s, _b, ch, t, d) {
    if ([0, 3, 6, 10, 13].includes(s)) ch.forEach((m, i) => INST.pluck(t + i * 0.012, m, d * 2, 0.025));
    if (s === 0 || s === 8) INST.bass(t, ch[0] - 24, d * 3); if (s === 6 || s === 14) INST.bass(t, ch[2] - 24, d * 2);
    if ([0, 3, 6, 10, 12].includes(s)) INST.rim(t, 0, 0, 0.03);
    if (s % 2 === 0) INST.shaker(t, 0, 0, 0.012);
  } },
  { k: "pop", g: "Upbeat", n: "✨ Pop (K-pop / J-pop)", bpm: 118, steps: 16, prog: prog("F", "G", "Em", "Am"), p(s, _b, ch, t, d) {
    if (s % 4 === 0) INST.kick(t, 0, 0, 0.22); if (s === 4 || s === 12) INST.snare(t, 0, 0, 0.07);
    if (s % 2 === 1) INST.hat(t, 0, 0, 0.025);
    if (s % 2 === 0) INST.bass(t, ch[0] - 24 + (s % 8 === 6 ? 12 : 0), d * 1.6, 0.07);
    if (s === 0) ch.forEach((m) => INST.pad(t, m, d * 16, 0.015));
    if ([0, 3, 6, 8, 11, 14].includes(s)) INST.pluck(t, [ch[2] + 12, ch[1] + 12, ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[0] + 24][[0, 3, 6, 8, 11, 14].indexOf(s)], d, 0.03);
  } },
  { k: "reggae", g: "Upbeat", n: "🇯🇲 Reggae", bpm: 76, steps: 8, prog: prog("Am", "G", "F", "G"), p(s, _b, ch, t, d) {
    if (s === 2 || s === 6) ch.forEach((m, i) => INST.pluck(t + i * 0.006, m, d * 0.5, 0.035));   // the off-beat skank
    if (s === 4) { INST.kick(t, 0, 0, 0.22); INST.rim(t, 0, 0, 0.05); }
    if ([0, 3, 5].includes(s)) INST.bass(t, ch[s === 5 ? 2 : 0] - 24, d * 1.8, 0.1);
    INST.hat(t, 0, 0, 0.012);
  } },
  { k: "synthwave", g: "Electronic", n: "🌆 Synthwave", bpm: 100, steps: 16, prog: prog("Am", "F", "C", "G"), p(s, _b, ch, t, d) {
    INST.bass(t, ch[0] - 24 + (s % 2 ? 12 : 0), d * 0.9, 0.06);
    if (s % 4 === 0) INST.kick(t, 0, 0, 0.2); if (s === 4 || s === 12) INST.snare(t, 0, 0, 0.09);
    if (s === 0) ch.forEach((m) => INST.pad(t, m, d * 16, 0.02));
    INST.saw(t, [ch[0], ch[1], ch[2], ch[1]][s % 4] + 12, d * 0.8, 0.012);
  } },
  { k: "chiptune", g: "Electronic", n: "👾 Chiptune", bpm: 140, steps: 16, prog: prog("C", "Am", "F", "G"), p(s, _b, ch, t, d) {
    INST.square(t, [ch[0], ch[1], ch[2]][s % 3] + 12, d * 0.8, 0.015);   // arpeggio
    if (s % 4 === 0) INST.square(t, ch[0] - 12, d * 2, 0.025);
    if ([0, 3, 6, 8, 10, 12, 14].includes(s) && chance(0.7)) INST.square(t, pick(ch) + 24, d * 1.5, 0.018);
    if (s % 8 === 4) INST.snare(t, 0, 0, 0.05); if (s % 8 === 0) INST.kick(t, 0, 0, 0.15);
  } },
  { k: "folk", g: "Acoustic", n: "🎸 Acoustic guitar", bpm: 92, steps: 8, prog: prog("G", "D", "Em", "C"), p(s, _b, ch, t, d) {
    const down = [0, 2, 3, 5, 6].includes(s);
    if (down) (s % 2 ? [...ch].reverse() : ch).forEach((m, i) => INST.pluck(t + i * 0.014, m - (s === 0 ? 12 : 0), d * 2, s === 0 ? 0.035 : 0.022));
    if (s === 0 || s === 4) INST.bass(t, ch[0] - 24, d * 3, 0.06);
  } },
  { k: "strings", g: "Classical", n: "🎻 Strings", bpm: 60, steps: 8, prog: prog("C", "G", "Am", "Em", "F", "C", "F", "G"), p(s, _b, ch, t, d) {
    if (s === 0) { ch.forEach((m) => INST.strings(t, m, d * 8)); INST.strings(t, ch[0] - 12, d * 8, 0.03); }
    if (s % 2 === 0) INST.piano(t, ch[s / 2 % 3] + 12, d * 3, 0.03);
  } },
  { k: "musicbox", g: "Classical", n: "🎠 Music box (waltz)", bpm: 96, steps: 6, prog: prog("C", "F", "G", "C"), p(s, _b, ch, t, d) {
    if (s === 0) INST.musicbox(t, ch[0] - 12, d * 6, 0.04); if (s === 2 || s === 4) ch.slice(1).forEach((m) => INST.musicbox(t, m - 12, d * 2, 0.022));
    if (s % 2 === 0 || chance(0.3)) INST.musicbox(t, pick(ch) + (chance(0.5) ? 12 : 0), d * 2, 0.035);
  } },
  { k: "gamelan", g: "World", n: "🪘 Gamelan (Nusantara)", bpm: 84, steps: 8, prog: [[60, 62, 63, 67, 68]], p(s, b, sc, t, d) {   // pelog-like scale
    const melody = [0, 1, 2, 4, 2, 1, 3, 2];
    INST.gong(t, sc[melody[(s + b * 3) % 8] % 5] + 12, d * 2, 0.035);
    if (s % 2 === 0) INST.gong(t, sc[(melody[s] + 2) % 5] + 24, d, 0.018);
    if (s === 0 && b % 4 === 0) INST.gong(t, 36, d * 8, 0.09);   // the big gong ends each cycle
  } },
  { k: "sleep", g: "Calm", n: "🌙 Sleep drone", bpm: 40, steps: 4, prog: prog("C", "Am", "F", "G"), p(s, _b, ch, t, d) {
    if (s === 0) ch.forEach((m) => INST.pad(t, m - 12, d * 4.5, 0.018));
    if (chance(0.2)) INST.bell(t, pick(ch) + 12, 3, 0.02);
  } },
  { k: "focus", g: "Calm", n: "🧠 Deep focus", bpm: 50, steps: 4, prog: prog("Dm7", "Dm7", "Bb", "C"), p(s, _b, ch, t, d) {
    if (s === 0) { ch.forEach((m) => INST.strings(t, m - 12, d * 4.5, 0.016)); INST.bass(t, ch[0] - 24, d * 4, 0.05); }
  } },
  { k: "mine", g: "Mine", n: "🎵 My music" },
  { k: "rain", g: "Nature", n: "🌧️ Rain", bed: "rain" },
  { k: "ocean", g: "Nature", n: "🌊 Ocean waves", bed: "ocean" },
  { k: "forest", g: "Nature", n: "🐦 Forest birds", bed: "forest" },
];
const styleOf = () => MUSIC_STYLES.find((x) => x.k === soundPrefs().style) || MUSIC_STYLES.find((x) => x.k === "lofi");

// Nature sounds: filtered noise beds, with drops / birds sprinkled on top.
function startBed(kind) {
  const a = bus2(); if (!a) return;
  const n = noise(); n.loop = true;
  const g = a.createGain(); g.gain.value = 0.0001;
  const f = kind === "rain" ? filt("highpass", 900) : kind === "ocean" ? filt("lowpass", 600) : filt("bandpass", 2500, 0.3);
  n.connect(f).connect(g).connect(outNode()); n.start();
  const level = kind === "rain" ? 0.09 : kind === "ocean" ? 0.16 : 0.02;
  g.gain.exponentialRampToValueAtTime(level, a.currentTime + 3);
  beds.push({ stop: () => { g.gain.setTargetAtTime(0.0001, a.currentTime, 0.4); setTimeout(() => { try { n.stop(); } catch {} }, 1500); } });
  if (kind === "ocean") {   // slow swells
    const lfo = a.createOscillator(), lg = a.createGain(); lfo.frequency.value = 0.09; lg.gain.value = 0.1; lfo.connect(lg).connect(g.gain); lfo.start();
    beds.push({ stop: () => { try { lfo.stop(); } catch {} } });
  }
  const extra = () => {
    if (!current?.bed) return;
    const t = a.currentTime;
    if (kind === "rain" && chance(0.7)) INST.hat(t, 0, 0, 0.01 + Math.random() * 0.02);
    if (kind === "forest" && chance(0.35)) {   // a little chirp: fast pitch sweeps
      const base = 2000 + Math.random() * 2500, cg = a.createGain(), o = a.createOscillator();
      const count = 2 + Math.floor(Math.random() * 4);
      cg.gain.value = 0.0001; o.connect(cg).connect(outNode()); wet(cg, 0.4);
      for (let i = 0; i < count; i++) {
        const s0 = t + i * 0.13;
        o.frequency.setValueAtTime(base, s0); o.frequency.exponentialRampToValueAtTime(base * (1.3 + Math.random() * 0.4), s0 + 0.07);
        cg.gain.setValueAtTime(0.0001, s0); cg.gain.exponentialRampToValueAtTime(0.045, s0 + 0.02); cg.gain.exponentialRampToValueAtTime(0.0001, s0 + 0.1);
      }
      o.start(t); o.stop(t + count * 0.13 + 0.1);
    }
    bedTimer = setTimeout(extra, kind === "rain" ? 120 + Math.random() * 300 : 600 + Math.random() * 2400);
  };
  extra();
}
let bedTimer = 0;

// Other media playing (a video, voice note, YouTube, Spotify…): background music
// fades out, and comes back when it all stops. Every <audio>/<video> is noticed by
// hooking play(); embedded players report through mediaPlaying().
const playingNow = new Set();
let ducked = false;
function updateDuck() {
  const on = playingNow.size > 0;
  if (on === ducked) return;
  ducked = on;
  if (musicBus && ctx) musicBus.gain.setTargetAtTime(on ? 0.0001 : (current ? musicLevel() : 0.0001), ctx.currentTime, on ? 0.25 : 1.2);
}
// Embedded players (YouTube, Spotify) can't be seen like <audio>/<video>, so they report in
// with a way to pause them: one source plays at a time, whatever kind it is.
const embedded = new Map();   // key -> the player ({ el, pause })
/** mediaPlaying("watch", true, player) while an embedded player plays. */
export function mediaPlaying(key, on, player) {
  if (on) {
    stopOthers(key);
    playingNow.add(key);
    if (player) embedded.set(key, player);
  } else {
    playingNow.delete(key);
  }
  updateDuck();
}
export const isMediaPlaying = () => playingNow.size > 0;

// A new source started: pause and close the previous one (an audiobook, radio, film, video…).
// "km-superseded" lets a player close itself (e.g. the Entertainment mini player).
// the same player seen twice (an embedded player showing a plain <video>) isn't "another" source
const samePlayer = (a, b) => {
  const pa = embedded.get(a), pb = embedded.get(b);
  const elOf = (x, p) => (p ? p.el : x);
  const ea = elOf(a, pa), eb = elOf(b, pb);
  return ea instanceof Element && eb instanceof Element && (ea === eb || ea.contains(eb) || eb.contains(ea));
};
function stopOthers(keep) {
  for (const o of [...playingNow]) {
    if (o === keep || samePlayer(o, keep)) continue;
    if (o instanceof HTMLMediaElement) {
      o.pause();
      o.dispatchEvent(new Event("km-superseded"));
    } else {
      try { embedded.get(o)?.pause(); } catch {}
    }
    playingNow.delete(o);
  }
}
const isInternal = (el) => el.dataset?.kmInternal;   // our own music/ringtones: not "media"
function started(el) {
  if (isInternal(el) || el.muted || el.volume === 0) return;
  stopOthers(el);
  playingNow.add(el); updateDuck();
}
function watch(el) {
  if (el.__kmWatched || isInternal(el)) return;
  el.__kmWatched = true;
  const off = () => { playingNow.delete(el); updateDuck(); };
  el.addEventListener("pause", off); el.addEventListener("ended", off); el.addEventListener("emptied", off);
  el.addEventListener("playing", () => started(el));
  el.addEventListener("volumechange", () => { el.muted || el.volume === 0 ? off() : !el.paused && started(el); });
}
if (typeof HTMLMediaElement !== "undefined") {
  // media started from code (new Audio(), .play()) — including players not on the page
  const origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) { watch(this); return origPlay.apply(this, args); };
  // media started with its own controls (a film's ▶): media events don't bubble, but capture sees them
  document.addEventListener("play", (e) => { if (e.target instanceof HTMLMediaElement) watch(e.target); }, true);
  document.addEventListener("playing", (e) => { if (e.target instanceof HTMLMediaElement) started(e.target); }, true);
}

// While a call rings or is in progress: no music, effects or pet sounds.
let inCall = false;
export function setInCall(on) {
  if (inCall === on) return;
  inCall = on;
  if (on) stopMusic();
  else if (soundPrefs().music && document.querySelector(".appbar")) setTimeout(startMusic, 600);
}
export function startMusic() {
  const a = bus2(); if (!a || current || inCall) return;
  current = styleOf();
  musicBus.gain.cancelScheduledValues(a.currentTime); musicBus.gain.setValueAtTime(ducked ? 0.0001 : musicLevel(), a.currentTime);
  if (current.bed) { startBed(current.bed); return; }
  if (current.k === "mine") { if (!startMyMusic()) { current = null; } return; }
  const st = current, stepDur = 60 / st.bpm / (st.steps === 16 ? 4 : st.steps === 6 ? 2 : st.steps === 4 ? 1 : 2);
  nextT = a.currentTime + 0.1; stepN = 0;
  const tick = () => {
    if (current !== st) return;
    if (nextT < a.currentTime) nextT = a.currentTime + 0.05;   // the timer slept (phone busy): skip, don't cram
    while (nextT < a.currentTime + 0.5) {
      const s = stepN % st.steps, bar = Math.floor(stepN / st.steps), ch = st.prog[bar % st.prog.length];
      const swing = st.swing && s % 2 === 1 ? stepDur * st.swing : 0;
      if (document.visibilityState === "visible") { try { st.p(s, bar, ch, nextT + swing, stepDur); } catch {} }
      nextT += stepDur; stepN++;
    }
    seqTimer = setTimeout(tick, 100);
  };
  tick();
}
export function stopMusic() {
  clearTimeout(seqTimer); clearTimeout(bedTimer); seqTimer = 0;
  stopMyMusic();
  current = null;
  beds.forEach((b) => b.stop()); beds = [];
  if (musicBus && ctx) musicBus.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.3);
}
/** Switch style (keeps playing if music is on). */
export function setMusicStyle(k) {
  setSound({ style: k });
  if (soundPrefs().music) { stopMusic(); setTimeout(startMusic, 350); }
}
document.addEventListener("visibilitychange", () => {
  if (!musicBus || !ctx) return;
  musicBus.gain.setTargetAtTime(document.visibilityState === "visible" && current && !ducked ? musicLevel() : 0.0001, ctx.currentTime, 0.4);
});

/** Re-read the saved settings (e.g. they just arrived from your account) and follow them. */
export function applySound() {
  const p = soundPrefs();
  applyLevels(p);
  if (!p.music) { stopMusic(); return; }
  if (current && current.k !== p.style) { stopMusic(); setTimeout(startMusic, 350); }
  else if (!current && ctx) startMusic();   // only once audio is unlocked by a tap
}

// ── alarm tones ──────────────────────────────────────────────────────────────
// A short phrase repeated every couple of seconds, through its own volume that
// can start soft and rise. Works even if music and effects are off.
export const ALARM_TONES = [
  ["chimes", "🎐 Gentle chimes"], ["sunrise", "🌅 Sunrise"], ["piano", "🎹 Rising piano"], ["harp", "🪕 Harp"],
  ["marimba", "🪘 Marimba"], ["birds", "🐦 Birdsong"], ["classic", "⏰ Classic beep"], ["digital", "📟 Digital"],
];
const PHRASE = {
  chimes: (t) => [72, 76, 79, 84].forEach((m, i) => INST.bell(t + i * 0.22, m, 1.2, 0.08)),
  sunrise: (t) => { INST.pad(t, 60, 2, 0.03); INST.pad(t, 67, 2, 0.03); [76, 79, 84].forEach((m, i) => INST.bell(t + 0.4 + i * 0.4, m, 1.5, 0.06)); },
  piano: (t) => [60, 64, 67, 72, 76, 79].forEach((m, i) => INST.piano(t + i * 0.16, m, 0.6, 0.09)),
  harp: (t) => [60, 64, 67, 71, 72, 76, 79, 83].forEach((m, i) => INST.pluck(t + i * 0.09, m, 0.8, 0.06)),
  marimba: (t) => [67, 72, 67, 76].forEach((m, i) => INST.gong(t + i * 0.25, m, 0.5, 0.07)),
  birds: (t) => { for (let i = 0; i < 3; i++) { const a = audio(), o = a.createOscillator(), g = a.createGain(), s0 = t + i * 0.35, f = 2600 + i * 400;
    o.frequency.setValueAtTime(f, s0); o.frequency.exponentialRampToValueAtTime(f * 1.5, s0 + 0.12); g.gain.setValueAtTime(0.0001, s0);
    g.gain.exponentialRampToValueAtTime(0.08, s0 + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, s0 + 0.18); o.connect(g).connect(outNode()); o.start(s0); o.stop(s0 + 0.2); } },
  classic: (t) => [0, 0.25, 0.5, 0.75].forEach((d) => INST.square(t + d, 88, 0.12, 0.05)),
  digital: (t) => [0, 0.12, 0.24, 0.6, 0.72, 0.84].forEach((d) => INST.square(t + d, 93, 0.06, 0.04)),
};
// Phone-style tones for calls.
function dual(t, f1, f2, dur, vol = 0.07) {
  const a = audio(), g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.setValueAtTime(vol, t + dur - 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  for (const f of [f1, f2]) { const o = a.createOscillator(); o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + dur + 0.02); }
  g.connect(outNode());
}
Object.assign(PHRASE, {
  phone: (t) => { dual(t, 440, 480, 0.9); dual(t + 1.1, 440, 480, 0.9); },                           // a classic ring, twice
  oldphone: (t) => { const a = audio(), o = a.createOscillator(), lfo = a.createOscillator(), lg = a.createGain(), g = a.createGain();   // bell ringer
    o.frequency.value = 1150; lfo.frequency.value = 22; lg.gain.value = 0.06; lfo.connect(lg).connect(g.gain); g.gain.value = 0.06; o.connect(g).connect(outNode());
    o.start(t); lfo.start(t); o.stop(t + 1.4); lfo.stop(t + 1.4); },
  uk: (t) => { dual(t, 400, 450, 0.4); dual(t + 0.6, 400, 450, 0.4); },
  soft: (t) => dual(t, 425, 425, 1.0, 0.04),                                                           // gentle ringback
  kitty: (t) => { const w = audio(); setTimeout(() => CAT.meow(), Math.max(0, (t - w.currentTime) * 1000)); setTimeout(() => CAT.mew(), Math.max(0, (t - w.currentTime) * 1000) + 700); },
  lofi: (t) => [[60, 64, 67, 71], [57, 60, 64, 67]].forEach((ch, i) => ch.forEach((m) => INST.epiano(t + i * 0.9, m, 0.8, 0.06))),
});
export const RINGTONES = [["phone", "📞 Classic ring"], ["oldphone", "☎️ Old phone bell"], ["uk", "🇬🇧 Double ring"], ["marimba", "🪘 Marimba"], ["chimes", "🎐 Chimes"],
  ["piano", "🎹 Piano"], ["harp", "🪕 Harp"], ["lofi", "☕ Lo-fi"], ["digital", "📟 Digital"], ["birds", "🐦 Birdsong"], ["kitty", "🐱 Kitty meows"]];
export const RINGBACKS = [["soft", "Soft tone"], ["phone", "Classic ring"], ["chimes", "Chimes"], ["lofi", "Lo-fi"], ["none", "Silent"]];
/** The call ringtone (incoming) or ringback (outgoing), until stop(). */
export function callTone(which = "in") {
  const p = soundPrefs();
  const k = which === "in" ? p.ringtone || "phone" : p.ringback || "soft";
  if (k === "none") return () => {};
  return anyRingTone(k, { ramp: false, seconds: which === "in" ? 2.6 : 3 });
}

/** Ring an alarm tone until the returned stop() is called. */
export function ringTone(kind = "chimes", { ramp = true, seconds = 2.2 } = {}) {
  const a = bus2(); if (!a) return () => {};
  const g = a.createGain(); g.connect(ringBus);
  const start = a.currentTime;
  g.gain.setValueAtTime(ramp ? 0.15 : 1, start);
  if (ramp) g.gain.linearRampToValueAtTime(1, start + 45);   // soft to full over 45 s
  let next = start + 0.05, stopped = false, timer = 0;
  const loop = () => {
    if (stopped) return;
    while (next < a.currentTime + 0.5) { OUT = g; try { (PHRASE[kind] || PHRASE.chimes)(next); } finally { OUT = null; } next += seconds; }
    timer = setTimeout(loop, 200);
  };
  loop();
  return () => { stopped = true; clearTimeout(timer); g.gain.setTargetAtTime(0.0001, a.currentTime, 0.1); setTimeout(() => g.disconnect(), 600); };
}

// ── your own sounds (uploaded audio files) ──────────────────────────────────
// Anywhere a tone is chosen, "custom:<file>" means one of your uploads. It plays
// through the matching channel, so the volume sliders apply to it too.
export const isCustom = (k) => typeof k === "string" && k.startsWith("custom:");
const fileOf = (k) => k.slice(7).replace(/[^0-9a-z.]/g, "");
function customAudio(k, bus, { loop = false } = {}) {
  const a = audio(); if (!a) return null;
  const el = new Audio(`/media/${fileOf(k)}`);
  el.dataset.kmInternal = "1"; el.crossOrigin = "anonymous"; el.loop = loop; el.preload = "auto";
  const src = a.createMediaElementSource(el), g = a.createGain();
  src.connect(g).connect(bus);
  el.play().catch(() => {});
  return { el, gain: g, stop: () => { el.pause(); el.removeAttribute("src"); el.load(); try { g.disconnect(); } catch {} } };
}
/** A one-shot custom sound on the effects (or pets) channel. */
function playCustomOnce(k, bus = fxBus) { const c = customAudio(k, bus); if (c) c.el.addEventListener("ended", () => c.stop(), { once: true }); }

// Ring tones: custom files loop on the ringtone channel, fading in like the built-in ones.
const builtinRingTone = ringTone;
export function anyRingTone(kind, opts = {}) {
  if (!isCustom(kind)) return builtinRingTone(kind, opts);
  bus2(); if (!ringBus) return () => {};
  const c = customAudio(kind, ringBus, { loop: true });
  if (!c) return () => {};
  if (opts.ramp !== false) { c.gain.gain.setValueAtTime(0.15, ctx.currentTime); c.gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 45); }
  return () => c.stop();
}

// Sound effects: a custom file per moment (new message, sent, celebration…).
export const FX_EVENTS = [["receive", "New message"], ["send", "Message sent"], ["success", "Celebration / done"], ["error", "Something went wrong"], ["tap", "Taps"]];
// "My music": your uploads as the background music, shuffled, one after another.
let playlist = [], mine = null;
export function setMyMusic(files) { playlist = files.slice(); }
export function startMyMusic() {
  bus2();
  if (!playlist.length || !musicBus) return false;
  const order = playlist.map((f) => [Math.random(), f]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  let i = 0;
  const next = () => {
    if (current?.k !== "mine") return;
    mine?.stop();
    mine = customAudio(`custom:${order[i % order.length]}`, musicBus);
    i++;
    mine?.el.addEventListener("ended", next, { once: true });
    mine?.el.addEventListener("error", () => setTimeout(next, 500), { once: true });
  };
  next();
  return true;
}
export function stopMyMusic() { mine?.stop(); mine = null; }
