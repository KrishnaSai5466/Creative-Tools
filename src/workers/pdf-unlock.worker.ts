import { decryptPDF, isEncrypted } from "@pdfsmaller/pdf-decrypt";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface PdfUnlockPayload {
  fileName: string;
  buffer: ArrayBuffer;
  password: string;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PdfUnlockPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, password } = event.data;
    if (!buffer || buffer.byteLength === 0) throw new Error("Drop a PDF file to unlock.");

    const inputBytes = new Uint8Array(buffer);
    workerScope.postMessage({ type: "progress", percent: 20, stage: "Inspecting PDF encryption dictionary..." });

    const info = await isEncrypted(inputBytes);
    if (!info.encrypted) {
      throw new Error("This PDF is not password-protected.");
    }
    if (!password) {
      throw new Error(`Enter the password to decrypt this ${info.algorithm ?? "protected"} PDF.`);
    }

    workerScope.postMessage({
      type: "progress",
      percent: 55,
      stage: `Decrypting ${info.algorithm ?? "PDF"} streams locally...`,
    });

    const decryptedBytes = await decryptPDF(inputBytes, password);
    const outBuf = toTransferableBuffer(decryptedBytes);
    const baseName = fileName.replace(/\.pdf$/i, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${baseName}-unlocked.pdf`,
        mimeType: "application/pdf",
        buffer: outBuf,
        meta: { decryptedFrom: info.algorithm ?? "Encrypted" },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to unlock PDF (check password).",
    });
  }
};
