import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface PageNumbersPayload {
  fileName: string;
  buffer: ArrayBuffer;
  position?: "bottom-center" | "bottom-right" | "top-right";
  format?: "number" | "x-of-n" | "page-x";
  startAt?: number;
  fontSize?: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PageNumbersPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const {
      fileName,
      buffer,
      position = "bottom-center",
      format = "x-of-n",
      startAt = 1,
      fontSize = 11,
    } = event.data;

    workerScope.postMessage({ type: "progress", percent: 20, stage: "Loading PDF pages..." });
    const pdfDoc = await PDFDocument.load(buffer);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const pages = pdfDoc.getPages();
    const total = pages.length;

    for (let i = 0; i < total; i++) {
      const page = pages[i];
      const { width, height } = page.getSize();
      const num = startAt + i;
      const label =
        format === "number"
          ? `${num}`
          : format === "page-x"
            ? `Page ${num}`
            : `${num} / ${startAt + total - 1}`;

      const textW = font.widthOfTextAtSize(label, fontSize);
      const margin = 28;
      let x = (width - textW) / 2;
      let y = 20;

      if (position === "bottom-right") {
        x = width - textW - margin;
        y = 20;
      } else if (position === "top-right") {
        x = width - textW - margin;
        y = height - margin;
      }

      page.drawText(label, {
        x,
        y,
        size: fontSize,
        font,
        color: rgb(0.25, 0.3, 0.38),
      });
    }

    workerScope.postMessage({ type: "progress", percent: 88, stage: "Saving numbered PDF..." });
    const outBytes = await pdfDoc.save();
    const outBuf = toTransferableBuffer(outBytes);
    const baseName = fileName.replace(/\.pdf$/i, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${baseName}-numbered.pdf`,
        mimeType: "application/pdf",
        buffer: outBuf,
        meta: { pagesNumbered: total },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to add page numbers.",
    });
  }
};
