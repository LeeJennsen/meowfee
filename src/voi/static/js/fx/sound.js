// fx/sound — gentle sound effects and optional ambient music, made live with the
// Web Audio API (no audio files to download, nothing copyrighted). Soft, rounded
// tones in a pentatonic scale to match voi's calm notebook look.
// Settings: voi.sound in this device's storage {effects, music, volume}.
const KEY = "voi.sound";
export function soundPrefs() {
  try { return { effects: true, music: false, volume: 0.5, ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; }
  catch { return { effects: true, music: false, volume: 0.5 }; }
}
export function setSound(p) {
  const next = { ...soundPrefs(), ...p };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {}
  if (master) master.gain.value = next.volume;
  next.music ? startMusic() : stopMusic();
  return next;
}

let ctx = null, master = null, reverb = null;
function audio() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain(); master.gain.value = soundPrefs().volume; master.connect(ctx.destination);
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
addEventListener("pointerdown", () => { if (soundPrefs().effects || soundPrefs().music) audio(); if (soundPrefs().music) startMusic(); }, { once: true, passive: true });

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
  g.connect(master); if (wet) g.connect(reverb);
}

const N = { C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5, E6: 1318.5, G4: 392, A4: 440, E4: 329.63 };
const SOUNDS = {
  tap: () => note(N.A5, 0, { dur: 0.08, vol: 0.05, wet: false }),
  send: () => { note(N.E5, 0, { dur: 0.18, vol: 0.12 }); note(N.A5, 0.07, { dur: 0.25, vol: 0.12 }); },
  receive: () => { note(N.G5, 0, { dur: 0.3, vol: 0.14 }); note(N.C6, 0.12, { dur: 0.45, vol: 0.12 }); },
  success: () => [N.C5, N.E5, N.G5, N.C6].forEach((f, i) => note(f, i * 0.08, { dur: 0.5, vol: 0.12 })),
  pet: () => { note(N.E6, 0, { dur: 0.12, vol: 0.06 }); note(N.C6, 0.06, { dur: 0.2, vol: 0.06 }); },
  treat: () => [N.G5, N.A5, N.C6].forEach((f, i) => note(f, i * 0.06, { dur: 0.15, vol: 0.08 })),
  error: () => { note(N.E4, 0, { dur: 0.25, vol: 0.12, type: "triangle" }); note(329.63 * 0.94, 0.12, { dur: 0.3, vol: 0.1, type: "triangle" }); },
  open: () => note(N.D5, 0, { dur: 0.15, vol: 0.05 }),
};
/** play("send" | "receive" | "success" | "pet" | "treat" | "error" | "tap" | "open") */
export function play(name) {
  if (!soundPrefs().effects || document.visibilityState !== "visible") return;
  try { SOUNDS[name]?.(); } catch {}
}

// ── ambient music: slow, generative pentatonic chimes over a soft pad ────────
let musicTimer = 0, pad = null;
const SCALE = [N.C5, N.D5, N.E5, N.G5, N.A5, N.C6, N.G4, N.A4];
export function startMusic() {
  const a = audio(); if (!a || musicTimer) return;
  // pad: two detuned triangles through a slow filter
  pad = a.createGain(); pad.gain.value = 0.0001; pad.connect(master);
  const lp = a.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 700; lp.connect(pad);
  for (const f of [130.81, 196.0, 261.63]) for (const det of [-6, 6]) {
    const o = a.createOscillator(); o.type = "triangle"; o.frequency.value = f; o.detune.value = det; o.connect(lp); o.start();
    (pad.oscs ||= []).push(o);
  }
  pad.gain.exponentialRampToValueAtTime(0.03, a.currentTime + 4);
  const step = () => {
    if (document.visibilityState === "visible") {
      const f = SCALE[Math.floor(Math.random() * SCALE.length)];
      note(f, 0, { dur: 2.4, vol: 0.05 });
      if (Math.random() < 0.35) note(f * 1.5, 0.6, { dur: 2, vol: 0.03 });
    }
    musicTimer = setTimeout(step, 1400 + Math.random() * 2200);
  };
  step();
}
export function stopMusic() {
  clearTimeout(musicTimer); musicTimer = 0;
  if (pad && ctx) {
    const p = pad; pad = null;
    p.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.5);
    setTimeout(() => { p.oscs?.forEach((o) => { try { o.stop(); } catch {} }); p.disconnect(); }, 1700);
  }
}
document.addEventListener("visibilitychange", () => { if (pad && ctx) pad.gain.setTargetAtTime(document.visibilityState === "visible" ? 0.03 : 0.0001, ctx.currentTime, 0.5); });
