// life/voice — Voice memos: tap to record anything (an idea, a song, a reminder, a
// rant), pause and carry on, and keep it. Recordings are private to you, saved to
// your account (so they're on all your devices), with a title, a star, playback
// speed and download.
import { h, store, toast, fail, confirmBox, sheet, dateLabel, tsDay } from "../core.js";
import { toolPage, card, empty, button, kicon } from "../ui/kit.js";
import { startRecording, waveform } from "../chat/voice.js";
import { uploadChatFile } from "../chat/media.js";
import { addItem, loadItems, removeItem, saveItem } from "../ui/items.js";

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
let rec = null;   // the recording in progress (kept if you redraw)

export async function voice(params, state, draw) {
  const list = (await loadItems("recording")).filter((r) => r.user_id === store.me.id).sort((a, b) => b.created_at - a.created_at);
  const filter = state.filter || "all";
  const shown = filter === "starred" ? list.filter((r) => r.starred) : list;
  return toolPage({ tool: "voice", sections: [{ key: "all", label: "Voice memos", icon: "mic", cat: "mind" }], current: "all", cls: "life-tool vmemo" }, h("div.stack",
    recorder(draw),
    list.length ? h("div.row", h("button.chip" + (filter === "all" ? ".on" : ""), { type: "button", onclick: () => { state.filter = "all"; draw(); } }, `All (${list.length})`),
      h("button.chip" + (filter === "starred" ? ".on" : ""), { type: "button", onclick: () => { state.filter = "starred"; draw(); } }, `★ Starred (${list.filter((r) => r.starred).length})`)) : null,
    shown.length ? h("div.stack", shown.map((r) => memoCard(r, draw)))
      : empty({ icon: "mic", title: list.length ? "No starred recordings" : "No recordings yet", text: "Tap the big button to record. Only you can hear your recordings." })));
}

function recorder(draw) {
  const time = h("div.vm-time", "0:00");
  const wave = h("div.vm-live");
  const big = h("button.vm-rec", { type: "button", "aria-label": "Record" }, kicon("mic"));
  const pause = h("button.btn.ghost.hidden", { type: "button" }, "Pause");
  const save = h("button.btn.hidden", { type: "button" }, "Save");
  const cancel = h("button.btn.line.hidden", { type: "button" }, "Discard");
  const paint = (levels = []) => {
    const on = !!rec;
    big.classList.toggle("on", on); big.setAttribute("aria-label", on ? "Stop and save" : "Record");
    [pause, save, cancel].forEach((b) => b.classList.toggle("hidden", !on));
    pause.textContent = rec?.paused ? "Resume" : "Pause";
    wave.replaceChildren(...levels.slice(-60).map((l) => h("i", { style: { height: `${Math.max(6, l)}%` } })));
  };
  const start = async () => {
    try {
      rec = await startRecording((s, levels) => { if (time.isConnected) { time.textContent = clock(s); paint(levels); } });
      navigator.vibrate?.(20); paint();
    } catch (e) { rec = null; fail(e.name === "NotAllowedError" ? new Error("Allow the microphone to record (browser or phone settings)") : e); }
  };
  const finish = async () => {
    const r = rec; rec = null; paint();
    const { blob, duration, peaks } = await r.stop();
    if (duration < 0.6) return toast("Too short");
    try {
      toast("Saving…", { ms: 1500 });
      const up = await uploadChatFile(blob, `memo.${blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "weba"}`, null, { private: true });
      const d = new Date();
      await addItem("recording", { file: up.file, duration: Math.round(duration * 10) / 10, peaks, title: `Recording ${d.toLocaleDateString([], { day: "numeric", month: "short" })}, ${d.toTimeString().slice(0, 5)}` });
      toast("Saved"); draw();
    } catch (e) { fail(e); }
  };
  big.addEventListener("click", () => (rec ? finish() : start()));
  save.addEventListener("click", finish);
  pause.addEventListener("click", () => { if (!rec) return; rec.paused ? rec.resume() : rec.pause(); paint(); });
  cancel.addEventListener("click", () => { rec?.cancel(); rec = null; time.textContent = "0:00"; paint(); toast("Discarded"); });
  paint();
  return card({ cls: "vm-card center" }, time, wave, big, h("div.row.center", pause, cancel, save), h("small.muted", rec ? "Recording…" : "Tap to record"));
}

function memoCard(r, draw) {
  const audio = new Audio(); audio.preload = "none";
  const peaks = r.peaks?.length ? r.peaks : Array(48).fill(30);
  let w = waveform(peaks, 0);
  const waveBox = h("div.vm-wave", w);
  const pos = h("small.muted", clock(r.duration || 0));
  const play = h("button.vm-play", { type: "button", "aria-label": "Play" }, "▶");
  const speeds = [1, 1.5, 2, 0.75];
  const speed = h("button.chip.small", { type: "button" }, "1×");
  speed.addEventListener("click", () => { const i = (speeds.indexOf(audio.playbackRate) + 1) % speeds.length; audio.playbackRate = speeds[i]; speed.textContent = `${speeds[i]}×`; });
  play.addEventListener("click", () => {
    if (!audio.src) audio.src = `/media/${r.file}`;
    if (audio.paused) { document.querySelectorAll("audio.vm-on").forEach((a) => a !== audio && a.pause()); audio.play().catch(fail); } else audio.pause();
  });
  audio.addEventListener("play", () => { play.textContent = "❚❚"; audio.classList.add("vm-on"); });
  audio.addEventListener("pause", () => { play.textContent = "▶"; });
  audio.addEventListener("ended", () => { play.textContent = "▶"; });
  audio.addEventListener("timeupdate", () => {
    const d = audio.duration && Number.isFinite(audio.duration) ? audio.duration : r.duration || 1;
    pos.textContent = `${clock(audio.currentTime)} / ${clock(d)}`;
    const nw = waveform(peaks, audio.currentTime / d); w.replaceWith(nw); w = nw;
  });
  waveBox.addEventListener("click", (e) => {
    const d = audio.duration && Number.isFinite(audio.duration) ? audio.duration : r.duration;
    if (!d) return; if (!audio.src) audio.src = `/media/${r.file}`;
    const box = waveBox.getBoundingClientRect(); audio.currentTime = ((e.clientX - box.left) / box.width) * d;
    if (audio.paused) audio.play().catch(() => {});
  });
  const star = h("button.icon-btn", { type: "button", "aria-label": r.starred ? "Unstar" : "Star", onclick: async () => { await saveItem("recording", r.id, { starred: !r.starred }).catch(fail); draw(); } }, r.starred ? "★" : "☆");
  const more = h("button.icon-btn", { type: "button", "aria-label": "More", onclick: () => memoMenu(r, draw) }, "⋯");
  return card({ cls: "vm-memo" },
    h("div.vm-head", h("div.grow", h("b.no-i18n", r.title || "Recording"), h("small.muted", `${dateLabel(tsDay(r.created_at))} · ${clock(r.duration || 0)}`)), star, more),
    h("div.vm-player", play, waveBox), h("div.row.between", pos, speed));
}

function memoMenu(r, draw) {
  sheet(r.title || "Recording", (close) => {
    const t = h("input.no-i18n", { value: r.title || "", maxlength: 80, "aria-label": "Title" });
    return h("div.stack", h("label.field", h("span", "Title"), t),
      h("button.btn", { type: "button", onclick: async () => { try { await saveItem("recording", r.id, { title: t.value.trim().slice(0, 80) }); close(); draw(); } catch (e) { fail(e); } } }, "Save title"),
      h("a.btn.ghost", { href: `/media/${r.file}`, download: `${(r.title || "recording").replace(/[^\w\- ]+/g, "")}.${r.file.split(".").pop()}` }, "Download"),
      h("button.btn.line", { type: "button", onclick: async () => { if (await confirmBox("Delete this recording?", { danger: true, ok: "Delete" })) { await removeItem("recording", r.id).catch(fail); close(); draw(); } } }, "Delete"));
  });
}
