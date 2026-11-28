import type { WorkerResult } from "@/hooks/useToolWorker";

export interface DecodedPcmTransfer {
  sampleRate: number;
  length: number;
  channels: ArrayBuffer[];
  transferables: ArrayBuffer[];
}

/**
 * Decodes compressed audio (MP3/M4A/OGG/WAV/FLAC) into zero-copy transferable PCM Float32Array buffers.
 */
export async function decodeAudioToTransferablePcm(file: File): Promise<DecodedPcmTransfer> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error("Web AudioContext is unavailable in this browser.");
  }
  const ctx = new AudioCtx();
  try {
    const rawBuf = await file.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(rawBuf);
    const channels: ArrayBuffer[] = [];
    for (let ch = 0; ch < audioBuf.numberOfChannels; ch++) {
      const sliceCopy = new Float32Array(audioBuf.getChannelData(ch));
      channels.push(sliceCopy.buffer);
    }
    return {
      sampleRate: audioBuf.sampleRate,
      length: audioBuf.length,
      channels,
      transferables: channels,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Captures a full-resolution frame from an HTML5 video element at `timeSec` locally in browser memory.
 */
export async function captureVideoFrameClient(
  file: File,
  timeSec: number,
  format: "png" | "jpeg"
): Promise<WorkerResult> {
  const videoUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = videoUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("Could not decode video file in browser."));
    });

    const targetTime = Math.max(0, Math.min(Number.isFinite(video.duration) ? video.duration : timeSec, timeSec));
    if (Math.abs(video.currentTime - targetTime) > 0.01) {
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener("seeked", onSeeked);
          resolve();
        };
        video.addEventListener("seeked", onSeeked);
        video.currentTime = targetTime;
      });
    } else if (video.readyState < 2) {
      await new Promise<void>((resolve) => {
        video.onloadeddata = () => resolve();
      });
    }

    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable.");
    ctx.drawImage(video, 0, 0, width, height);

    const mime = format === "jpeg" ? "image/jpeg" : "image/png";
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Frame capture failed."))), mime, 0.94)
    );
    const outUrl = URL.createObjectURL(blob);
    const base = file.name.replace(/\.[^/.]+$/, "");
    return {
      blob,
      url: outUrl,
      fileName: `${base}-frame-${targetTime.toFixed(2)}s.${format === "jpeg" ? "jpg" : "png"}`,
      meta: { width, height, timestampSec: targetTime.toFixed(2) },
    };
  } finally {
    URL.revokeObjectURL(videoUrl);
  }
}

/**
 * Records local screen or webcam video via MediaRecorder and returns a downloadable WebM/MP4 Blob.
 */
export async function recordScreenOrCameraClient(
  source: "screen" | "camera",
  includeAudio: boolean,
  durationLimitSec: number,
  onStage?: (stage: string, pct: number) => void,
  registerStop?: (stopFn: () => void) => void
): Promise<WorkerResult> {
  if (!navigator.mediaDevices) {
    throw new Error("MediaDevices API unavailable in this browser context.");
  }

  onStage?.("Waiting for local capture permission...", 12);
  const stream =
    source === "camera"
      ? await navigator.mediaDevices.getUserMedia({ video: true, audio: includeAudio })
      : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: includeAudio });

  const mimeCandidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];
  const selectedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? "video/webm";
  const recorder = new MediaRecorder(stream, { mimeType: selectedMime });
  const chunks: Blob[] = [];

  try {
    const resultBlob = await new Promise<Blob>((resolve, reject) => {
      let stopped = false;
      const finish = () => {
        if (stopped) return;
        stopped = true;
        if (recorder.state !== "inactive") recorder.stop();
      };
      registerStop?.(finish);

      const timer = window.setTimeout(finish, Math.max(2, durationLimitSec) * 1000);
      const startedAt = Date.now();
      const tick = window.setInterval(() => {
        const elapsed = (Date.now() - startedAt) / 1000;
        const pct = Math.min(92, Math.round(15 + (elapsed / Math.max(2, durationLimitSec)) * 77));
        onStage?.(`Recording locally (${Math.round(elapsed)}s / ${durationLimitSec}s max)...`, pct);
      }, 400);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onerror = () => {
        window.clearTimeout(timer);
        window.clearInterval(tick);
        reject(new Error("Local screen recording failed."));
      };
      recorder.onstop = () => {
        window.clearTimeout(timer);
        window.clearInterval(tick);
        resolve(new Blob(chunks, { type: selectedMime.split(";")[0] }));
      };

      stream.getVideoTracks().forEach((track) => {
        track.addEventListener("ended", finish, { once: true });
      });

      recorder.start(500);
      onStage?.("Recording locally — click Stop & Save or Stop Sharing when done.", 20);
    });

    const ext = selectedMime.includes("mp4") ? "mp4" : "webm";
    const outUrl = URL.createObjectURL(resultBlob);
    return {
      blob: resultBlob,
      url: outUrl,
      fileName: `creative-capture-${Date.now()}.${ext}`,
      meta: { source, mime: selectedMime.split(";")[0] },
    };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

/**
 * Rasterizes an uploaded SVG file to high-res PNG bytes on the main thread
 * because Chromium's Web Worker createImageBitmap does not decode image/svg+xml.
 */
export async function rasterizeSvgFileToPng(
  file: File,
  targetSize = 1024
): Promise<{ name: string; type: string; buffer: ArrayBuffer }> {
  const rawSvg = await file.text();
  const hasWidth = /<svg[^>]*\bwidth=/i.test(rawSvg);
  const patched = hasWidth
    ? rawSvg
    : rawSvg.replace(/<svg\b/i, `<svg width="${targetSize}" height="${targetSize}"`);
  const url = URL.createObjectURL(new Blob([patched], { type: "image/svg+xml" }));
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not rasterize SVG source image."));
      el.src = url;
    });
    const maxDim = Math.max(img.naturalWidth || targetSize, img.naturalHeight || targetSize, 64);
    const scale = targetSize / maxDim;
    const w = Math.max(32, Math.round((img.naturalWidth || targetSize) * scale));
    const h = Math.max(32, Math.round((img.naturalHeight || targetSize) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable.");
    ctx.drawImage(img, 0, 0, w, h);
    const pngBlob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("SVG PNG encode failed."))), "image/png")
    );
    return {
      name: file.name.replace(/\.svg$/i, ".png"),
      type: "image/png",
      buffer: await pngBlob.arrayBuffer(),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
