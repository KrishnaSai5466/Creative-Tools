import { PDFDocument } from "pdf-lib";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface PdfCompressPayload {
  fileName: string;
  buffer: ArrayBuffer;
  stripMetadata?: boolean;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PdfCompressPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, stripMetadata = true } = event.data;
    workerScope.postMessage({ type: "progress", percent: 25, stage: "Parsing PDF cross-reference & streams..." });

    const srcPdf = await PDFDocument.load(buffer, { updateMetadata: false });
    const outPdf = await PDFDocument.create({ updateMetadata: false });
    const pages = await outPdf.copyPages(srcPdf, srcPdf.getPageIndices());
    pages.forEach((p) => outPdf.addPage(p));

    if (!stripMetadata) {
      const title = srcPdf.getTitle();
      if (title) outPdf.setTitle(title);
      const author = srcPdf.getAuthor();
      if (author) outPdf.setAuthor(author);
    }

    workerScope.postMessage({ type: "progress", percent: 75, stage: "Packing PDF object streams..." });
    const outBytes = await outPdf.save({ useObjectStreams: true, objectsPerTick: 100 });

    const useOriginal = outBytes.byteLength >= buffer.byteLength;
    const finalBuf = useOriginal ? buffer.slice(0) : toTransferableBuffer(outBytes);
    const savedBytes = Math.max(0, buffer.byteLength - finalBuf.byteLength);
    const baseName = fileName.replace(/\.pdf$/i, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${baseName}-optimised.pdf`,
        mimeType: "application/pdf",
        buffer: finalBuf,
        meta: {
          pages: pages.length,
          savedKB: Math.round(savedBytes / 1024),
          note: useOriginal ? "Already stream-optimised" : "Object streams compacted",
        },
      },
      [finalBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to optimise PDF.",
    });
  }
};
