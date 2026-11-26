import type { WorkerResponse } from "@/lib/worker-types";

interface ExamPhotoPayload {
  fileName: string;
  fileType: string;
  buffer: ArrayBuffer;
  targetWidth: number;
  targetHeight: number;
  maxKB: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ExamPhotoPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const {
      fileName,
      fileType,
      buffer,
      targetWidth = 200,
      targetHeight = 230,
      maxKB = 50,
    } = event.data;

    if (targetWidth < 32 || targetHeight < 32) throw new Error("Target dimensions must be at least 32px.");
    if (maxKB < 5) throw new Error("Target size cap must be at least 5 KB.");

    workerScope.postMessage({ type: "progress", percent: 25, stage: "Cropping to portal aspect ratio..." });
    const bitmap = await createImageBitmap(new Blob([buffer], { type: fileType || "image/jpeg" }), {
      imageOrientation: "from-image",
    });

    const canvas = new OffscreenCanvas(targetWidth, targetHeight);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      throw new Error("OffscreenCanvas 2D context unavailable.");
    }

    // Cover-crop centered
    const srcRatio = bitmap.width / bitmap.height;
    const dstRatio = targetWidth / targetHeight;
    let sx = 0;
    let sy = 0;
    let sw = bitmap.width;
    let sh = bitmap.height;
    if (srcRatio > dstRatio) {
      sw = Math.round(bitmap.height * dstRatio);
      sx = Math.round((bitmap.width - sw) / 2);
    } else if (srcRatio < dstRatio) {
      sh = Math.round(bitmap.width / dstRatio);
      sy = Math.round((bitmap.height - sh) / 2);
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
    bitmap.close();

    workerScope.postMessage({
      type: "progress",
      percent: 60,
      stage: `Optimising JPEG under ${maxKB} KB cap...`,
    });

    const maxBytes = maxKB * 1024;
    let low = 0.1;
    let high = 0.96;
    let bestBlob = await canvas.convertToBlob({ type: "image/jpeg", quality: high });

    if (bestBlob.size > maxBytes) {
      bestBlob = await canvas.convertToBlob({ type: "image/jpeg", quality: low });
      for (let iter = 0; iter < 8; iter++) {
        const mid = (low + high) / 2;
        const candidate = await canvas.convertToBlob({ type: "image/jpeg", quality: mid });
        if (candidate.size <= maxBytes) {
          bestBlob = candidate;
          low = mid;
        } else {
          high = mid;
        }
      }
    }

    const outBuf = await bestBlob.arrayBuffer();
    const base = fileName.replace(/\.[^/.]+$/, "");
    workerScope.postMessage(
      {
        type: "success",
        fileName: `${base}-${targetWidth}x${targetHeight}.jpg`,
        mimeType: "image/jpeg",
        buffer: outBuf,
        meta: {
          dimensions: `${targetWidth}x${targetHeight}`,
          finalKB: (bestBlob.size / 1024).toFixed(1),
          capKB: maxKB,
        },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to prepare exam/passport photo.",
    });
  }
};
