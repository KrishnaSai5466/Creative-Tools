export type WorkerProgressMsg = {
  type: "progress";
  percent: number;
  stage: string;
};

export type WorkerSuccessMsg = {
  type: "success";
  fileName: string;
  mimeType: string;
  buffer: ArrayBuffer;
  meta?: Record<string, string | number>;
};

export type WorkerErrorMsg = {
  type: "error";
  message: string;
};

export type WorkerResponse =
  | WorkerProgressMsg
  | WorkerSuccessMsg
  | WorkerErrorMsg;

export interface PdfPageInfo {
  sourceIndex: number;
  width: number;
  height: number;
  baseRotation: number;
}

/**
 * Return a standalone, transferable ArrayBuffer backed by the bytes of a Uint8Array.
 * Avoids SharedArrayBuffer typing/transfer issues in TypeScript 5.7+ and Web Workers.
 */
export function toTransferableBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
