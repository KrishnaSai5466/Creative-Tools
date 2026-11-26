import { PDFDocument } from "pdf-lib";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface CropPdfPayload {
  fileName: string;
  buffer: ArrayBuffer;
  topPt: number;
  rightPt: number;
  bottomPt: number;
  leftPt: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<CropPdfPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, topPt = 24, rightPt = 24, bottomPt = 24, leftPt = 24 } = event.data;
    if (topPt < 0 || rightPt < 0 || bottomPt < 0 || leftPt < 0) {
      throw new Error("Crop margins cannot be negative.");
    }

    workerScope.postMessage({ type: "progress", percent: 25, stage: "Reading PDF page boxes..." });
    const pdfDoc = await PDFDocument.load(buffer);
    const pages = pdfDoc.getPages();

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const box = page.getCropBox();
      const newW = box.width - leftPt - rightPt;
      const newH = box.height - topPt - bottomPt;
      if (newW < 20 || newH < 20) {
        throw new Error(`Crop margins exceed page ${i + 1} dimensions (${Math.round(box.width)}×${Math.round(box.height)} pt).`);
      }
      page.setCropBox(box.x + leftPt, box.y + bottomPt, newW, newH);
      page.setMediaBox(box.x + leftPt, box.y + bottomPt, newW, newH);
    }

    workerScope.postMessage({ type: "progress", percent: 88, stage: "Saving cropped PDF..." });
    const outBytes = await pdfDoc.save();
    const outBuf = toTransferableBuffer(outBytes);
    const baseName = fileName.replace(/\.pdf$/i, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${baseName}-cropped.pdf`,
        mimeType: "application/pdf",
        buffer: outBuf,
        meta: { pagesCropped: pages.length },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to crop PDF.",
    });
  }
};
