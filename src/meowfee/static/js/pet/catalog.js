// pet/catalog — everything in the pet shop, drawn for Meowfee (original inline SVG).
// One soft pastel palette and the same 1.6 outline as the pet sprites, so the room,
// the furniture and the animals look like they belong together.
// Prices and the rules live on the server (services/pets.py); keys must match.
//
// Room space: 400 × 300 units. The wall is y 0–190, the floor 190–300.
// Each item has its own size in those units (w × h) and is drawn in a
// viewBox of the same size. zone: "wall" items hang on the wall (anchored at
// their centre), "floor" items stand on the floor (anchored at their bottom
// centre), "rug" items lie flat under everything else.

let seq = 0;
const uid = (p) => `${p}${++seq}`;
const L = (c, w = 1.6) => `stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
// shared palette
const P = {
  cream: "#fff4e6", creamL: "#e6c9a8", pink: "#ffc9d9", pinkD: "#e597b0", rose: "#f4a7bf",
  peach: "#ffd3b0", peachD: "#e3a77d", butter: "#ffe7a3", butterD: "#d9b45c", mint: "#c8ead7", mintD: "#86c0a0",
  sky: "#c9e4f6", skyD: "#86b3d6", lilac: "#ddd0f2", lilacD: "#a996cf", wood: "#e2b98f", woodD: "#b98a62", woodL: "#f0d2b0",
  leaf: "#8fcf9d", leafD: "#5a9f6e", terra: "#ef9f7f", terraD: "#c77355", ink: "#6b4b45", white: "#fffdfb",
};

// ── the sky through a window, following the real time of day ───────────────────
export function phaseNow(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  return h >= 7 && h < 17 ? "day" : (h >= 5 && h < 7) || (h >= 17 && h < 19) ? "dusk" : "night";
}
function sky(x, y, w, h, phase) {
  const g = uid("sky");
  const stops = { day: ["#a9d8fb", "#e3f3ff"], dusk: ["#f6a98c", "#ffe1c4"], night: ["#272a55", "#4b4c86"] }[phase];
  const hill = { day: ["#a6dcb0", "#8cc99a"], dusk: ["#d9a99a", "#c48f86"], night: ["#3b3f6e", "#33365f"] }[phase];
  let s = `<defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${stops[0]}"/><stop offset="1" stop-color="${stops[1]}"/></linearGradient></defs>`;
  s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${g})"/>`;
  if (phase === "night") {
    for (let i = 0; i < 9; i++) s += `<circle cx="${x + ((i * 37) % 97) / 97 * w}" cy="${y + ((i * 53) % 61) / 61 * h * 0.6}" r="${i % 3 ? 0.8 : 1.2}" fill="#fff8d6" class="twinkle" style="--d:${i * 0.4}s"/>`;
    s += `<circle cx="${x + w * 0.72}" cy="${y + h * 0.28}" r="${Math.min(w, h) * 0.12}" fill="#fff3c4"/><circle cx="${x + w * 0.72 + Math.min(w, h) * 0.06}" cy="${y + h * 0.25}" r="${Math.min(w, h) * 0.11}" fill="${stops[0]}"/>`;
  } else {
    const sy = phase === "day" ? y + h * 0.28 : y + h * 0.62;
    s += `<circle cx="${x + w * 0.74}" cy="${sy}" r="${Math.min(w, h) * 0.12}" fill="${phase === "day" ? "#fff1a8" : "#ffc58a"}"/>`;
    s += `<g fill="#fff" opacity=".9"><ellipse cx="${x + w * 0.3}" cy="${y + h * 0.3}" rx="${w * 0.14}" ry="${h * 0.06}"/><ellipse cx="${x + w * 0.38}" cy="${y + h * 0.26}" rx="${w * 0.1}" ry="${h * 0.06}"/></g>`;
  }
  s += `<path d="M${x} ${y + h * 0.78} Q${x + w * 0.3} ${y + h * 0.62} ${x + w * 0.6} ${y + h * 0.76} T${x + w} ${y + h * 0.72} V${y + h} H${x} Z" fill="${hill[0]}"/>`;
  s += `<path d="M${x} ${y + h * 0.88} Q${x + w * 0.45} ${y + h * 0.76} ${x + w} ${y + h * 0.9} V${y + h} H${x} Z" fill="${hill[1]}"/>`;
  return s;
}
// a soft shine on the glass
const glass = (x, y, w, h) => `<path d="M${x + w * 0.16} ${y + h * 0.42}l${w * 0.22} ${-h * 0.24}M${x + w * 0.18} ${y + h * 0.62}l${w * 0.1} ${-h * 0.11}" fill="none" stroke="#fff" stroke-width="2.2" opacity=".45" stroke-linecap="round"/>`;

// ── walls (400 × 190) and floors (400 × 110) ───────────────────────────────────
function pattern(id, w, h, body, bg) {
  return `<defs><pattern id="${id}" width="${w}" height="${h}" patternUnits="userSpaceOnUse">${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ""}${body}</pattern></defs>`;
}
const WALLS = {
  wp_cream: () => { const i = uid("w"); return pattern(i, 24, 24, `<circle cx="12" cy="12" r="1.2" fill="#f1dcc4"/>`, "#fff6ea") + `<rect width="400" height="190" fill="url(#${i})"/>`; },
  wp_stripes: () => { const i = uid("w"); return pattern(i, 28, 10, `<rect width="14" height="10" fill="#ffdbe6"/>`, "#fff1f5") + `<rect width="400" height="190" fill="url(#${i})"/>`; },
  wp_dots: () => { const i = uid("w"); return pattern(i, 30, 30, `<circle cx="7" cy="7" r="3" fill="#ffd0a8"/><circle cx="22" cy="22" r="3" fill="#c9e4f6"/>`, "#fffaf2") + `<rect width="400" height="190" fill="url(#${i})"/>`; },
  wp_gingham: () => { const i = uid("w"); return pattern(i, 24, 24, `<rect width="12" height="24" fill="#cfe8f7" opacity=".6"/><rect width="24" height="12" fill="#cfe8f7" opacity=".6"/>`, "#fbfdff") + `<rect width="400" height="190" fill="url(#${i})"/>`; },
  wp_hearts: () => { const i = uid("w"); return pattern(i, 36, 36, `<path d="M9 8a3 3 0 0 0-5 2c0 3 5 6 5 6s5-3 5-6a3 3 0 0 0-5-2z" fill="#ffc2d4"/><path d="M27 26a3 3 0 0 0-5 2c0 3 5 6 5 6s5-3 5-6a3 3 0 0 0-5-2z" fill="#ffd9a8"/>`, "#fff5f8") + `<rect width="400" height="190" fill="url(#${i})"/>`; },
  wp_clouds: () => { const i = uid("w"); return pattern(i, 80, 60, `<g fill="#fff"><ellipse cx="20" cy="18" rx="12" ry="6"/><ellipse cx="28" cy="15" rx="8" ry="6"/><ellipse cx="62" cy="46" rx="11" ry="5"/><ellipse cx="69" cy="43" rx="7" ry="5"/></g>`, "#d9eefb") + `<rect width="400" height="190" fill="url(#${i})"/>`; },
  wp_leaves: () => { const i = uid("w"); return pattern(i, 40, 40, `<g fill="none" stroke="#9fd3b2" stroke-width="1.4" stroke-linecap="round"><path d="M10 30 q4-10 12-14"/><path d="M14 22 q-5-1-6-6 q5 0 6 6z" fill="#bfe5cc"/><path d="M18 18 q2-5 7-5 q-1 5-7 5z" fill="#bfe5cc"/></g>`, "#f1faf3") + `<rect width="400" height="190" fill="url(#${i})"/>`; },
  wp_wainscot: () => { const i = uid("w"); return pattern(i, 40, 80, `<rect x="5" y="8" width="30" height="64" rx="3" fill="none" stroke="#e7cfa9" stroke-width="2"/>`, "#fbe9cf") + `<rect width="400" height="190" fill="#e3efe0"/><rect y="110" width="400" height="80" fill="url(#${i})"/><rect y="104" width="400" height="8" rx="2" fill="#f4dcb8" stroke="#dcbf94" stroke-width="1.2"/>`; },
  wp_stars: () => { const i = uid("w"); return pattern(i, 50, 50, `<path d="M12 8l1.5 3.5 3.5.5-2.6 2.4.7 3.6-3.1-1.8-3.1 1.8.7-3.6L7 12l3.5-.5z" fill="#ffe28a"/><circle cx="36" cy="34" r="1.6" fill="#fff6c9"/><circle cx="40" cy="12" r="1" fill="#fff6c9"/>`, "#3e4277") + `<rect width="400" height="190" fill="url(#${i})"/>`; },
};
const FLOORS = {
  // long honey-coloured planks, joints staggered, a little grain
  fl_wood: () => { const i = uid("f"); return pattern(i, 200, 42, `<rect width="200" height="42" fill="#ebc79f"/><rect y="14" width="200" height="14" fill="#e6bf94"/>
    <path d="M0 13.5h200M0 27.5h200M0 41.5h200M70 0v14M160 0v14M30 14v14M120 14v14M95 28v14M185 28v14" stroke="#d3a878" stroke-width="1.2"/>
    <path d="M12 6q14-2 30 0M100 9q16 2 34 0M50 21q20-2 40 0M140 20q14 2 26 0M20 35q18 2 40 0M120 34q20-2 44 0" fill="none" stroke="#dfb58a" stroke-width="1" stroke-linecap="round"/>`) + `<rect width="400" height="110" fill="url(#${i})"/>`; },
  fl_checker: () => { const i = uid("f"); return pattern(i, 40, 40, `<rect width="20" height="20" fill="#ffd8e2"/><rect x="20" y="20" width="20" height="20" fill="#ffd8e2"/>`, "#fffaf6") + `<rect width="400" height="110" fill="url(#${i})"/>`; },
  fl_carpet: () => { const i = uid("f"); return pattern(i, 12, 12, `<circle cx="3" cy="3" r=".9" fill="#d8c2ea"/><circle cx="9" cy="9" r=".9" fill="#d8c2ea"/>`, "#e8dcf5") + `<rect width="400" height="110" fill="url(#${i})"/>`; },
  fl_tatami: () => { const i = uid("f"); return pattern(i, 100, 50, `<rect width="100" height="50" fill="#dfe6b0"/><path d="M0 49h100M50 0v50" stroke="#7e8e55" stroke-width="2.4"/><path d="M0 8h50M0 16h50M0 24h50M0 32h50M0 40h50M58 0v50M66 0v50M74 0v50M82 0v50M90 0v50" stroke="#cfd79c" stroke-width="1"/>`) + `<rect width="400" height="110" fill="url(#${i})"/>`; },
  fl_herring: () => { const i = uid("f"); return pattern(i, 40, 40, `<rect width="40" height="40" fill="#e3b88c"/><path d="M0 20 20 0M20 40 40 20M0 0 40 40M-10 30 10 50M30 -10 50 10" stroke="#c8976a" stroke-width="1.3"/><path d="M10 10 20 0M30 30 40 20" stroke="#efcfaa" stroke-width="5" opacity=".5"/>`) + `<rect width="400" height="110" fill="url(#${i})"/>`; },
  fl_marble: () => { const i = uid("f"); return pattern(i, 60, 60, `<rect width="60" height="60" fill="#f6f3f1" stroke="#e5dedb" stroke-width="1"/><path d="M4 40 q12-6 20 2 t30-8" fill="none" stroke="#e2d8e5" stroke-width="1.2"/><path d="M10 8 q10 4 18-2" fill="none" stroke="#ece4e8" stroke-width="1"/>`) + `<rect width="400" height="110" fill="url(#${i})"/>`; },
};

// ── food (24 × 24 icons) ────────────────────────────────────────────────────────
const FOOD_ART = {
  kibble: `<path d="M3 15h18a9 6 0 0 1-18 0z" fill="#ffc9d9" ${L("#e597b0")}/><g fill="#c98f5c" ${L("#9c6a3d", 1)}><circle cx="8" cy="13" r="2.4"/><circle cx="12.5" cy="12" r="2.4"/><circle cx="16.5" cy="13.2" r="2.2"/><circle cx="10.5" cy="10" r="2"/></g>`,
  fish: `<path d="M3 12c3-5 10-6 14 0-4 6-11 5-14 0z" fill="#a9d4f2" ${L("#5f93bd")}/><path d="M17 12l4-4v8z" fill="#a9d4f2" ${L("#5f93bd")}/><circle cx="7" cy="11" r="1" fill="#3b4b6b"/><path d="M10 9.5q1.5 2.5 0 5" fill="none" ${L("#5f93bd", 1)}/>`,
  milk: `<path d="M7 9l2-4h6l2 4v11a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1z" fill="#fffdfb" ${L("#b5a7c9")}/><path d="M7 9h10" ${L("#b5a7c9")}/><rect x="9" y="12" width="6" height="5" rx="1.5" fill="#ffc9d9"/><path d="M10.5 14.5h3" ${L("#fff", 1)}/>`,
  cookie: `<circle cx="12" cy="12" r="8" fill="#ecc086" ${L("#c08d4e")}/><g fill="#7a4b33"><circle cx="9" cy="10" r="1.3"/><circle cx="14" cy="9" r="1.1"/><circle cx="13" cy="14" r="1.4"/><circle cx="8.5" cy="14.5" r=".9"/></g>`,
  berry: `<path d="M12 21c-5-3-7-7-6-10 1-2 4-3 6-2 2-1 5 0 6 2 1 3-1 7-6 10z" fill="#ff8aa3" ${L("#d4566f")}/><path d="M8 8l2 1 2-3 2 3 2-1-1 3H9z" fill="#8fcf9d" ${L("#5a9f6e", 1)}/><g fill="#fff3c4"><circle cx="10" cy="13" r=".7"/><circle cx="14" cy="13" r=".7"/><circle cx="12" cy="16" r=".7"/></g>`,
  onigiri: `<path d="M12 4c3 0 9 11 8 14-1 2-15 2-16 0-1-3 5-14 8-14z" fill="#fffdfb" ${L("#c9bdb5")}/><rect x="8" y="14" width="8" height="5.5" rx="1" fill="#3f5a4b"/><circle cx="10.5" cy="10.5" r=".6" fill="#6b4b45"/><circle cx="13.5" cy="10.5" r=".6" fill="#6b4b45"/>`,
  cake: `<path d="M4 15l15-7v11H4z" fill="#ffe7c7" ${L("#d9a974")}/><path d="M4 15l15-7v3L4 18z" fill="#fff" ${L("#e8c9c9", 1)}/><path d="M4 18h15" ${L("#ffa6bd", 1.4)}/><path d="M15 6c0-2 3-2 3 0s-3 3-3 3-3-1-3-3 3-2 3 0" fill="#ff8aa3"/>`,
  carrot: `<path d="M6 19c2-6 6-10 9-11l2 2c-1 3-5 7-11 9z" fill="#ffa25c" ${L("#d37530")}/><path d="M15 8c0-3 2-4 3-4-0 2-1 3-1 4m-2 0c-2-1-4 0-4 1 2 0 3 0 4-1m2 2c2-1 4 0 4 1-2 0-3 0-4-1" fill="none" ${L("#5a9f6e")}/><path d="M9 15l2 1M11 12l2 1" ${L("#d37530", 1)}/>`,
  honey: `<path d="M6 10h12l-1 9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z" fill="#ffd36b" ${L("#cf9a2c")}/><rect x="5" y="7" width="14" height="3.5" rx="1.5" fill="#f2e1c4" ${L("#c9a77a")}/><path d="M9.5 10.5v2.2a1.1 1.1 0 0 0 2.2 0v-2.2" fill="#ffc94a"/><ellipse cx="12" cy="16" rx="3" ry="2" fill="#fff4d6"/><path d="M11 16h2" ${L("#cf9a2c", 1)}/>`,
  seeds: `<g fill="#6b5a4a" ${L("#3f342b", 1)}><ellipse cx="9" cy="12" rx="2.2" ry="4" transform="rotate(-20 9 12)"/><ellipse cx="14.5" cy="10" rx="2.2" ry="4" transform="rotate(15 14.5 10)"/><ellipse cx="13" cy="17" rx="2.2" ry="4" transform="rotate(70 13 17)"/></g><path d="M9 9.5v4M14.5 7.5v4" stroke="#f3ead8" stroke-width=".8"/>`,
  apple: `<path d="M12 7c-3-2-8-1-8 5 0 5 4 9 6 9 1 0 1.5-.5 2-.5s1 .5 2 .5c2 0 6-4 6-9 0-6-5-7-8-5z" fill="#ff7a7a" ${L("#d14f4f")}/><path d="M12 7c0-2 1-3 2-4" fill="none" ${L("#7a4b33")}/><path d="M13 5c2-1 4 0 4 1-2 1-3 0-4-1z" fill="#8fcf9d" ${L("#5a9f6e", 1)}/><ellipse cx="8" cy="11" rx="1.2" ry="2" fill="#fff" opacity=".5"/>`,
  bamboo: `<rect x="6" y="3" width="4.5" height="18" rx="1.6" fill="#9fd88f" ${L("#5a9f6e")}/><rect x="13" y="5" width="4.5" height="16" rx="1.6" fill="#b9e6a8" ${L("#5a9f6e")}/><path d="M6 9h4.5M6 15h4.5M13 11h4.5M13 16h4.5" ${L("#5a9f6e", 1)}/><path d="M17.5 8c2-1.5 4-1.5 5 0-2 1-4 1-5 0z" fill="#8fcf9d" ${L("#5a9f6e", 1)}/>`,
  bone: `<path d="M8.5 6.5a2.6 2.6 0 1 0-3 3.2l9 9a2.6 2.6 0 1 0 3.2-3l-9-9.2zM15.5 6.5a2.6 2.6 0 1 1 3 3.2" fill="#fffdfb" ${L("#c9bdb5")}/><path d="M5.5 14.3a2.6 2.6 0 1 0 3.2 3" fill="none" ${L("#c9bdb5")}/>`,
  cheese: `<path d="M3 17l16-9 2 3v8H3z" fill="#ffd36b" ${L("#cf9a2c")}/><path d="M3 17l16-9 2 3L5 18z" fill="#ffe7a3" ${L("#cf9a2c", 1)}/><g fill="#f2b84a"><circle cx="9" cy="16.5" r="1.2"/><circle cx="15" cy="15" r="1.4"/><circle cx="12" cy="18" r=".9"/></g>`,
  shrimp: `<path d="M17 6c-6-2-12 2-12 8 0 3 2 5 4 5 1-2 2-3 4-3 4 0 6-3 6-6 0-2-1-3-2-4z" fill="#ffa07a" ${L("#d9694a")}/><path d="M7 19l-3 2 1-4z" fill="#ffa07a" ${L("#d9694a", 1)}/><path d="M10 10q2 2 1 5M13 8q2 2 1 5" fill="none" ${L("#d9694a", 1)}/><circle cx="16" cy="8" r=".8" fill="#3b2b2b"/>`,
  salmon: `<path d="M3 15l13-8 5 4-13 8z" fill="#ff9a7a" ${L("#d9694a")}/><path d="M6.5 14l8-5M9 16.5l8-5" ${L("#ffd2c2", 1.2)}/><path d="M8 19l13-8v2L8 21z" fill="#fff4e6" ${L("#e6c9a8", 1)}/>`,
  icecream: `<path d="M8 12l4 10 4-10z" fill="#ecc086" ${L("#c08d4e")}/><path d="M9.5 14l3 3M13 13l1.5 2" ${L("#c08d4e", 1)}/><circle cx="12" cy="9" r="4.6" fill="#ffc9d9" ${L("#e597b0")}/><circle cx="13.5" cy="5.4" r="1.3" fill="#ff6b8a"/>`,
  sushi: `<rect x="4" y="11" width="16" height="8" rx="3" fill="#fffdfb" ${L("#c9bdb5")}/><path d="M4 12.5q8-6 16 0V14H4z" fill="#ff9a7a" ${L("#d9694a")}/><path d="M8 11l2-2M12 10l2-2M16 11l1.5-1.5" ${L("#ffd2c2", 1)}/><rect x="10.5" y="12" width="3" height="7" fill="#3f5a4b"/>`,
  pizza: `<path d="M12 21 3 6q9-4 18 0z" fill="#ffd36b" ${L("#cf9a2c")}/><path d="M3 6q9-4 18 0l-1 2.2q-8-3.5-16 0z" fill="#e6a35a" ${L("#c08d4e", 1)}/><g fill="#e34b5b"><circle cx="10" cy="10" r="1.5"/><circle cx="14" cy="11" r="1.4"/><circle cx="12" cy="15" r="1.3"/></g>`,
  // care things (also 24 × 24)
  brush: `<rect x="3.5" y="10" width="12" height="6.5" rx="2.2" fill="#f4a7bf" ${L("#e597b0")}/><path d="M15.5 13.2h6" ${L("#b98a62", 2.6)}/><path d="M6 10V6.5M8.5 10V6.5M11 10V6.5M13.5 10V6.5" ${L("#6b4b45", 1)}/>`,
  bubble_wand: `<path d="M4 21l7.5-7.5" ${L("#c9a77a", 2)}/><circle cx="15" cy="9" r="4.6" fill="none" ${L("#86b3d6", 1.6)}/><circle cx="19.5" cy="3.8" r="1.7" fill="#c9e4f6" ${L("#86b3d6", .8)}/><circle cx="8.5" cy="4.8" r="1.2" fill="#c9e4f6" ${L("#86b3d6", .8)}/>`,
  lullaby: `<path d="M9 17V6l9-2.2V15" fill="none" ${L("#a996cf", 1.8)}/><ellipse cx="6.8" cy="17" rx="2.6" ry="2" fill="#ddd0f2" ${L("#a996cf")}/><ellipse cx="15.8" cy="15" rx="2.6" ry="2" fill="#ddd0f2" ${L("#a996cf")}/>`,
  shampoo: `<rect x="7" y="8" width="10" height="13" rx="2.5" fill="#c8ead7" ${L("#86c0a0")}/><rect x="10" y="4.5" width="4" height="3.5" fill="#fffdfb" ${L("#86c0a0")}/><path d="M12 4.5V2.5h3" fill="none" ${L("#86c0a0")}/><circle cx="12" cy="14.5" r="2.4" fill="#fff" opacity=".85"/>`,
  bubble_bath: `<path d="M3 12h18v3a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z" fill="#c9e4f6" ${L("#86b3d6")}/><g fill="#fff" ${L("#a8cbe6", 1)}><circle cx="7" cy="10" r="2.5"/><circle cx="11" cy="8.6" r="3"/><circle cx="15.5" cy="10" r="2.4"/></g><path d="M7 20l-1 2M17 20l1 2" ${L("#86b3d6")}/>`,
  vitamins: `<g transform="rotate(-35 12 12)"><rect x="4" y="9" width="16" height="6" rx="3" fill="#ffe7a3" ${L("#d9b45c")}/><path d="M12 9.2v5.6" ${L("#d9b45c")}/><path d="M12 9h5a3 3 0 0 1 0 6h-5z" fill="#ff9fb5" opacity=".9"/></g>`,
  medicine: `<rect x="4" y="7" width="16" height="13" rx="2.5" fill="#fffdfb" ${L("#e597b0")}/><path d="M9 7V5h6v2" fill="none" ${L("#e597b0")}/><path d="M12 10v7M8.5 13.5h7" ${L("#e34b5b", 2.2)}/>`,
  catnip: `<path d="M12 21V9" ${L("#5a9f6e")}/><path d="M12 13c-4 0-6-3-6-6 4 0 6 3 6 6zM12 11c3 0 5-3 5-6-3 0-5 3-5 6zM12 17c3 0 6-2 6-5-3 0-6 2-6 5z" fill="#8fcf9d" ${L("#5a9f6e", 1.2)}/>`,
  lotion: `<rect x="7" y="9" width="10" height="12" rx="2" fill="#ffd3b0" ${L("#e3a77d")}/><rect x="10.5" y="5.5" width="3" height="3.5" fill="#fffdfb" ${L("#e3a77d")}/><path d="M12 5.5V3.5h4" fill="none" ${L("#e3a77d")}/><path d="M12 13.2a2 2 0 0 0-3 1c0 1.4 3 2.8 3 2.8s3-1.4 3-2.8a2 2 0 0 0-3-1z" fill="#ff8aa3"/>`,
  comb: `<rect x="3" y="7.5" width="18" height="4.5" rx="1.6" fill="#ddd0f2" ${L("#a996cf")}/><path d="M5 12v6M7.5 12v6M10 12v6M12.5 12v6M15 12v6M17.5 12v6M20 12v4" ${L("#a996cf", 1.2)}/>`,
  blanket: `<path d="M3 7h18v10q-3 3-6 0t-6 0-6 0z" fill="#ffc9d9" ${L("#e597b0")}/><path d="M3 11h18M9 7v8M15 7v8" ${L("#fff", 1.2)}/>`,
  massager: `<circle cx="9" cy="15" r="5" fill="#c9e4f6" ${L("#86b3d6")}/><path d="M12.5 11.5 20 4" ${L("#86b3d6", 2.6)}/><g fill="#86b3d6"><circle cx="7.5" cy="14" r=".9"/><circle cx="10.5" cy="14" r=".9"/><circle cx="9" cy="17" r=".9"/></g>`,
};
const foodIcon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${FOOD_ART[k] || ""}</svg>`;

// ── placeable things ───────────────────────────────────────────────────────────
// svg(o): o = { phase, lit (lamps on), food (bowl has food), time }
const ITEMS = {
  // food (not placed; shown in the pantry and the bowl)
  kibble: { cat: "food", name: "Kibble", desc: "Always free, always there" },
  fish: { cat: "food", name: "Fish", desc: "A favourite: very filling" },
  milk: { cat: "food", name: "Milk", desc: "A little energy boost" },
  cookie: { cat: "food", name: "Cookie", desc: "A fun little snack" },
  berry: { cat: "food", name: "Strawberries", desc: "Sweet and fresh" },
  onigiri: { cat: "food", name: "Onigiri", desc: "The most filling meal" },
  cake: { cat: "food", name: "Strawberry cake", desc: "A party on a plate" },
  carrot: { cat: "food", name: "Carrot", desc: "Crunchy and light" },
  honey: { cat: "food", name: "Honey", desc: "Sweet, for cuddly moods" },
  seeds: { cat: "food", name: "Sunflower seeds", desc: "A tiny crunchy snack" },
  apple: { cat: "food", name: "Apple", desc: "Crisp and fresh" },
  bamboo: { cat: "food", name: "Bamboo", desc: "Chewy, with a little energy" },
  bone: { cat: "food", name: "Chew bone", desc: "Food and a toy in one" },
  cheese: { cat: "food", name: "Cheese", desc: "A cosy, filling nibble" },
  shrimp: { cat: "food", name: "Shrimp", desc: "Filling, and a bit of pep" },
  salmon: { cat: "food", name: "Salmon fillet", desc: "A feast that feels like love" },
  icecream: { cat: "food", name: "Ice cream", desc: "Pure joy (in small amounts)" },
  sushi: { cat: "food", name: "Sushi", desc: "Filling and fun" },
  pizza: { cat: "food", name: "Pizza slice", desc: "Very filling, a bit sleepy after" },
  // care (not placed; used from Care in the room)
  brush: { cat: "care", name: "Soft brush", need: "clean", desc: "A gentle brush: a bit cleaner, a bit loved" },
  bubble_wand: { cat: "care", name: "Bubble wand", need: "fun", desc: "Bubbles to chase" },
  lullaby: { cat: "care", name: "Lullaby", need: "energy", desc: "Sing them to rest" },
  shampoo: { cat: "care", name: "Shampoo", need: "clean", desc: "A proper wash (used up)" },
  bubble_bath: { cat: "care", name: "Bubble bath", need: "clean", desc: "Sparkling clean and happy (used up)" },
  vitamins: { cat: "care", name: "Vitamins", need: "energy", desc: "A real energy boost (used up)" },
  medicine: { cat: "care", name: "Get-well kit", need: "love", desc: "A little lift for every need (used up)" },
  catnip: { cat: "care", name: "Catnip", need: "fun", desc: "Wild fun (used up)" },
  lotion: { cat: "care", name: "Paw balm", need: "love", desc: "A pampering paw massage (used up)" },
  comb: { cat: "care", name: "Fine comb", need: "clean", desc: "Better than the brush, and yours to keep" },
  blanket: { cat: "care", name: "Cosy blanket", need: "energy", desc: "A warm rest, any time" },
  massager: { cat: "care", name: "Massager", need: "love", desc: "Deep relaxation, any time" },

  // toys
  toy_ball: { cat: "toy", name: "Bouncy ball", w: 18, h: 18, zone: "floor", use: "toy",
    svg: () => `<circle cx="9" cy="9" r="7.6" fill="#ff9fb8" ${L("#d76d8b")}/><path d="M2.5 7.5q6.5 3 13 0" fill="none" ${L("#fff", 1.6)}/><circle cx="6.5" cy="5.5" r="1.4" fill="#fff" opacity=".7"/>` },
  toy_yarn: { cat: "toy", name: "Ball of yarn", w: 26, h: 20, zone: "floor", use: "toy",
    svg: () => `<path d="M14 15 q6 3 11 1" fill="none" ${L("#a996cf", 1.2)}/><circle cx="10" cy="10.5" r="8.4" fill="#ddd0f2" ${L("#a996cf")}/><path d="M3 8q7 2 13-4M3.5 13q8 0 14-6M6 17q6-2 11-8" fill="none" ${L("#a996cf", 1)}/>` },
  toy_mouse: { cat: "toy", name: "Toy mouse", w: 28, h: 14, zone: "floor", use: "toy",
    svg: () => `<path d="M3 10 q-3-4 2-5" fill="none" ${L("#c47a95", 1.2)}/><path d="M4 12c0-6 9-9 18-3 2 1 3 3 2 3z" fill="#d9d2dc" ${L("#9c93a2")}/><circle cx="17" cy="5.5" r="2.6" fill="#ffc9d9" ${L("#9c93a2")}/><circle cx="21" cy="9" r=".9" fill="#4a3a40"/><circle cx="24.3" cy="11.4" r="1" fill="#ff8aa3"/>` },
  toy_duck: { cat: "toy", name: "Rubber duck", w: 26, h: 22, zone: "floor", use: "toy",
    svg: () => `<path d="M3 13c0 5 4 8 10 8s11-3 11-8c-3 1-6 1-8-1 2-2 2-6-1-8-4-2-8 1-7 5 0 2-3 3-5 4z" fill="#ffe27a" ${L("#d6ae3a")}/><path d="M7 9l-5 1 4 2" fill="#ffa25c" ${L("#d37530", 1.2)}/><circle cx="10" cy="7.5" r="1" fill="#4a3a40"/><path d="M13 15q4 3 8 0" fill="none" ${L("#d6ae3a", 1.2)}/>` },
  toy_tunnel: { cat: "toy", name: "Play tunnel", w: 76, h: 38, zone: "floor", use: "toy",
    svg: () => `<path d="M14 4h50a12 16 0 0 1 0 32H14z" fill="#c9e4f6" ${L("#86b3d6")}/><path d="M28 4.5v31M40 4.5v31M52 4.5v31" ${L("#a8cbe6", 1.2)}/><ellipse cx="14" cy="20" rx="11" ry="16" fill="#ffc9d9" ${L("#e597b0")}/><ellipse cx="14" cy="21" rx="7" ry="11.5" fill="#6d5a75"/>` },
  toy_feather: { cat: "toy", name: "Feather wand", w: 30, h: 30, zone: "floor", use: "toy",
    svg: () => `<path d="M4 28 20 10" ${L("#b98a62", 1.8)}/><path d="M20 10c2-6 7-8 9-8-1 4-3 9-9 8z" fill="#ffc9d9" ${L("#e597b0", 1.2)}/><path d="M20 10c4-1 7 1 8 3-4 1-7 0-8-3z" fill="#c9e4f6" ${L("#86b3d6", 1.2)}/>` },
  toy_frisbee: { cat: "toy", name: "Frisbee", w: 30, h: 12, zone: "floor", use: "toy",
    svg: () => `<ellipse cx="15" cy="7" rx="13.5" ry="4.5" fill="#ffd36b" ${L("#cf9a2c")}/><ellipse cx="15" cy="6.2" rx="8" ry="2.2" fill="none" ${L("#fff", 1.2)}/>` },
  toy_plush: { cat: "toy", name: "Plush bunny", w: 24, h: 30, zone: "floor", use: "toy",
    svg: () => `<ellipse cx="9" cy="7" rx="2.6" ry="6.5" fill="#fff4e6" ${L("#e6c9a8")}/><ellipse cx="15" cy="7" rx="2.6" ry="6.5" fill="#fff4e6" ${L("#e6c9a8")}/><ellipse cx="12" cy="22" rx="8" ry="7" fill="#fff4e6" ${L("#e6c9a8")}/><circle cx="12" cy="14.5" r="6" fill="#fff4e6" ${L("#e6c9a8")}/><circle cx="10" cy="14" r=".9" fill="#6b4b45"/><circle cx="14" cy="14" r=".9" fill="#6b4b45"/><path d="M11 16.5h2l-1 1z" fill="#ff8aa3"/>` },
  toy_puzzle: { cat: "toy", name: "Treat puzzle", w: 40, h: 16, zone: "floor", use: "toy",
    svg: () => `<rect x="2" y="3" width="36" height="11" rx="4" fill="#c8ead7" ${L("#86c0a0")}/>${[9, 17, 25, 33].map((x, i) => `<circle cx="${x - 2}" cy="8.5" r="2.8" fill="${i % 2 ? "#ffc9d9" : "#ffe7a3"}" ${L("#86c0a0", 1)}/>`).join("")}` },
  toy_tower: { cat: "toy", name: "Cat tree", w: 70, h: 118, zone: "floor", use: "perch",
    svg: () => `<rect x="12" y="104" width="50" height="12" rx="4" fill="#e9c49c" ${L("#b98a62")}/>
      <rect x="20" y="30" width="9" height="76" fill="#f3e0bf" ${L("#c9a77a")}/><path d="M20 38h9M20 46h9M20 54h9M20 62h9M20 70h9M20 78h9M20 86h9M20 94h9" ${L("#d8bf93", 1)}/>
      <rect x="46" y="64" width="9" height="42" fill="#f3e0bf" ${L("#c9a77a")}/><path d="M46 72h9M46 80h9M46 88h9M46 96h9" ${L("#d8bf93", 1)}/>
      <rect x="34" y="56" width="32" height="9" rx="4" fill="#ffc9d9" ${L("#e597b0")}/>
      <rect x="6" y="20" width="40" height="11" rx="5" fill="#ffc9d9" ${L("#e597b0")}/><path d="M12 22q14-5 28 0" fill="none" ${L("#fff", 1.2)} opacity=".7"/>
      <path d="M60 65v10" ${L("#a996cf", 1)}/><circle cx="60" cy="78" r="3.5" fill="#ddd0f2" ${L("#a996cf", 1.2)}/>` },

  // beds
  bed_cushion: { cat: "bed", name: "Round cushion", w: 80, h: 30, zone: "floor", use: "bed",
    svg: () => `<ellipse cx="40" cy="18" rx="38" ry="11" fill="#e597b0" ${L("#c47a95")}/><ellipse cx="40" cy="15" rx="36" ry="10" fill="#ffc9d9" ${L("#e597b0")}/><ellipse cx="40" cy="14" rx="26" ry="6" fill="#ffdbe6"/><path d="M20 12q20-5 40 0" fill="none" stroke="#fff" stroke-width="1.6" opacity=".7" stroke-linecap="round"/>` },
  bed_basket: { cat: "bed", name: "Wicker basket", w: 86, h: 38, zone: "floor", use: "bed",
    svg: () => `<path d="M4 14h78l-6 20a4 4 0 0 1-4 3H14a4 4 0 0 1-4-3z" fill="#eacb94" ${L("#bf9a5c")}/><path d="M10 20h66M12 26h62M14 32h58" ${L("#d2b177", 1)}/><path d="M18 14v22M30 14v23M42 14v23M54 14v23M66 14v22" ${L("#d2b177", 1)}/><path d="M6 14c6-8 20-10 36-9s30 2 38 9z" fill="#c9e4f6" ${L("#86b3d6")}/><path d="M14 11l4 2M26 9l3 3M50 8l3 3M64 9l3 3" ${L("#fff", 1.2)}/><rect x="2" y="12" width="82" height="5" rx="2.5" fill="#f3d9a7" ${L("#bf9a5c")}/>` },
  bed_house: { cat: "bed", name: "Cosy tent", w: 82, h: 80, zone: "floor", use: "bed",
    svg: () => `<path d="M41 4 6 72h70z" fill="#fff4e6" ${L("#d9b998")}/><path d="M41 4 14 72M41 4l27 68" ${L("#ead6bd", 1)}/><path d="M41 4 6 72h12L41 10z" fill="#ffc9d9" ${L("#e597b0", 1.2)}/><path d="M41 4 76 72H64L41 10z" fill="#ffc9d9" ${L("#e597b0", 1.2)}/><path d="M26 72a15 22 0 0 1 30 0z" fill="#7a6577"/><path d="M2 72h78v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="#c9e4f6" ${L("#86b3d6")}/><path d="M41 0v6" ${L("#d9b998")}/><path d="M41 1l8 3-8 3z" fill="#ffe27a" ${L("#d6ae3a", 1)}/>` },
  bed_cloud: { cat: "bed", name: "Cloud bed", w: 94, h: 42, zone: "floor", use: "bed",
    svg: () => `<path d="M10 38c-8 0-9-12-1-14-2-10 12-14 17-7 4-9 18-10 22-1 5-7 18-5 19 4 9-2 15 8 10 14 4 2 2 4-2 4z" fill="#fffdfb" ${L("#b9c9e0")}/><path d="M18 30q30 6 60 0" fill="none" ${L("#dde6f2", 1.4)}/><circle cx="30" cy="22" r="2" fill="#ffd0dc"/><circle cx="62" cy="21" r="2" fill="#ffd0dc"/>` },

  // furniture
  bowl: { cat: "furniture", name: "Food bowl", w: 36, h: 18, zone: "floor", use: "bowl",
    svg: (o = {}) => `${o.food ? `<g fill="#c98f5c" ${L("#9c6a3d", 1)}><circle cx="12" cy="6" r="3.4"/><circle cx="18" cy="4.8" r="3.4"/><circle cx="24" cy="6.2" r="3.2"/></g>` : ""}<path d="M2 7h32l-4 9a2 2 0 0 1-2 1H8a2 2 0 0 1-2-1z" fill="#c9e4f6" ${L("#86b3d6")}/><ellipse cx="18" cy="7" rx="16" ry="2.6" fill="#a8cbe6" ${L("#86b3d6", 1.2)}/><path d="M13 12.5a2 2 0 0 0-3 1c0 1.4 3 2.6 3 2.6s3-1.2 3-2.6a2 2 0 0 0-3-1z" fill="#ffc9d9"/>` },
  table_round: { cat: "furniture", name: "Round table", w: 70, h: 58, zone: "floor",
    svg: () => `<rect x="31" y="14" width="8" height="38" fill="#e2b98f" ${L("#b98a62")}/><ellipse cx="35" cy="54" rx="18" ry="4" fill="#e2b98f" ${L("#b98a62")}/><ellipse cx="35" cy="12" rx="33" ry="9" fill="#f0d2b0" ${L("#b98a62")}/><path d="M12 9q23-6 46 0" fill="none" ${L("#fff", 1.2)} opacity=".6"/><path d="M28 4c0-3 5-3 5 0v5h-5z" fill="#fff" ${L("#c9bdb5", 1.2)}/><path d="M33 5h2a2 2 0 0 1 0 3h-2" fill="none" ${L("#c9bdb5", 1.2)}/><path d="M42 8h8l-1 2h-6z" fill="#ffc9d9" ${L("#e597b0", 1)}/>` },
  armchair: { cat: "furniture", name: "Armchair", w: 80, h: 72, zone: "floor", use: "seat",
    svg: () => `<rect x="12" y="4" width="56" height="44" rx="16" fill="#c8ead7" ${L("#86c0a0")}/><path d="M24 14v26M40 12v28M56 14v26" ${L("#b2dcc3", 1.2)}/><rect x="14" y="40" width="52" height="16" rx="6" fill="#d9f2e3" ${L("#86c0a0")}/><rect x="2" y="30" width="16" height="32" rx="8" fill="#c8ead7" ${L("#86c0a0")}/><rect x="62" y="30" width="16" height="32" rx="8" fill="#c8ead7" ${L("#86c0a0")}/><path d="M10 62v8M70 62v8" ${L("#b98a62", 3)}/>` },
  dresser: { cat: "furniture", name: "Dresser", w: 84, h: 78, zone: "floor",
    svg: () => `<rect x="4" y="22" width="76" height="50" rx="5" fill="#fff4e6" ${L("#d9b998")}/><rect x="10" y="28" width="64" height="12" rx="3" fill="#ffe7c7" ${L("#d9b998", 1.2)}/><rect x="10" y="44" width="64" height="12" rx="3" fill="#ffe7c7" ${L("#d9b998", 1.2)}/><rect x="10" y="60" width="64" height="8" rx="3" fill="#ffe7c7" ${L("#d9b998", 1.2)}/><circle cx="42" cy="34" r="2" fill="#f4a7bf"/><circle cx="42" cy="50" r="2" fill="#f4a7bf"/><path d="M10 72v5M74 72v5" ${L("#b98a62", 3)}/>
      <path d="M18 22v-8a5 5 0 0 1 10 0v8" fill="#c9e4f6" ${L("#86b3d6", 1.2)}/><path d="M23 9c-3-3-1-7 0-8 1 1 3 5 0 8" fill="#ffc9d9" ${L("#e597b0", 1)}/><rect x="50" y="10" width="18" height="12" rx="2" fill="#ddd0f2" ${L("#a996cf", 1.2)}/><path d="M53 14h12" ${L("#fff", 1)}/>` },
  bookshelf: { cat: "furniture", name: "Bookshelf", w: 82, h: 124, zone: "floor",
    svg: () => {
      const books = (y, cols) => cols.map(([x, w, h, c, t], i) => i === 0 && t === "lean" ? `<rect x="${x}" y="${y - h}" width="${w}" height="${h}" rx="1" fill="${c}" ${L("#8f7a8a", 1)} transform="rotate(12 ${x} ${y})"/>` : `<rect x="${x}" y="${y - h}" width="${w}" height="${h}" rx="1" fill="${c}" ${L("#8f7a8a", 1)}/>`).join("");
      return `<rect x="4" y="4" width="74" height="114" rx="4" fill="#e9c49c" ${L("#b98a62")}/><rect x="10" y="10" width="62" height="102" fill="#d6a97a"/>
        <path d="M10 42h62M10 76h62" ${L("#b98a62", 3)}/>
        ${books(41, [[12, 7, 24, "#ffc9d9"], [19, 6, 28, "#c9e4f6"], [25, 8, 22, "#ffe7a3"], [33, 6, 27, "#c8ead7"], [52, 18, 14, "#ddd0f2"]])}
        <circle cx="62" cy="22" r="6" fill="#8fcf9d" ${L("#5a9f6e", 1.2)}/><path d="M57 27h10l-1 5h-8z" fill="#ef9f7f" ${L("#c77355", 1.2)}/>
        ${books(75, [[14, 7, 26, "#c8ead7"], [21, 7, 22, "#ffd3b0"], [28, 6, 28, "#ffc9d9"], [44, 6, 25, "#c9e4f6"], [50, 8, 20, "#ffe7a3"], [58, 7, 27, "#ddd0f2"]])}
        ${books(111, [[14, 20, 8, "#ffd3b0"], [14, 20, 8, "#ffc9d9"]])}<rect x="14" y="95" width="20" height="8" rx="1" fill="#ffc9d9" ${L("#8f7a8a", 1)}/>
        <ellipse cx="54" cy="104" rx="10" ry="7" fill="#ddd0f2" ${L("#a996cf", 1.2)}/><path d="M48 101q6 4 12 0" fill="none" ${L("#a996cf", 1)}/>
        <path d="M8 118v4M74 118v4" ${L("#b98a62", 3)}/>`;
    } },
  sofa: { cat: "furniture", name: "Sofa", w: 144, h: 72, zone: "floor", use: "seat",
    svg: () => `<rect x="14" y="4" width="116" height="42" rx="16" fill="#ffc9d9" ${L("#e597b0")}/><path d="M72 8v34" ${L("#f3b3c8", 1.2)}/><rect x="16" y="38" width="112" height="18" rx="7" fill="#ffd8e4" ${L("#e597b0")}/><path d="M72 40v14" ${L("#f3b3c8", 1.2)}/><rect x="2" y="26" width="20" height="36" rx="10" fill="#ffc9d9" ${L("#e597b0")}/><rect x="122" y="26" width="20" height="36" rx="10" fill="#ffc9d9" ${L("#e597b0")}/><rect x="28" y="20" width="22" height="18" rx="6" fill="#fff4e6" ${L("#e6c9a8", 1.2)} transform="rotate(-8 39 29)"/><rect x="94" y="20" width="22" height="18" rx="6" fill="#c9e4f6" ${L("#86b3d6", 1.2)} transform="rotate(8 105 29)"/><path d="M12 62v8M132 62v8" ${L("#b98a62", 3)}/>` },
  desk: { cat: "furniture", name: "Desk", w: 104, h: 76, zone: "floor",
    svg: () => `<rect x="4" y="30" width="96" height="9" rx="3" fill="#f0d2b0" ${L("#b98a62")}/><rect x="70" y="39" width="26" height="30" rx="2" fill="#e9c49c" ${L("#b98a62")}/><path d="M74 50h18" ${L("#b98a62", 1.2)}/><circle cx="83" cy="45" r="1.4" fill="#b98a62"/><path d="M10 39v35M76 69v5M92 69v5" ${L("#b98a62", 3)}/>
      <rect x="20" y="10" width="34" height="21" rx="3" fill="#ddd0f2" ${L("#a996cf")}/><path d="M37 17.5a2 2 0 0 0-3 1c0 1.4 3 2.6 3 2.6s3-1.2 3-2.6a2 2 0 0 0-3-1z" fill="#fff"/><path d="M14 30h46" ${L("#a996cf", 2)}/>
      <path d="M78 30v-14l8-8" fill="none" ${L("#86b3d6", 1.6)}/><path d="M80 4l12 4-4 7z" fill="#c9e4f6" ${L("#86b3d6", 1.2)}/><rect x="62" y="22" width="7" height="8" rx="1.5" fill="#ffc9d9" ${L("#e597b0", 1)}/>` },
  piano: { cat: "furniture", name: "Piano", w: 112, h: 94, zone: "floor",
    svg: () => `<rect x="6" y="4" width="100" height="56" rx="5" fill="#fff4e6" ${L("#d9b998")}/><rect x="14" y="12" width="84" height="20" rx="3" fill="#ffe7c7" ${L("#d9b998", 1.2)}/><path d="M30 18q4-4 8 0M70 18q4-4 8 0" fill="none" ${L("#e597b0", 1.2)}/><circle cx="56" cy="22" r="3" fill="#ffc9d9"/>
      <rect x="2" y="56" width="108" height="12" rx="2" fill="#fffdfb" ${L("#d9b998")}/>${Array.from({ length: 13 }, (_, i) => `<path d="M${10 + i * 7.4} 57v10" ${L("#e6d4c2", 1)}/>`).join("")}${[0, 1, 3, 4, 5, 7, 8, 10, 11, 12].map((i) => `<rect x="${12.2 + i * 7.4}" y="57" width="3.6" height="6" rx=".8" fill="#5b4a4f"/>`).join("")}
      <rect x="10" y="68" width="10" height="24" fill="#f3e3d0" ${L("#d9b998")}/><rect x="92" y="68" width="10" height="24" fill="#f3e3d0" ${L("#d9b998")}/>` },

  // rugs
  rug_round: { cat: "rug", name: "Round rug", w: 136, h: 38, zone: "rug",
    svg: () => `<ellipse cx="68" cy="19" rx="66" ry="17" fill="#ffd8e2" ${L("#efb2c4")}/><ellipse cx="68" cy="19" rx="52" ry="12" fill="none" stroke="#fff" stroke-width="2.4" stroke-dasharray="4 4"/><ellipse cx="68" cy="19" rx="30" ry="6" fill="#ffc2d4"/>` },
  rug_stripe: { cat: "rug", name: "Striped rug", w: 156, h: 40, zone: "rug",
    svg: () => `<path d="M18 4h120l14 32H4z" fill="#fff4e6" ${L("#e6c9a8")}/><path d="M16 9h124M13 15h130M11 21h134M8 27h140" stroke="#c9e4f6" stroke-width="3"/><path d="M4 36h148" ${L("#e6c9a8")}/>${Array.from({ length: 13 }, (_, i) => `<path d="M${10 + i * 11.3} 37v3" ${L("#e6c9a8", 1.2)}/>`).join("")}` },
  rug_heart: { cat: "rug", name: "Heart rug", w: 112, h: 42, zone: "rug",
    svg: () => `<path d="M56 10C46-2 6 2 8 16c2 12 30 20 48 24 18-4 46-12 48-24 2-14-38-18-48-6z" fill="#ffb7cb" ${L("#e597b0")}/><path d="M56 15C48 7 20 9 21 18c1 7 20 12 35 15 15-3 34-8 35-15 1-9-27-11-35-3z" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="3 4"/>` },
  rug_cloud: { cat: "rug", name: "Cloud rug", w: 140, h: 42, zone: "rug",
    svg: () => `<path d="M14 36C2 36 2 22 14 22c0-12 20-16 28-8 6-10 26-12 32-2 8-8 28-6 30 4 14-2 22 10 14 20z" fill="#e9f4fc" ${L("#a8cbe6")}/><path d="M20 30q50 6 100 0" fill="none" ${L("#c9e4f6", 1.6)}/>` },

  // plants
  plant_cactus: { cat: "plant", name: "Little cactus", w: 32, h: 46, zone: "floor",
    svg: () => `<path d="M16 32V12a5 5 0 0 1 10 0v4" fill="none" stroke="#8fcf9d" stroke-width="0"/><rect x="11" y="6" width="10" height="28" rx="5" fill="#8fcf9d" ${L("#5a9f6e")}/><path d="M11 22H8a3 3 0 0 1-3-3v-5a2.5 2.5 0 0 1 5 0v4h1M21 18h2v-4a2.5 2.5 0 0 1 5 0v4a3 3 0 0 1-3 3h-4" fill="#8fcf9d" ${L("#5a9f6e")}/><path d="M16 10v20" ${L("#7cbd8b", 1)}/><circle cx="16" cy="5" r="2.4" fill="#ff9fb8"/><path d="M6 32h20l-2 12H8z" fill="#ef9f7f" ${L("#c77355")}/><rect x="5" y="31" width="22" height="4" rx="1.5" fill="#f4b49a" ${L("#c77355", 1.2)}/>` },
  plant_tulips: { cat: "plant", name: "Tulips", w: 36, h: 58, zone: "floor",
    svg: () => `<path d="M18 40V18M12 40q-2-12-6-18M24 40q2-12 7-17" fill="none" ${L("#5a9f6e")}/><path d="M10 34q-6-6-2-12 4 4 2 12zM26 32q8-4 6-12-6 4-6 12z" fill="#8fcf9d" ${L("#5a9f6e", 1.2)}/><path d="M14 18c0-6 3-8 4-9 1 1 4 3 4 9a4 4 0 0 1-8 0z" fill="#ff9fb8" ${L("#d76d8b", 1.4)}/><path d="M3 22c-1-5 1-8 3-9 1 2 4 3 3 8a3 3 0 0 1-6 1z" fill="#ffe27a" ${L("#d6ae3a", 1.4)}/><path d="M28 23c0-5 2-7 4-8 1 2 3 4 2 8a3 3 0 0 1-6 0z" fill="#ddd0f2" ${L("#a996cf", 1.4)}/><path d="M10 40h16l-2 16H12z" fill="#c9e4f6" ${L("#86b3d6")}/><path d="M12 46h12" ${L("#fff", 1.2)} opacity=".7"/>` },
  plant_hanging: { cat: "plant", name: "Hanging plant", w: 54, h: 76, zone: "wall",
    svg: () => `<path d="M27 2 14 30M27 2l13 28" ${L("#c9a77a", 1.2)}/><circle cx="27" cy="3" r="2" fill="#c9a77a"/><path d="M12 30h30l-4 14H16z" fill="#fff4e6" ${L("#d9b998")}/><path d="M14 34h26" ${L("#ffc9d9", 2)}/>
      <path d="M16 44q-6 12-2 26M24 44q-2 10 2 18M36 44q6 12 4 28" fill="none" ${L("#5a9f6e", 1.2)}/>
      ${[[13, 52], [15, 62], [14, 70], [25, 54], [26, 62], [38, 52], [41, 60], [40, 70], [20, 30], [34, 30], [27, 28]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="4" ry="2.8" fill="#8fcf9d" ${L("#5a9f6e", 1)}/>`).join("")}` },
  plant_monstera: { cat: "plant", name: "Monstera", w: 62, h: 92, zone: "floor",
    svg: () => `<path d="M31 70V40M31 60 14 34M31 56l18-26M31 66 6 56M31 64l24-8" fill="none" ${L("#5a9f6e")}/>
      <path d="M31 40c-12-6-12-26 0-32 12 6 12 26 0 32z" fill="#8fcf9d" ${L("#5a9f6e")}/><path d="M31 10v28M26 18l5 4M36 18l-5 4M26 28l5 3M36 28l-5 3" ${L("#5a9f6e", 1)}/>
      <path d="M14 34c-12 2-16-14-8-20 10 0 14 12 8 20z" fill="#9fdaab" ${L("#5a9f6e")}/><path d="M49 30c12 2 16-14 8-20-10 0-14 12-8 20z" fill="#9fdaab" ${L("#5a9f6e")}/>
      <path d="M6 56c-8-4-6-14 2-14 6 2 6 10-2 14z" fill="#8fcf9d" ${L("#5a9f6e")}/><path d="M55 56c8-4 6-14-2-14-6 2-6 10 2 14z" fill="#8fcf9d" ${L("#5a9f6e")}/>
      <path d="M16 68h30l-3 22H19z" fill="#fff4e6" ${L("#d9b998")}/><path d="M18 76h26" ${L("#c9e4f6", 3)}/>` },
  plant_bonsai: { cat: "plant", name: "Bonsai", w: 58, h: 50, zone: "floor",
    svg: () => `<path d="M30 38c0-8-6-10-4-18M28 26c6-2 10-2 14-6" fill="none" ${L("#9c6a3d", 3)}/>
      <ellipse cx="22" cy="16" rx="14" ry="8" fill="#8fcf9d" ${L("#5a9f6e")}/><ellipse cx="42" cy="17" rx="11" ry="7" fill="#9fdaab" ${L("#5a9f6e")}/><ellipse cx="32" cy="9" rx="10" ry="6" fill="#9fdaab" ${L("#5a9f6e")}/>
      <circle cx="18" cy="14" r="1.6" fill="#ffb7cb"/><circle cx="36" cy="8" r="1.6" fill="#ffb7cb"/><circle cx="45" cy="16" r="1.6" fill="#ffb7cb"/>
      <path d="M6 38h46l-4 10H10z" fill="#c9e4f6" ${L("#86b3d6")}/><rect x="4" y="36" width="50" height="4" rx="2" fill="#a8cbe6" ${L("#86b3d6", 1.2)}/>` },

  // lights (glow at night)
  lantern: { cat: "light", name: "Paper lantern", w: 32, h: 50, zone: "floor", light: [16, 26, 46],
    svg: (o = {}) => `<path d="M16 4v6" ${L("#b98a62")}/><rect x="10" y="9" width="12" height="4" rx="1" fill="#e2b98f" ${L("#b98a62", 1.2)}/><ellipse cx="16" cy="27" rx="13" ry="15" fill="${o.lit ? "#fff0b8" : "#ffd8c4"}" ${L("#e3a77d")}/><path d="M4 22h24M3.5 28h25M5 34h22" ${L("#f0bf9f", 1)}/><rect x="10" y="41" width="12" height="4" rx="1" fill="#e2b98f" ${L("#b98a62", 1.2)}/><path d="M14 45v4M18 45v4" ${L("#e597b0", 1.2)}/>` },
  lamp_mushroom: { cat: "light", name: "Mushroom lamp", w: 38, h: 44, zone: "floor", light: [19, 14, 40],
    svg: (o = {}) => `<path d="M14 22h10l2 18H12z" fill="#fff4e6" ${L("#d9b998")}/><path d="M2 22C2 6 36 6 36 22z" fill="${o.lit ? "#ffdcdc" : "#ffb7c0"}" ${L("#d76d8b")}/><g fill="#fff"><circle cx="11" cy="15" r="2.4"/><circle cx="21" cy="11" r="2"/><circle cx="28" cy="17" r="2.2"/></g><rect x="9" y="39" width="20" height="4" rx="2" fill="#e2b98f" ${L("#b98a62", 1.2)}/>` },
  fairy_lights: { cat: "light", name: "Fairy lights", w: 168, h: 32, zone: "wall", light: [84, 14, 90],
    svg: (o = {}) => {
      const cols = ["#ffe27a", "#ffb7cb", "#c9e4f6", "#c8ead7", "#ddd0f2"];
      // two swags of wire, each a quadratic curve; the bulbs hang from points on it
      const segs = [[[2, 4], [43, 30], [84, 8]], [[84, 8], [125, 30], [166, 4]]];
      const at = ([a, c, b], t) => [0, 1].map((j) => (1 - t) ** 2 * a[j] + 2 * (1 - t) * t * c[j] + t * t * b[j]);
      let s = `<path d="M2 4Q43 30 84 8Q125 30 166 4" fill="none" ${L("#8a7466", 1.2)}/><circle cx="2" cy="4" r="1.8" fill="#8a7466"/><circle cx="84" cy="8" r="1.8" fill="#8a7466"/><circle cx="166" cy="4" r="1.8" fill="#8a7466"/>`;
      let i = 0;
      for (const seg of segs) for (const t of [0.14, 0.32, 0.5, 0.68, 0.86]) {
        const [x, y] = at(seg, t);
        s += `<path d="M${x.toFixed(1)} ${y.toFixed(1)}v2.4" ${L("#8a7466", 1)}/><ellipse cx="${x.toFixed(1)}" cy="${(y + 6.6).toFixed(1)}" rx="2.8" ry="3.8" fill="${cols[i % 5]}" ${o.lit ? `class="bulb" style="--d:${(i % 4) * 0.5}s"` : ""} stroke="rgba(0,0,0,.14)" stroke-width=".8"/>`;
        i++;
      }
      return s;
    } },
  lamp_floor: { cat: "light", name: "Floor lamp", w: 44, h: 124, zone: "floor", light: [22, 24, 70],
    svg: (o = {}) => `<path d="M22 36v80" ${L("#b98a62", 2.6)}/><ellipse cx="22" cy="118" rx="14" ry="4" fill="#e2b98f" ${L("#b98a62")}/><path d="M8 34 13 6h18l5 28z" fill="${o.lit ? "#fff3c4" : "#ffe7a3"}" ${L("#d9b45c")}/><path d="M12 14h20M10 24h24" ${L("#f0d27a", 1)}/>` },
  moon_lamp: { cat: "light", name: "Moon lamp", w: 46, h: 58, zone: "floor", light: [23, 22, 56],
    svg: (o = {}) => `<path d="M16 44h14l3 10H13z" fill="#e2b98f" ${L("#b98a62")}/><circle cx="23" cy="23" r="20" fill="${o.lit ? "#fff6d2" : "#f5ead2"}" ${L("#d9c08f")}/><circle cx="15" cy="17" r="4" fill="#efe0bc"/><circle cx="29" cy="28" r="5" fill="#efe0bc"/><circle cx="27" cy="12" r="2.4" fill="#efe0bc"/><circle cx="14" cy="31" r="2" fill="#efe0bc"/>` },

  // on the wall
  frame_heart: { cat: "decor", name: "Heart frame", w: 42, h: 42, zone: "wall",
    svg: () => `<rect x="3" y="3" width="36" height="36" rx="4" fill="#fff4e6" ${L("#d9b998")}/><rect x="8" y="8" width="26" height="26" rx="2" fill="#ffe8ef"/><path d="M21 16a4 4 0 0 0-7 3c0 4 7 8 7 8s7-4 7-8a4 4 0 0 0-7-3z" fill="#ff9fb8" ${L("#d76d8b", 1.2)}/>` },
  poster_fish: { cat: "decor", name: "Fish poster", w: 46, h: 60, zone: "wall",
    svg: () => `<rect x="3" y="3" width="40" height="54" rx="2" fill="#e9f4fc" ${L("#86b3d6")}/><circle cx="23" cy="3" r="2" fill="#e597b0"/><path d="M10 28c4-7 14-8 20 0-6 8-16 7-20 0z" fill="#ffd3b0" ${L("#e3a77d", 1.2)}/><path d="M30 28l6-5v10z" fill="#ffd3b0" ${L("#e3a77d", 1.2)}/><circle cx="15" cy="27" r="1" fill="#6b4b45"/><path d="M10 44h26M14 49h18" ${L("#a8cbe6", 1.6)}/><circle cx="34" cy="14" r="2" fill="none" ${L("#a8cbe6", 1)}/><circle cx="30" cy="10" r="1.3" fill="none" ${L("#a8cbe6", 1)}/>` },
  garland: { cat: "decor", name: "Bunting", w: 156, h: 32, zone: "wall",
    svg: () => {
      const cols = ["#ffc9d9", "#ffe7a3", "#c9e4f6", "#c8ead7", "#ddd0f2"];
      let s = `<path d="M2 3q76 18 152 0" fill="none" ${L("#b98a62", 1.2)}/>`;
      for (let i = 0; i < 9; i++) { const x = 8 + i * 17, y = 3 + Math.sin(((i + 0.5) / 9) * Math.PI) * 9; s += `<path d="M${x} ${y.toFixed(1)}h12l-6 ${14}z" fill="${cols[i % 5]}" ${L("#00000026", 0.8)}/>`; }
      return s;
    } },
  clock: { cat: "decor", name: "Wall clock", w: 42, h: 42, zone: "wall",
    svg: (o = {}) => {
      const d = o.time || new Date(), hr = ((d.getHours() % 12) + d.getMinutes() / 60) * 30, mn = d.getMinutes() * 6;
      return `<circle cx="21" cy="21" r="18" fill="#fffdfb" ${L("#e597b0", 3)}/><g fill="#e6c9a8">${[0, 90, 180, 270].map((a) => `<circle cx="${21 + 13 * Math.sin(a * Math.PI / 180)}" cy="${21 - 13 * Math.cos(a * Math.PI / 180)}" r="1.4"/>`).join("")}</g><path d="M21 21 21 13" ${L("#6b4b45", 2)} transform="rotate(${hr} 21 21)"/><path d="M21 21 21 9" ${L("#6b4b45", 1.4)} transform="rotate(${mn} 21 21)"/><circle cx="21" cy="21" r="1.8" fill="#e597b0"/>`;
    } },
  frame_pet: { cat: "decor", name: "Pet portrait", w: 46, h: 52, zone: "wall",
    svg: () => `<rect x="3" y="3" width="40" height="46" rx="20" fill="#f0d2b0" ${L("#b98a62")}/><rect x="8" y="8" width="30" height="36" rx="15" fill="#fff4e6"/><path d="M14 36c0-6 4-9 9-9s9 3 9 9z" fill="#ffd3b0"/><circle cx="23" cy="22" r="7" fill="#ffd3b0"/><path d="M16.5 18l1-7 4 5M29.5 18l-1-7-4 5" fill="#ffd3b0" ${L("#e3a77d", 1)}/><circle cx="20.5" cy="22" r=".9" fill="#6b4b45"/><circle cx="25.5" cy="22" r=".9" fill="#6b4b45"/><path d="M22 25q1 1 2 0" fill="none" ${L("#6b4b45", .9)}/>` },
  shelf_wall: { cat: "decor", name: "Wall shelf", w: 84, h: 40, zone: "wall",
    svg: () => `<rect x="2" y="30" width="80" height="6" rx="2" fill="#f0d2b0" ${L("#b98a62")}/><path d="M12 36l4 4M72 36l-4 4" ${L("#b98a62", 1.4)}/><rect x="8" y="12" width="6" height="18" rx="1" fill="#ffc9d9" ${L("#8f7a8a", 1)}/><rect x="14" y="10" width="6" height="20" rx="1" fill="#c9e4f6" ${L("#8f7a8a", 1)}/><rect x="20" y="14" width="6" height="16" rx="1" fill="#ffe7a3" ${L("#8f7a8a", 1)}/><path d="M44 30v-8a6 6 0 0 1 12 0v8z" fill="#ddd0f2" ${L("#a996cf", 1.2)}/><circle cx="50" cy="15" r="5" fill="#8fcf9d" ${L("#5a9f6e", 1.2)}/><circle cx="70" cy="24" r="6" fill="#fff4e6" ${L("#d9b998", 1.2)}/><path d="M67 24h6M70 21v6" ${L("#e597b0", 1)}/>` },
  mirror: { cat: "decor", name: "Mirror", w: 48, h: 68, zone: "wall",
    svg: () => { const g = uid("m"); return `<defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eaf5fc"/><stop offset="1" stop-color="#c9e4f6"/></linearGradient></defs><ellipse cx="24" cy="34" rx="21" ry="31" fill="#ffd3b0" ${L("#e3a77d")}/><ellipse cx="24" cy="34" rx="16" ry="25" fill="url(#${g})" ${L("#e3a77d", 1)}/><path d="M15 22q3-8 9-10M14 32l8-12" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".8"/>`; } },

  // windows (the sky follows the real time of day)
  win_square: { cat: "window", name: "Square window", w: 92, h: 84, zone: "wall",
    svg: (o = {}) => { const c = uid("c"); return `<defs><clipPath id="${c}"><rect x="10" y="8" width="72" height="62" rx="4"/></clipPath></defs><g clip-path="url(#${c})">${sky(10, 8, 72, 62, o.phase || "day")}</g><rect x="10" y="8" width="72" height="62" rx="4" fill="none" stroke="#fffdfb" stroke-width="6"/><rect x="6" y="4" width="80" height="70" rx="7" fill="none" ${L("#d9b998")}/><path d="M46 8v62M10 39h72" stroke="#fffdfb" stroke-width="4"/>${glass(10, 8, 36, 31)}<rect x="2" y="72" width="88" height="8" rx="3" fill="#fff4e6" ${L("#d9b998")}/>`; } },
  win_round: { cat: "window", name: "Round window", w: 74, h: 74, zone: "wall",
    svg: (o = {}) => { const c = uid("c"); return `<defs><clipPath id="${c}"><circle cx="37" cy="37" r="28"/></clipPath></defs><g clip-path="url(#${c})">${sky(9, 9, 56, 56, o.phase || "day")}</g><circle cx="37" cy="37" r="31" fill="none" stroke="#c9e4f6" stroke-width="7"/><circle cx="37" cy="37" r="35" fill="none" ${L("#86b3d6")}/><circle cx="37" cy="37" r="27.5" fill="none" ${L("#86b3d6", 1.2)}/>${[0, 60, 120, 180, 240, 300].map((a) => `<circle cx="${37 + 31 * Math.cos(a * Math.PI / 180)}" cy="${37 + 31 * Math.sin(a * Math.PI / 180)}" r="1.6" fill="#fffdfb"/>`).join("")}${glass(16, 16, 30, 30)}`; } },
  win_arch: { cat: "window", name: "Arched window", w: 84, h: 106, zone: "wall",
    svg: (o = {}) => { const c = uid("c"), d = "M12 96V40a30 30 0 0 1 60 0v56z"; return `<defs><clipPath id="${c}"><path d="${d}"/></clipPath></defs><g clip-path="url(#${c})">${sky(12, 10, 60, 86, o.phase || "day")}</g><path d="${d}" fill="none" stroke="#fffdfb" stroke-width="6"/><path d="M7 98V40a35 35 0 0 1 70 0v58" fill="none" ${L("#d9b998")}/><path d="M42 10v86M12 58h60" stroke="#fffdfb" stroke-width="4"/>${glass(12, 24, 30, 34)}<rect x="2" y="94" width="80" height="9" rx="3" fill="#fff4e6" ${L("#d9b998")}/><path d="M18 94c0-6 6-6 6 0M60 94c0-6 6-6 6 0" fill="#8fcf9d" ${L("#5a9f6e", 1.2)}/>`; } },
  win_wide: { cat: "window", name: "Wide window with curtains", w: 150, h: 96, zone: "wall",
    svg: (o = {}) => { const c = uid("c"); return `<defs><clipPath id="${c}"><rect x="20" y="12" width="110" height="68" rx="3"/></clipPath></defs><g clip-path="url(#${c})">${sky(20, 12, 110, 68, o.phase || "day")}</g><rect x="20" y="12" width="110" height="68" rx="3" fill="none" stroke="#fffdfb" stroke-width="5"/><path d="M75 12v68" stroke="#fffdfb" stroke-width="4"/>${glass(20, 12, 50, 40)}<rect x="16" y="78" width="118" height="7" rx="3" fill="#fff4e6" ${L("#d9b998")}/>
      <path d="M4 6h142" ${L("#b98a62", 3)}/><circle cx="4" cy="6" r="3" fill="#e2b98f" ${L("#b98a62", 1)}/><circle cx="146" cy="6" r="3" fill="#e2b98f" ${L("#b98a62", 1)}/>
      <path d="M8 6h26c-2 20-8 40-2 62 1 6-4 10-10 10H8z" fill="#ffc9d9" ${L("#e597b0")}/><path d="M14 10v60M22 10c-1 20-2 40 2 60" fill="none" ${L("#f3b3c8", 1)}/><path d="M142 6h-26c2 20 8 40 2 62-1 6 4 10 10 10h14z" fill="#ffc9d9" ${L("#e597b0")}/><path d="M136 10v60M128 10c1 20 2 40-2 60" fill="none" ${L("#f3b3c8", 1)}/>
      <path d="M8 50q14 4 26-2M142 50q-14 4-26-2" ${L("#ffe7a3", 3)}/>`; } },
};

// Walls and floors are items too (bought once, used as the room's surface).
const WALL_NAMES = { wp_cream: "Cream", wp_stripes: "Candy stripes", wp_dots: "Polka dots", wp_gingham: "Blue gingham", wp_hearts: "Little hearts", wp_clouds: "Clouds", wp_leaves: "Leafy sprigs", wp_wainscot: "Sage & panels", wp_stars: "Starry night" };
const FLOOR_NAMES = { fl_wood: "Honey wood", fl_checker: "Strawberry check", fl_carpet: "Lilac carpet", fl_tatami: "Tatami", fl_herring: "Parquet", fl_marble: "Marble" };
for (const [k, name] of Object.entries(WALL_NAMES)) ITEMS[k] = { cat: "wall", name, svg: WALLS[k] };
for (const [k, name] of Object.entries(FLOOR_NAMES)) ITEMS[k] = { cat: "floor", name, svg: FLOORS[k] };

export const CATS = [
  ["food", "Food", "🍙"], ["care", "Care", "🧴"], ["toy", "Toys", "🧶"], ["bed", "Beds", "🛏️"], ["furniture", "Furniture", "🛋️"], ["rug", "Rugs", "🟣"],
  ["plant", "Plants", "🪴"], ["light", "Lights", "💡"], ["decor", "Wall decor", "🖼️"], ["window", "Windows", "🪟"],
  ["wall", "Wallpaper", "🎨"], ["floor", "Floors", "🟫"], ["species", "Animals", "🐾"], ["acc", "Accessories", "🎀"], ["outfit", "Outfits", "👕"],
];
export const PLACEABLE = new Set(["toy", "bed", "furniture", "rug", "plant", "light", "decor", "window"]);
export const item = (k) => ITEMS[k];
export const itemsIn = (cat) => Object.entries(ITEMS).filter(([, v]) => v.cat === cat).map(([k, v]) => ({ key: k, ...v }));
export { ITEMS, foodIcon, sky };

/** One item's picture, as an <svg> string (o: phase, lit, food, time). */
export function itemSVG(k, o = {}) {
  const it = ITEMS[k];
  if (!it) return "";
  if (it.cat === "food" || it.cat === "care") return foodIcon(k);
  if (it.cat === "wall") return `<svg viewBox="0 0 400 190" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${it.svg()}</svg>`;
  if (it.cat === "floor") return `<svg viewBox="0 0 400 110" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${it.svg()}</svg>`;
  return `<svg viewBox="0 0 ${it.w} ${it.h}" aria-hidden="true" overflow="visible">${it.svg(o)}</svg>`;
}
/** The wall and floor of a room as one background picture. */
export function roomBackSVG(wall, floor, phase) {
  const w = (WALLS[wall] || WALLS.wp_cream)(), f = (FLOORS[floor] || FLOORS.fl_wood)();
  const g = uid("fs");
  return `<svg viewBox="0 0 400 300" preserveAspectRatio="none" aria-hidden="true">${w}
    <defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".10"/><stop offset=".25" stop-color="#000" stop-opacity="0"/></linearGradient></defs>
    <g transform="translate(0 190)">${f}<rect width="400" height="110" fill="url(#${g})"/></g>
    <rect y="182" width="400" height="10" fill="#fffaf3" stroke="#e5d3bd" stroke-width="1.2"/>
    ${phase === "night" ? '<rect width="400" height="300" fill="#1d1f45" opacity=".16"/>' : phase === "dusk" ? '<rect width="400" height="300" fill="#ff9a6b" opacity=".06"/>' : ""}</svg>`;
}
