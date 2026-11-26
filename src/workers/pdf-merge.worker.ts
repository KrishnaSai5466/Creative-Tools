import { PDFDocument } from "pdf-lib";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface MergePayload {
  files: { name: string; buffer: ArrayBuffer }[];
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<MergePayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { files } = event.data;
    if (!files || files.length < 2) {
      throw new Error("Drop at least two PDF files to merge.");
    }

    const mergedPdf = await PDFDocument.create();
    let totalPages = 0;

    for (let i = 0; i < files.length; i++) {
      workerScope.postMessage({
        type: "progress",
        percent: Math.round(((i + 0.5) / files.length) * 85),
        stage: `Reading ${files[i].name} (${i + 1}/${files.length})...`,
      });

      const srcPdf = await PDFDocument.load(files[i].buffer);
      const copiedPages = await mergedPdf.copyPages(srcPdf, srcPdf.getPageIndices());
      copiedPages.forEach((p) => mergedPdf.addPage(p));
      totalPages += copiedPages.length;
    }

    workerScope.postMessage({ type: "progress", percent: 92, stage: "Packing final PDF..." });
    const bytes = await mergedPdf.save();
    const outBuffer = toTransferableBuffer(bytes);

    workerScope.postMessage(
      {
        type: "success",
        fileName: "merged-document.pdf",
        mimeType: "application/pdf",
        buffer: outBuffer,
        meta: { pages: totalPages, filesMerged: files.length },
      },
      [outBuffer]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to merge PDFs.",
    });
  }
};
