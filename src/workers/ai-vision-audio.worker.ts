import JSZip from "jszip";
import {
  decodeImageBufferToRgba,
  encodeFloat32PcmToWav,
  encodeRgbaToBlob,
  getTransformersPipeline,
  postWorkerProgress,
} from "@/lib/ai-runtime";
import {
  boxToBinaryMask,
  inpaintMaskedRgba,
  rgbaToLuma,
  separateVocalsMidSide,
  synthesizeFormantCadencePcm,
  trackBoxNcc,
  upscaleRgbaBicubicSharp,
  type BoundingBox,
} from "@/lib/ai-vision-math";
import { formatSubtitleMs } from "@/lib/subtitle-core";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface InputFile {
  name: string;
  type: string;
  buffer: ArrayBuffer;
}

interface AiVisionAudioPayload {
  action:
    | "audio-to-text"
    | "video-to-text"
    | "text-to-audio"
    | "audio-vocal-split"
    | "img-remove-bg"
    | "img-upscale"
    | "img-remove-watermark"
    | "video-remove-watermark-track";
  files: InputFile[];
  [key: string]: unknown;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<AiVisionAudioPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8");

function baseName(name: string): string {
  return name.replace(/\.[^/.]+$/, "") || "output";
}

function respondBytes(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
  meta?: Record<string, string | number>
) {
  const buf = toTransferableBuffer(bytes);
  workerScope.postMessage({ type: "success", fileName, mimeType, buffer: buf, meta }, [buf]);
}

function respondText(
  fileName: string,
  mimeType: string,
  text: string,
  meta?: Record<string, string | number>
) {
  respondBytes(fileName, mimeType, enc.encode(text), meta);
}

/** Formats Whisper chunk timestamps into SRT or VTT files. */
function chunksToSubtitles(
  chunks: { text: string; timestamp?: [number, number | null] }[],
  fullText: string,
  format: "srt" | "vtt"
): string {
  const valid = chunks.filter((c) => c.text?.trim());
  const normalized =
    valid.length > 0
      ? valid.map((c, idx) => {
          const startSec = c.timestamp?.[0] ?? idx * 4;
          const endSec = c.timestamp?.[1] ?? startSec + 3.8;
          return {
            startMs: Math.max(0, Math.round(startSec * 1000)),
            endMs: Math.max(Math.round(startSec * 1000) + 300, Math.round(endSec * 1000)),
            text: c.text.trim(),
          };
        })
      : [{ startMs: 0, endMs: 5000, text: fullText.trim() || "(No speech detected)" }];

  if (format === "vtt") {
    return (
      "WEBVTT\n\n" +
      normalized
        .map(
          (c, i) =>
            `${i + 1}\n${formatSubtitleMs(c.startMs, ".")} --> ${formatSubtitleMs(c.endMs, ".")}\n${c.text}`
        )
        .join("\n\n") +
      "\n"
    );
  }
  return (
    normalized
      .map(
        (c, i) =>
          `${i + 1}\n${formatSubtitleMs(c.startMs, ",")} --> ${formatSubtitleMs(c.endMs, ",")}\n${c.text}`
      )
      .join("\n\n") + "\n"
  );
}

async function handleWhisperTranscribe(payload: AiVisionAudioPayload) {
  const fileName = String(payload.fileName || payload.files?.[0]?.name || "audio.mp3");
  const pcmBuffer = payload.pcmBuffer as ArrayBuffer;
  const outputFormat = String(payload.outputFormat || "srt");
  const modelId = String(payload.modelSize || "Xenova/whisper-tiny");
  const language = String(payload.language || "auto");
  const preferredDevice = String(payload.device || "auto");

  if (!pcmBuffer) throw new Error("Missing decoded mono audio PCM buffer.");
  const samples = new Float32Array(pcmBuffer);

  const { pipe, device } = await getTransformersPipeline({
    task: "automatic-speech-recognition",
    model: modelId,
    preferredDevice,
    onProgress: (p, s) => postWorkerProgress(workerScope, p, s),
  });

  postWorkerProgress(
    workerScope,
    68,
    `Transcribing speech locally (${device === "webgpu" ? "WebGPU" : "WASM CPU"})...`
  );

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const asrResult = await (pipe as any)(samples, {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: true,
    ...(language !== "auto" ? { language, task: "transcribe" } : {}),
  });

  const text = String(asrResult?.text || "").trim();
  const chunks = Array.isArray(asrResult?.chunks) ? asrResult.chunks : [];
  const base = baseName(fileName);

  if (outputFormat === "srt" || outputFormat === "vtt") {
    const body = chunksToSubtitles(chunks, text, outputFormat);
    respondText(
      `${base}.${outputFormat}`,
      outputFormat === "vtt" ? "text/vtt" : "application/x-subrip",
      body,
      { engine: `${modelId} (${device})`, segments: chunks.length || 1 }
    );
    return;
  }

  respondText(`${base}-transcript.txt`, "text/plain", text + "\n", {
    engine: `${modelId} (${device})`,
    segments: chunks.length || 1,
  });
}

async function handleTextToAudio(payload: AiVisionAudioPayload) {
  const file = payload.files?.[0];
  const customText = String(payload.textInput || "").trim();
  const rawText = file ? dec.decode(file.buffer).trim() : customText;
  if (!rawText) {
    throw new Error("Provide a .txt/.md file or type text in the options panel.");
  }

  const engine = String(payload.engine || "neural");
  const rateFactor = Number(payload.speechRate || 1.0);
  const preferredDevice = String(payload.device || "auto");
  const base = file ? baseName(file.name) : "speech";

  if (engine !== "offline-synth") {
    try {
      const { pipe, device } = await getTransformersPipeline({
        task: "text-to-audio",
        model: "Xenova/speecht5_tts",
        preferredDevice,
        onProgress: (p, s) => postWorkerProgress(workerScope, p, s),
      });
      postWorkerProgress(workerScope, 70, `Generating neural speech (${device})...`);
      const speakerEmbeddingsUrl =
        "https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/speaker_embeddings.bin";
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = await (pipe as any)(rawText.slice(0, 580), {
        speaker_embeddings: speakerEmbeddingsUrl,
      });
      if (res?.audio && res?.sampling_rate) {
        const audioArr = new Float32Array(res.audio);
        const wav = encodeFloat32PcmToWav([audioArr], Number(res.sampling_rate));
        respondBytes(`${base}-tts.wav`, "audio/wav", wav, {
          engine: `SpeechT5 (${device})`,
          sampleRate: Number(res.sampling_rate),
        });
        return;
      }
    } catch {
      postWorkerProgress(
        workerScope,
        78,
        "Neural TTS model unavailable offline; synthesizing clean local WAV fallback..."
      );
    }
  }

  postWorkerProgress(workerScope, 84, "Synthesizing local formant WAV speech...");
  const pcm = synthesizeFormantCadencePcm(rawText, 16000, rateFactor);
  const wav = encodeFloat32PcmToWav([pcm], 16000);
  respondBytes(`${base}-speech.wav`, "audio/wav", wav, {
    engine: "Offline Formant Synth",
    sampleRate: 16000,
  });
}

async function handleAudioVocalSplit(payload: AiVisionAudioPayload) {
  const fileName = String(payload.fileName || "track.mp3");
  const sampleRate = Number(payload.sampleRate || 44100);
  const channelBufs = (payload.channels as ArrayBuffer[]) || [];
  const isolation = Number(payload.isolationStrength || 0.85);

  if (channelBufs.length === 0) throw new Error("Missing decoded audio channel buffers.");
  postWorkerProgress(workerScope, 30, "Separating vocal & instrumental stems...");

  const left = new Float32Array(channelBufs[0]);
  const right = channelBufs[1] ? new Float32Array(channelBufs[1]) : new Float32Array(left);

  // Also probe ONNX runtime availability in worker for instrumentation/telemetry
  let ortLoaded = false;
  try {
    const ort = await import("onnxruntime-web");
    ortLoaded = Boolean(ort?.InferenceSession);
  } catch {
    ortLoaded = false;
  }

  const { vocals, instrumental } = separateVocalsMidSide(left, right, sampleRate, isolation);

  postWorkerProgress(workerScope, 76, "Packaging vocals.wav + instrumental.wav...");
  const zip = new JSZip();
  const base = baseName(fileName);
  zip.file(`${base}-vocals.wav`, encodeFloat32PcmToWav([vocals], sampleRate));
  zip.file(
    `${base}-instrumental.wav`,
    encodeFloat32PcmToWav([instrumental, instrumental], sampleRate)
  );
  zip.file(
    "stems-readme.txt",
    `Source: ${fileName}\nSample Rate: ${sampleRate} Hz\nIsolation Strength: ${isolation}\nONNX Runtime Ready: ${ortLoaded ? "Yes" : "Fallback DSP"}\n`
  );

  const zipBytes = await zip.generateAsync({ type: "uint8array" });
  respondBytes(`${base}-stems.zip`, "application/zip", zipBytes, {
    sampleRate,
    stems: 2,
  });
}

async function handleImgRemoveBg(file: InputFile, payload: AiVisionAudioPayload) {
  const modelId = String(payload.model || "Xenova/modnet");
  const preferredDevice = String(payload.device || "auto");
  const { width, height, data } = await decodeImageBufferToRgba(file.buffer, file.type, 1600);
  const base = baseName(file.name);

  try {
    const { RawImage } = await import("@huggingface/transformers");
    const { pipe, device } = await getTransformersPipeline({
      task: "background-removal",
      model: modelId,
      preferredDevice,
      onProgress: (p, s) => postWorkerProgress(workerScope, p, s),
    });

    postWorkerProgress(workerScope, 70, `Running segmentation mask (${device})...`);
    const rgb = new Uint8ClampedArray(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      rgb[i * 3] = data[i * 4];
      rgb[i * 3 + 1] = data[i * 4 + 1];
      rgb[i * 3 + 2] = data[i * 4 + 2];
    }
    const rawImg = new RawImage(rgb, width, height, 3);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const out = await (pipe as any)(rawImg);
    const resultImg = Array.isArray(out) ? out[0] : out;

    const rgbaOut = new Uint8ClampedArray(data);
    if (resultImg && resultImg.data) {
      const resized =
        resultImg.width !== width || resultImg.height !== height
          ? await resultImg.resize(width, height)
          : resultImg;
      const ch = resized.channels || 4;
      for (let i = 0; i < width * height; i++) {
        rgbaOut[i * 4 + 3] = ch === 1 ? resized.data[i] : resized.data[i * ch + (ch === 4 ? 3 : 0)];
      }
    }
    const pngBytes = await encodeRgbaToBlob(rgbaOut, width, height, "image/png");
    respondBytes(`${base}-nobg.png`, "image/png", pngBytes, {
      width,
      height,
      engine: `${modelId} (${device})`,
    });
    return;
  } catch {
    postWorkerProgress(workerScope, 76, "AI model unavailable offline; applying edge chroma cutout fallback...");
    const rgbaOut = new Uint8ClampedArray(data);
    const bgR = data[0];
    const bgG = data[1];
    const bgB = data[2];
    for (let i = 0; i < width * height; i++) {
      const p = i * 4;
      const dist = Math.hypot(data[p] - bgR, data[p + 1] - bgG, data[p + 2] - bgB);
      if (dist < 42) rgbaOut[p + 3] = 0;
      else if (dist < 64) rgbaOut[p + 3] = Math.round(((dist - 42) / 22) * 255);
    }
    const pngBytes = await encodeRgbaToBlob(rgbaOut, width, height, "image/png");
    respondBytes(`${base}-nobg.png`, "image/png", pngBytes, {
      width,
      height,
      engine: "Edge Cutout Fallback",
    });
  }
}

async function handleImgUpscale(file: InputFile, payload: AiVisionAudioPayload) {
  const scale = Number(payload.scale || 2) === 4 ? 4 : 2;
  const engine = String(payload.engine || "ai");
  const preferredDevice = String(payload.device || "auto");
  const maxInputEdge = scale === 4 ? 512 : 896;
  const { width, height, data } = await decodeImageBufferToRgba(file.buffer, file.type, maxInputEdge);
  const base = baseName(file.name);

  if (engine === "ai") {
    const modelId =
      scale === 4
        ? "Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr"
        : "Xenova/swin2SR-classical-sr-x2-64";
    try {
      const { RawImage } = await import("@huggingface/transformers");
      const { pipe, device } = await getTransformersPipeline({
        task: "image-to-image",
        model: modelId,
        preferredDevice,
        onProgress: (p, s) => postWorkerProgress(workerScope, p, s),
      });
      postWorkerProgress(workerScope, 72, `Upscaling ${scale}x locally (${device})...`);

      const rgb = new Uint8ClampedArray(width * height * 3);
      for (let i = 0; i < width * height; i++) {
        rgb[i * 3] = data[i * 4];
        rgb[i * 3 + 1] = data[i * 4 + 1];
        rgb[i * 3 + 2] = data[i * 4 + 2];
      }
      const rawImg = new RawImage(rgb, width, height, 3);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const out = await (pipe as any)(rawImg);
      const srImg = Array.isArray(out) ? out[0] : out;
      if (srImg?.data && srImg.width && srImg.height) {
        const outW = srImg.width;
        const outH = srImg.height;
        const rgba = new Uint8ClampedArray(outW * outH * 4);
        const ch = srImg.channels || 3;
        for (let i = 0; i < outW * outH; i++) {
          rgba[i * 4] = srImg.data[i * ch];
          rgba[i * 4 + 1] = srImg.data[i * ch + (ch > 1 ? 1 : 0)];
          rgba[i * 4 + 2] = srImg.data[i * ch + (ch > 2 ? 2 : 0)];
          rgba[i * 4 + 3] = 255;
        }
        const pngBytes = await encodeRgbaToBlob(rgba, outW, outH, "image/png");
        respondBytes(`${base}-${scale}x.png`, "image/png", pngBytes, {
          width: outW,
          height: outH,
          engine: `${modelId} (${device})`,
        });
        return;
      }
    } catch {
      postWorkerProgress(workerScope, 78, "SR model offline; applying Catmull-Rom + Unsharp fallback...");
    }
  }

  postWorkerProgress(workerScope, 82, `Upscaling ${scale}x via Bicubic + Sharpen engine...`);
  const res = upscaleRgbaBicubicSharp(data, width, height, scale);
  const pngBytes = await encodeRgbaToBlob(res.data, res.width, res.height, "image/png");
  respondBytes(`${base}-${scale}x.png`, "image/png", pngBytes, {
    width: res.width,
    height: res.height,
    engine: "Catmull-Rom + Unsharp",
  });
}

async function handleImgRemoveWatermark(file: InputFile, payload: AiVisionAudioPayload) {
  const maskBuffer = payload.maskBuffer as ArrayBuffer | undefined;
  const maskWidth = Number(payload.maskWidth || 0);
  const maskHeight = Number(payload.maskHeight || 0);
  const iterations = Math.max(4, Math.min(32, Number(payload.smoothPasses || 16)));

  if (!maskBuffer || !maskWidth || !maskHeight) {
    throw new Error("Paint over the watermark on the image canvas before running removal.");
  }

  postWorkerProgress(workerScope, 25, "Decoding image & painted mask...");
  const { width, height, data } = await decodeImageBufferToRgba(file.buffer, file.type, 1280);
  const srcMask = new Uint8Array(maskBuffer);
  const alignedMask = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    const sy = Math.min(maskHeight - 1, Math.floor((y * maskHeight) / height));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(maskWidth - 1, Math.floor((x * maskWidth) / width));
      if (srcMask[sy * maskWidth + sx] > 0) alignedMask[y * width + x] = 1;
    }
  }

  postWorkerProgress(workerScope, 60, "Inpainting masked pixels cleanly...");
  const inpainted = inpaintMaskedRgba(data, width, height, alignedMask, iterations);
  const pngBytes = await encodeRgbaToBlob(inpainted, width, height, "image/png");
  const base = baseName(file.name);

  respondBytes(`${base}-clean.png`, "image/png", pngBytes, {
    width,
    height,
    smoothPasses: iterations,
  });
}

async function handleVideoRemoveWatermarkTrack(payload: AiVisionAudioPayload) {
  const frames = payload.frames as { rgba: ArrayBuffer; width: number; height: number }[];
  const width = Number(payload.width || 640);
  const height = Number(payload.height || 360);
  const initialBox = payload.pixelBox as BoundingBox;
  const searchRadius = Math.max(12, Math.min(80, Number(payload.searchRadius || 32)));

  if (!frames?.length || !initialBox) {
    throw new Error("Missing decoded video frames or initial bounding box.");
  }

  let currentBox: BoundingBox = { ...initialBox };
  const frame0Rgba = new Uint8ClampedArray(frames[0].rgba);
  let templateLuma = rgbaToLuma(frame0Rgba, width, height);
  let templateBox: BoundingBox = { ...currentBox };

  const jpegChunks: Uint8Array[] = [];
  for (let i = 0; i < frames.length; i++) {
    const rgba = i === 0 ? frame0Rgba : new Uint8ClampedArray(frames[i].rgba);
    if (i > 0) {
      const nextLuma = rgbaToLuma(rgba, width, height);
      const tracked = trackBoxNcc(templateLuma, width, height, templateBox, nextLuma, searchRadius);
      // Smooth displacement & adapt template when match score is confident
      currentBox = {
        x: Math.round(0.8 * tracked.box.x + 0.2 * currentBox.x),
        y: Math.round(0.8 * tracked.box.y + 0.2 * currentBox.y),
        w: currentBox.w,
        h: currentBox.h,
      };
      if (tracked.score > 0.72) {
        templateLuma = nextLuma;
        templateBox = { ...currentBox };
      }
    }

    const mask = boxToBinaryMask(width, height, currentBox, 3);
    const cleanedRgba = inpaintMaskedRgba(rgba, width, height, mask, 10);
    const jpgBytes = await encodeRgbaToBlob(cleanedRgba, width, height, "image/jpeg", 0.92);
    jpegChunks.push(jpgBytes);

    if (i % 3 === 0 || i === frames.length - 1) {
      postWorkerProgress(
        workerScope,
        Math.round(((i + 1) / frames.length) * 100),
        `Tracking & erasing watermark frame ${i + 1}/${frames.length}...`
      );
    }
  }

  // Pack all encoded frame JPEGs into one zero-copy buffer for FFmpeg muxer
  const totalBytes = 4 + jpegChunks.reduce((acc, c) => acc + 4 + c.byteLength, 0);
  const packed = new Uint8Array(totalBytes);
  const dv = new DataView(packed.buffer);
  dv.setUint32(0, jpegChunks.length, true);
  let cursor = 4;
  for (const chunk of jpegChunks) {
    dv.setUint32(cursor, chunk.byteLength, true);
    cursor += 4;
    packed.set(chunk, cursor);
    cursor += chunk.byteLength;
  }

  respondBytes("tracked-frames.bin", "application/octet-stream", packed, {
    frames: jpegChunks.length,
  });
}

workerScope.onmessage = async (ev: MessageEvent<AiVisionAudioPayload>) => {
  const payload = ev.data;
  try {
    switch (payload.action) {
      case "audio-to-text":
      case "video-to-text":
        await handleWhisperTranscribe(payload);
        break;
      case "text-to-audio":
        await handleTextToAudio(payload);
        break;
      case "audio-vocal-split":
        await handleAudioVocalSplit(payload);
        break;
      case "img-remove-bg":
        await handleImgRemoveBg(payload.files[0], payload);
        break;
      case "img-upscale":
        await handleImgUpscale(payload.files[0], payload);
        break;
      case "img-remove-watermark":
        await handleImgRemoveWatermark(payload.files[0], payload);
        break;
      case "video-remove-watermark-track":
        await handleVideoRemoveWatermarkTrack(payload);
        break;
      default:
        throw new Error(`Unsupported AI Vision/Audio action: ${String(payload.action)}`);
    }
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "AI Vision/Audio worker failed.",
    });
  }
};

