// chat/stickers — built-in, hand-drawn inline-SVG sticker packs + "text stickers".
// All art is original and drawn here as constant SVG strings (no user text ever goes
// through innerHTML; text stickers build <text> nodes and set textContent).
// Every sticker is drawn twice: a white, fat-stroked "die-cut" copy underneath
// (.stk-cut, styled in stickers.css) and the real art on top.

const NS = "http://www.w3.org/2000/svg";
const INK = "#5b2c3f", PINK = "#f0679a", PINK_L = "#ffc9dc", CAR = "#e8a25e", CAR_L = "#f6c58f";
const MAT = "#8cc9a0", RED = "#f2557f", YEL = "#ffd56b", BLUE = "#9ad7f7", WHITE = "#fff";
const BLUSH = "#ff8fb3", MOUTH = "#b93a62", TONGUE = "#ff9db5", LAV = "#b9a4f0", CREAM = "#fdebd2";
const NO = 'stroke="none"';
const FONT = `"Mochiy Pop One", "M PLUS Rounded 1c", ui-rounded, sans-serif`;
const HAND = `"M PLUS Rounded 1c", ui-rounded, sans-serif`;

// ---------- tiny SVG string helpers (static art only) ----------
const r1 = (n) => Math.round(n * 10) / 10;
const c = (x, y, r, fill, a = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${a}/>`;
const e = (x, y, rx, ry, fill, a = "") => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" ${a}/>`;
const p = (d, fill = "none", a = "") => `<path d="${d}" fill="${fill}" ${a}/>`;
const rect = (x, y, w, h, rx, fill, a = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${a}/>`;
const g = (a, ...kids) => `<g ${a}>${kids.join("")}</g>`;
const sw = (n) => `stroke-width="${n}"`;
const rot = (deg, x, y) => `transform="rotate(${deg} ${x} ${y})"`;
const cls = (name, delay) => `class="${name}"${delay ? ` style="animation-delay:${delay}s"` : ""}`;
// scale a unit shape (absolute M/C/Q/L/Z commands only) to (x, y) with size s
const unit = (d, x, y, s) => { let i = 0; return d.replace(/-?\d*\.?\d+/g, (m) => r1((i++ % 2 ? y : x) + parseFloat(m) * s)); };

const HEART = "M0 0.42 C-0.2 0.28 -0.55 0.06 -0.55 -0.2 C-0.55 -0.46 -0.2 -0.52 0 -0.26 C0.2 -0.52 0.55 -0.46 0.55 -0.2 C0.55 0.06 0.2 0.28 0 0.42Z";
const STAR4 = "M0 -1 Q0.16 -0.16 1 0 Q0.16 0.16 0 1 Q-0.16 0.16 -1 0 Q-0.16 -0.16 0 -1Z";
const DROP = "M0 -1 C0.3 -0.5 0.62 -0.1 0.62 0.3 C0.62 0.66 0.32 0.85 0 0.85 C-0.32 0.85 -0.62 0.66 -0.62 0.3 C-0.62 -0.1 -0.3 -0.5 0 -1Z";
const heart = (x, y, s, fill = RED, w = 3, a = "") => p(unit(HEART, x, y, s), fill, `${sw(w)} ${a}`);
const sparkle = (x, y, s, fill = YEL, a = "") => p(unit(STAR4, x, y, s), fill, `${sw(2.5)} ${a}`);
const drop = (x, y, s, a = "") => p(unit(DROP, x, y, s), BLUE, `${sw(2.5)} ${a}`);
const moon = (x, y, s) => p(`M${x + 6 * s} ${y - 14 * s} A${14 * s} ${14 * s} 0 1 0 ${x + 14 * s} ${y + 10 * s} A${11 * s} ${11 * s} 0 0 1 ${x + 6 * s} ${y - 14 * s}Z`, YEL, sw(3.4));
const twinkle = (x, y, s, fill, d) => sparkle(x, y, s, fill, cls("stk-twinkle", d));
const rising = (x, y, s, fill, d) => g(cls("stk-rise", d), heart(x, y, s, fill, 2.6));
const zz = (x, y, s, d) => p(`M${x} ${y} h${s} l${-s} ${s} h${s}`, "none", `${sw(3)} ${cls("stk-zz", d)}`);
const lines = (d, w = 3, a = "") => p(d, "none", `${sw(w)} ${a}`);
const txt = (s, x, y, size, fill, a = "") =>
  `<text class="stk-font" x="${x}" y="${y}" font-size="${size}" text-anchor="middle" dominant-baseline="central" fill="${fill}" ${a}>${s}</text>`;
const cheeks = (x1, x2, y, k = 1) =>
  e(x1, y, 6.5 * k, 4 * k, BLUSH, `${NO} opacity=".75"`) + e(x2, y, 6.5 * k, 4 * k, BLUSH, `${NO} opacity=".75"`);
const confetti = () =>
  rect(18, 22, 7, 4, 1.5, YEL, `${sw(2)} ${rot(30, 21, 24)} ${cls("stk-twinkle")}`) +
  rect(104, 18, 7, 4, 1.5, MAT, `${sw(2)} ${rot(-25, 107, 20)} ${cls("stk-twinkle", 0.5)}`) +
  c(110, 52, 3.5, LAV, `${sw(2)} ${cls("stk-twinkle", 0.9)}`) + c(14, 56, 3.5, PINK, `${sw(2)} ${cls("stk-twinkle", 0.3)}`);

// ---------- faces ----------
function eyes(kind, x1, x2, y) {
  const both = (fn) => fn(x1, 1) + fn(x2, -1);
  const dot = (x) => e(x, y, 4.3, 5.2, INK, NO) + c(x + 1.5, y - 2, 1.7, WHITE, NO);
  switch (kind) {
    case "happy": return both((x) => lines(`M${x - 5} ${y + 2} Q${x} ${y - 5} ${x + 5} ${y + 2}`, 3.4));
    case "closed": return both((x) => lines(`M${x - 5} ${y - 1} Q${x} ${y + 5} ${x + 5} ${y - 1}`, 3.4));
    case "squeeze": return both((x, d) => lines(`M${x - 4 * d} ${y - 4.5} L${x + 3.5 * d} ${y} L${x - 4 * d} ${y + 4.5}`, 3.4));
    case "line": return both((x) => lines(`M${x - 5} ${y} H${x + 5}`, 3.4)) + both((x) => lines(`M${x - 5} ${y - 4} H${x + 5}`, 2.4));
    case "heart": return both((x) => heart(x, y, 12, RED, 2.2));
    case "star": return both((x) => sparkle(x, y, 6.5, YEL) + c(x + 2, y - 2.5, 1.2, WHITE, NO));
    case "wink": return dot(x1) + lines(`M${x2 - 5} ${y + 1} Q${x2} ${y - 5} ${x2 + 5} ${y + 1}`, 3.4);
    case "shock": return both((x) => c(x, y, 5.8, WHITE, sw(2.8)) + c(x, y, 1.9, INK, NO));
    case "side": return both((x) => e(x + 2.5, y, 3.8, 4.8, INK, NO) + c(x + 3.6, y - 1.8, 1.4, WHITE, NO));
    case "teary": return both((x) => e(x, y, 5.6, 6.6, INK, NO) + c(x + 2, y - 2.6, 2.3, WHITE, NO) + c(x - 2, y + 2.6, 1.1, WHITE, NO))
      + both((x) => lines(`M${x - 5} ${y + 6} Q${x} ${y + 9} ${x + 5} ${y + 6}`, 2.6, `stroke="${BLUE}"`));
    case "angry": return g(cls("stk-blink"), dot(x1) + dot(x2))
      + lines(`M${x1 - 6} ${y - 11} L${x1 + 5} ${y - 6.5} M${x2 + 6} ${y - 11} L${x2 - 5} ${y - 6.5}`, 3.2);
    case "sad": return g(cls("stk-blink"), dot(x1) + dot(x2))
      + lines(`M${x1 - 6} ${y - 7} L${x1 + 4} ${y - 10.5} M${x2 + 6} ${y - 7} L${x2 - 4} ${y - 10.5}`, 3);
    default: return g(cls("stk-blink"), dot(x1) + dot(x2));
  }
}
function mouth(kind, x, y) {
  switch (kind) {
    case "smile": return lines(`M${x - 5} ${y} Q${x} ${y + 5.5} ${x + 5} ${y}`, 3.2);
    case "open": return p(`M${x - 7} ${y - 1.5} Q${x} ${y - 0.5} ${x + 7} ${y - 1.5} Q${x + 6} ${y + 10} ${x} ${y + 10} Q${x - 6} ${y + 10} ${x - 7} ${y - 1.5}Z`, MOUTH, sw(3))
      + e(x, y + 6.6, 3.4, 2.1, TONGUE, NO);
    case "big": return p(`M${x - 10} ${y - 2} Q${x} ${y} ${x + 10} ${y - 2} Q${x + 9} ${y + 13} ${x} ${y + 13} Q${x - 9} ${y + 13} ${x - 10} ${y - 2}Z`, MOUTH, sw(3))
      + e(x, y + 9, 5, 2.6, TONGUE, NO);
    case "o": return e(x, y + 2, 3.2, 3.9, MOUTH, sw(2.6));
    case "flat": return lines(`M${x - 4} ${y + 1} H${x + 4}`, 3.2);
    case "frown": return lines(`M${x - 5} ${y + 3.5} Q${x} ${y - 2} ${x + 5} ${y + 3.5}`, 3.2);
    case "wobble": return lines(`M${x - 8} ${y + 2} Q${x - 6} ${y - 1.5} ${x - 4} ${y + 2} Q${x - 2} ${y + 5} ${x} ${y + 2} Q${x + 2} ${y - 1.5} ${x + 4} ${y + 2} Q${x + 6} ${y + 5} ${x + 8} ${y + 2}`, 2.8);
    case "kiss": return lines(`M${x - 1} ${y - 4} Q${x + 5} ${y - 3.5} ${x + 1} ${y} Q${x + 5} ${y + 3.5} ${x - 1} ${y + 4}`, 3);
    case "tongue": return p(`M${x - 1} ${y + 2} V${y + 6} Q${x + 3} ${y + 10} ${x + 7} ${y + 6} V${y + 2}`, TONGUE, sw(2.6))
      + lines(`M${x - 6} ${y} Q${x - 3} ${y + 3.5} ${x} ${y} Q${x + 3} ${y + 3.5} ${x + 6} ${y}`, 3.2);
    case "drool": return mouth("open", x, y) + drop(x + 9, y + 9, 4.2, cls("stk-drip"));
    case "pout": return lines(`M${x - 4} ${y + 3} Q${x} ${y - 1} ${x + 4} ${y + 3}`, 3.2) + lines(`M${x - 3} ${y + 6} Q${x} ${y + 4} ${x + 3} ${y + 6}`, 2.2);
    default: return lines(`M${x - 6} ${y} Q${x - 3} ${y + 4} ${x} ${y} Q${x + 3} ${y + 4} ${x + 6} ${y}`, 3.2); // "w"
  }
}

// ---------- characters ----------
// Momo (pink, round, strawberry leaves) & Kuri (caramel, chestnut tip). Local coords, body ±46 × -36..36.
const MOMO_D = "M0 -36 C28 -36 46 -14 46 8 C46 28 28 36 0 36 C-28 36 -46 28 -46 8 C-46 -14 -28 -36 0 -36Z";
const KURI_D = "M0 -43 C7 -37 46 -24 46 8 C46 28 28 36 0 36 C-28 36 -46 28 -46 8 C-46 -24 -7 -37 0 -43Z";
const nub = (x, y, deg, fill, a = "") => e(x, y, 9.5, 7, fill, `${sw(4)} ${rot(deg, x, y)} ${a}`);
const MOCHI_ARMS = {
  down: [[-43, 18, -55], [43, 18, 55]],
  up: [[-48, -12, 50], [48, -12, -50]],
  wave: [[-43, 18, -55]],
  cheeks: [[-35, 19, -75], [35, 19, 75]],
  front: [[-10, 26, -15], [10, 26, 15]],
};
function mochi(who, { x = 64, y = 74, s = 1, r = 0, eyes: ey = "dot", mouth: mo = "w", blush = 1, arms = "down", extra = "", over = "" } = {}) {
  const k = who === "k", fill = k ? CAR_L : PINK_L;
  const arm = (MOCHI_ARMS[arms] || []).map(([ax, ay, d]) => nub(ax, ay, d, fill)).join("");
  const wave = arms === "wave" ? g(cls("stk-wave"), nub(46, -16, -60, fill)) + lines("M58 -32 Q64 -26 62 -18 M64 -38 Q72 -28 69 -16", 2.6) : "";
  const top = k ? "" : p("M0 -35 C-3 -46 -13 -49 -19 -45 C-14 -38 -6 -35 0 -35Z", MAT, sw(3.5)) + p("M0 -35 C4 -48 14 -51 20 -47 C14 -39 6 -35 0 -35Z", MAT, sw(3.5));
  const base = k ? p("M-45 16 C-30 25 30 25 45 16 C42 30 26 36 0 36 C-26 36 -42 30 -45 16Z", "#fde3c4", NO) + p(KURI_D, "none") : "";
  return g(`transform="translate(${x} ${y}) rotate(${r}) scale(${s})"`,
    top, p(k ? KURI_D : MOMO_D, fill), base,
    e(-27, -13, 7, 4, WHITE, `${NO} opacity=".8" ${rot(-35, -27, -13)}`),
    blush ? cheeks(-27, 27, 13, blush) : "", eyes(ey, -14, 14, 2), mouth(mo, 0, 12),
    arm, wave, extra, over);
}

// Original chubby cream bear. Absolute coords; whole figure spans ~x 20..108, y 18..121.
const BEAR = "#fbe4c4", BEAR_IN = "#fff6e6";
const limb = (x, y, deg, ry = 11, a = "") => e(x, y, 7.5, ry, BEAR, `${sw(4.5)} ${rot(deg, x, y)} ${a}`);
const limbH = (x, y, deg, a = "") => e(x, y, 11, 7.5, BEAR, `${sw(4.5)} ${rot(deg, x, y)} ${a}`);
const BEAR_ARMS = {
  down: ["", limb(39, 94, 30) + limb(89, 94, -30)],
  up: [limb(27, 70, -40) + limb(101, 70, 40), ""],
  wave: ["", limb(39, 94, 30) + g(cls("stk-wave"), limb(104, 70, 35)) + lines("M114 50 Q120 56 118 64 M106 44 Q116 46 120 40", 2.6)],
  cheeks: ["", limb(37, 72, -15, 10) + limb(91, 72, 15, 10)],
  hold: ["", limbH(47, 96, 25) + limbH(81, 96, -25)],
  open: ["", limbH(28, 86, -30) + limbH(100, 86, 30)],
  chin: ["", limb(39, 94, 30) + limbH(76, 82, -35)],
  mouth: ["", limb(39, 94, 30) + limbH(80, 76, -30)],
};
function bear({ eyes: ey = "dot", mouth: mo = "w", arms = "down", prop = "", tilt = 0, blush = 1, over = "", back = "" } = {}) {
  const [ab, af] = BEAR_ARMS[arms] || BEAR_ARMS.down;
  return g(`transform="rotate(${tilt} 64 100)"`, back, ab,
    e(49, 115, 10, 6.5, BEAR, sw(4.5)), e(79, 115, 10, 6.5, BEAR, sw(4.5)),
    e(64, 95, 28, 21, BEAR), e(64, 99, 15, 11, BEAR_IN, NO),
    c(37, 31, 12, BEAR) + c(91, 31, 12, BEAR) + c(37, 32, 6, PINK_L, NO) + c(91, 32, 6, PINK_L, NO),
    e(64, 58, 36, 30, BEAR), e(64, 67, 12.5, 9, BEAR_IN, NO),
    e(43, 41, 6, 3.5, WHITE, `${NO} opacity=".7" ${rot(-30, 43, 41)}`),
    blush ? cheeks(41, 87, 68, blush) : "", eyes(ey, 48, 80, 56),
    e(64, 62.5, 4.4, 3.1, INK, NO), lines("M64 65 V67", 2.6), mouth(mo, 64, 68),
    prop, af, over);
}

// ---------- props ----------
const bowl = (x, y) => g(`transform="translate(${x - 64} ${y - 100})"`,
  lines("M80 88 L100 66 M84 90 L106 72", 3.4, `stroke="${INK}"`),
  p("M44 90 C48 80 80 80 84 90Z", WHITE, sw(4)), p("M40 90 H88 C88 106 78 114 64 114 C50 114 40 106 40 90Z", WHITE, sw(4.5)),
  p("M42 98 H86", "none", `stroke="${PINK}" ${sw(4)}`), heart(64, 106, 9, PINK, 2));
const steam = (x, y) => lines(`M${x} ${y} q-4 -5 0 -10 t0 -10`, 3, cls("stk-steam")) + lines(`M${x + 10} ${y + 2} q-4 -5 0 -10 t0 -10`, 3, cls("stk-steam", 0.7));
const mug = (fill) => p("M-14 -18 H14 V12 C14 18 10 20 6 20 H-6 C-10 20 -14 18 -14 12Z", fill, sw(4.5))
  + p("M14 -10 C24 -10 24 8 14 6", "none", sw(4.5)) + p("M-14 -18 C-14 -26 14 -26 14 -18Z", WHITE, sw(3.5)) + heart(0, 0, 10, WHITE, 2);
const flowers = (x, y) => g(`transform="translate(${x} ${y})"`,
  p("M-16 0 L0 30 L16 0Z", "#cfe9d6", sw(4)),
  c(-9, -6, 8, PINK) + c(9, -7, 8, YEL) + c(0, -16, 8, RED) + c(-9, -6, 2.5, YEL, NO) + c(9, -7, 2.5, CAR, NO) + c(0, -16, 2.5, YEL, NO),
  p("M-4 22 L4 22", "none", sw(3)));
const gift = (x, y) => g(`transform="translate(${x} ${y})"`,
  rect(-20, -14, 40, 30, 5, PINK), rect(-23, -22, 46, 11, 4, "#ff8fb3"), rect(-4, -22, 8, 38, 0, YEL, sw(3)),
  p("M0 -22 C-14 -36 -20 -22 0 -22Z", YEL, sw(3)) + p("M0 -22 C14 -36 20 -22 0 -22Z", YEL, sw(3)));

// ---------- pack definitions: [id, label, tags, motion, art()] ----------
const MOCHI = [
  ["love", "Love you", ["love", "heart"], "bounce", () =>
    mochi("m", { y: 78, s: 1.05, eyes: "heart", mouth: "open", arms: "cheeks" })
    + g(cls("stk-beat"), heart(100, 26, 26, RED, 3.4)) + heart(26, 34, 14, PINK, 2.8) + twinkle(112, 58, 6, YEL, 0.4)],
  ["hug", "Hug", ["hug", "cuddle", "love"], "bounce", () =>
    mochi("k", { x: 86, y: 80, s: 0.78, r: -6, eyes: "closed", mouth: "w" })
    + mochi("m", { x: 44, y: 82, s: 0.78, r: 6, eyes: "happy", mouth: "w", arms: "", over: nub(42, 6, 20, PINK_L) + nub(-40, 16, -55, PINK_L) })
    + rising(64, 30, 14, RED) + rising(48, 22, 9, PINK, 0.8) + rising(82, 24, 10, PINK, 1.4)],
  ["kiss", "Kiss", ["kiss", "mwah", "love"], "none", () =>
    mochi("k", { x: 88, y: 80, s: 0.76, eyes: "closed", mouth: "smile", blush: 1.5 })
    + mochi("m", { x: 42, y: 82, s: 0.76, r: 14, eyes: "closed", mouth: "kiss", arms: "front" })
    + g(cls("stk-beat"), heart(66, 38, 18, RED)) + heart(52, 24, 9, PINK, 2.4)],
  ["happy", "Happy", ["happy", "smile", "joy"], "bounce", () =>
    mochi("k", { y: 78, s: 1.05, eyes: "happy", mouth: "open", arms: "up" })
    + twinkle(18, 30, 8, YEL) + twinkle(110, 26, 7, YEL, 0.6) + twinkle(112, 104, 5, MAT, 1.1)],
  ["laugh", "Haha", ["laugh", "haha", "lol"], "wiggle", () =>
    mochi("m", { y: 78, s: 1.05, eyes: "squeeze", mouth: "big", arms: "front" })
    + drop(14, 64, 7) + drop(114, 64, 7) + lines("M16 30 L24 38 M28 22 L30 32 M112 30 L104 38 M100 22 L98 32", 3.2)],
  ["cry", "Crying", ["cry", "sad", "tears"], "none", () =>
    mochi("k", { y: 80, s: 1.05, eyes: "teary", mouth: "wobble", arms: "front",
      over: drop(-17, 18, 4.5, cls("stk-drip")) + drop(17, 18, 4.5, cls("stk-drip", 0.6)) })
    + drop(16, 52, 6, cls("stk-drip", 0.3)) + drop(112, 50, 6, cls("stk-drip", 0.9))],
  ["pout", "Hmph!", ["angry", "pout", "mad"], "wiggle", () =>
    mochi("m", { y: 78, s: 1.05, eyes: "angry", mouth: "pout", blush: 1.4, arms: "down" })
    + g(cls("stk-beat"), lines("M98 22 Q104 30 112 28 M100 40 Q106 34 114 38 M90 30 Q96 34 94 42", 4.2, `stroke="${RED}"`))],
  ["shy", "Shy", ["shy", "blush", "embarrassed"], "none", () =>
    mochi("k", { y: 80, s: 1.05, eyes: "closed", mouth: "smile", blush: 1.5, arms: "cheeks",
      over: lines("M-32 10 l-3 6 M-26 10 l-3 6 M26 10 l3 6 M32 10 l3 6", 2) })
    + rising(104, 34, 14, PINK) + rising(22, 38, 10, RED, 1.2)],
  ["sleepy", "Sleepy", ["sleep", "tired", "zzz"], "float", () =>
    mochi("m", { y: 80, s: 1.05, eyes: "closed", mouth: "o", arms: "down",
      over: c(14, 16, 6, "#dff3fd", `${sw(2.4)} ${cls("stk-beat")}`) })
    + zz(92, 22, 9) + zz(106, 8, 7, 0.7) + zz(80, 10, 6, 1.4)],
  ["hungry", "Hungry", ["hungry", "food", "eat"], "wiggle", () =>
    mochi("k", { x: 54, y: 72, s: 0.95, eyes: "star", mouth: "drool", arms: "front" }) + bowl(98, 104)],
  ["ok", "OK!", ["ok", "yes", "sure"], "bounce", () =>
    mochi("m", { x: 58, y: 80, s: 1, eyes: "wink", mouth: "open", arms: "wave" })
    + txt("OK", 104, 24, 22, YEL, sw(4.5)) + twinkle(18, 32, 6, YEL)],
  ["hi", "Hi!", ["hi", "hello", "wave"], "none", () =>
    mochi("k", { x: 58, y: 80, s: 1, eyes: "dot", mouth: "open", arms: "wave" }) + twinkle(20, 28, 6, YEL)],
  ["sorry", "Sorry", ["sorry", "apology", "oops"], "none", () =>
    mochi("m", { y: 82, s: 1, r: -14, eyes: "closed", mouth: "wobble", arms: "front" })
    + drop(104, 36, 9, cls("stk-drip")) + drop(92, 22, 5, cls("stk-drip", 0.8)) + lines("M20 40 L26 46 M14 54 L22 56", 3)],
  ["miss", "Miss you", ["miss", "sad", "love"], "float", () =>
    mochi("k", { x: 56, y: 82, s: 0.95, eyes: "sad", mouth: "frown", arms: "",
      over: heart(0, 22, 26, RED, 3.2) + nub(-16, 22, -20, CAR_L) + nub(16, 22, 20, CAR_L) })
    + c(84, 26, 3, WHITE, sw(2.4)) + c(94, 18, 5, WHITE, sw(2.6))
    + rising(110, 12, 10, PINK, 0.5)],
  ["night", "Good night", ["night", "sleep", "moon"], "float", () =>
    moon(24, 26, 1)
    + mochi("k", { x: 88, y: 84, s: 0.72, r: -10, eyes: "closed", mouth: "o" })
    + mochi("m", { x: 44, y: 86, s: 0.72, r: 10, eyes: "closed", mouth: "w" })
    + zz(92, 22, 8) + zz(106, 10, 6, 0.8) + twinkle(52, 22, 5, YEL, 0.4)],
  ["yay", "Yay!", ["yay", "happy", "celebrate"], "bounce", () =>
    confetti() + mochi("k", { x: 86, y: 80, s: 0.72, eyes: "happy", mouth: "open", arms: "up" })
    + mochi("m", { x: 42, y: 82, s: 0.72, eyes: "happy", mouth: "big", arms: "up" })],
];

const BEARS = [
  ["hi", "Hello!", ["hi", "hello", "wave"], "none", () => bear({ eyes: "dot", mouth: "open", arms: "wave" })],
  ["omw", "On my way", ["omw", "coming", "otw"], "bounce", () =>
    bear({ tilt: 10, eyes: "dot", mouth: "open", arms: "up", over: drop(104, 36, 6) })
    + lines("M6 64 H20 M2 80 H18 M8 96 H22", 4) + c(24, 116, 5, "#efe4ea", sw(3)) + c(14, 112, 3.5, "#efe4ea", sw(2.6))],
  ["eat", "Eating", ["eat", "food", "nom"], "wiggle", () =>
    bear({ eyes: "happy", mouth: "open", arms: "hold", prop: bowl(64, 104) })],
  ["work", "Working", ["work", "busy", "laptop"], "none", () =>
    bear({ eyes: "line", mouth: "flat", arms: "hold", over: drop(100, 36, 6, cls("stk-drip")),
      prop: rect(32, 82, 64, 32, 5, "#e7e0ec", sw(4.5)) + heart(64, 98, 11, PINK, 2.4) + rect(24, 112, 80, 7, 3.5, "#d4cbdc", sw(4)) })
    + lines("M108 82 l6 -4 M110 92 h8", 3, cls("stk-twinkle"))],
  ["bored", "Bored", ["bored", "meh", "sigh"], "none", () =>
    bear({ tilt: -8, eyes: "line", mouth: "flat", blush: 0.6 })
    + c(92, 14, 4, INK, NO) + c(104, 14, 4, INK, NO) + c(116, 14, 4, INK, NO)],
  ["hehe", "Hehe", ["hehe", "teehee", "cheeky"], "wiggle", () =>
    bear({ eyes: "wink", mouth: "tongue", arms: "mouth" }) + twinkle(18, 26, 7, YEL) + twinkle(110, 18, 5, PINK, 0.5)],
  ["shock", "Shocked", ["shock", "omg", "what"], "wiggle", () =>
    bear({ eyes: "shock", mouth: "o", arms: "cheeks", blush: 0,
      over: lines("M52 32 V42 M62 30 V40 M72 30 V40 M80 32 V42", 2.8, `stroke="${LAV}"`) })
    + drop(110, 40, 7) + lines("M12 30 L20 38 M8 46 L18 48", 3.2)],
  ["heart", "Heart for you", ["love", "heart"], "pulse", () =>
    bear({ eyes: "happy", mouth: "w", arms: "hold", prop: g(cls("stk-beat"), heart(64, 98, 40, RED, 4.5)) })
    + rising(18, 40, 12, PINK) + rising(110, 34, 10, PINK, 1)],
  ["morning", "Good morning", ["morning", "gm", "sun"], "bounce", () =>
    g(cls("stk-spin"), c(108, 20, 10, YEL, sw(3.5)) + lines("M108 2 V6 M108 34 V38 M90 20 H94 M122 20 H126 M96 8 L99 11 M117 29 L120 32 M120 8 L117 11", 3))
    + bear({ eyes: "closed", mouth: "o", arms: "up" })],
  ["thanks", "Thank you", ["thanks", "thank", "flowers"], "none", () =>
    bear({ eyes: "happy", mouth: "w", arms: "hold", prop: flowers(64, 92) }) + twinkle(18, 30, 6, YEL) + twinkle(112, 26, 6, YEL, 0.6)],
  ["gift", "For you", ["gift", "present", "surprise"], "bounce", () =>
    bear({ eyes: "star", mouth: "open", arms: "hold", prop: gift(64, 98) }) + twinkle(16, 64, 6, YEL, 0.3) + twinkle(112, 60, 6, YEL)],
  ["coffee", "Coffee time", ["coffee", "tea", "break"], "none", () =>
    bear({ eyes: "closed", mouth: "w", arms: "hold", prop: g('transform="translate(64 96)"', mug(PINK)) })
    + steam(100, 64)],
  ["think", "Hmm…", ["think", "hmm", "question"], "none", () =>
    bear({ tilt: -6, eyes: "side", mouth: "flat", arms: "chin" })
    + txt("?", 108, 26, 28, LAV, sw(4.5) + " " + cls("stk-twinkle")) + txt("?", 92, 12, 16, PINK, sw(3.5))],
  ["hug", "Hug me", ["hug", "cuddle", "come"], "bounce", () =>
    bear({ eyes: "dot", mouth: "open", arms: "open" }) + rising(64, 14, 12, RED) + rising(24, 46, 9, PINK, 0.7) + rising(104, 44, 9, PINK, 1.3)],
];

const LOVE = [
  ["heart", "Heart", ["love", "heart"], "pulse", () =>
    heart(64, 70, 104, "#ff7aa8", 5) + e(34, 40, 9, 5, WHITE, `${NO} opacity=".75" ${rot(-35, 34, 40)}`)
    + cheeks(40, 88, 72) + eyes("happy", 50, 78, 62) + mouth("w", 64, 70) + twinkle(112, 22, 7, YEL)],
  ["letter", "Love letter", ["letter", "love", "mail"], "float", () =>
    g(rot(-6, 64, 70), rect(20, 42, 88, 60, 7, WHITE), lines("M22 46 L64 76 L106 46"), lines("M24 98 L52 74 M104 98 L76 74", 4),
      heart(64, 76, 24, RED, 3.4))
    + rising(46, 30, 12, PINK) + rising(78, 24, 10, RED, 0.8) + rising(100, 30, 8, PINK, 1.5)],
  ["cheers", "Cheers", ["cheers", "drink", "date"], "wiggle", () =>
    g(`transform="translate(42 80) rotate(16)"`, mug(PINK)) + g(`transform="translate(86 80) rotate(-16) scale(-1 1)"`, mug(CAR))
    + sparkle(64, 34, 9, YEL) + lines("M48 30 L42 22 M80 30 L86 22 M64 18 V10", 3.4, cls("stk-twinkle"))],
  ["rose", "Rose", ["rose", "flower", "romantic"], "wiggle", () =>
    p("M64 116 C62 98 66 86 64 70", "none", sw(10)) + p("M64 116 C62 98 66 86 64 70", "none", `stroke="${MAT}" ${sw(4)}`)
    + p("M64 98 C52 86 38 92 34 100 C46 106 56 104 64 98Z", MAT, sw(4)) + p("M65 90 C76 78 92 84 94 92 C82 98 72 96 65 90Z", MAT, sw(4))
    + p("M36 36 C34 62 48 74 64 74 C80 74 94 62 92 36 C84 44 74 42 64 30 C54 42 44 44 36 36Z", RED, sw(5))
    + p("M44 36 C44 18 84 18 84 36 C76 28 54 28 44 36Z", "#d8396a", sw(4.5))
    + lines("M52 52 C56 60 72 60 76 50 M58 40 C62 46 70 46 72 40", 3) + twinkle(104, 24, 6, YEL)],
  ["ring", "Marry me?", ["ring", "propose", "forever"], "none", () =>
    rect(26, 36, 76, 34, 9, "#d4547f") + rect(26, 72, 76, 42, 9, PINK) + e(64, 76, 28, 8, "#ffd9e6", sw(3.5))
    + c(64, 64, 15, "none", sw(10)) + c(64, 64, 15, "none", `stroke="${YEL}" ${sw(5)}`)
    + p("M55 46 L60 39 H68 L73 46 L64 56Z", "#d6f1ff", sw(3.5)) + lines("M55 46 H73", 2.4)
    + twinkle(90, 26, 7, YEL) + twinkle(38, 22, 5, YEL, 0.7)],
  ["kiss", "Mwah", ["kiss", "mwah", "lips"], "pulse", () =>
    g(rot(-10, 64, 68),
      p("M24 64 C36 46 52 44 64 56 C76 44 92 46 104 64 C92 68 76 68 64 66 C52 68 36 68 24 64Z", RED, sw(5)),
      p("M24 64 C36 68 52 68 64 66 C76 68 92 68 104 64 C96 88 78 96 64 96 C50 96 32 88 24 64Z", RED, sw(5)),
      e(76, 82, 8, 3.5, WHITE, `${NO} opacity=".7"`))
    + heart(104, 26, 16, PINK) + heart(20, 100, 11, PINK, 2.4)],
  ["xoxo", "XOXO", ["xoxo", "hugs", "kisses"], "bounce", () =>
    txt("X", 24, 62, 36, PINK, sw(5)) + heart(50, 64, 30, RED, 4) + txt("X", 78, 62, 36, CAR, sw(5)) + heart(104, 64, 30, RED, 4)
    + twinkle(64, 26, 6, YEL) + twinkle(30, 100, 5, YEL, 0.6) + twinkle(100, 98, 5, YEL, 1.1)],
  ["lock", "Locked in love", ["lock", "key", "forever"], "none", () =>
    p("M36 62 V46 C36 22 70 22 70 46 V62", "none", sw(14)) + p("M36 62 V46 C36 22 70 22 70 46 V62", "none", `stroke="#e6dfea" ${sw(5)}`)
    + rect(22, 58, 62, 50, 12, PINK) + heart(53, 80, 18, WHITE, 3) + lines("M53 84 V92", 4)
    + g(rot(-40, 100, 80), heart(100, 54, 22, YEL, 3.6), rect(97, 62, 6, 40, 3, YEL, sw(3.5)), rect(103, 88, 8, 5, 2, YEL, sw(3)), rect(103, 96, 6, 5, 2, YEL, sw(3)))],
  ["arrow", "Cupid's arrow", ["cupid", "arrow", "crush"], "pulse", () =>
    lines("M20 100 L108 28", 9) + lines("M20 100 L108 28", 3.6, `stroke="${CAR_L}"`)
    + heart(62, 70, 74, RED, 5) + e(42, 52, 7, 4, WHITE, `${NO} opacity=".7" ${rot(-35, 42, 52)}`)
    + lines("M84 48 L108 28", 9) + lines("M84 48 L108 28", 3.6, `stroke="${CAR_L}"`)
    + p("M112 22 L98 26 L110 38Z", YEL, sw(3.5)) + p("M20 100 L10 98 L14 108 L24 108Z M24 104 L16 92 L28 90Z", PINK_L, sw(3))],
  ["home", "Come home", ["home", "house", "miss"], "none", () =>
    rect(30, 58, 68, 54, 6, CREAM) + p("M20 64 L64 24 L108 64Z", PINK, sw(5)) + rect(78, 30, 12, 20, 2, CAR, sw(4))
    + rect(54, 82, 20, 30, 10, CAR, sw(4)) + c(68, 98, 2, INK, NO) + rect(36, 70, 14, 14, 3, "#d6f1ff", sw(3.5))
    + heart(90, 78, 14, YEL, 2.6) + rising(84, 18, 10, RED) + rising(96, 10, 7, PINK, 1)],
  ["moon", "Date night", ["night", "date", "moon"], "float", () =>
    p("M78 18 C46 18 28 44 28 68 C28 96 50 114 80 112 C58 102 48 86 48 66 C48 44 60 26 78 18Z", YEL, sw(5))
    + lines("M34 64 Q38 68 42 64", 3) + e(40, 74, 4, 2.5, BLUSH, `${NO} opacity=".8"`) + lines("M38 84 Q40 87 44 85", 2.8)
    + twinkle(84, 50, 8, YEL) + twinkle(104, 76, 6, "#fff3c4", 0.6) + twinkle(96, 28, 5, "#fff3c4", 1.2) + heart(86, 96, 14, PINK)],
  ["plane", "See you soon", ["soon", "travel", "plane"], "float", () =>
    p("M18 104 C30 116 52 110 50 94 C48 82 30 86 36 96", "none", `${sw(3.5)} stroke-dasharray="1 8"`) + heart(24, 82, 12, RED, 2.4)
    + p("M28 70 L112 24 L80 104 L64 80Z", WHITE, sw(5)) + p("M112 24 L64 80 L66 100 L76 88", "#ffd9e6", sw(4.5)) + lines("M112 24 L64 80", 4)],
  ["balloons", "Love balloons", ["balloon", "party", "love"], "float", () =>
    lines("M42 56 Q48 90 64 110 M86 50 Q80 86 64 110 M64 74 V110", 2.6)
    + heart(42, 42, 40, RED, 4) + heart(86, 36, 44, PINK, 4) + heart(64, 64, 32, "#ffb0c9", 3.6)
    + e(32, 32, 5, 3, WHITE, `${NO} opacity=".8"`) + e(76, 24, 5, 3, WHITE, `${NO} opacity=".8"`)
    + p("M64 110 L56 118 L72 118Z", YEL, sw(3))],
  ["cake", "Happy anniversary", ["anniversary", "cake", "birthday"], "none", () =>
    rect(24, 78, 80, 34, 8, CREAM) + rect(36, 50, 56, 30, 8, PINK_L)
    + p("M24 86 Q30 94 36 86 Q42 94 48 86 Q54 94 60 86 Q66 94 72 86 Q78 94 84 86 Q90 94 96 86 Q102 94 104 86 V84 C104 80 100 78 96 78 H32 C28 78 24 80 24 84Z", PINK, sw(4))
    + heart(48, 100, 9, RED, 2.2) + heart(80, 100, 9, RED, 2.2) + c(64, 64, 4, RED, sw(3))
    + rect(60, 30, 8, 20, 3, "#d6f1ff", sw(3.5)) + g(cls("stk-beat"), heart(64, 22, 13, YEL, 2.8)) + twinkle(104, 40, 6, YEL)],
];

const W = (s, size, fill, y = 64, tl = 0, a = "") => txt(s, 64, y, size, fill, `${sw(6)} ${tl ? `textLength="${tl}" lengthAdjust="spacingAndGlyphs"` : ""} ${a}`);
const WORDS = [
  ["hi", "Hi!", ["hi", "hello"], "bounce", () => g(rot(-6, 64, 64), W("Hi!", 52, PINK, 66, 92)) + twinkle(18, 28, 8, YEL) + heart(108, 100, 16, RED) + twinkle(110, 30, 5, MAT, 0.6)],
  ["loveyou", "Love you", ["love", "ily"], "pulse", () => W("Love", 40, RED, 48, 100) + W("you", 34, PINK, 88, 70) + heart(108, 92, 18, RED) + heart(18, 94, 12, PINK, 2.4) + twinkle(112, 24, 6, YEL)],
  ["missyou", "Miss you", ["miss", "sad"], "float", () => W("Miss", 38, LAV, 46, 96) + W("you", 34, PINK, 86, 70) + drop(108, 84, 8, cls("stk-drip")) + heart(20, 90, 12, PINK, 2.4)],
  ["morning", "Good morning", ["morning", "gm"], "bounce", () =>
    g(cls("stk-spin"), c(108, 20, 10, YEL, sw(3.5)) + lines("M108 2 V6 M108 34 V38 M90 20 H94 M122 20 H126 M96 8 L99 11 M117 29 L120 32 M120 8 L117 11", 3))
    + W("Good", 28, CAR, 46, 70, rot(-6, 64, 46)) + W("morning", 28, PINK, 84, 112)],
  ["night", "Good night", ["night", "gn", "sleep"], "float", () =>
    moon(24, 24, 0.9) + W("Good", 28, LAV, 50, 70) + W("night", 34, "#8f7be0", 88, 96) + zz(100, 18, 9) + zz(112, 6, 6, 0.8)],
  ["thanks", "Thank you", ["thanks", "ty"], "none", () => W("Thank", 34, MAT, 48, 104) + W("you!", 34, PINK, 88, 80) + twinkle(14, 82, 6, YEL) + twinkle(114, 92, 6, YEL, 0.6) + heart(110, 20, 12, PINK, 2.4)],
  ["sorry", "Sorry", ["sorry", "oops"], "wiggle", () => W("Sorry", 36, "#7fbfea", 70, 108) + drop(104, 32, 9, cls("stk-drip")) + drop(90, 22, 5, cls("stk-drip", 0.7)) + lines("M20 26 L26 34 M12 40 L22 42", 3.2)],
  ["ok", "OK!", ["ok", "okay", "yes"], "bounce", () => W("OK!", 54, CAR, 66, 100) + twinkle(16, 26, 8, YEL) + twinkle(112, 104, 6, MAT, 0.5)],
  ["hehe", "Hehe", ["hehe", "lol"], "wiggle", () => g(rot(-8, 64, 64), W("Hehe", 40, PINK, 64, 104)) + lines("M14 30 L22 38 M26 20 L28 30 M114 98 L106 92 M104 110 L100 102", 3.2)],
  ["yay", "Yay!", ["yay", "hooray"], "bounce", () => confetti() + g(rot(-5, 64, 64), W("Yay!", 46, YEL, 66, 98)) + twinkle(64, 106, 5, PINK, 0.4)],
  ["hug", "Hug?", ["hug", "cuddle"], "pulse", () => W("Hug?", 44, PINK, 64, 96) + heart(20, 28, 14, RED) + heart(108, 100, 18, RED) + heart(104, 26, 9, PINK, 2.2)],
  ["omw", "On my way", ["omw", "otw", "coming"], "bounce", () => W("On my", 30, CAR, 46, 90) + W("way!", 38, PINK, 86, 88) + lines("M6 80 H18 M2 94 H16 M10 108 H22", 3.6)],
  ["eat", "Eat yet?", ["eat", "food", "lunch"], "wiggle", () =>
    p("M104 9 C110 9 120 27 120 33 C120 39 114 41 104 41 C94 41 88 39 88 33 C88 27 98 9 104 9Z", WHITE, sw(4)) + rect(98, 30, 12, 11, 2, INK, NO)
    + W("Eat", 36, CAR, 50, 66) + W("yet?", 36, PINK, 90, 82)],
  ["sayang", "Sayang", ["sayang", "love", "dear"], "pulse", () => W("Sayang", 36, RED, 66, 110) + heart(64, 28, 20, PINK) + rising(22, 34, 9, RED, 0.4) + rising(106, 34, 9, RED, 1.2)],
  ["baby", "Baby", ["baby", "babe"], "bounce", () => g(rot(-5, 64, 64), W("Baby", 44, "#ff8fb3", 66, 100)) + heart(108, 28, 16, RED) + twinkle(18, 100, 7, YEL)],
  ["mwah", "Mwah!", ["kiss", "mwah"], "pulse", () =>
    W("Mwah!", 38, RED, 74, 108)
    + g(rot(-12, 64, 30), p("M46 30 C52 20 60 20 64 26 C68 20 76 20 82 30 C72 32 56 32 46 30Z", RED, sw(3.5)), p("M46 30 C56 32 72 32 82 30 C78 42 50 42 46 30Z", RED, sw(3.5)))],
];

const DEFS = [
  ["mochi", "Mochi & Kuri", "love", MOCHI],
  ["bear", "Cream Bear", "hi", BEARS],
  ["love", "Love Notes", "heart", LOVE],
  ["words", "Sweet Words", "loveyou", WORDS],
];
const ART = new Map();
export const PACKS = DEFS.map(([id, name, icon, list]) => ({
  id, name, icon,
  stickers: list.map(([sid, label, tags, motion, art]) => { ART.set(`${id}/${sid}`, { label, tags, motion, art, svg: null }); return { id: sid, label, tags, motion }; }),
}));

function stickerSvg(entry) {
  if (!entry.svg) {
    const art = entry.art();
    entry.svg = `<g class="stk-cut">${art}</g><g stroke="${INK}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${art}</g>`;
  }
  return entry.svg;
}

export function stickerEl(pack, id, { size = 140, animate = true } = {}) {
  const s = ART.get(`${pack}/${id}`);
  if (!s) return null;
  const el = document.createElement("span");
  el.className = "stk" + (animate ? " stk-anim" + (s.motion && s.motion !== "none" ? ` stk-m-${s.motion}` : "") : "");
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", s.label);
  el.style.width = el.style.height = `${size}px`;
  el.innerHTML = `<svg xmlns="${NS}" viewBox="0 0 128 128" width="${size}" height="${size}" aria-hidden="true" focusable="false">${stickerSvg(s)}</svg>`;
  return el;
}

export function stickerLabel(pack, id) { return ART.get(`${pack}/${id}`)?.label || ""; }

export function findStickers(query) {
  const q = String(query ?? "").trim().toLowerCase();
  const out = [];
  for (const pk of PACKS) for (const s of pk.stickers) {
    if (!q || s.label.toLowerCase().includes(q) || s.tags.some((t) => t.includes(q)) || pk.name.toLowerCase().includes(q))
      out.push({ pack: pk.id, id: s.id, label: s.label });
  }
  return out;
}

// ---------- text stickers ----------
let ctx = null;
function measure(str, family) {
  try {
    ctx ||= document.createElement("canvas").getContext("2d");
    if (ctx) { ctx.font = `800 100px ${family}`; const w = ctx.measureText(str).width; if (w > 0) return w / 100; }
  } catch {}
  return str.length * 0.62;
}
// split words into ≤ n lines, minimising the widest line (tiny DP: text is ≤ 40 chars)
function breakLines(words, n, wd) {
  const k = words.length, width = (i, j) => wd(words.slice(i, j).join(" "));
  const best = (i, left) => {
    if (i === k) return { w: 0, ls: [] };
    if (left === 1) return { w: width(i, k), ls: [words.slice(i).join(" ")] };
    let res = null;
    for (let j = i + 1; j <= k; j++) {
      const rest = best(j, left - 1), w = Math.max(width(i, j), rest.w);
      if (!res || w < res.w - 1e-6) res = { w, ls: [words.slice(i, j).join(" "), ...rest.ls] };
    }
    return res;
  };
  return best(0, Math.min(n, k));
}

const ink = (fs) => Math.max(2.4, Math.min(6, fs * 0.13));
const cutW = (fs) => ink(fs) + Math.max(6, Math.min(12, fs * 0.24));
const cutLayer = (fs) => ({ fill: WHITE, stroke: WHITE, "stroke-width": cutW(fs) });
const burst = (cx, cy, rx, ry, n = 14) => {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n - Math.PI / 2, k = i % 2 ? 0.78 : 1 + ((i * 7) % 5) * 0.025;
    pts.push(`${r1(cx + Math.cos(a) * rx * k)} ${r1(cy + Math.sin(a) * ry * k)}`);
  }
  return `M${pts.join(" L")}Z`;
};

export const TEXT_STYLES = [
  { id: "bubble", name: "Bubble", W: 112, H: 104,
    layers: (fs) => [cutLayer(fs), { fill: PINK, stroke: INK, "stroke-width": ink(fs) }],
    front: () => twinkle(14, 16, 6, YEL) + twinkle(114, 112, 5, YEL, 0.6) },
  { id: "candy", name: "Candy", W: 112, H: 104,
    defs: (u) => `<linearGradient id="tstk-g${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff8cc6"/><stop offset=".55" stop-color="#ffb36e"/><stop offset="1" stop-color="#ffe27a"/></linearGradient>`,
    layers: (fs, u) => [cutLayer(fs), { fill: `url(#tstk-g${u})`, stroke: INK, "stroke-width": ink(fs) }] },
  { id: "neon", name: "Neon", W: 96, H: 84,
    defs: (u) => `<filter id="tstk-f${u}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.4"/></filter>`,
    back: (b) => { const w = Math.min(122, b.w + 26), h = Math.min(116, b.h + 22), x = 64 - w / 2, y = 64 - h / 2;
      return rect(x, y, w, h, 16, "#3b1a2e", `stroke="${WHITE}" ${sw(9)}`) + rect(x, y, w, h, 16, "#3b1a2e", `stroke="${INK}" ${sw(4)}`)
        + rect(x + 6, y + 6, w - 12, h - 12, 11, "none", `stroke="#ff7ab3" ${sw(2)} opacity=".85"`); },
    layers: (fs, u) => [{ fill: "#ff5fa8", stroke: "#ff5fa8", "stroke-width": fs * 0.12, filter: `url(#tstk-f${u})` }, { fill: "#fff4fa", stroke: "#ffb3d4", "stroke-width": 1.2 }] },
  { id: "comic", name: "Comic", W: 84, H: 66, rot: -5,
    back: (b) => { const rx = Math.min(63, b.w / 2 + 28), ry = Math.min(62, b.h / 2 + 30), d = burst(64, 64, rx, ry);
      return p(d, WHITE, `stroke="${WHITE}" ${sw(10)} stroke-linejoin="round"`) + p(d, YEL, `stroke="${INK}" ${sw(4)} stroke-linejoin="round"`); },
    layers: (fs) => [{ fill: PINK, stroke: INK, "stroke-width": ink(fs) }] },
  { id: "marker", name: "Marker", W: 88, H: 76, rot: -4, family: HAND,
    back: () => rect(14, 18, 100, 94, 6, "#fffdf5", `stroke="${WHITE}" ${sw(9)}`) + rect(14, 18, 100, 94, 6, "#fffdf5", `stroke="${INK}" ${sw(3.5)}`)
      + rect(46, 10, 36, 14, 2, PINK, `${NO} opacity=".55" ${rot(-6, 64, 17)}`),
    lineBack: (x, y, w, fs) => rect(r1(x - w / 2 - 3), r1(y - fs * 0.05), r1(w + 6), r1(fs * 0.5), 3, YEL, `${NO} opacity=".75" ${rot(-1.5, x, y)}`),
    layers: () => [{ fill: INK, stroke: "none", transform: "skewX(-6) translate(6 0)" }] },
  { id: "badge", name: "Badge", W: 100, H: 80,
    back: (b) => { const w = Math.min(122, b.w + 30), h = Math.min(112, b.h + 22), x = 64 - w / 2, y = 64 - h / 2, rx = Math.min(h / 2, 28);
      return rect(x, y, w, h, rx, CAR, `stroke="${WHITE}" ${sw(9)}`) + rect(x, y, w, h, rx, CAR, `stroke="${INK}" ${sw(4.5)}`)
        + rect(x + 5, y + 5, w - 10, h - 10, Math.max(4, rx - 5), "none", `stroke="${WHITE}" ${sw(2)} stroke-dasharray="4 5" opacity=".9"`); },
    layers: (fs) => [{ fill: WHITE, stroke: INK, "stroke-width": ink(fs) * 0.8 }] },
  { id: "love", name: "Love", W: 90, H: 76,
    layers: (fs) => [cutLayer(fs), { fill: RED, stroke: INK, "stroke-width": ink(fs) }],
    front: () => rising(18, 22, 18, RED) + heart(110, 26, 14, PINK, 3) + heart(18, 106, 12, PINK, 2.8) + rising(108, 104, 20, RED, 1) },
  { id: "retro", name: "Retro", W: 106, H: 100,
    layers: (fs) => { const o = Math.max(2.5, fs * 0.1);
      return [{ ...cutLayer(fs), transform: `translate(${o / 2} ${o / 2})` }, { ...cutLayer(fs), transform: `translate(${o} ${o})` },
        { fill: PINK, stroke: INK, "stroke-width": ink(fs), transform: `translate(${o} ${o})` }, { fill: "#fff1c4", stroke: INK, "stroke-width": ink(fs) }]; } },
];

let uid = 0;
const svgEl = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };

export function textStickerEl(text, styleId, { size = 140 } = {}) {
  const st = TEXT_STYLES.find((s) => s.id === styleId) || TEXT_STYLES[0];
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  const str = [...clean].slice(0, 40).join("") || "♥";
  const family = st.family || FONT, wd = (s) => measure(s, family), lh = 1.12;
  const words = str.split(" ").flatMap((w) => (w.length > 12 ? w.match(/.{1,10}/gu) : [w]));
  let pick = null;
  for (let n = 1; n <= 3; n++) {
    const { w, ls } = breakLines(words, n, wd);
    const fs = Math.min(50, st.W / Math.max(w, 0.3), st.H / (ls.length * lh)) * (n > 1 ? 0.98 : 1);
    if (!pick || fs > pick.fs + 0.5) pick = { fs, ls };
  }
  const { ls } = pick, fs = r1(pick.fs), u = ++uid;
  const widths = ls.map((l) => Math.min(st.W, wd(l) * fs));
  const b = { w: Math.max(...widths), h: ls.length * fs * lh };
  const ys = ls.map((_, i) => r1(64 + (i - (ls.length - 1) / 2) * fs * lh));

  const el = document.createElement("span");
  el.className = `tstk tstk-${st.id} stk-anim`;
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", str);
  el.style.width = el.style.height = `${size}px`;
  const svg = svgEl("svg", { viewBox: "0 0 128 128", width: size, height: size, "aria-hidden": "true", focusable: "false" });
  const root = svgEl("g", { "stroke-linecap": "round", "stroke-linejoin": "round", stroke: INK, transform: st.rot ? `rotate(${st.rot} 64 64)` : "" });
  // static decoration only (numbers + constant strings) goes through innerHTML; user text never does
  const deco = (html) => { const gg = svgEl("g"); gg.innerHTML = html; return gg; };
  if (st.defs) svg.append(deco(`<defs>${st.defs(u)}</defs>`));
  if (st.back) root.append(deco(st.back(b)));
  if (st.lineBack) root.append(deco(ls.map((_, i) => st.lineBack(64, ys[i], widths[i], fs)).join("")));
  for (const layer of st.layers(fs, u)) {
    const gg = svgEl("g", layer);
    ls.forEach((line, i) => {
      const t = svgEl("text", { class: "tstk-font", x: 64, y: ys[i], "font-size": fs, "text-anchor": "middle", "dominant-baseline": "central",
        textLength: r1(widths[i]), lengthAdjust: "spacingAndGlyphs", style: `font-family:${family}` });
      t.textContent = line;
      gg.append(t);
    });
    root.append(gg);
  }
  if (st.front) root.append(deco(st.front(b)));
  svg.append(root);
  el.append(svg);
  return el;
}
