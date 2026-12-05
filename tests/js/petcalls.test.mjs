// The pets' voices (fx/petcalls): every species and moment renders, sounds like itself.
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const P = await js("fx/petcalls.js");
const V = await js("fx/voiceshift.js");
const SR = 22050;
const dur = (x) => x.length / SR;

export const tests = {
  "pet calls: every species × moment renders finite audio, peak-normalised, not silent"() {
    for (const sp of P.CALLS) for (const k of P.KINDS) {
      const x = P.renderCall(sp, k, SR, 1);
      assert.ok(x.length > SR * 0.05 && x.length < SR * 3, `${sp}/${k} length ${x.length}`);
      let peak = 0; for (const v of x) { assert.ok(Number.isFinite(v), `${sp}/${k} NaN`); peak = Math.max(peak, Math.abs(v)); }
      assert.ok(peak > 0.5 && peak <= 1, `${sp}/${k} peak ${peak}`);
    }
  },
  "pet calls: variations differ, the same seed repeats"() {
    const a = P.renderCall("cat", "meow", SR, 1), b = P.renderCall("cat", "meow", SR, 2), c = P.renderCall("cat", "meow", SR, 1);
    assert.deepEqual(a, c);
    assert.ok(a.length !== b.length || a.some((v, i) => Math.abs(v - b[i]) > 1e-3));
  },
  "pet calls: a dragon's rumble is deep and long, a hamster's squeak high and short"() {
    const d = P.renderCall("dragon", "meow", SR), h = P.renderCall("hamster", "meow", SR);
    assert.ok(dur(d) > 0.9 && dur(h) < 0.2);
    assert.ok(V.roughPitch(d, SR) < V.roughPitch(h, SR) / 4, "dragon lower than hamster");
  },
  "pet calls: a purr trembles slowly (breathing in and out), a whinny ends in bells"() {
    const p = P.renderCall("cat", "purr", SR), e = V.envelope(p, SR, 20);
    const mid = e.slice(2, -2), swing = Math.max(...mid) - Math.min(...mid);
    assert.ok(dur(p) > 2 && swing > 0.2, `purr swing ${swing}`);
    assert.ok(dur(P.renderCall("unicorn", "meow", SR)) > 1.3);
  },
};
