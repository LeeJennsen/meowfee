// fx/voiceshift — moving a recorded voice's pitch without changing how long it takes (so a
// pet repeats you in its own register instead of a sped-up tape). Pure: arrays in, arrays out,
// no Web Audio, so tests/js can check it.
//
//   shiftVoice(samples, sampleRate, { pitch, tempo }) → Float32Array
//     pitch  1.6 = up a bit under an octave (a cat), 0.8 = deeper (a bear), 0.5 = an octave down
//     tempo  1 keeps your timing; 1.15 talks a little faster (small animals), 0.92 slower
//
// How: resample by `pitch` (that moves pitch and speed together), then stretch back to the
// length wanted with WSOLA: overlapping Hann-windowed grains, each one shifted a few ms to
// where it lines up best with the last, so the voice stays smooth instead of "phasey".

/** Resample by linear interpolation: ratio 2 plays twice as fast (an octave up). */
export function resample(x, ratio) {
  const n = Math.max(1, Math.floor(x.length / ratio)), y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * ratio, k = Math.floor(p), f = p - k;
    y[i] = (x[k] || 0) * (1 - f) + (x[k + 1] || 0) * f;
  }
  return y;
}

/** WSOLA time-stretch: factor 2 → twice as long, same pitch. */
export function stretch(x, sr, factor) {
  if (Math.abs(factor - 1) < 1e-3) return Float32Array.from(x);
  const N = Math.max(256, Math.round(sr * 0.04)) & ~1, Hs = N / 2, Ha = Hs / factor, tol = Math.round(sr * 0.012);
  const outLen = Math.max(N, Math.round(x.length * factor)), y = new Float32Array(outLen + N), wsum = new Float32Array(outLen + N);
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  let prev = 0;   // where the last grain came from in the input
  for (let k = 0; k * Hs < outLen; k++) {
    const ideal = Math.round(k * Ha);
    let best = ideal;
    if (k > 0) {
      // the grain that best continues the last one (natural continuation: prev + Hs)
      const want = prev + Hs, lo = Math.max(0, ideal - tol), hi = Math.min(x.length - N, ideal + tol);
      let bestC = -Infinity;
      for (let d = lo; d <= hi; d += 2) {
        let c = 0;
        for (let i = 0; i < Hs; i += 4) c += (x[d + i] || 0) * (x[want + i] || 0);
        if (c > bestC) { bestC = c; best = d; }
      }
    }
    best = Math.max(0, Math.min(Math.max(0, x.length - 1), best));
    const o = k * Hs;
    for (let i = 0; i < N; i++) { const v = x[best + i]; if (v === undefined) break; y[o + i] += v * win[i]; wsum[o + i] += win[i]; }
    prev = best;
  }
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) out[i] = wsum[i] > 1e-3 ? y[i] / wsum[i] : 0;
  return out;
}

/** The voice at another pitch, `tempo` times as fast as you spoke (1: your own timing). */
export function shiftVoice(x, sr, { pitch = 1, tempo = 1 } = {}) {
  const p = Math.max(0.35, Math.min(3, pitch)), t = Math.max(0.5, Math.min(2, tempo));
  const r = resample(x, p);              // pitch × p, length ÷ p
  return stretch(r, sr, p / t);          // back to length ÷ t
}

/** Rough pitch of a signal (Hz), from its zero crossings (for tests and the voice meter). */
export function roughPitch(x, sr) {
  let n = 0; for (let i = 1; i < x.length; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) n++;
  return (n / 2) * (sr / x.length);
}

/** How loud each slice is (0…1, peak-normalised): drives the mouth while it plays. */
export function envelope(x, sr, fps = 60) {
  const step = Math.max(1, Math.round(sr / fps)), out = [];
  let max = 1e-6;
  for (let i = 0; i < x.length; i += step) { let s = 0; for (let j = i; j < Math.min(x.length, i + step); j++) s += x[j] * x[j]; const v = Math.sqrt(s / step); out.push(v); if (v > max) max = v; }
  return out.map((v) => Math.min(1, v / max));
}
