import QRCode from "qrcode";
import jsQR from "jsqr";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface QrPayload {
  mode: "generate" | "decode";
  text?: string;
  outputFormat?: "svg" | "png";
  sizePx?: number;
  errorLevel?: "L" | "M" | "Q" | "H";
  file?: { name: string; type: string; buffer: ArrayBuffer };
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<QrPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const {
      mode,
      text = "",
      outputFormat = "svg",
      sizePx = 512,
      errorLevel = "M",
      file,
    } = event.data;

    if (mode === "decode") {
      if (!file) throw new Error("Drop a PNG, JPG, or WebP image containing a QR code to decode.");
      workerScope.postMessage({ type: "progress", percent: 35, stage: "Scanning image pixels for QR code..." });

      const bitmap = await createImageBitmap(new Blob([file.buffer], { type: file.type || "image/png" }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        bitmap.close();
        throw new Error("OffscreenCanvas 2D context unavailable.");
      }
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();

      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imgData.data, canvas.width, canvas.height);
      if (!decoded) {
        throw new Error("No QR code detected in this image. Ensure the QR code is clear and uncropped.");
      }

      const outBytes = new TextEncoder().encode(decoded.data + "\n");
      const outBuf = toTransferableBuffer(outBytes);
      const base = file.name.replace(/\.[^/.]+$/, "");

      workerScope.postMessage(
        {
          type: "success",
          fileName: `${base}-qr-decoded.txt`,
          mimeType: "text/plain",
          buffer: outBuf,
          meta: { decodedText: decoded.data },
        },
        [outBuf]
      );
      return;
    }

    // Generate mode
    const cleanText = text.trim();
    if (!cleanText) throw new Error("Enter text or a URL to encode as a QR code.");

    workerScope.postMessage({ type: "progress", percent: 45, stage: "Generating QR matrix..." });

    if (outputFormat === "svg") {
      const svg = await QRCode.toString(cleanText, {
        type: "svg",
        errorCorrectionLevel: errorLevel,
        margin: 2,
        width: sizePx,
      });
      const outBuf = toTransferableBuffer(new TextEncoder().encode(svg));
      workerScope.postMessage(
        {
          type: "success",
          fileName: "qrcode.svg",
          mimeType: "image/svg+xml",
          buffer: outBuf,
          meta: { format: "SVG", errorCorrection: errorLevel },
        },
        [outBuf]
      );
      return;
    }

    const qr = QRCode.create(cleanText, { errorCorrectionLevel: errorLevel });
    const count = qr.modules.size;
    const quiet = 2;
    const total = count + quiet * 2;
    const cell = Math.max(4, Math.floor(sizePx / total));
    const dim = total * cell;

    const canvas = new OffscreenCanvas(dim, dim);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = "#0f172a";

    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.modules.get(r, c)) {
          ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
        }
      }
    }

    const blob = await canvas.convertToBlob({ type: "image/png" });
    const outBuf = await blob.arrayBuffer();
    workerScope.postMessage(
      {
        type: "success",
        fileName: "qrcode.png",
        mimeType: "image/png",
        buffer: outBuf,
        meta: { dimensions: `${dim}x${dim}`, errorCorrection: errorLevel },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "QR operation failed.",
    });
  }
};
