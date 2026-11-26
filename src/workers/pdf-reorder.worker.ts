import { PDFDocument, degrees } from "pdf-lib";
import { toTransferableBuffer, type PdfPageInfo, type WorkerResponse } from "@/lib/worker-types";

export interface ReorderPageSpec {
  sourceIndex: number;
  rotateDeg: 0 | 90 | 180 | 270;
}

type PdfReorderPayload =
  | {
      action: "inspect";
      buffer: ArrayBuffer;
    }
  | {
      action: "process";
      fileName: string;
      buffer: ArrayBuffer;
      pages: ReorderPageSpec[];
    };

type ReorderWorkerMessage =
  | WorkerResponse
  | { type: "inspected"; pages: PdfPageInfo[] };

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PdfReorderPayload>) => void) | null;
  postMessage: (msg: ReorderWorkerMessage, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const payload = event.data;
    if (!payload.buffer || payload.buffer.byteLength === 0) {
      throw new Error("Drop a PDF file to reorder or rotate pages.");
    }

    if (payload.action === "inspect") {
      const srcPdf = await PDFDocument.load(payload.buffer);
      const pages: PdfPageInfo[] = srcPdf.getPages().map((page, idx) => {
        const { width, height } = page.getSize();
        return {
          sourceIndex: idx,
          width: Math.round(width),
          height: Math.round(height),
          baseRotation: page.getRotation().angle,
        };
      });
      workerScope.postMessage({ type: "inspected", pages });
      return;
    }

    const { fileName, buffer, pages } = payload;
    workerScope.postMessage({ type: "progress", percent: 20, stage: "Loading PDF pages..." });

    const srcPdf = await PDFDocument.load(buffer);
    const totalPages = srcPdf.getPageCount();
    const specs: ReorderPageSpec[] =
      pages && pages.length > 0
        ? pages
        : srcPdf.getPageIndices().map((sourceIndex) => ({ sourceIndex, rotateDeg: 0 }));

    if (specs.length === 0) {
      throw new Error("Keep at least one page in the output PDF.");
    }

    for (const spec of specs) {
      if (spec.sourceIndex < 0 || spec.sourceIndex >= totalPages) {
        throw new Error(`Page index ${spec.sourceIndex + 1} is out of range (1–${totalPages}).`);
      }
    }

    workerScope.postMessage({
      type: "progress",
      percent: 55,
      stage: `Reordering & rotating ${specs.length} page${specs.length === 1 ? "" : "s"}...`,
    });

    const outPdf = await PDFDocument.create();
    const copiedPages = await outPdf.copyPages(
      srcPdf,
      specs.map((s) => s.sourceIndex)
    );

    let rotatedCount = 0;
    copiedPages.forEach((page, idx) => {
      const addDeg = specs[idx].rotateDeg;
      if (addDeg !== 0) {
        const currentAngle = page.getRotation().angle;
        page.setRotation(degrees((currentAngle + addDeg) % 360));
        rotatedCount++;
      }
      outPdf.addPage(page);
    });

    workerScope.postMessage({ type: "progress", percent: 88, stage: "Saving reordered PDF..." });
    const outBytes = await outPdf.save();
    const outBuf = toTransferableBuffer(outBytes);
    const baseName = fileName.replace(/\.pdf$/i, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${baseName}-reordered.pdf`,
        mimeType: "application/pdf",
        buffer: outBuf,
        meta: {
          outputPages: copiedPages.length,
          sourcePages: totalPages,
          rotatedPages: rotatedCount,
        },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to reorder PDF.",
    });
  }
};

