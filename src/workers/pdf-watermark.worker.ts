import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface WatermarkPayload {
  fileName: string;
  buffer: ArrayBuffer;
  text: string;
  opacity?: number; // 0.05 to 0.9
  fontSize?: number;
  angle?: number;
  colorHex?: string;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<WatermarkPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

function hexToRgb(hex: string) {
  const clean = hex.replace("#", "");
  const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, "$1$1") : clean, 16);
  if (Number.isNaN(num)) return rgb(0.45, 0.45, 0.45);
  return rgb(((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255);
}

workerScope.onmessage = async (event) => {
  try {
    const {
      fileName,
      buffer,
      text,
      opacity = 0.25,
      fontSize = 42,
      angle = -35,
      colorHex = "#64748B",
    } = event.data;

    const cleanText = (text || "").trim();
    if (!cleanText) throw new Error("Enter watermark text to stamp onto the PDF.");

    workerScope.postMessage({ type: "progress", percent: 20, stage: "Loading PDF pages..." });
    const pdfDoc = await PDFDocument.load(buffer);
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const color = hexToRgb(colorHex);
    const pages = pdfDoc.getPages();

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const { width, height } = page.getSize();
      const textWidth = font.widthOfTextAtSize(cleanText, fontSize);
      const rad = (angle * Math.PI) / 180;
      const x = width / 2 - (textWidth / 2) * Math.cos(rad);
      const y = height / 2 - (textWidth / 2) * Math.sin(rad);

      page.drawText(cleanText, {
        x,
        y,
        size: fontSize,
        font,
        color,
        opacity: Math.max(0.05, Math.min(0.95, opacity)),
        rotate: degrees(angle),
      });

      if (i % 5 === 0 || i === pages.length - 1) {
        workerScope.postMessage({
          type: "progress",
          percent: 25 + Math.round(((i + 1) / pages.length) * 60),
          stage: `Stamping page ${i + 1}/${pages.length}...`,
        });
      }
    }

    workerScope.postMessage({ type: "progress", percent: 90, stage: "Saving watermarked PDF..." });
    const outBytes = await pdfDoc.save();
    const outBuf = toTransferableBuffer(outBytes);
    const baseName = fileName.replace(/\.pdf$/i, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${baseName}-watermarked.pdf`,
        mimeType: "application/pdf",
        buffer: outBuf,
        meta: { pagesStamped: pages.length },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to watermark PDF.",
    });
  }
};
