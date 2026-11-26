import { PDFDocument } from "pdf-lib";
import { parsePageRange } from "@/lib/pdf-range";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface RemovePagesPayload {
  fileName: string;
  buffer: ArrayBuffer;
  pagesToRemove: string;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<RemovePagesPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, pagesToRemove } = event.data;
    workerScope.postMessage({ type: "progress", percent: 20, stage: "Loading PDF..." });

    const srcPdf = await PDFDocument.load(buffer);
    const totalPages = srcPdf.getPageCount();
    const removeSet = new Set(parsePageRange(pagesToRemove || "", totalPages));

    if (removeSet.size === 0) {
      throw new Error(`Specify valid page numbers to delete (1–${totalPages}, e.g. "2, 4-5").`);
    }

    const keepIndices = srcPdf.getPageIndices().filter((idx) => !removeSet.has(idx));
    if (keepIndices.length === 0) {
      throw new Error("Cannot delete every page — at least one page must remain.");
    }

    workerScope.postMessage({
      type: "progress",
      percent: 60,
      stage: `Keeping ${keepIndices.length} of ${totalPages} pages...`,
    });

    const outPdf = await PDFDocument.create();
    const copied = await outPdf.copyPages(srcPdf, keepIndices);
    copied.forEach((p) => outPdf.addPage(p));

    const outBytes = await outPdf.save();
    const outBuf = toTransferableBuffer(outBytes);
    const baseName = fileName.replace(/\.pdf$/i, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${baseName}-trimmed.pdf`,
        mimeType: "application/pdf",
        buffer: outBuf,
        meta: { removed: removeSet.size, remainingPages: keepIndices.length },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to remove PDF pages.",
    });
  }
};
