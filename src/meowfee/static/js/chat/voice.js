// chat/voice — record voice notes (with a live waveform) and play them back
// with scrubbing and 1× / 1.5× / 2× speed, like WhatsApp.
import { h, toast } from "../core.js";
import { clock } from "./format.js";

const TYPES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"];

export async function startRecording(onTick) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error("Recording isn't supported in this browser");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || "";
  const rec = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : {});
  const chunks = [], levels = [];
  const ctx = new AudioContext(), src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
  an.fftSize = 512; src.connect(an);
  const buf = new Uint8Array(an.fftSize);
  let started = performance.now(), pausedAt = 0;
  const elapsed = () => ((pausedAt || performance.now()) - started) / 1000;
  const timer = setInterval(() => {
    if (pausedAt) return;
    an.getByteTimeDomainData(buf);
    let peak = 0; for (const x of buf) peak = Math.max(peak, Math.abs(x - 128));
    levels.push(Math.min(100, Math.round((peak / 128) * 160)));
    onTick?.(elapsed(), levels);
  }, 100);
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start(250);
  const cleanup = () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); };
  return {
    stop: () => new Promise((resolve) => {
      rec.onstop = () => {
        cleanup();
        const duration = elapsed();
        const type = (rec.mimeType || "audio/webm").split(";")[0];
        resolve({ blob: new Blob(chunks, { type }), duration, peaks: downsample(levels, 48) });
      };
      rec.stop();
    }),
    cancel: () => { rec.onstop = null; try { rec.stop(); } catch {} cleanup(); },
    // Pause and carry on later (the pause isn't counted in the length).
    pause: () => { if (rec.state === "recording") { rec.pause(); pausedAt = performance.now(); } },
    resume: () => { if (rec.state === "paused") { rec.resume(); started += performance.now() - pausedAt; pausedAt = 0; } },
    get paused() { return rec.state === "paused"; },
  };
}

export function downsample(levels, n) {
  if (!levels.length) return Array(n).fill(4);
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * levels.length) / n), b = Math.max(a + 1, Math.floor(((i + 1) * levels.length) / n));
    out.push(Math.max(4, Math.max(...levels.slice(a, b))));
  }
  return out;
}

export function waveform(peaks, progress = 0) {
  return h("div.wave", peaks.map((p, i) => h("i", { style: { height: `${Math.max(8, p)}%` }, class: i / peaks.length < progress ? "on" : "" })));
}

let current = null; // only one voice note plays at a time
// Leaving the chat stops a voice note (it lives in the chat, not in the media dock).
addEventListener("hashchange", () => { if (current && !location.hash.startsWith("#/chat")) current.pause(); });
const SPEEDS = [1, 1.5, 2];

// A playable voice note. `getSrc` returns the URL (a blob URL for view once).
export function voicePlayer(m, { getSrc, onPlayed, onEnded, mine }) {
  const peaks = m.meta.peaks?.length ? m.meta.peaks : Array(48).fill(30);
  const audio = new Audio();
  audio.preload = "none";
  // Plays right here in its bubble (play/pause, waveform, speed), not in the pop-out media dock.
  let loaded = false, speed = 0;
  const btn = h("button.vp-btn", { "aria-label": "Play voice message" }, "▶");
  const wave = waveform(peaks);
  const time = h("small.vp-time", clock(m.meta.duration || 0));
  const spd = h("button.vp-speed", { "aria-label": "Playback speed" }, "1×");
  const paint = () => {
    const p = audio.duration ? audio.currentTime / audio.duration : 0;
    [...wave.children].forEach((bar, i) => bar.classList.toggle("on", i / peaks.length < p));
    time.textContent = clock(audio.currentTime && !audio.paused ? audio.currentTime : m.meta.duration || audio.duration || 0);
  };
  const play = async () => {
    if (current && current !== audio) current.pause();
    if (!loaded) { audio.src = await getSrc(); loaded = true; }
    audio.playbackRate = SPEEDS[speed];
    try { await audio.play(); current = audio; } catch (e) { toast("Couldn't play this voice message"); return; }
    if (!mine) onPlayed?.();
  };
  btn.addEventListener("click", () => (audio.paused ? play() : audio.pause()));
  spd.addEventListener("click", () => { speed = (speed + 1) % SPEEDS.length; audio.playbackRate = SPEEDS[speed]; spd.textContent = `${SPEEDS[speed]}×`; });
  wave.addEventListener("click", async (e) => {
    const r = wave.getBoundingClientRect(), p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    if (!loaded) await play();
    if (audio.duration && isFinite(audio.duration)) audio.currentTime = p * audio.duration;
  });
  audio.addEventListener("play", () => { btn.textContent = "❚❚"; btn.setAttribute("aria-label", "Pause"); });
  audio.addEventListener("pause", () => { btn.textContent = "▶"; btn.setAttribute("aria-label", "Play voice message"); });
  audio.addEventListener("ended", () => { audio.currentTime = 0; paint(); onEnded?.(); });
  audio.addEventListener("timeupdate", paint);
  const el = h("div.voice", btn, h("div.grow", wave, h("div.vp-meta", time, spd)));
  el.play = play; // lets the chat play the next voice note automatically
  return el;
}
