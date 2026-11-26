import type { WorkerResponse } from "@/lib/worker-types";

interface SignaturePayload {
  fileName: string;
  fileType: string;
  buffer: ArrayBuffer;
  threshold?: number; // 150..245
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<SignaturePayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { fileName, fileType, buffer, threshold = 205 } = event.data;
    workerScope.postMessage({ type: "progress", percent: 25, stage: "Analysing signature strokes..." });

    const bitmap = await createImageBitmap(new Blob([buffer], { type: fileType || "image/png" }), {
      imageOrientation: "from-image",
    });

    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      throw new Error("OffscreenCanvas 2D context unavailable.");
    }

    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imgData.data;
    const featherLow = Math.max(0, threshold - 30);

    workerScope.postMessage({ type: "progress", percent: 60, stage: "Removing paper background..." });
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;

      if (luma >= threshold) {
        data[i + 3] = 0;
      } else if (luma > featherLow) {
        const factor = (threshold - luma) / (threshold - featherLow);
        data[i + 3] = Math.round(data[i + 3] * factor);
      }
    }

    ctx.putImageData(imgData, 0, 0);
    workerScope.postMessage({ type: "progress", percent: 90, stage: "Encoding transparent PNG..." });

    const outBlob = await canvas.convertToBlob({ type: "image/png" });
    const outBuf = await outBlob.arrayBuffer();
    const base = fileName.replace(/\.[^/.]+$/, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${base}-signature.png`,
        mimeType: "image/png",
        buffer: outBuf,
        meta: { dimensions: `${canvas.width}x${canvas.height}` },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to extract transparent signature.",
    });
  }
};
