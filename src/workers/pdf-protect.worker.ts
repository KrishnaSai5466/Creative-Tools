import { encryptPDF } from "@pdfsmaller/pdf-encrypt";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface PdfProtectPayload {
  fileName: string;
  buffer: ArrayBuffer;
  userPassword: string;
  ownerPassword?: string;
  allowPrinting?: boolean;
  allowCopying?: boolean;
  allowModifying?: boolean;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PdfProtectPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const {
      fileName,
      buffer,
      userPassword,
      ownerPassword,
      allowPrinting = true,
      allowCopying = false,
      allowModifying = false,
    } = event.data;

    if (!buffer || buffer.byteLength === 0) {
      throw new Error("Drop a PDF file to password-protect.");
    }
    if (!userPassword || userPassword.trim().length === 0) {
      throw new Error("Enter a password to lock this PDF.");
    }

    workerScope.postMessage({
      type: "progress",
      percent: 25,
      stage: "Preparing PDF objects for AES-256 encryption...",
    });

    const inputBytes = new Uint8Array(buffer);

    workerScope.postMessage({
      type: "progress",
      percent: 55,
      stage: "Deriving keys & encrypting streams (AES-256)...",
    });

    const encryptedBytes = await encryptPDF(inputBytes, userPassword, {
      algorithm: "AES-256",
      ownerPassword: ownerPassword?.trim() ? ownerPassword.trim() : undefined,
      allowPrinting,
      allowHighQualityPrint: allowPrinting,
      allowCopying,
      allowExtraction: allowCopying,
      allowModifying,
      allowAnnotating: allowModifying,
      allowFillingForms: allowModifying,
      allowAssembly: allowModifying,
    });

    workerScope.postMessage({
      type: "progress",
      percent: 90,
      stage: "Finalising encrypted PDF...",
    });

    const outBuf = toTransferableBuffer(encryptedBytes);
    const baseName = fileName.replace(/\.pdf$/i, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${baseName}-protected.pdf`,
        mimeType: "application/pdf",
        buffer: outBuf,
        meta: {
          encryption: "AES-256",
          printing: allowPrinting ? "Allowed" : "Blocked",
          copying: allowCopying ? "Allowed" : "Blocked",
        },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to encrypt PDF.",
    });
  }
};

