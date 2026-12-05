// ui/camera — the app's camera: a full-screen viewfinder that takes a photo or records a
// video, with front/back flip. Used by Story and by the remote shutter's recording helpers.
//   const file = await cameraCapture({ video: true });   // File, or null if closed
import { h, toast } from "../core.js";
import { backLayer } from "../ui/shell/history.js";

/** The best recording type this browser offers ("" if none). */
export const recType = () => ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
  .find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || "";
export const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

/** Record from a stream: returns { stop(): Promise<Blob> }. */
export function recorder(stream) {
  const type = recType(), chunks = [];
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
  const done = new Promise((ok) => { rec.onstop = () => ok(new Blob(chunks, { type: (rec.mimeType || type || "video/webm").split(";")[0] })); });
  rec.start(1000);
  return { stop: () => { try { rec.state !== "inactive" && rec.stop(); } catch {} return done; } };
}

/** A photo of what a <video> shows, as a JPEG blob. */
export function snapshot(video) {
  const c = document.createElement("canvas");
  c.width = video.videoWidth; c.height = video.videoHeight;
  c.getContext("2d").drawImage(video, 0, 0);
  return new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.92));
}

/** Full-screen camera. Resolves a File (photo or video), or null when closed. */
export function cameraCapture({ video: allowVideo = true, maxSeconds = 60 } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) { toast("This browser can't open the camera. Choose a file instead."); return Promise.resolve(null); }
  return new Promise((resolve) => {
    let stream = null, facing = "environment", mode = "photo", rec = null, recAt = 0, tick = 0, stopAt = 0, finished = false;
    const view = h("video.cam-view", { autoplay: true, playsinline: true, muted: true });
    const timer = h("div.cam-timer", { hidden: true });
    const shutter = h("button.cam-shutter", { type: "button", "aria-label": "Take photo" });
    const modeBtns = h("div.cam-modes", { role: "radiogroup", "aria-label": "Photo or video" });
    const flip = h("button.cam-icon", { type: "button", "aria-label": "Switch camera" }, "⟲");
    const closeBtn = h("button.cam-icon.cam-x", { type: "button", "aria-label": "Close camera" }, "✕");
    const box = h("div.cam", { role: "dialog", "aria-modal": "true", "aria-label": "Camera" }, view, timer, closeBtn,
      h("div.cam-bar", modeBtns, h("div.cam-row", h("span.cam-spacer"), shutter, flip)));
    const release = backLayer(() => finish(null, true));
    const prevFocus = document.activeElement;

    const open = async () => {
      stream?.getTracks().forEach((t) => t.stop());
      const v = { facingMode: facing, width: { ideal: 1920 } };
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: v, audio: allowVideo })
          .catch((e) => (allowVideo && e.name !== "NotAllowedError" ? navigator.mediaDevices.getUserMedia({ video: v }) : Promise.reject(e)));
      } catch (e) { toast(e.name === "NotAllowedError" ? "Allow the camera to take a photo or video" : "Couldn't open the camera"); return finish(null); }
      if (finished) { stream.getTracks().forEach((t) => t.stop()); return; }
      view.srcObject = stream;
      view.classList.toggle("mirror", facing === "user");
    };
    const paint = () => {
      modeBtns.replaceChildren(...(allowVideo ? [["photo", "Photo"], ["video", "Video"]] : [["photo", "Photo"]]).map(([k, l]) =>
        h("button" + (mode === k ? ".on" : ""), { type: "button", role: "radio", "aria-checked": String(mode === k), disabled: !!rec, onclick: () => { mode = k; paint(); } }, l)));
      shutter.className = "cam-shutter" + (mode === "video" ? " video" : "") + (rec ? " rec" : "");
      shutter.setAttribute("aria-label", mode === "video" ? (rec ? "Stop recording" : "Start recording") : "Take photo");
      flip.disabled = !!rec;
    };
    const finish = async (file, fromBack) => {
      if (finished) return;
      finished = true;
      clearInterval(tick); clearTimeout(stopAt);
      stream?.getTracks().forEach((t) => t.stop());
      box.remove(); document.removeEventListener("keydown", onKey);
      if (fromBack !== true) release();
      prevFocus?.focus?.();
      resolve(file);
    };
    const stopRec = async () => {
      const r = rec; rec = null;
      clearInterval(tick); clearTimeout(stopAt); timer.hidden = true;
      const blob = await r.stop();
      if (!blob.size) { toast("Nothing was recorded"); paint(); return; }
      finish(new File([blob], `video-${Date.now()}.${blob.type.includes("mp4") ? "mp4" : "webm"}`, { type: blob.type }));
    };
    shutter.addEventListener("click", async () => {
      if (!stream) return;
      if (mode === "photo") {
        const blob = await snapshot(view);
        if (blob) finish(new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" }));
        return;
      }
      if (rec) return stopRec();
      if (!window.MediaRecorder) return toast("This browser can't record video");
      rec = recorder(stream); recAt = Date.now();
      timer.hidden = false;
      const t = () => { timer.textContent = `● ${clock(Date.now() - recAt)} / ${clock(maxSeconds * 1000)}`; };
      t(); tick = setInterval(t, 500);
      stopAt = setTimeout(stopRec, maxSeconds * 1000);
      paint();
    });
    flip.addEventListener("click", () => { facing = facing === "user" ? "environment" : "user"; open(); });
    closeBtn.addEventListener("click", () => finish(null));
    const onKey = (e) => { if (e.key === "Escape") finish(null); };
    document.addEventListener("keydown", onKey);
    document.body.append(box);
    paint(); open(); shutter.focus();
  });
}
