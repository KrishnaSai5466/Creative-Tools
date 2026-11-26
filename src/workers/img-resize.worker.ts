import JSZip from "jszip";
import type { WorkerResponse } from "@/lib/worker-types";

interface ResizePayload {
  files: { name: string; type: string; buffer: ArrayBuffer }[];
  mode: "dimensions" | "percent";
  targetWidth?: number;
  targetHeight?: number;
  keepAspect?: boolean;
  scalePercent?: number;
  quality?: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ResizePayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

function resolveMime(file: { name: string; type: string }): { mime: "image/jpeg" | "image/webp" | "image/png"; ext: string } {
  const lower = file.name.toLowerCase();
  if (file.type === "image/jpeg" || lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (file.type === "image/webp" || lower.endsWith(".webp")) {
    return { mime: "image/webp", ext: "webp" };
  }
  return { mime: "image/png", ext: "png" };
}

async function resizeOne(
  file: { name: string; type: string; buffer: ArrayBuffer },
  payload: ResizePayload
) {
  const { mime, ext } = resolveMime(file);
  const blob = new Blob([file.buffer], { type: file.type || mime });
  const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });

  let outW = bitmap.width;
  let outH = bitmap.height;

  if (payload.mode === "percent") {
    const scale = Math.max(5, Math.min(400, payload.scalePercent ?? 50)) / 100;
    outW = Math.max(1, Math.round(bitmap.width * scale));
    outH = Math.max(1, Math.round(bitmap.height * scale));
  } else {
    const reqW = payload.targetWidth && payload.targetWidth > 0 ? payload.targetWidth : 0;
    const reqH = payload.targetHeight && payload.targetHeight > 0 ? payload.targetHeight : 0;
    if (reqW && reqH && !payload.keepAspect) {
      outW = reqW;
      outH = reqH;
    } else if (reqW) {
      outW = reqW;
      outH = Math.max(1, Math.round((bitmap.height * reqW) / bitmap.width));
    } else if (reqH) {
      outH = reqH;
      outW = Math.max(1, Math.round((bitmap.width * reqH) / bitmap.height));
    }
  }

  const canvas = new OffscreenCanvas(outW, outH);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("OffscreenCanvas 2D context unavailable.");
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (mime === "image/jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, outW, outH);
  }
  ctx.drawImage(bitmap, 0, 0, outW, outH);
  bitmap.close();

  const outBlob = await canvas.convertToBlob({ type: mime, quality: payload.quality ?? 0.9 });
  const base = file.name.replace(/\.[^/.]+$/, "");
  return {
    outName: `${base}-${outW}x${outH}.${ext}`,
    mime,
    blob: outBlob,
    dimensions: `${outW}x${outH}`,
    savedBytes: Math.max(0, file.buffer.byteLength - outBlob.size),
  };
}

workerScope.onmessage = async (event) => {
  try {
    const payload = event.data;
    if (!payload.files?.length) throw new Error("Drop at least one image to resize.");

    if (payload.files.length === 1) {
      workerScope.postMessage({ type: "progress", percent: 45, stage: `Resizing ${payload.files[0].name}...` });
      const res = await resizeOne(payload.files[0], payload);
      const outBuf = await res.blob.arrayBuffer();
      workerScope.postMessage(
        {
          type: "success",
          fileName: res.outName,
          mimeType: res.mime,
          buffer: outBuf,
          meta: { dimensions: res.dimensions, savedKB: Math.round(res.savedBytes / 1024) },
        },
        [outBuf]
      );
      return;
    }

    const zip = new JSZip();
    let totalSaved = 0;
    for (let i = 0; i < payload.files.length; i++) {
      workerScope.postMessage({
        type: "progress",
        percent: 10 + Math.round(((i + 1) / payload.files.length) * 78),
        stage: `Resizing ${i + 1}/${payload.files.length}: ${payload.files[i].name}`,
      });
      const res = await resizeOne(payload.files[i], payload);
      totalSaved += res.savedBytes;
      zip.file(res.outName, res.blob);
    }

    workerScope.postMessage({ type: "progress", percent: 92, stage: "Packing resized images into ZIP..." });
    const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
    workerScope.postMessage(
      {
        type: "success",
        fileName: "resized-images.zip",
        mimeType: "application/zip",
        buffer: zipBuf,
        meta: { imagesResized: payload.files.length, savedKB: Math.round(totalSaved / 1024) },
      },
      [zipBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to resize images.",
    });
  }
};
