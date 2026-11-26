import JSZip from "jszip";
import type { WorkerResponse } from "@/lib/worker-types";

interface ImgWatermarkPayload {
  files: { name: string; type: string; buffer: ArrayBuffer }[];
  text: string;
  mode?: "corner" | "tiled";
  opacity?: number;
  fontSize?: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ImgWatermarkPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

function resolveMime(file: { name: string; type: string }): { mime: "image/jpeg" | "image/webp" | "image/png"; ext: string } {
  const lower = file.name.toLowerCase();
  if (file.type === "image/jpeg" || lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return { mime: "image/jpeg", ext: "jpg" };
  if (file.type === "image/webp" || lower.endsWith(".webp")) return { mime: "image/webp", ext: "webp" };
  return { mime: "image/png", ext: "png" };
}

async function stampOne(file: { name: string; type: string; buffer: ArrayBuffer }, payload: ImgWatermarkPayload) {
  const { mime, ext } = resolveMime(file);
  const bitmap = await createImageBitmap(new Blob([file.buffer], { type: file.type || mime }), {
    imageOrientation: "from-image",
  });

  const w = bitmap.width;
  const h = bitmap.height;
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("OffscreenCanvas 2D context unavailable.");
  }

  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const text = (payload.text || "CREATIVE TOOLS").trim();
  const alpha = Math.max(0.08, Math.min(0.95, payload.opacity ?? 0.35));
  const scaledFont = Math.max(14, Math.round((Math.min(w, h) / 600) * (payload.fontSize ?? 32)));

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `700 ${scaledFont}px sans-serif`;
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  ctx.lineWidth = Math.max(1, scaledFont / 16);

  if (payload.mode === "tiled") {
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-0.45);
    const textW = ctx.measureText(text).width;
    const stepX = textW + scaledFont * 2.5;
    const stepY = scaledFont * 3.2;
    const span = Math.hypot(w, h);
    for (let y = -span; y <= span; y += stepY) {
      for (let x = -span; x <= span; x += stepX) {
        ctx.strokeText(text, x, y);
        ctx.fillText(text, x, y);
      }
    }
  } else {
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    const pad = Math.max(16, Math.round(scaledFont * 0.75));
    ctx.strokeText(text, w - pad, h - pad);
    ctx.fillText(text, w - pad, h - pad);
  }
  ctx.restore();

  const outBlob = await canvas.convertToBlob({ type: mime, quality: 0.92 });
  const base = file.name.replace(/\.[^/.]+$/, "");
  return { outName: `${base}-watermarked.${ext}`, mime, blob: outBlob };
}

workerScope.onmessage = async (event) => {
  try {
    const payload = event.data;
    if (!payload.files?.length) throw new Error("Drop at least one image to watermark.");
    if (!payload.text?.trim()) throw new Error("Enter watermark text.");

    if (payload.files.length === 1) {
      workerScope.postMessage({ type: "progress", percent: 50, stage: `Stamping ${payload.files[0].name}...` });
      const res = await stampOne(payload.files[0], payload);
      const outBuf = await res.blob.arrayBuffer();
      workerScope.postMessage(
        { type: "success", fileName: res.outName, mimeType: res.mime, buffer: outBuf },
        [outBuf]
      );
      return;
    }

    const zip = new JSZip();
    for (let i = 0; i < payload.files.length; i++) {
      workerScope.postMessage({
        type: "progress",
        percent: 10 + Math.round(((i + 1) / payload.files.length) * 78),
        stage: `Stamping ${i + 1}/${payload.files.length}: ${payload.files[i].name}`,
      });
      const res = await stampOne(payload.files[i], payload);
      zip.file(res.outName, res.blob);
    }
    const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
    workerScope.postMessage(
      {
        type: "success",
        fileName: "watermarked-images.zip",
        mimeType: "application/zip",
        buffer: zipBuf,
        meta: { imagesStamped: payload.files.length },
      },
      [zipBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to watermark image.",
    });
  }
};
