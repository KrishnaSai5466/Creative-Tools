import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface TextToPdfPayload {
  fileName: string;
  buffer: ArrayBuffer;
  isMarkdown?: boolean;
  fontSize?: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<TextToPdfPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "*")
    .replace(/\u2026/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ");
}

function wrapLine(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  if (!text) return [""];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, isMarkdown = false, fontSize = 11 } = event.data;
    workerScope.postMessage({ type: "progress", percent: 25, stage: "Parsing text layout..." });

    const rawText = new TextDecoder("utf-8").decode(buffer);
    const pdfDoc = await PDFDocument.create();
    const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const pageW = 595.28;
    const pageH = 841.89;
    const margin = 48;
    const maxWidth = pageW - margin * 2;

    let page = pdfDoc.addPage([pageW, pageH]);
    let cursorY = pageH - margin;

    const rawLines = rawText.replace(/\r\n/g, "\n").split("\n");

    for (const rawLine of rawLines) {
      let line = rawLine;
      let size = fontSize;
      let font = regularFont;
      let extraTop = 0;

      if (isMarkdown) {
        if (line.startsWith("# ")) {
          line = line.slice(2).trim();
          size = fontSize + 9;
          font = boldFont;
          extraTop = 8;
        } else if (line.startsWith("## ")) {
          line = line.slice(3).trim();
          size = fontSize + 5;
          font = boldFont;
          extraTop = 6;
        } else if (line.startsWith("### ")) {
          line = line.slice(4).trim();
          size = fontSize + 2;
          font = boldFont;
          extraTop = 4;
        } else if (/^\s*[-*]\s+/.test(line)) {
          line = "• " + line.replace(/^\s*[-*]\s+/, "");
        }
        line = line.replace(/\*\*(.*?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");
      }

      cursorY -= extraTop;
      const safe = sanitizeWinAnsi(line);
      const wrapped = wrapLine(safe, font, size, maxWidth);
      const lineHeight = size * 1.42;

      for (const part of wrapped) {
        if (cursorY - lineHeight < margin) {
          page = pdfDoc.addPage([pageW, pageH]);
          cursorY = pageH - margin;
        }
        if (part.length > 0) {
          page.drawText(part, {
            x: margin,
            y: cursorY - size,
            size,
            font,
            color: rgb(0.1, 0.14, 0.22),
          });
        }
        cursorY -= lineHeight;
      }
    }

    workerScope.postMessage({ type: "progress", percent: 88, stage: "Generating PDF..." });
    const bytes = await pdfDoc.save();
    const outBuf = toTransferableBuffer(bytes);
    const base = fileName.replace(/\.[^/.]+$/, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${base}.pdf`,
        mimeType: "application/pdf",
        buffer: outBuf,
        meta: { pages: pdfDoc.getPageCount(), lines: rawLines.length },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to render PDF from text.",
    });
  }
};
