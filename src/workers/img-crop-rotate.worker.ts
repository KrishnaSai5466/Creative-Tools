import type { WorkerResponse } from "@/lib/worker-types";

interface CropRotatePayload {
  fileName: string;
  fileType: string;
  buffer: ArrayBuffer;
  rotateDeg: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  aspectRatio: "original" | "1:1" | "16:9" | "9:16" | "4:3" | "4:5";
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<CropRotatePayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const ASPECT_MAP: Record<Exclude<CropRotatePayload["aspectRatio"], "original">, number> = {
  "1:1": 1,
  "16:9": 16 / 9,
  "9:16": 9 / 16,
  "4:3": 4 / 3,
  "4:5": 4 / 5,
};

workerScope.onmessage = async (event) => {
  try {
    const { fileName, fileType, buffer, rotateDeg, flipH, flipV, aspectRatio } = event.data;
    workerScope.postMessage({ type: "progress", percent: 25, stage: "Decoding image..." });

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

    // Step 1: Rotate & Flip
    const swapDims = rotateDeg === 90 || rotateDeg === 270;
    const rotW = swapDims ? bitmap.height : bitmap.width;
    const rotH = swapDims ? bitmap.width : bitmap.height;

    const rotCanvas = new OffscreenCanvas(rotW, rotH);
    const rCtx = rotCanvas.getContext("2d");
    if (!rCtx) {
      bitmap.close();
      throw new Error("OffscreenCanvas 2D context unavailable.");
    }

    rCtx.translate(rotW / 2, rotH / 2);
    rCtx.rotate((rotateDeg * Math.PI) / 180);
    rCtx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    rCtx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
    bitmap.close();

    // Step 2: Center Aspect Crop if requested
    let cropX = 0;
    let cropY = 0;
    let cropW = rotW;
    let cropH = rotH;
    if (aspectRatio !== "original") {
      const targetRatio = ASPECT_MAP[aspectRatio];
      const currentRatio = rotW / rotH;
      if (currentRatio > targetRatio) {
        cropW = Math.round(rotH * targetRatio);
        cropX = Math.round((rotW - cropW) / 2);
      } else if (currentRatio < targetRatio) {
        cropH = Math.round(rotW / targetRatio);
        cropY = Math.round((rotH - cropH) / 2);
      }
    }

    const outCanvas = new OffscreenCanvas(cropW, cropH);
    const oCtx = outCanvas.getContext("2d");
    if (!oCtx) throw new Error("OffscreenCanvas 2D context unavailable.");
    if (mime === "image/jpeg") {
      oCtx.fillStyle = "#ffffff";
      oCtx.fillRect(0, 0, cropW, cropH);
    }
    oCtx.drawImage(rotCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

    workerScope.postMessage({ type: "progress", percent: 85, stage: "Encoding transformed image..." });
    const outBlob = await outCanvas.convertToBlob({ type: mime, quality: 0.92 });
    const outBuf = await outBlob.arrayBuffer();
    const base = fileName.replace(/\.[^/.]+$/, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${base}-edited.${ext}`,
        mimeType: mime,
        buffer: outBuf,
        meta: { dimensions: `${cropW}x${cropH}`, rotation: `${rotateDeg}°` },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to crop/rotate image.",
    });
  }
};
