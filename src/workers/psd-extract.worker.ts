import { readPsd, type Layer } from "ag-psd";
import JSZip from "jszip";
import { initAgPsdWorker, pixelDataToImageData } from "@/lib/psd-utils";
import type { WorkerResponse } from "@/lib/worker-types";

initAgPsdWorker();

interface PsdPayload {
  fileName: string;
  buffer: ArrayBuffer;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PsdPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

function flattenLayers(layers: Layer[] = [], prefix = ""): { name: string; layer: Layer }[] {
  const flat: { name: string; layer: Layer }[] = [];
  layers.forEach((layer, idx) => {
    const safe = (layer.name || `layer-${idx + 1}`).replace(/[^\w\- ]+/g, "_").trim();
    const path = prefix ? `${prefix}/${safe}` : safe;
    if (layer.children?.length) {
      flat.push(...flattenLayers(layer.children, path));
    } else if (layer.imageData) {
      flat.push({ name: path, layer });
    }
  });
  return flat;
}

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer } = event.data;
    workerScope.postMessage({ type: "progress", percent: 15, stage: "Parsing Photoshop binary tree..." });

    const psd = readPsd(buffer, {
      useImageData: true,
      skipCompositeImageData: true,
      skipThumbnail: true,
    });

    const extractable = flattenLayers(psd.children);
    if (extractable.length === 0) {
      throw new Error("No raster pixel layers found in this PSD.");
    }

    const zip = new JSZip();
    for (let i = 0; i < extractable.length; i++) {
      const { name, layer } = extractable[i];
      const img = layer.imageData!;
      workerScope.postMessage({
        type: "progress",
        percent: 20 + Math.round(((i + 1) / extractable.length) * 68),
        stage: `Encoding layer ${i + 1}/${extractable.length}: ${name}`,
      });

      const canvas = new OffscreenCanvas(img.width, img.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;

      ctx.putImageData(pixelDataToImageData(img), 0, 0);
      const pngBlob = await canvas.convertToBlob({ type: "image/png" });
      zip.file(`${String(i + 1).padStart(2, "0")}_${name}.png`, pngBlob);
    }

    workerScope.postMessage({ type: "progress", percent: 92, stage: "Packing PNG layers into ZIP..." });
    const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
    const baseName = fileName.replace(/\.psd$/i, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${baseName}-layers.zip`,
        mimeType: "application/zip",
        buffer: zipBuf,
        meta: { layersExtracted: extractable.length, width: psd.width, height: psd.height },
      },
      [zipBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to unpack PSD.",
    });
  }
};
