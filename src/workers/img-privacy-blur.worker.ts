import type { WorkerResponse } from "@/lib/worker-types";

interface PrivacyBlurPayload {
  fileName: string;
  fileType: string;
  buffer: ArrayBuffer;
  region: "center" | "top" | "bottom" | "full";
  blockSize?: number; // 8..40
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PrivacyBlurPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { fileName, fileType, buffer, region = "center", blockSize = 18 } = event.data;
    workerScope.postMessage({ type: "progress", percent: 25, stage: "Pixelating sensitive region..." });

    const lower = fileName.toLowerCase();
    const mime =
      fileType === "image/jpeg" || lower.endsWith(".jpg") || lower.endsWith(".jpeg")
        ? "image/jpeg"
        : fileType === "image/webp" || lower.endsWith(".webp")
          ? "image/webp"
          : "image/png";
    const ext = mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : "png";

    const bitmap = await createImageBitmap(new Blob([buffer], { type: fileType || mime }), {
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

    const rx = region === "full" ? 0 : Math.round(w * 0.15);
    const rw = region === "full" ? w : Math.round(w * 0.7);
    const ry =
      region === "full"
        ? 0
        : region === "top"
          ? Math.round(h * 0.08)
          : region === "bottom"
            ? Math.round(h * 0.62)
            : Math.round(h * 0.35);
    const rh = region === "full" ? h : Math.round(h * 0.3);

    const safeBlock = Math.max(4, blockSize);
    const tinyW = Math.max(1, Math.round(rw / safeBlock));
    const tinyH = Math.max(1, Math.round(rh / safeBlock));
    const tiny = new OffscreenCanvas(tinyW, tinyH);
    const tCtx = tiny.getContext("2d");
    if (tCtx) {
      tCtx.imageSmoothingEnabled = true;
      tCtx.drawImage(canvas, rx, ry, rw, rh, 0, 0, tinyW, tinyH);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiny, 0, 0, tinyW, tinyH, rx, ry, rw, rh);
      ctx.imageSmoothingEnabled = true;
    }

    const outBlob = await canvas.convertToBlob({ type: mime, quality: 0.92 });
    const outBuf = await outBlob.arrayBuffer();
    const base = fileName.replace(/\.[^/.]+$/, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${base}-blurred.${ext}`,
        mimeType: mime,
        buffer: outBuf,
        meta: { region, pixelBlock: `${safeBlock}px` },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to blur image region.",
    });
  }
};
