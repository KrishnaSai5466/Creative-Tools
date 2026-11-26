import { BlobWriter, Uint8ArrayReader, ZipWriter, configure } from "@zip.js/zip.js";
import type { WorkerResponse } from "@/lib/worker-types";

configure({ useWebWorkers: false });

interface ArchiveCreatePayload {
  files: { name: string; buffer: ArrayBuffer }[];
  archiveName?: string;
  password?: string;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ArchiveCreatePayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { files, archiveName = "creative-tools-bundle", password } = event.data;
    if (!files?.length) throw new Error("Drop at least one file to pack into a ZIP.");

    const writer = new BlobWriter("application/zip");
    const zipWriter = new ZipWriter(writer, {
      password: password?.trim() ? password.trim() : undefined,
      encryptionStrength: password?.trim() ? 3 : undefined, // AES-256
    });

    const seen = new Map<string, number>();
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const count = seen.get(f.name) ?? 0;
      seen.set(f.name, count + 1);
      const safeName = count === 0 ? f.name : `${count}_${f.name}`;

      workerScope.postMessage({
        type: "progress",
        percent: 15 + Math.round(((i + 1) / files.length) * 70),
        stage: `Packing ${safeName} (${i + 1}/${files.length})...`,
      });

      await zipWriter.add(safeName, new Uint8ArrayReader(new Uint8Array(f.buffer)));
    }

    workerScope.postMessage({ type: "progress", percent: 92, stage: "Finalising ZIP archive..." });
    const zipBlob = await zipWriter.close();
    const outBuf = await zipBlob.arrayBuffer();
    const cleanArchiveName = archiveName.replace(/\.zip$/i, "").trim() || "archive";

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${cleanArchiveName}.zip`,
        mimeType: "application/zip",
        buffer: outBuf,
        meta: {
          filesPacked: files.length,
          encryption: password?.trim() ? "AES-256 ZIP" : "Standard ZIP",
        },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to create ZIP archive.",
    });
  }
};
