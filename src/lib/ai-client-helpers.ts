import { decodeWavPcm16 } from "@/lib/ai-runtime";
import type { BoundingBox } from "@/lib/ai-vision-math";
import type { WorkerResult } from "@/hooks/useToolWorker";

export interface MonoAudioTransfer {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
}

export interface TrackedVideoFramesInput {
  frames: { rgba: ArrayBuffer; width: number; height: number }[];
  width: number;
  height: number;
  fps: number;
  durationSec: number;
}

/**
 * Extracts 16 kHz mono Float32Array PCM from an audio or video file cleanly on the client.
 * Tries native Web AudioContext + OfflineAudioContext first, falling back to lazy FFmpeg
 * for containers that browser AudioContext cannot decode (e.g. MKV / AC-3).
 */
export async function extractMono16kPcm(
  file: File,
  onProgress?: (percent: number, stage: string) => void
): Promise<MonoAudioTransfer> {
  onProgress?.(6, "Decoding audio stream to 16 kHz mono PCM...");
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

  if (AudioCtx) {
    const ctx = new AudioCtx();
    try {
      const raw = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(raw);
      const targetSr = 16000;
      const targetLen = Math.max(1, Math.ceil(decoded.duration * targetSr));
      const offline = new OfflineAudioContext(1, targetLen, targetSr);
      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.connect(offline.destination);
      src.start(0);
      const rendered = await offline.startRendering();
      const mono = new Float32Array(rendered.getChannelData(0));
      return {
        samples: mono,
        sampleRate: targetSr,
        durationSec: decoded.duration,
      };
    } catch {
      // Fall through to FFmpeg extraction
    } finally {
      await ctx.close().catch(() => {});
    }
  }

  onProgress?.(10, "Extracting audio track via FFmpeg WASM...");
  const [{ FFmpeg }, { toBlobURL }] = await Promise.all([
    import("@ffmpeg/ffmpeg"),
    import("@ffmpeg/util"),
  ]);
  const ffmpeg = new FFmpeg();
  const origin = window.location.origin;
  const [coreURL, wasmURL] = await Promise.all([
    toBlobURL(`${origin}/ffmpeg/ffmpeg-core.js`, "text/javascript"),
    toBlobURL(`${origin}/ffmpeg/ffmpeg-core.wasm`, "application/wasm"),
  ]);
  await ffmpeg.load({ coreURL, wasmURL });
  const ext = (file.name.split(".").pop() || "mp4").toLowerCase();
  const inName = `input.${ext}`;
  const outName = "mono16k.wav";
  await ffmpeg.writeFile(inName, new Uint8Array(await file.arrayBuffer()));
  const code = await ffmpeg.exec([
    "-i",
    inName,
    "-vn",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-c:a",
    "pcm_s16le",
    outName,
  ]);
  if (code !== 0) {
    throw new Error("Could not extract an audio stream from this file.");
  }
  const wavData = await ffmpeg.readFile(outName);
  const bytes =
    typeof wavData === "string" ? new TextEncoder().encode(wavData) : wavData;
  await ffmpeg.deleteFile(inName).catch(() => {});
  await ffmpeg.deleteFile(outName).catch(() => {});
  const { samples, sampleRate } = decodeWavPcm16(bytes);
  return {
    samples,
    sampleRate,
    durationSec: samples.length / sampleRate,
  };
}

/**
 * Uses browser built-in Chrome Summarizer / Translator APIs when available so capable
 * browsers need zero extra model downloads. Returns null when unavailable.
 */
export async function tryBrowserBuiltinLanguageAi(params: {
  mode: "summarize" | "translate";
  text: string;
  targetLang: string;
  sourceLang?: string;
}): Promise<string | null> {
  try {
    const g = globalThis as unknown as {
      Summarizer?: {
        availability?: () => Promise<string>;
        create?: (opts?: Record<string, unknown>) => Promise<{
          summarize: (text: string) => Promise<string>;
          destroy?: () => void;
        }>;
      };
      Translator?: {
        availability?: (opts: { sourceLanguage: string; targetLanguage: string }) => Promise<string>;
        create?: (opts: { sourceLanguage: string; targetLanguage: string }) => Promise<{
          translate: (text: string) => Promise<string>;
          destroy?: () => void;
        }>;
      };
    };

    if (params.mode === "summarize" && g.Summarizer?.create) {
      const avail = g.Summarizer.availability
        ? await g.Summarizer.availability()
        : "available";
      if (avail === "available" || avail === "readily") {
        const inst = await g.Summarizer.create({ type: "key-points", length: "medium" });
        try {
          const out = await inst.summarize(params.text.slice(0, 24000));
          if (out?.trim()) return out;
        } finally {
          inst.destroy?.();
        }
      }
    }

    if (params.mode === "translate" && g.Translator?.create) {
      const srcLang = params.sourceLang || "en";
      const avail = g.Translator.availability
        ? await g.Translator.availability({
            sourceLanguage: srcLang,
            targetLanguage: params.targetLang,
          })
        : "available";
      if (avail === "available" || avail === "readily") {
        const inst = await g.Translator.create({
          sourceLanguage: srcLang,
          targetLanguage: params.targetLang,
        });
        try {
          const out = await inst.translate(params.text);
          if (out?.trim()) return out;
        } finally {
          inst.destroy?.();
        }
      }
    }
  } catch {
    // Clean fallback to HuggingFace Transformers pipeline inside worker
  }
  return null;
}

/**
 * Client-side video frame sampler + worker NCC tracker/inpainter + FFmpeg audio-preserving muxer
 * for `video-remove-watermark-track`. Includes strict frame/duration RAM guardrails.
 */
export async function runVideoWatermarkTrackClient(
  file: File,
  normalizedBox: BoundingBox,
  options: {
    fps: number;
    maxSeconds: number;
    searchRadius: number;
  },
  setStage: (stage: string, progress: number) => void,
  registerAbort: (fn: () => void) => void
): Promise<WorkerResult> {
  let aborted = false;
  let activeWorker: Worker | null = null;
  registerAbort(() => {
    aborted = true;
    activeWorker?.terminate();
  });

  const targetFps = Math.max(5, Math.min(24, options.fps || 12));
  const maxSeconds = Math.max(2, Math.min(30, options.maxSeconds || 12));

  setStage("Decoding video frames for watermark tracking...", 8);
  const videoUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = videoUrl;

  const frames: { rgba: ArrayBuffer; width: number; height: number }[] = [];
  let width = 640;
  let height = 360;
  let clipDuration = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("Could not decode video file in browser."));
    });

    clipDuration = Math.min(
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : maxSeconds,
      maxSeconds
    );
    const maxEdge = 960;
    const rawW = video.videoWidth || 640;
    const rawH = video.videoHeight || 360;
    const scale = Math.max(rawW, rawH) > maxEdge ? maxEdge / Math.max(rawW, rawH) : 1;
    width = Math.max(16, Math.round((rawW * scale) / 2) * 2);
    height = Math.max(16, Math.round((rawH * scale) / 2) * 2);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas 2D context unavailable.");

    const frameCount = Math.max(2, Math.min(240, Math.round(clipDuration * targetFps)));
    for (let i = 0; i < frameCount; i++) {
      if (aborted) throw new Error("Processing aborted by user.");
      const t = Math.min(clipDuration - 0.001, (i / frameCount) * clipDuration);
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener("seeked", onSeeked);
          resolve();
        };
        video.addEventListener("seeked", onSeeked);
        video.currentTime = Math.max(0, t);
      });
      ctx.drawImage(video, 0, 0, width, height);
      const rgbaCopy = new Uint8ClampedArray(ctx.getImageData(0, 0, width, height).data);
      frames.push({ rgba: rgbaCopy.buffer, width, height });
      setStage(
        `Extracting video frames (${i + 1}/${frameCount})...`,
        8 + Math.round(((i + 1) / frameCount) * 26)
      );
    }
  } finally {
    URL.revokeObjectURL(videoUrl);
  }

  if (aborted) throw new Error("Processing aborted by user.");

  setStage("Tracking moving watermark & inpainting frames in worker...", 36);
  const inpaintedFrames = await new Promise<Uint8Array[]>((resolve, reject) => {
    const worker = new Worker(
      new URL("@/workers/ai-vision-audio.worker.ts", import.meta.url)
    );
    activeWorker = worker;
    worker.onmessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (msg.type === "progress") {
        const mapped = 36 + Math.round((Number(msg.percent || 0) / 100) * 34);
        setStage(msg.stage || "Tracking & inpainting frames...", mapped);
      } else if (msg.type === "success") {
        worker.terminate();
        activeWorker = null;
        // Worker packs cleaned JPEG frames or RGBA frames via transferable buffer; unpack header
        const view = new DataView(msg.buffer);
        const count = view.getUint32(0, true);
        const outFrames: Uint8Array[] = [];
        let cursor = 4;
        for (let i = 0; i < count; i++) {
          const byteLen = view.getUint32(cursor, true);
          cursor += 4;
          outFrames.push(new Uint8Array(msg.buffer, cursor, byteLen));
          cursor += byteLen;
        }
        resolve(outFrames);
      } else if (msg.type === "error") {
        worker.terminate();
        activeWorker = null;
        reject(new Error(msg.message || "Watermark tracking failed."));
      }
    };
    worker.onerror = () => {
      worker.terminate();
      activeWorker = null;
      reject(new Error("AI vision worker crashed during frame tracking."));
    };

    const pixelBox: BoundingBox = {
      x: Math.round(normalizedBox.x * width),
      y: Math.round(normalizedBox.y * height),
      w: Math.max(8, Math.round(normalizedBox.w * width)),
      h: Math.max(8, Math.round(normalizedBox.h * height)),
    };

    worker.postMessage(
      {
        action: "video-remove-watermark-track",
        files: [],
        frames,
        width,
        height,
        pixelBox,
        searchRadius: options.searchRadius,
      },
      frames.map((f) => f.rgba)
    );
  });

  if (aborted) throw new Error("Processing aborted by user.");

  setStage("Re-encoding cleaned video & copying original audio via FFmpeg...", 72);
  const [{ FFmpeg }, { toBlobURL }] = await Promise.all([
    import("@ffmpeg/ffmpeg"),
    import("@ffmpeg/util"),
  ]);
  const ffmpeg = new FFmpeg();
  const origin = window.location.origin;
  const [coreURL, wasmURL] = await Promise.all([
    toBlobURL(`${origin}/ffmpeg/ffmpeg-core.js`, "text/javascript"),
    toBlobURL(`${origin}/ffmpeg/ffmpeg-core.wasm`, "application/wasm"),
  ]);
  await ffmpeg.load({ coreURL, wasmURL });

  const ext = (file.name.split(".").pop() || "mp4").toLowerCase();
  const origName = `orig.${ext}`;
  await ffmpeg.writeFile(origName, new Uint8Array(await file.arrayBuffer()));

  for (let i = 0; i < inpaintedFrames.length; i++) {
    const padded = String(i + 1).padStart(5, "0");
    await ffmpeg.writeFile(`f_${padded}.jpg`, inpaintedFrames[i]);
  }

  setStage("Muxing final MP4 stream...", 88);
  const outName = "cleaned.mp4";
  try {
    const code = await ffmpeg.exec([
      "-framerate",
      String(targetFps),
      "-i",
      "f_%05d.jpg",
      "-i",
      origName,
      "-map",
      "0:v:0",
      "-map",
      "1:a?",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "copy",
      "-shortest",
      outName,
    ]);
    if (code !== 0) {
      throw new Error("FFmpeg failed to re-encode cleaned video frames.");
    }

    const outData = await ffmpeg.readFile(outName);
    const outBytes =
      typeof outData === "string" ? new TextEncoder().encode(outData) : outData;
    const blob = new Blob([new Uint8Array(outBytes)], { type: "video/mp4" });
    const base = file.name.replace(/\.[^/.]+$/, "") || "video";
    return {
      blob,
      url: URL.createObjectURL(blob),
      fileName: `${base}-clean.mp4`,
      meta: {
        framesProcessed: inpaintedFrames.length,
        fps: targetFps,
        resolution: `${width}x${height}`,
      },
    };
  } finally {
    await ffmpeg.deleteFile(origName).catch(() => {});
    await ffmpeg.deleteFile(outName).catch(() => {});
    for (let i = 0; i < inpaintedFrames.length; i++) {
      await ffmpeg.deleteFile(`f_${String(i + 1).padStart(5, "0")}.jpg`).catch(() => {});
    }
    ffmpeg.terminate();
  }
}
