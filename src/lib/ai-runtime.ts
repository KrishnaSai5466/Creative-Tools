import type { WorkerResponse } from "@/lib/worker-types";

export type AiProgressEmitter = (percent: number, stage: string) => void;

export interface AiPipelineRunnerOptions {
  task: string;
  model: string;
  preferredDevice?: string;
  dtype?: string | Record<string, string>;
  onProgress?: AiProgressEmitter;
  stageLabel?: string;
}

/**
 * Probes WebGPU adapter availability inside a worker/browser context and
 * falls back cleanly to WASM CPU when WebGPU is absent or preferred.
 */
export async function detectBestAiDevice(preferred?: string): Promise<"webgpu" | "wasm"> {
  if (preferred === "wasm") return "wasm";
  try {
    const navGpu = (
      globalThis.navigator as unknown as {
        gpu?: { requestAdapter?: () => Promise<unknown | null> };
      }
    )?.gpu;
    if (navGpu && typeof navGpu.requestAdapter === "function") {
      const adapter = await navGpu.requestAdapter();
      if (adapter) return "webgpu";
    }
  } catch {
    // Ignore adapter probe errors and fall back to WASM CPU
  }
  return "wasm";
}

/**
 * Formats HuggingFace Transformers download progress events into clear UI progress updates.
 */
export function buildModelProgressCallback(
  emit: AiProgressEmitter,
  basePercent = 8,
  spanPercent = 52
) {
  const seenFiles = new Map<string, number>();
  return (info: {
    status?: string;
    file?: string;
    progress?: number;
    loaded?: number;
    total?: number;
  }) => {
    const fileKey = info.file || "weights";
    if (typeof info.progress === "number" && Number.isFinite(info.progress)) {
      seenFiles.set(fileKey, Math.max(0, Math.min(100, info.progress)));
    } else if (info.total && info.total > 0 && typeof info.loaded === "number") {
      seenFiles.set(fileKey, Math.max(0, Math.min(100, (info.loaded / info.total) * 100)));
    } else if (info.status === "done" || info.status === "ready") {
      seenFiles.set(fileKey, 100);
    }
    const vals = [...seenFiles.values()];
    const avg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 12;
    const pct = Math.round(basePercent + (avg / 100) * spanPercent);
    const shortName = fileKey.split("/").pop() || "model";
    emit(
      Math.max(basePercent, Math.min(basePercent + spanPercent, pct)),
      `Downloading local model to browser cache (${shortName})...`
    );
  };
}

const pipelineCache = new Map<string, Promise<unknown>>();

/**
 * Lazily imports `@huggingface/transformers` inside the worker, caches the pipeline
 * by `(task, model, device)`, and automatically retries on `wasm` if WebGPU init fails.
 */
export async function getTransformersPipeline(opts: AiPipelineRunnerOptions) {
  const resolvedDevice = await detectBestAiDevice(opts.preferredDevice);
  const cacheKey = `${opts.task}::${opts.model}::${resolvedDevice}::${JSON.stringify(opts.dtype ?? "auto")}`;

  const createForDevice = async (device: "webgpu" | "wasm") => {
    const tf = await import("@huggingface/transformers");
    tf.env.allowLocalModels = false;
    tf.env.useBrowserCache = true;
    const progress_callback = opts.onProgress
      ? buildModelProgressCallback(opts.onProgress)
      : undefined;

    opts.onProgress?.(
      5,
      `Downloading local model to browser cache (${device === "webgpu" ? "WebGPU" : "WASM CPU"})...`
    );

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return await (tf.pipeline as any)(opts.task, opts.model, {
      device,
      ...(opts.dtype ? { dtype: opts.dtype } : {}),
      progress_callback,
    });
  };

  if (!pipelineCache.has(cacheKey)) {
    const p = createForDevice(resolvedDevice).catch(async (err) => {
      if (resolvedDevice === "webgpu") {
        opts.onProgress?.(
          8,
          "WebGPU unavailable for this model; falling back to WASM CPU..."
        );
        return createForDevice("wasm");
      }
      pipelineCache.delete(cacheKey);
      throw err;
    });
    pipelineCache.set(cacheKey, p);
  }

  const pipe = await pipelineCache.get(cacheKey)!;
  return { pipe, device: resolvedDevice };
}

/**
 * Decodes an image ArrayBuffer into an OffscreenCanvas + RGBA pixel buffer inside a worker.
 */
export async function decodeImageBufferToRgba(
  buffer: ArrayBuffer,
  mimeType = "image/png",
  maxEdge = 0
): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const blob = new Blob([buffer], { type: mimeType || "image/png" });
  const bitmap = await createImageBitmap(blob);
  try {
    let width = bitmap.width;
    let height = bitmap.height;
    if (maxEdge > 0 && Math.max(width, height) > maxEdge) {
      const scale = maxEdge / Math.max(width, height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable.");
    ctx.drawImage(bitmap, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    return { width, height, data: imgData.data };
  } finally {
    bitmap.close();
  }
}

/**
 * Encodes an RGBA pixel buffer to PNG or JPEG bytes inside a worker.
 */
export async function encodeRgbaToBlob(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  mimeType: "image/png" | "image/jpeg" | "image/webp" = "image/png",
  quality = 0.94
): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable.");
  const imageData = new ImageData(new Uint8ClampedArray(data), width, height);
  ctx.putImageData(imageData, 0, 0);
  const blob = await canvas.convertToBlob({ type: mimeType, quality });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Encodes mono or multi-channel Float32Array PCM buffers into a standard 16-bit RIFF WAV file.
 */
export function encodeFloat32PcmToWav(
  channels: Float32Array[],
  sampleRate: number
): Uint8Array {
  const numChannels = Math.max(1, channels.length);
  const frameCount = channels[0]?.length ?? 0;
  const bytesPerSample = 2;
  const dataBytes = frameCount * numChannels * bytesPerSample;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[offset + i] = s.charCodeAt(i);
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  let pos = 44;
  for (let i = 0; i < frameCount; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] ?? 0));
      view.setInt16(pos, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      pos += 2;
    }
  }
  return out;
}

/**
 * Reads a mono 16-bit PCM WAV buffer into normalized Float32Array samples.
 */
export function decodeWavPcm16(wavBytes: Uint8Array): {
  samples: Float32Array;
  sampleRate: number;
} {
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const sampleRate = view.getUint32(24, true) || 16000;
  const numChannels = Math.max(1, view.getUint16(22, true) || 1);
  let offset = 12;
  let dataOffset = 44;
  let dataLength = wavBytes.byteLength - 44;

  while (offset + 8 <= wavBytes.byteLength) {
    const id = String.fromCharCode(
      wavBytes[offset],
      wavBytes[offset + 1],
      wavBytes[offset + 2],
      wavBytes[offset + 3]
    );
    const chunkSize = view.getUint32(offset + 4, true);
    if (id === "data") {
      dataOffset = offset + 8;
      dataLength = Math.min(chunkSize, wavBytes.byteLength - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  const totalFrames = Math.floor(dataLength / (2 * numChannels));
  const samples = new Float32Array(totalFrames);
  for (let i = 0; i < totalFrames; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const idx = dataOffset + (i * numChannels + ch) * 2;
      sum += view.getInt16(idx, true) / 32768;
    }
    samples[i] = sum / numChannels;
  }
  return { samples, sampleRate };
}

export function postWorkerProgress(
  scope: { postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void },
  percent: number,
  stage: string
) {
  scope.postMessage({ type: "progress", percent: Math.max(0, Math.min(100, Math.round(percent))), stage });
}

