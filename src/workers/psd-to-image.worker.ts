import { readPsd, type Layer } from "ag-psd";
import { initAgPsdWorker, pixelDataToImageData } from "@/lib/psd-utils";
import type { WorkerResponse } from "@/lib/worker-types";

initAgPsdWorker();

interface PsdFlattenPayload {
  fileName: string;
  buffer: ArrayBuffer;
  outputFormat?: "image/png" | "image/webp" | "image/jpeg";
  quality?: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PsdFlattenPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

function drawLayersRecursive(ctx: OffscreenCanvasRenderingContext2D, layers: Layer[] = []) {
  for (const layer of layers) {
    if (layer.hidden) continue;
    if (layer.children?.length) {
      drawLayersRecursive(ctx, layer.children);
    } else if (layer.imageData) {
      const imgData = pixelDataToImageData(layer.imageData);
      const layerCanvas = new OffscreenCanvas(imgData.width, imgData.height);
      const lCtx = layerCanvas.getContext("2d");
      if (!lCtx) continue;
      lCtx.putImageData(imgData, 0, 0);
      ctx.save();
      ctx.globalAlpha = layer.opacity ?? 1;
      ctx.drawImage(layerCanvas, layer.left ?? 0, layer.top ?? 0);
      ctx.restore();
    }
  }
}

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, outputFormat = "image/webp", quality = 0.92 } = event.data;
    workerScope.postMessage({ type: "progress", percent: 20, stage: "Decoding Photoshop composite..." });

    const psd = readPsd(buffer, {
      useImageData: true,
      skipCompositeImageData: false,
      skipThumbnail: true,
    });

    const canvas = new OffscreenCanvas(psd.width, psd.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable.");

    if (outputFormat === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, psd.width, psd.height);
    }

    if (psd.imageData) {
      const composite = pixelDataToImageData(psd.imageData);
      const temp = new OffscreenCanvas(composite.width, composite.height);
      const tCtx = temp.getContext("2d");
      if (tCtx) {
        tCtx.putImageData(composite, 0, 0);
        ctx.drawImage(temp, 0, 0);
      }
    } else if (psd.children?.length) {
      drawLayersRecursive(ctx, psd.children);
    } else {
      throw new Error("No composite or raster layers found in this PSD.");
    }

    workerScope.postMessage({ type: "progress", percent: 85, stage: "Encoding flattened image..." });
    const blob = await canvas.convertToBlob({ type: outputFormat, quality });
    const outBuf = await blob.arrayBuffer();
    const ext = outputFormat === "image/jpeg" ? "jpg" : outputFormat === "image/png" ? "png" : "webp";
    const base = fileName.replace(/\.psd$/i, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${base}.${ext}`,
        mimeType: outputFormat,
        buffer: outBuf,
        meta: { dimensions: `${psd.width}x${psd.height}` },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to flatten PSD.",
    });
  }
};
