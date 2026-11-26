import { PDFDocument } from "pdf-lib";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface ImagesToPdfPayload {
  files: { name: string; type: string; buffer: ArrayBuffer }[];
  pageMode?: "a4" | "fit";
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ImagesToPdfPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { files, pageMode = "a4" } = event.data;
    if (!files?.length) throw new Error("Drop at least one image to convert to PDF.");

    const pdfDoc = await PDFDocument.create();

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      workerScope.postMessage({
        type: "progress",
        percent: 10 + Math.round(((i + 0.5) / files.length) * 78),
        stage: `Embedding ${f.name} (${i + 1}/${files.length})...`,
      });

      const isPng = f.type === "image/png" || f.name.toLowerCase().endsWith(".png");
      const blob = new Blob([f.buffer], { type: f.type || (isPng ? "image/png" : "image/jpeg") });
      const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });

      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        bitmap.close();
        throw new Error("OffscreenCanvas 2D context unavailable.");
      }
      if (!isPng) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, bitmap.width, bitmap.height);
      }
      ctx.drawImage(bitmap, 0, 0);
      const imgW = bitmap.width;
      const imgH = bitmap.height;
      bitmap.close();

      const outMime = isPng ? "image/png" : "image/jpeg";
      const encodedBlob = await canvas.convertToBlob({ type: outMime, quality: 0.92 });
      const encodedBytes = new Uint8Array(await encodedBlob.arrayBuffer());
      const embedded = isPng ? await pdfDoc.embedPng(encodedBytes) : await pdfDoc.embedJpg(encodedBytes);

      if (pageMode === "fit") {
        const page = pdfDoc.addPage([imgW, imgH]);
        page.drawImage(embedded, { x: 0, y: 0, width: imgW, height: imgH });
      } else {
        const a4W = 595.28;
        const a4H = 841.89;
        const margin = 28;
        const maxW = a4W - margin * 2;
        const maxH = a4H - margin * 2;
        const scale = Math.min(maxW / imgW, maxH / imgH);
        const drawW = imgW * scale;
        const drawH = imgH * scale;
        const page = pdfDoc.addPage([a4W, a4H]);
        page.drawImage(embedded, {
          x: (a4W - drawW) / 2,
          y: (a4H - drawH) / 2,
          width: drawW,
          height: drawH,
        });
      }
    }

    workerScope.postMessage({ type: "progress", percent: 92, stage: "Packing PDF document..." });
    const bytes = await pdfDoc.save();
    const outBuf = toTransferableBuffer(bytes);
    const base = files[0].name.replace(/\.[^/.]+$/, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: files.length === 1 ? `${base}.pdf` : "images-bundle.pdf",
        mimeType: "application/pdf",
        buffer: outBuf,
        meta: { pages: files.length, layout: pageMode.toUpperCase() },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to convert images to PDF.",
    });
  }
};
