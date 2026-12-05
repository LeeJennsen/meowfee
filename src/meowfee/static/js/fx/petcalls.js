// fx/petcalls — the pets' voices, made the way animal voices are: a pulsing voice source (with
// the small wobbles real throats have) through a moving vocal tract (formant resonances), plus
// breath, a sub-octave and roughness for big animals, and the trembling of a purr or a whinny.
// Pure: recipe in, samples out, so tests/js can check it; fx/sound.js plays and caches them.
//
//   renderCall(species, kind, sampleRate, seed) → Float32Array (−1…1)
//   kinds: meow (its main call), mew (short), mrrow (loud), trill (playful), purr (content),
//          hiss (annoyed), munch (eating)

// ── the synthesiser ─────────────────────────────────────────────────────────
function rng(seed) { let a = (seed * 2654435761) >>> 0 || 1; return () => { a ^= a << 13; a ^= a >>> 17; a ^= a << 5; return ((a >>> 0) / 4294967296); }; }
/** A value along a curve of [t, v] points (t in 0…1), eased between them. */
function along(pts, t) {
  if (!Array.isArray(pts[0])) return pts;
  if (t <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) {
    const t0 = pts[i - 1][0], a = pts[i - 1][1], t1 = pts[i][0], b = pts[i][1], k = (t - t0) / Math.max(1e-6, t1 - t0), e = k * k * (3 - 2 * k);
    return Array.isArray(a) ? a.map((v, j) => (Array.isArray(v) ? v.map((x, m) => x + (b[j][m] - x) * e) : v + (b[j] - v) * e)) : a + (b - a) * e;
  }
  return pts[pts.length - 1][1];
}
// A two-pole resonator (one formant): frequency, bandwidth.
function resonator() {
  let y1 = 0, y2 = 0, a1 = 0, a2 = 0, g = 0;
  return {
    set(f, bw, sr) { const r = Math.exp((-Math.PI * bw) / sr), th = (2 * Math.PI * f) / sr; a1 = 2 * r * Math.cos(th); a2 = -r * r; g = 1 - r; },
    run(x) { const y = g * x + a1 * y1 + a2 * y2; y2 = y1; y1 = y; return y; },
  };
}

/**
 * One voiced sound. r: { dur, f0: [[t, hz]…] or hz, amp: [[t, a]…], formants: [[t, [[F, BW, gain]…]]…],
 *   breath, noiseOnly, jitter, shimmer, vib: [rate, depth], trem: [rate, depth], sub, rough: [rate, depth], pulse (open quotient) }
 */
function voiced(r, sr, rand) {
  const n = Math.max(1, Math.round(r.dur * sr)), out = new Float32Array(n);
  const forms = along(r.formants, 0).map(() => resonator());
  const subs = r.sub ? along(r.formants, 0).map(() => resonator()) : null;
  let ph = 0, phSub = 0, prev = 0, jit = 0, shim = 1, lastNoise = 0, fs = null, f0Now = 0, ampNow = 0;
  const vib = r.vib || [5.5, 0.008], trem = r.trem || null, rough = r.rough || null, oq = r.pulse || 0.6;
  for (let i = 0; i < n; i++) {
    const t = i / n, sec = i / sr;
    if (i % 32 === 0) {   // the curves move slowly: once every 32 samples is plenty
      f0Now = along(r.f0, t); ampNow = along(r.amp, t);
      fs = along(r.formants, t);
      fs.forEach(([F, BW], k) => { forms[k].set(Math.min(F, sr * 0.45), BW, sr); subs?.[k].set(Math.min(F, sr * 0.45), BW, sr); });
    }
    // the voice source: a glottal pulse train, its rate wobbling (vibrato + jitter)
    const f = f0Now * (1 + Math.sin(2 * Math.PI * vib[0] * sec) * vib[1]) * (1 + jit);
    const step = f / sr;
    ph += step; if (ph >= 1) { ph -= 1; jit = (rand() - 0.5) * (r.jitter ?? 0.012); shim = 1 + (rand() - 0.5) * (r.shimmer ?? 0.08); }
    const pulse = ph < oq ? 0.5 * (1 - Math.cos((Math.PI * ph) / oq)) : ph < oq + 0.18 ? Math.cos((Math.PI / 2) * ((ph - oq) / 0.18)) : 0;
    let src = r.noiseOnly ? 0 : (pulse - prev) * shim * 8;   // the lips' radiation: the pulse's slope
    prev = pulse;
    // breath: noise, a little coloured
    const wn = rand() * 2 - 1; lastNoise = lastNoise * 0.35 + wn * 0.65;
    src += lastNoise * (r.noiseOnly ? 1 : (r.breath ?? 0.05)) * (r.noiseOnly ? 1 : 0.6 + 0.4 * pulse);
    let y = 0;
    for (let k = 0; k < forms.length; k++) y += forms[k].run(src) * (fs[k][2] ?? 1);
    if (subs) {   // an octave down, through the same tract (a big chest's rumble)
      phSub += step / 2; if (phSub >= 1) phSub -= 1;
      const ps = phSub < oq ? 0.5 * (1 - Math.cos((Math.PI * phSub) / oq)) : 0;
      let ys = 0; for (let k = 0; k < subs.length; k++) ys += subs[k].run(ps * 0.6) * (fs[k][2] ?? 1);
      y += ys * r.sub;
    }
    let a = ampNow;
    if (trem) a *= 1 - trem[1] + trem[1] * (0.5 + 0.5 * Math.sin(2 * Math.PI * trem[0] * sec));
    if (rough) a *= 1 - rough[1] * (0.5 + 0.5 * Math.sin(2 * Math.PI * rough[0] * sec + Math.sin(sec * 37) * 2));
    out[i] = y * a;
  }
  return out;
}

/** Bell partials (a unicorn's chime). */
function chime(dur, f, sr, amp = 0.3) {
  const n = Math.round(dur * sr), out = new Float32Array(n);
  for (const [m, g] of [[1, 1], [2.76, 0.45], [5.4, 0.25], [8.93, 0.12]]) {
    const w = (2 * Math.PI * f * m) / sr, k = Math.exp(-(4 + m * 0.8) / sr);
    let e = g * amp;
    for (let i = 0; i < n; i++) { out[i] += Math.sin(w * i) * e * Math.min(1, (i / sr) * 200); e *= k; }
  }
  return out;
}
/** A thud (a bunny's foot, a dragon's stomp). */
function thud(dur, sr, f0 = 130, amp = 0.9) {
  const n = Math.round(dur * sr), out = new Float32Array(n), R = rng(7);
  let ph = 0;
  for (let i = 0; i < n; i++) { const s = i / sr, f = f0 * Math.exp(-s * 18) + 40; ph += f / sr; out[i] = (Math.sin(2 * Math.PI * ph) * Math.exp(-s * 22) + (R() * 2 - 1) * Math.exp(-s * 90) * 0.4) * amp; }
  return out;
}
/** Crunches and nibbles: short filtered noise bursts. */
function crunch(count, gap, sr, bright, seed) {
  const R = rng(seed), out = new Float32Array(Math.round((count * gap + 0.1) * sr));
  for (let c = 0; c < count; c++) {
    const at = Math.round((c * gap + R() * gap * 0.2) * sr), len = Math.round(sr * (0.03 + R() * 0.04)), rs = resonator();
    rs.set(bright * (0.8 + R() * 0.5), bright * 0.6, sr);
    for (let i = 0; i < len && at + i < out.length; i++) out[at + i] += rs.run((R() * 2 - 1) * (1 - i / len) ** 2) * 2.2 * (0.6 + R() * 0.4);
  }
  return out;
}
/** Sounds one after another (gap in seconds, may overlap), or layered (gap 0). */
function seq(parts, sr) {
  const len = parts.reduce((m, [x, at]) => Math.max(m, Math.round(at * sr) + x.length), 0), out = new Float32Array(len);
  for (const [x, at] of parts) { const o = Math.round(at * sr); for (let i = 0; i < x.length; i++) out[o + i] += x[i]; }
  return out;
}
function finish(x, sr, peak = 0.85) {
  let m = 1e-6; for (const v of x) m = Math.max(m, Math.abs(v));
  const g = peak / m, fade = Math.min(x.length / 2, Math.round(sr * 0.012));
  for (let i = 0; i < x.length; i++) { let v = x[i] * g; if (i < fade) v *= i / fade; if (i > x.length - fade) v *= (x.length - i) / fade; x[i] = Math.max(-1, Math.min(1, v)); }
  return x;
}

// ── vocal tracts (formant sets): [F, bandwidth, gain] ───────────────────────
const VOWEL = {
  i: [[400, 90, 1], [2100, 140, 0.55], [3000, 220, 0.3]], e: [[600, 100, 1], [1900, 150, 0.5], [2800, 220, 0.25]],
  a: [[850, 120, 1], [1400, 150, 0.55], [2700, 240, 0.25]], o: [[550, 100, 1], [950, 130, 0.5], [2500, 260, 0.15]],
  u: [[380, 80, 1], [800, 120, 0.4], [2300, 260, 0.12]], n: [[300, 70, 1], [1100, 200, 0.25], [2600, 300, 0.15]],
};
const scale = (v, k) => v.map(([F, B, g]) => [F * k, B * Math.sqrt(k), g]);
const tract = (...steps) => steps.map(([t, v, k = 1]) => [t, scale(VOWEL[v], k)]);
const env = (a = 0.06, r = 0.25) => [[0, 0], [a, 1], [1 - r, 0.85], [1, 0]];

// ── each species' recipes ──────────────────────────────────────────────────
// Each returns the samples for a moment, varied a little by `R` (so it never sounds looped).
const R0 = (R, x, k = 0.08) => x * (1 + (R() - 0.5) * k);
const RECIPES = {
  cat: {
    // "mi-a-ow": pitch rises then falls, the mouth opens (F1 up) and rounds (F2 down)
    meow: (sr, R) => voiced({ dur: R0(R, 0.62, 0.25), f0: [[0, R0(R, 520)], [0.35, R0(R, 820)], [1, 460]], amp: env(0.08, 0.3), formants: tract([0, "i", 1.5], [0.35, "a", 1.5], [1, "u", 1.45]), breath: 0.07, vib: [6, 0.012] }, sr, R),
    mew: (sr, R) => voiced({ dur: 0.24, f0: [[0, 900], [0.4, R0(R, 1250)], [1, 1000]], amp: env(0.1, 0.35), formants: tract([0, "i", 1.7], [0.6, "e", 1.7], [1, "u", 1.6]), breath: 0.05 }, sr, R),
    mrrow: (sr, R) => voiced({ dur: 0.75, f0: [[0, 380], [0.3, 690], [1, 420]], amp: env(0.1, 0.3), formants: tract([0, "u", 1.3], [0.4, "a", 1.4], [1, "o", 1.3]), breath: 0.1, rough: [28, 0.55], vib: [5, 0.01] }, sr, R),
    trill: (sr, R) => voiced({ dur: 0.38, f0: [[0, 520], [0.5, 760], [1, 700]], amp: env(0.05, 0.3), formants: tract([0, "n", 1.4], [1, "e", 1.5]), breath: 0.04, rough: [22, 0.7] }, sr, R),
    // a purr: the voice box buzzing ~26 times a second, softer breathing in, stronger out
    purr: (sr, R) => voiced({ dur: 2.2, f0: [[0, 24], [0.45, 22], [0.5, 27], [1, 26]], amp: [[0, 0], [0.05, 0.6], [0.44, 0.55], [0.5, 1], [0.95, 0.9], [1, 0]], formants: tract([0, "o", 0.45], [1, "u", 0.45]), breath: 0.5, pulse: 0.35, jitter: 0.04, trem: [0.45, 0.3] }, sr, R),
    hiss: (sr, R) => voiced({ dur: 0.6, noiseOnly: true, f0: 1, amp: [[0, 0], [0.04, 1], [0.5, 0.8], [1, 0]], formants: [[0, [[3200, 1500, 1], [5200, 2000, 0.8], [7000, 2500, 0.4]]]] }, sr, R),
    munch: (sr, R) => crunch(4, 0.16, sr, 1800, R() * 1000),
  },
  dog: {
    meow: (sr, R) => { const b = () => voiced({ dur: 0.15, f0: [[0, R0(R, 360)], [0.3, R0(R, 430)], [1, 240]], amp: [[0, 0], [0.04, 1], [0.4, 0.7], [1, 0]], formants: tract([0, "a", 0.9], [1, "o", 0.85]), breath: 0.35, rough: [60, 0.4] }, sr, R); return seq([[b(), 0], [b(), 0.24]], sr); },
    mew: (sr, R) => voiced({ dur: 0.12, f0: [[0, 800], [0.3, 1050], [1, 700]], amp: [[0, 0], [0.05, 1], [1, 0]], formants: tract([0, "e", 1.2], [1, "a", 1.2]), breath: 0.25 }, sr, R),
    mrrow: (sr, R) => voiced({ dur: 1.4, f0: [[0, 430], [0.25, 680], [0.8, 640], [1, 480]], amp: env(0.12, 0.3), formants: tract([0, "o", 0.95], [0.4, "u", 0.9], [1, "u", 0.85]), breath: 0.06, vib: [5, 0.02] }, sr, R),
    trill: (sr, R) => seq([0, 1, 2, 3, 4].map((i) => [voiced({ dur: 0.11, noiseOnly: true, f0: 1, amp: [[0, 0], [0.3, i % 2 ? 0.6 : 1], [1, 0]], formants: tract([0, i % 2 ? "i" : "a", 1.2]) }, sr, R), i * 0.17]), sr),
    purr: (sr, R) => voiced({ dur: 0.9, f0: [[0, 900], [0.4, 1350], [1, 1000]], amp: env(0.15, 0.4), formants: tract([0, "n", 1.6], [1, "i", 1.5]), breath: 0.12, vib: [7, 0.03] }, sr, R),
    hiss: (sr, R) => voiced({ dur: 0.85, f0: [[0, 95], [1, 85]], amp: env(0.1, 0.25), formants: tract([0, "o", 0.8], [1, "a", 0.75]), breath: 0.25, rough: [34, 0.8], sub: 0.4 }, sr, R),
    munch: (sr, R) => crunch(4, 0.15, sr, 1300, R() * 1000),
  },
  bear: {
    meow: (sr, R) => voiced({ dur: 0.85, f0: [[0, 130], [0.3, 190], [1, 110]], amp: env(0.08, 0.3), formants: tract([0, "a", 0.62], [1, "o", 0.6]), breath: 0.35, rough: [30, 0.6], sub: 0.5 }, sr, R),
    mew: (sr, R) => voiced({ dur: 0.25, f0: [[0, 170], [1, 140]], amp: env(0.05, 0.4), formants: tract([0, "u", 0.7]), breath: 0.3, rough: [25, 0.5] }, sr, R),
    mrrow: (sr, R) => voiced({ dur: 1.2, f0: [[0, 140], [0.4, 260], [1, 120]], amp: [[0, 0], [0.15, 0.6], [0.4, 1], [1, 0]], formants: tract([0, "a", 0.65], [0.5, "a", 0.7], [1, "o", 0.6]), breath: 0.5, sub: 0.5 }, sr, R),
    trill: (sr, R) => voiced({ dur: 0.6, f0: [[0, 240], [1, 280]], amp: env(0.1, 0.3), formants: tract([0, "n", 0.8], [1, "u", 0.8]), breath: 0.05 }, sr, R),
    purr: (sr, R) => voiced({ dur: 1.6, f0: [[0, 20], [1, 22]], amp: env(0.1, 0.2), formants: tract([0, "o", 0.35]), breath: 0.5, pulse: 0.35, jitter: 0.05, trem: [0.6, 0.3] }, sr, R),
    hiss: (sr, R) => voiced({ dur: 0.45, noiseOnly: true, f0: 1, amp: [[0, 0], [0.05, 1], [1, 0]], formants: tract([0, "a", 0.8]) }, sr, R),
    munch: (sr, R) => crunch(4, 0.17, sr, 1100, R() * 1000),
  },
  bunny: {
    meow: (sr, R) => voiced({ dur: 0.12, f0: [[0, 1500], [0.5, R0(R, 1900)], [1, 1600]], amp: env(0.08, 0.4), formants: tract([0, "i", 2.1]), breath: 0.15 }, sr, R),
    mew: (sr, R) => voiced({ dur: 0.08, f0: [[0, 1800], [1, 2000]], amp: env(0.1, 0.4), formants: tract([0, "i", 2.2]), breath: 0.1 }, sr, R),
    mrrow: (sr, R) => voiced({ dur: 0.35, f0: [[0, 1300], [0.5, 2100], [1, 1200]], amp: env(0.05, 0.3), formants: tract([0, "e", 2], [1, "i", 2]), breath: 0.2 }, sr, R),
    trill: (sr, R) => seq([0, 1, 2].map((i) => [voiced({ dur: 0.07, f0: 1700 + i * 120, amp: env(0.1, 0.4), formants: tract([0, "i", 2.1]), breath: 0.1 }, sr, R), i * 0.11]), sr),
    purr: (sr, R) => crunch(7, 0.07, sr, 2600, R() * 1000),   // a contented tooth purr
    hiss: (sr) => seq([[thud(0.3, sr, 140), 0], [thud(0.3, sr, 125), 0.24]], sr),   // foot thumps
    munch: (sr, R) => crunch(6, 0.1, sr, 2200, R() * 1000),
  },
  dragon: {
    // a deep, breathy rumble that opens into a soft roar
    meow: (sr, R) => voiced({ dur: R0(R, 1.2, 0.2), f0: [[0, 70], [0.35, 105], [1, 62]], amp: [[0, 0], [0.12, 0.7], [0.4, 1], [1, 0]], formants: tract([0, "u", 0.6], [0.4, "a", 0.62], [1, "o", 0.55]), breath: 0.45, rough: [24, 0.7], sub: 0.7, jitter: 0.03 }, sr, R),
    // a baby dragon's chirp: bright, with a little gravel
    mew: (sr, R) => voiced({ dur: 0.22, f0: [[0, 650], [0.4, R0(R, 1050)], [1, 820]], amp: env(0.06, 0.35), formants: tract([0, "e", 1.3], [1, "i", 1.4]), breath: 0.12, rough: [45, 0.35] }, sr, R),
    mrrow: (sr, R) => voiced({ dur: 1.3, f0: [[0, 120], [0.3, 240], [0.7, 200], [1, 100]], amp: [[0, 0], [0.1, 0.6], [0.35, 1], [1, 0]], formants: tract([0, "a", 0.72], [0.5, "a", 0.8], [1, "o", 0.65]), breath: 0.6, rough: [30, 0.6], sub: 0.6 }, sr, R),
    trill: (sr, R) => seq([0, 1, 2].map((i) => [voiced({ dur: 0.14, f0: [[0, 700 + i * 80], [1, 900 + i * 80]], amp: env(0.08, 0.4), formants: tract([0, "e", 1.35]), breath: 0.1, rough: [50, 0.3] }, sr, R), i * 0.12]), sr),
    purr: (sr, R) => voiced({ dur: 2.2, f0: [[0, 17], [0.5, 19], [1, 16]], amp: env(0.15, 0.25), formants: tract([0, "o", 0.3], [1, "u", 0.3]), breath: 0.6, pulse: 0.3, jitter: 0.06, trem: [0.4, 0.35], sub: 0.3 }, sr, R),
    // steam and crackles: a puff of smoke
    hiss: (sr, R) => seq([[voiced({ dur: 0.9, noiseOnly: true, f0: 1, amp: [[0, 0], [0.08, 1], [0.6, 0.6], [1, 0]], formants: [[0, [[1500, 1400, 1], [3200, 2200, 0.6]]]] }, sr, R), 0], [crunch(6, 0.11, sr, 3800, R() * 1000), 0.12]], sr),
    munch: (sr, R) => crunch(4, 0.18, sr, 900, R() * 1000),
  },
  unicorn: {
    // a whinny: high, trembling fast, sliding down, then a sparkle of bells
    meow: (sr, R) => seq([[voiced({ dur: 1.0, f0: [[0, 880], [0.15, R0(R, 1300)], [0.7, 800], [1, 520]], amp: [[0, 0], [0.08, 1], [0.7, 0.7], [1, 0]], formants: tract([0, "i", 1.25], [0.3, "e", 1.2], [1, "a", 1.0]), breath: 0.15, vib: [11, 0.06], trem: [11, 0.35] }, sr, R), 0],
      [chime(0.9, 1568, sr, 0.25), 0.55], [chime(0.8, 2093, sr, 0.18), 0.68]], sr),
    mew: (sr) => seq([[chime(0.7, 1760, sr, 0.4), 0], [chime(0.6, 2349, sr, 0.3), 0.09]], sr),
    mrrow: (sr, R) => voiced({ dur: 1.2, f0: [[0, 700], [0.2, 1150], [1, 450]], amp: env(0.06, 0.35), formants: tract([0, "e", 1.1], [1, "a", 0.95]), breath: 0.2, vib: [12, 0.07], trem: [12, 0.4] }, sr, R),
    trill: (sr) => seq([1319, 1568, 1976, 2637].map((f, i) => [chime(0.5, f, sr, 0.3), i * 0.08]), sr),
    // a nicker: low and fluttering
    purr: (sr, R) => voiced({ dur: 0.7, f0: [[0, 120], [1, 105]], amp: env(0.1, 0.3), formants: tract([0, "n", 0.8], [1, "o", 0.8]), breath: 0.25, trem: [17, 0.7] }, sr, R),
    hiss: (sr, R) => voiced({ dur: 0.35, noiseOnly: true, f0: 1, amp: [[0, 0], [0.05, 1], [1, 0]], formants: [[0, [[1100, 700, 1], [2400, 1200, 0.5]]]] }, sr, R),   // a snort
    munch: (sr, R) => crunch(5, 0.15, sr, 1500, R() * 1000),
  },
};
// The rest: a close relative's set, with their own main call and a few changes.
const base = (b, own) => ({ ...RECIPES[b], ...own });
Object.assign(RECIPES, {
  panda: base("bear", { meow: (sr, R) => voiced({ dur: 0.5, f0: [[0, 430], [0.4, 520], [1, 400]], amp: env(0.08, 0.3), formants: tract([0, "e", 1.1], [1, "a", 1.05]), breath: 0.15, vib: [7, 0.05], trem: [7, 0.3] }, sr, R) }),   // a bleat
  koala: base("bear", { meow: (sr, R) => voiced({ dur: 1.0, f0: [[0, 85], [0.5, 105], [1, 80]], amp: [[0, 0], [0.2, 1], [0.5, 0.6], [0.6, 1], [1, 0]], formants: tract([0, "o", 0.6], [1, "a", 0.6]), breath: 0.5, rough: [20, 0.7], sub: 0.5 }, sr, R) }),   // a bellow
  lion: base("bear", { meow: (sr, R) => voiced({ dur: 1.3, f0: [[0, 110], [0.3, 200], [1, 85]], amp: [[0, 0], [0.15, 0.7], [0.35, 1], [1, 0]], formants: tract([0, "a", 0.7], [1, "o", 0.6]), breath: 0.5, rough: [26, 0.65], sub: 0.6 }, sr, R) }),
  tiger: base("bear", { meow: (sr, R) => voiced({ dur: 0.9, f0: [[0, 150], [0.3, 230], [1, 120]], amp: env(0.08, 0.3), formants: tract([0, "a", 0.75], [1, "o", 0.7]), breath: 0.4, rough: [30, 0.6], sub: 0.45 }, sr, R),
    trill: (sr, R) => seq([0, 1, 2].map((i) => [voiced({ dur: 0.12, noiseOnly: true, f0: 1, amp: [[0, 0], [0.2, 1], [1, 0]], formants: tract([0, "o", 0.9]) }, sr, R), i * 0.15]), sr) }),   // a chuff
  fox: base("dog", { meow: (sr, R) => voiced({ dur: 0.22, f0: [[0, 850], [0.3, 1250], [1, 700]], amp: env(0.05, 0.4), formants: tract([0, "e", 1.4], [1, "a", 1.3]), breath: 0.2 }, sr, R),
    mrrow: (sr, R) => voiced({ dur: 0.65, f0: [[0, 700], [0.3, 1500], [1, 650]], amp: env(0.05, 0.3), formants: tract([0, "a", 1.4], [1, "e", 1.5]), breath: 0.35, rough: [40, 0.4] }, sr, R) }),
  raccoon: base("dog", { meow: (sr, R) => seq([0, 1, 2, 3, 4].map((i) => [voiced({ dur: 0.06, f0: 1000 + (i % 2) * 220, amp: env(0.1, 0.4), formants: tract([0, "i", 1.6]), breath: 0.25 }, sr, R), i * 0.075]), sr) }),   // chitter
  hamster: base("bunny", { meow: (sr, R) => voiced({ dur: 0.1, f0: [[0, 2000], [0.5, 2400], [1, 2100]], amp: env(0.1, 0.4), formants: tract([0, "i", 2.4]), breath: 0.1 }, sr, R) }),
  mouse: base("bunny", { meow: (sr, R) => seq([[voiced({ dur: 0.09, f0: [[0, 2200], [1, 2600]], amp: env(0.1, 0.4), formants: tract([0, "i", 2.5]), breath: 0.08 }, sr, R), 0], [voiced({ dur: 0.08, f0: 2500, amp: env(0.1, 0.4), formants: tract([0, "i", 2.5]), breath: 0.08 }, sr, R), 0.12]], sr) }),
  pig: base("bear", { meow: (sr, R) => voiced({ dur: 0.3, f0: [[0, 210], [0.4, 280], [1, 180]], amp: env(0.05, 0.35), formants: tract([0, "n", 1.0], [1, "o", 0.95]), breath: 0.3, rough: [55, 0.6] }, sr, R) }),   // oink
  frog: base("bear", { meow: (sr, R) => seq([[voiced({ dur: 0.18, f0: 170, amp: env(0.05, 0.3), formants: tract([0, "i", 0.9], [1, "e", 0.9]), breath: 0.2, trem: [40, 0.9] }, sr, R), 0], [voiced({ dur: 0.22, f0: 150, amp: env(0.05, 0.3), formants: tract([0, "i", 0.9], [1, "u", 0.9]), breath: 0.2, trem: [36, 0.9] }, sr, R), 0.22]], sr) }),   // rib-bit
  penguin: base("dog", { meow: (sr, R) => seq([[voiced({ dur: 0.35, f0: [[0, 480], [0.5, 620], [1, 470]], amp: env(0.05, 0.3), formants: tract([0, "n", 1.1], [1, "a", 1.0]), breath: 0.15, pulse: 0.4, rough: [60, 0.3] }, sr, R), 0], [voiced({ dur: 0.3, f0: [[0, 520], [1, 600]], amp: env(0.05, 0.3), formants: tract([0, "a", 1.0]), breath: 0.15, pulse: 0.4 }, sr, R), 0.38]], sr) }),   // honk-honk
  owl: base("dog", { meow: (sr, R) => seq([[voiced({ dur: 0.3, f0: [[0, 400], [1, 380]], amp: env(0.15, 0.4), formants: tract([0, "u", 1.0]), breath: 0.12, jitter: 0.004 }, sr, R), 0], [voiced({ dur: 0.5, f0: [[0, 420], [1, 360]], amp: env(0.15, 0.4), formants: tract([0, "u", 1.0]), breath: 0.12, jitter: 0.004 }, sr, R), 0.4]], sr) }),   // hoo-hooo
});

export const CALLS = Object.keys(RECIPES);
export const KINDS = ["meow", "mew", "mrrow", "trill", "purr", "hiss", "munch"];

/** A species' call as samples (peak-normalised). seed: a variation (0, 1, 2…). */
export function renderCall(species, kind, sr = 44100, seed = 0) {
  const set = RECIPES[species] || RECIPES.cat, fn = set[kind] || RECIPES.cat[kind] || RECIPES.cat.meow;
  // Made at twice the rate and filtered down, so the voice's high harmonics don't fold back
  // as whistles (aliasing).
  const hi = fn(sr * 2, rng(seed + 1 + species.length * 31 + kind.length * 7));
  return finish(halve(hi), sr);
}
// A half-band low-pass (windowed sinc, 31 taps), keeping every other sample.
const HB = (() => { const n = 31, m = (n - 1) / 2, h = []; let sum = 0;
  for (let i = 0; i < n; i++) { const k = i - m, v = (k === 0 ? 0.5 : Math.sin((Math.PI * k) / 2) / (Math.PI * k)) * (0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (n - 1))); h.push(v); sum += v; }
  return h.map((v) => v / sum); })();
function halve(x) {
  const n = Math.floor(x.length / 2), y = new Float32Array(n), m = (HB.length - 1) / 2;
  for (let i = 0; i < n; i++) { let acc = 0; const c = i * 2; for (let k = 0; k < HB.length; k++) { const j = c + k - m; if (j >= 0 && j < x.length) acc += x[j] * HB[k]; } y[i] = acc; }
  return y;
}
