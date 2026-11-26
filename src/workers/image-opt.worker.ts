import JSZip from "jszip";
import type { WorkerResponse } from "@/lib/worker-types";

interface ImageOptPayload {
  files: { name: string; type: string; buffer: ArrayBuffer }[];
  outputFormat: "image/webp" | "image/jpeg" | "image/png";
  quality: number; // 0.1 to 1.0
  maxWidth?: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ImageOptPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const EXT_MAP: Record<ImageOptPayload["outputFormat"], string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

async function processOne(
  file: { name: string; type: string; buffer: ArrayBuffer },
  outputFormat: ImageOptPayload["outputFormat"],
  quality: number,
  maxWidth?: number
) {
  const inputBlob = new Blob([file.buffer], { type: file.type || "image/png" });
  const bitmap = await createImageBitmap(inputBlob);

  let targetW = bitmap.width;
  let targetH = bitmap.height;
  if (maxWidth && maxWidth > 0 && bitmap.width > maxWidth) {
    targetW = maxWidth;
    targetH = Math.round((bitmap.height * maxWidth) / bitmap.width);
  }

  const canvas = new OffscreenCanvas(targetW, targetH);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable.");

  if (outputFormat === "image/jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
  }
  ctx.drawImage(bitmap, 0, 0, targetW, targetH);
  bitmap.close();

  const outBlob = await canvas.convertToBlob({ type: outputFormat, quality });
  const base = file.name.replace(/\.[^/.]+$/, "");
  return {
    outName: `${base}.${EXT_MAP[outputFormat]}`,
    blob: outBlob,
    width: targetW,
    height: targetH,
    savedBytes: Math.max(0, file.buffer.byteLength - outBlob.size),
  };
}

workerScope.onmessage = async (event) => {
  try {
    const { files, outputFormat, quality, maxWidth } = event.data;
    if (!files?.length) throw new Error("Drop at least one image to process.");

    if (files.length === 1) {
      workerScope.postMessage({ type: "progress", percent: 45, stage: `Encoding ${files[0].name}...` });
      const res = await processOne(files[0], outputFormat, quality, maxWidth);
      const outBuf = await res.blob.arrayBuffer();
      workerScope.postMessage(
        {
          type: "success",
          fileName: res.outName,
          mimeType: outputFormat,
          buffer: outBuf,
          meta: {
            dimensions: `${res.width}x${res.height}`,
            savedKB: Math.round(res.savedBytes / 1024),
          },
        },
        [outBuf]
      );
      return;
    }

    const zip = new JSZip();
    let totalSaved = 0;
    for (let i = 0; i < files.length; i++) {
      workerScope.postMessage({
        type: "progress",
        percent: 10 + Math.round(((i + 1) / files.length) * 78),
        stage: `Optimising ${i + 1}/${files.length}: ${files[i].name}`,
      });
      const res = await processOne(files[i], outputFormat, quality, maxWidth);
      totalSaved += res.savedBytes;
      zip.file(res.outName, res.blob);
    }

    workerScope.postMessage({ type: "progress", percent: 92, stage: "Packing optimised images into ZIP..." });
    const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
    workerScope.postMessage(
      {
        type: "success",
        fileName: "optimised-images.zip",
        mimeType: "application/zip",
        buffer: zipBuf,
        meta: {
          imagesProcessed: files.length,
          savedKB: Math.round(totalSaved / 1024),
        },
      },
      [zipBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to optimise images.",
    });
  }
};
