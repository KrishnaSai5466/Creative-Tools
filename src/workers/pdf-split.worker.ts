import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";
import { parsePageRange } from "@/lib/pdf-range";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface SplitPayload {
  fileName: string;
  buffer: ArrayBuffer;
  mode: "range" | "burst";
  pageRange?: string; // e.g. "1-3, 5"
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<SplitPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, mode, pageRange } = event.data;
    workerScope.postMessage({ type: "progress", percent: 15, stage: "Loading PDF structure..." });

    const srcPdf = await PDFDocument.load(buffer);
    const totalPages = srcPdf.getPageCount();
    const baseName = fileName.replace(/\.pdf$/i, "");

    if (mode === "burst") {
      const zip = new JSZip();
      for (let i = 0; i < totalPages; i++) {
        workerScope.postMessage({
          type: "progress",
          percent: 20 + Math.round(((i + 1) / totalPages) * 68),
          stage: `Extracting page ${i + 1} of ${totalPages}...`,
        });
        const single = await PDFDocument.create();
        const [copied] = await single.copyPages(srcPdf, [i]);
        single.addPage(copied);
        const bytes = await single.save();
        zip.file(`${baseName}_page_${String(i + 1).padStart(3, "0")}.pdf`, bytes);
      }
      workerScope.postMessage({ type: "progress", percent: 92, stage: "Packing pages into ZIP..." });
      const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
      workerScope.postMessage(
        {
          type: "success",
          fileName: `${baseName}-split-pages.zip`,
          mimeType: "application/zip",
          buffer: zipBuf,
          meta: { pagesExtracted: totalPages },
        },
        [zipBuf]
      );
      return;
    }

    const selected = parsePageRange(pageRange || `1-${Math.min(1, totalPages)}`, totalPages);
    if (selected.length === 0) {
      throw new Error(`Invalid page range. This PDF has ${totalPages} pages.`);
    }

    workerScope.postMessage({ type: "progress", percent: 60, stage: `Extracting ${selected.length} selected pages...` });
    const outPdf = await PDFDocument.create();
    const copied = await outPdf.copyPages(srcPdf, selected);
    copied.forEach((p) => outPdf.addPage(p));

    const outBytes = await outPdf.save();
    const outBuf = toTransferableBuffer(outBytes);

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${baseName}-extracted.pdf`,
        mimeType: "application/pdf",
        buffer: outBuf,
        meta: { pagesExtracted: selected.length, sourcePages: totalPages },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to split PDF.",
    });
  }
};
