import JSZip from "jszip";
import { openPdfDocument } from "@/lib/pdfjs-worker-init";
import type { WorkerResponse } from "@/lib/worker-types";

interface PdfToImagesPayload {
  fileName: string;
  buffer: ArrayBuffer;
  format?: "image/png" | "image/jpeg";
  scale?: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PdfToImagesPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, format = "image/png", scale = 1.5 } = event.data;
    workerScope.postMessage({ type: "progress", percent: 15, stage: "Loading PDF renderer..." });

    const { doc, destroy } = await openPdfDocument(buffer);
    const total = doc.numPages;
    const ext = format === "image/jpeg" ? "jpg" : "png";
    const base = fileName.replace(/\.pdf$/i, "");

    if (total === 1) {
      const page = await doc.getPage(1);
      const viewport = page.getViewport({ scale });
      const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvas: canvas as unknown as HTMLCanvasElement,
        canvasContext: ctx as unknown as CanvasRenderingContext2D,
        viewport,
      }).promise;

      const blob = await canvas.convertToBlob({ type: format, quality: 0.92 });
      const outBuf = await blob.arrayBuffer();
      await destroy();

      workerScope.postMessage(
        {
          type: "success",
          fileName: `${base}-page-1.${ext}`,
          mimeType: format,
          buffer: outBuf,
          meta: { pagesRendered: 1, dimensions: `${canvas.width}x${canvas.height}` },
        },
        [outBuf]
      );
      return;
    }

    const zip = new JSZip();
    for (let i = 1; i <= total; i++) {
      workerScope.postMessage({
        type: "progress",
        percent: 18 + Math.round((i / total) * 70),
        stage: `Rendering page ${i} of ${total}...`,
      });
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale });
      const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvas: canvas as unknown as HTMLCanvasElement,
        canvasContext: ctx as unknown as CanvasRenderingContext2D,
        viewport,
      }).promise;

      const blob = await canvas.convertToBlob({ type: format, quality: 0.92 });
      zip.file(`${base}_page_${String(i).padStart(3, "0")}.${ext}`, blob);
    }

    await destroy();
    workerScope.postMessage({ type: "progress", percent: 92, stage: "Packing page images into ZIP..." });
    const zipBuf = await zip.generateAsync({ type: "arraybuffer" });

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${base}-images.zip`,
        mimeType: "application/zip",
        buffer: zipBuf,
        meta: { pagesRendered: total, format: ext.toUpperCase() },
      },
      [zipBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to render PDF pages.",
    });
  }
};
