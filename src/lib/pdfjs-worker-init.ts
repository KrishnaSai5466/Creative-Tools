import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import * as pdfjsWorker from "pdfjs-dist/legacy/build/pdf.worker.mjs";

export { pdfjsLib };

export async function openPdfDocument(buffer: ArrayBuffer) {
  (globalThis as unknown as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;
  const task = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    disableFontFace: true,
    verbosity: 0,
  });
  const doc = await task.promise;
  return {
    doc,
    destroy: async () => {
      await doc.cleanup();
      await task.destroy();
    },
  };
}
