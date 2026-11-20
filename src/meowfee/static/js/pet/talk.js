// pet/talk — Talking Meowfee: your cat listens and repeats whatever you say in a squeaky
// cat voice, and reacts when you poke its head, tickle its tummy, pull its tail, stroke
// it, feed it or throw it a ball of yarn. Type something and it says that too.
// The cat is drawn here (its fur follows your pet's coat). Nothing you say leaves the
// phone: the microphone is only used to play it back.
import { h, toast, store } from "../core.js";
import { looksOf } from "./state.js";
import { coatOf } from "../fx/pets.js";
import { catSound } from "../fx/sound.js";

const PREF = "meowfee.talk";
const prefs = () => { try { return { pitch: 1.65, listen: true, ...(JSON.parse(localStorage.getItem(PREF)) || {}) }; } catch { return { pitch: 1.65, listen: true }; } };
const savePrefs = (p) => { try { localStorage.setItem(PREF, JSON.stringify(p)); } catch {} };

function catSVG(c) {
  const fur = c.fur || "#fff", line = c.line || "#d9a7b8", ear = c.ear || "#ffb3c8", eye = c.eye || "#4a2a35", patch = c.patch || fur;
  return `<svg viewBox="0 0 300 360" class="tc-svg" aria-hidden="true">
  <g class="tc-tail"><path d="M222 288c46-6 62-50 48-86-6-16-24-14-22 2 4 30-6 56-36 62" fill="${fur}" stroke="${line}" stroke-width="5" stroke-linecap="round"/></g>
  <g class="tc-body"><ellipse cx="150" cy="268" rx="88" ry="78" fill="${fur}" stroke="${line}" stroke-width="5"/>
    <ellipse class="tc-belly" cx="150" cy="282" rx="52" ry="50" fill="#fff" opacity=".75"/>
    <ellipse class="tc-paw tc-paw-l" cx="112" cy="338" rx="26" ry="16" fill="${fur}" stroke="${line}" stroke-width="5"/>
    <ellipse class="tc-paw tc-paw-r" cx="188" cy="338" rx="26" ry="16" fill="${fur}" stroke="${line}" stroke-width="5"/></g>
  <g class="tc-head">
    <path class="tc-ear tc-ear-l" d="M70 92 62 18l62 40z" fill="${fur}" stroke="${line}" stroke-width="5" stroke-linejoin="round"/>
    <path d="M78 76 74 38l32 22z" fill="${ear}"/>
    <path class="tc-ear tc-ear-r" d="M230 92l8-74-62 40z" fill="${fur}" stroke="${line}" stroke-width="5" stroke-linejoin="round"/>
    <path d="M222 76l4-38-32 22z" fill="${ear}"/>
    <ellipse cx="150" cy="118" rx="100" ry="84" fill="${fur}" stroke="${line}" stroke-width="5"/>
    <path d="M118 44c10 10 22 14 32 14s22-4 32-14" fill="none" stroke="${patch}" stroke-width="10" stroke-linecap="round" opacity="${patch === fur ? 0 : 0.9}"/>
    <g class="tc-eyes"><g class="tc-eye tc-eye-l"><ellipse cx="108" cy="112" rx="17" ry="21" fill="${eye}"/><circle cx="114" cy="104" r="6" fill="#fff"/></g>
      <g class="tc-eye tc-eye-r"><ellipse cx="192" cy="112" rx="17" ry="21" fill="${eye}"/><circle cx="198" cy="104" r="6" fill="#fff"/></g>
      <path class="tc-happy" d="M90 116q18-20 36 0M174 116q18-20 36 0" fill="none" stroke="${eye}" stroke-width="7" stroke-linecap="round"/></g>
    <ellipse cx="82" cy="146" rx="16" ry="9" fill="#ff9fb5" opacity=".45"/><ellipse cx="218" cy="146" rx="16" ry="9" fill="#ff9fb5" opacity=".45"/>
    <path d="M141 136h18l-9 10z" fill="#f08aa4" stroke="#d96f8c" stroke-width="2" stroke-linejoin="round"/>
    <path d="M150 146v6M150 152q-12 10-22 2M150 152q12 10 22 2" fill="none" stroke="${line}" stroke-width="4" stroke-linecap="round"/>
    <ellipse class="tc-mouth" cx="150" cy="166" rx="14" ry="12" fill="#7a2c45"/>
    <path d="M60 140 18 132M60 152 16 156M240 140l42-8M240 152l44 4" stroke="${line}" stroke-width="3" stroke-linecap="round"/>
  </g>
  <g class="tc-zz"><text x="226" y="40" font-size="28">z</text><text x="250" y="18" font-size="20">z</text></g>
</svg>`;
}

export function renderTalk(view) {
  const looks = looksOf(store.me);
  const coat = coatOf(looks.species, looks.coat) || {};
  const P = prefs();
  const stage = h("div.tc-stage");
  stage.innerHTML = catSVG(coat);
  const cat = stage.firstElementChild;
  const mouth = cat.querySelector(".tc-mouth");
  const bubble = h("div.tc-bubble.hidden");
  const fx = h("div.tc-fx");
  const status = h("small.tc-status.muted");
  const listenBtn = h("button.btn.tc-listen", { type: "button" });
  const say = h("input.no-i18n", { maxlength: 160, placeholder: `Make ${looks.name} say something…`, enterkeyhint: "send", "aria-label": "Something to say" });
  const pitch = h("input", { type: "range", min: 1.15, max: 2.2, step: 0.05, value: P.pitch, "aria-label": "Voice pitch" });
  pitch.addEventListener("input", () => { P.pitch = Number(pitch.value); savePrefs(P); });

  // ── moods and moves ──
  let moodT = 0;
  const mood = (cls, ms = 1200) => {
    cat.classList.remove("happy", "tilt", "bounce", "puff", "jump", "chew", "sleep", "listening", "shy");
    void cat.getBoundingClientRect();
    cat.classList.add(cls);
    clearTimeout(moodT); moodT = setTimeout(() => cat.classList.remove(cls), ms);
  };
  const pop = (emoji, x = 50, y = 30) => { const e = h("span.tc-pop", { style: { left: `${x}%`, top: `${y}%` } }, emoji); fx.append(e); setTimeout(() => e.remove(), 1400); };
  const speak = (text, ms = 1800) => { bubble.textContent = text; bubble.classList.remove("hidden"); clearTimeout(bubble.t); bubble.t = setTimeout(() => bubble.classList.add("hidden"), ms); };
  const blink = () => { cat.classList.add("blink"); setTimeout(() => cat.classList.remove("blink"), 160); };
  const blinker = setInterval(() => { if (!cat.isConnected) return clearInterval(blinker); if (Math.random() < 0.5) blink(); }, 2600);

  const where = (e) => {
    const r = cat.getBoundingClientRect(); const x = ((e.clientX - r.left) / r.width) * 300, y = ((e.clientY - r.top) / r.height) * 360;
    if (x > 205 && y > 190) return "tail";
    if (y < 200) return "head";
    if (y > 318) return "feet";
    return "belly";
  };
  // stroking: drag across the cat
  let stroke = 0, lastX = 0, lastY = 0, down = false, purring = 0;
  cat.addEventListener("pointerdown", (e) => { down = true; stroke = 0; lastX = e.clientX; lastY = e.clientY; cat.setPointerCapture?.(e.pointerId); });
  cat.addEventListener("pointermove", (e) => {
    if (!down) return;
    stroke += Math.hypot(e.clientX - lastX, e.clientY - lastY); lastX = e.clientX; lastY = e.clientY;
    if (stroke > 160 && Date.now() - purring > 1500) { purring = Date.now(); catSound("purr"); mood("happy", 1600); pop("💗", 35 + Math.random() * 30, 20); }
  });
  cat.addEventListener("pointerup", (e) => {
    down = false;
    if (stroke > 30) return;   // that was a stroke, not a tap
    const part = where(e);
    if (part === "head") { catSound("mew"); mood("tilt"); blink(); speak(["Mew?", "Hehe!", "Ow!", "Hello!", "Purr…"][Math.floor(Math.random() * 5)]); }
    else if (part === "belly") { catSound("trill"); mood("bounce"); pop("😹", 50, 55); speak("Hahaha, that tickles!"); }
    else if (part === "tail") { catSound("hiss"); mood("puff", 900); pop("💢", 75, 45); speak("HEY! Not the tail!"); }
    else { catSound("mrrow"); mood("jump", 700); speak("Wheee!"); }
    navigator.vibrate?.(15);
  });
  const feed = () => { catSound("munch"); mood("chew", 1800); pop("🐟", 50, 48); speak("Nom nom nom", 1800); };
  const milk = () => { catSound("munch"); mood("chew", 1600); pop("🥛", 50, 48); speak("Slurp!", 1400); };
  const yarn = () => { mood("jump", 800); pop("🧶", 20 + Math.random() * 60, 70); catSound("trill"); speak("Gotcha!"); };
  const nap = () => { cat.classList.toggle("sleep"); if (cat.classList.contains("sleep")) { catSound("purr"); speak("Zzz…", 1500); } };

  // ── say what you typed (speech synthesis, high pitch) ──
  const sayIt = () => {
    const t = say.value.trim(); if (!t) return;
    say.value = ""; speak(t, 3000);
    if (!("speechSynthesis" in window)) { catSound("meow"); return; }
    const u = new SpeechSynthesisUtterance(t); u.pitch = Math.min(2, P.pitch * 1.15); u.rate = 1.05;
    let on = true; const flap = () => { if (!on) return; mouth.style.setProperty("--open", String(0.35 + Math.random() * 0.75)); setTimeout(flap, 90); };
    u.onstart = () => { cat.classList.add("talking"); flap(); };
    u.onend = u.onerror = () => { on = false; cat.classList.remove("talking"); mouth.style.setProperty("--open", "0"); };
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  };
  say.addEventListener("keydown", (e) => { if (e.key === "Enter") sayIt(); });

  // ── listen and repeat ──
  const L = { ctx: null, stream: null, proc: null, on: false, speaking: false, playing: false, chunks: [], pre: [], quietSince: 0, floor: 0.01, startedAt: 0 };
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
        if (rms > Math.max(0.02, L.floor * 3.2)) { L.speaking = true; L.chunks = [...L.pre]; L.startedAt = performance.now(); L.quietSince = 0; cat.classList.add("listening"); status.textContent = "Listening…"; }
      } else {
        L.chunks.push(copy);
        const loud = rms > Math.max(0.015, L.floor * 2.2);
        if (loud) L.quietSince = 0; else if (!L.quietSince) L.quietSince = performance.now();
        const long = performance.now() - L.startedAt > 12000;
        if ((L.quietSince && performance.now() - L.quietSince > 650) || long) { L.speaking = false; cat.classList.remove("listening"); repeat(L.chunks, L.ctx.sampleRate); L.chunks = []; }
      }
    };
    L.on = true; paintListen();
    status.textContent = "Say something!";
  }
  function stopListening() {
    L.on = false; L.speaking = false;
    try { L.proc?.disconnect(); } catch {}
    L.stream?.getTracks().forEach((t) => t.stop());
    L.ctx?.close().catch(() => {});
    Object.assign(L, { ctx: null, stream: null, proc: null });
    cat.classList.remove("listening"); paintListen(); status.textContent = "Tap the cat, or turn on listening";
  }
  function repeat(chunks, rate) {
    const n = chunks.reduce((s, c) => s + c.length, 0);
    if (n < rate * 0.35) { status.textContent = "Say something!"; return; }
    const buf = L.ctx.createBuffer(1, n, rate), ch = buf.getChannelData(0);
    let o = 0; for (const c of chunks) { ch.set(c, o); o += c.length; }
    const srcNode = L.ctx.createBufferSource(); srcNode.buffer = buf; srcNode.playbackRate.value = P.pitch;
    const an = L.ctx.createAnalyser(); an.fftSize = 512; const data = new Uint8Array(an.fftSize);
    const gain = L.ctx.createGain(); gain.gain.value = 1.4;
    srcNode.connect(gain).connect(an).connect(L.ctx.destination);
    L.playing = true; cat.classList.add("talking"); status.textContent = `${looks.name} is talking…`;
    let raf = 0;
    const move = () => { an.getByteTimeDomainData(data); let m = 0; for (const x of data) m = Math.max(m, Math.abs(x - 128)); mouth.style.setProperty("--open", String(Math.min(1.2, m / 50))); raf = requestAnimationFrame(move); };
    move();
    srcNode.onended = () => { cancelAnimationFrame(raf); mouth.style.setProperty("--open", "0"); cat.classList.remove("talking"); setTimeout(() => { L.playing = false; if (L.on) status.textContent = "Say something!"; }, 250); };
    srcNode.start();
  }
  const paintListen = () => { listenBtn.textContent = L.on ? "🎤 Listening: on" : "🎤 Talk to me"; listenBtn.classList.toggle("ghost", !L.on); };
  listenBtn.addEventListener("click", () => { if (L.on) { stopListening(); P.listen = false; } else { startListening(); P.listen = true; } savePrefs(P); });
  paintListen();
  status.textContent = "Tap the cat, or tap “Talk to me”";

  view.append(h("div.tc",
    h("div.tc-wrap", stage, fx, bubble),
    status,
    h("div.tc-acts",
      listenBtn,
      h("button.tc-act", { type: "button", onclick: feed }, "🐟", h("small", "Fish")),
      h("button.tc-act", { type: "button", onclick: milk }, "🥛", h("small", "Milk")),
      h("button.tc-act", { type: "button", onclick: yarn }, "🧶", h("small", "Yarn")),
      h("button.tc-act", { type: "button", onclick: () => { catSound("meow"); mood("tilt"); speak("Meow!"); } }, "🐾", h("small", "Meow")),
      h("button.tc-act", { type: "button", onclick: nap }, "😴", h("small", "Nap"))),
    h("div.tc-say", say, h("button.btn", { type: "button", onclick: sayIt }, "Say it")),
    h("label.tc-pitch", h("span", { title: "Deeper" }, "🐻"), pitch, h("span", { title: "Squeakier" }, "🐭"), h("small.muted", "voice")),
    h("small.muted.center", "Tap the head, tummy, tail or paws. Drag to stroke. What you say is played back on this phone only, never saved or sent.")));
  return () => { stopListening(); clearInterval(blinker); try { speechSynthesis.cancel(); } catch {} };
}
