// Talking Meowfee's voice: pitch moves, timing stays (fx/voiceshift, pure DSP).
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const V = await js("fx/voiceshift.js");
const SR = 16000;
const tone = (hz, s = 1) => Float32Array.from({ length: Math.round(SR * s) }, (_, i) => Math.sin((2 * Math.PI * hz * i) / SR) * 0.5);
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

export const tests = {
  "voice shift: up 1.6× (a cat) keeps the length and raises the pitch"() {
    const out = V.shiftVoice(tone(200), SR, { pitch: 1.6 });
    near(out.length, SR, SR * 0.02);
    near(V.roughPitch(out.subarray(2000, 14000), SR), 320, 12);
  },
  "voice shift: down to 0.55× (a dragon) keeps the length and deepens it"() {
    const out = V.shiftVoice(tone(300), SR, { pitch: 0.55 });
    near(out.length, SR, SR * 0.02);
    near(V.roughPitch(out.subarray(2000, 14000), SR), 165, 8);
  },
  "voice shift: tempo 1.25 talks faster at the same pitch"() {
    const out = V.shiftVoice(tone(250), SR, { pitch: 1, tempo: 1.25 });
    near(out.length, SR / 1.25, SR * 0.02);
    near(V.roughPitch(out.subarray(1000, 11000), SR), 250, 8);
  },
  "voice shift: silence stays silent, nothing blows up, extremes are clamped"() {
    const out = V.shiftVoice(new Float32Array(SR / 2), SR, { pitch: 9, tempo: 0.01 });
    assert.ok(out.every((v) => v === 0 && Number.isFinite(v)));
    assert.ok(V.shiftVoice(tone(220, 0.01), SR, { pitch: 2 }).length > 0);
  },
  "envelope: 0…1, loud where the sound is"() {
    const x = new Float32Array(SR); x.set(tone(300, 0.5), SR / 2);
    const e = V.envelope(x, SR, 10);
    assert.equal(e.length, 10);
    assert.ok(e.slice(0, 4).every((v) => v < 0.01) && e.slice(6).every((v) => v > 0.9));
  },
};
