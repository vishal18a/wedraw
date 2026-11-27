import { renderFrame, type AnimationProject } from "./animation";

export function supportedWebM() {
  if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement === "undefined" || !HTMLCanvasElement.prototype.captureStream) return "";
  return ["video/webm;codecs=vp8", "video/webm;codecs=vp9", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type) && document.createElement("video").canPlayType(type)) ?? "";
}

/** Real-time browser recording: excludes selection, guides and onion overlays. */
export async function exportWebM(project: AnimationProject, signal: AbortSignal, progress: (fraction: number) => void): Promise<Blob> {
  const mimeType = supportedWebM();
  if (!mimeType) throw new Error("This browser cannot encode WebM from a canvas.");
  const duration = project.frames.reduce((total, frame) => total + frame.hold * 1000 / project.fps, 0);
  if (duration > 60_000) throw new Error("WebM export is limited to 60 seconds to bound recording memory.");
  signal.throwIfAborted();
  const canvas = document.createElement("canvas"); canvas.width = project.size.width; canvas.height = project.size.height;
  const draw = (index: number) => {
    renderFrame(project.frames[index], project.size, canvas);
    const ctx = canvas.getContext("2d")!;
    ctx.save(); ctx.globalCompositeOperation = "destination-over"; ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore();
  };
  draw(0);
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  if (!track.requestFrame) { stream.getTracks().forEach((item) => item.stop()); throw new Error("This browser does not support manual canvas video frames."); }
  let recorder: MediaRecorder;
  try { recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 }); }
  catch (error) { stream.getTracks().forEach((track) => track.stop()); canvas.width = canvas.height = 1; throw error; }
  const chunks: Blob[] = [];
  let bytes = 0;
  let fail: (reason: unknown) => void = () => {};
  const done = new Promise<Blob>((resolve, reject) => {
    fail = reject;
    recorder.ondataavailable = (event) => {
      if (event.data.size) { chunks.push(event.data); bytes += event.data.size; }
      if (bytes > 64 * 1024 * 1024) { reject(new Error("Recording exceeded the 64 MB export limit.")); if (recorder.state !== "inactive") recorder.stop(); }
    };
    recorder.onerror = () => reject(new Error("The browser video encoder failed."));
    recorder.onstop = () => {
      if (signal.aborted) reject(new DOMException("Export cancelled.", "AbortError"));
      else if (!bytes) reject(new Error("The browser produced an empty video."));
      else resolve(new Blob(chunks, { type: mimeType }));
    };
  });
  void done.catch(() => {});
  const abort = () => { fail(new DOMException("Export cancelled.", "AbortError")); if (recorder.state !== "inactive") recorder.stop(); };
  signal.addEventListener("abort", abort, { once: true });
  const wait = (milliseconds: number) => new Promise<void>((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); reject(new DOMException("Export cancelled.", "AbortError")); };
    const timer = window.setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve(); }, milliseconds);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    const started = new Promise<void>((resolve) => { recorder.onstart = () => resolve(); });
    recorder.start(100); await started;
    const start = performance.now(); let elapsed = 0;
    for (let index = 0; index < project.frames.length; index++) {
      signal.throwIfAborted();
      if (recorder.state === "inactive") throw new Error("The recording stopped unexpectedly.");
      draw(index); track.requestFrame(); elapsed += project.frames[index].hold * 1000 / project.fps;
      await wait(Math.max(0, start + elapsed - performance.now())); progress(elapsed / duration);
    }
    draw(project.frames.length - 1); track.requestFrame();
    await wait(Math.max(50, 1000 / project.fps));
    recorder.stop(); const blob = await done;
    await validateWebM(blob, signal);
    return blob;
  } finally {
    signal.removeEventListener("abort", abort);
    if (recorder.state !== "inactive") recorder.stop();
    stream.getTracks().forEach((track) => track.stop()); canvas.width = canvas.height = 1;
  }
}

async function validateWebM(blob: Blob, signal: AbortSignal) {
  const video = document.createElement("video");
  const url = URL.createObjectURL(blob);
  try {
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => { clearTimeout(timer); signal.removeEventListener("abort", cancel); if (error) reject(error); else resolve(); };
      const cancel = () => finish(new DOMException("Export cancelled.", "AbortError"));
      const timer = window.setTimeout(() => finish(new Error("WebM playback validation timed out. Use GIF export in this browser.")), 3000);
      video.onloadeddata = () => finish();
      video.onerror = () => finish(new Error("This browser could not decode its WebM recording. Use GIF export instead."));
      signal.addEventListener("abort", cancel, { once: true });
      video.src = url;
    });
  } finally { video.onloadeddata = null; video.onerror = null; video.removeAttribute("src"); video.load(); URL.revokeObjectURL(url); }
}
