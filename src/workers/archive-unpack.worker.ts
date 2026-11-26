import { BlobReader, Uint8ArrayWriter, ZipReader, configure, type FileEntry } from "@zip.js/zip.js";
import JSZip from "jszip";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

configure({ useWebWorkers: false });

interface ArchiveUnpackPayload {
  fileName: string;
  buffer: ArrayBuffer;
  password?: string;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ArchiveUnpackPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

function parseTarEntries(tarBytes: Uint8Array): { name: string; data: Uint8Array }[] {
  const entries: { name: string; data: Uint8Array }[] = [];
  let offset = 0;
  const dec = new TextDecoder();

  while (offset + 512 <= tarBytes.length) {
    const header = tarBytes.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;

    const nameRaw = dec.decode(header.subarray(0, 100)).replace(/\0.*$/, "");
    const sizeOctal = dec.decode(header.subarray(124, 136)).replace(/\0.*$/, "").trim();
    const typeFlag = String.fromCharCode(header[156] || 48);
    const size = parseInt(sizeOctal || "0", 8) || 0;
    offset += 512;

    if (typeFlag === "0" || typeFlag === "\0") {
      entries.push({ name: nameRaw, data: tarBytes.slice(offset, offset + size) });
    }
    offset += Math.ceil(size / 512) * 512;
  }
  return entries;
}

async function gunzip(buffer: ArrayBuffer): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream is not supported in this browser.");
  }
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
  const outBuf = await new Response(stream).arrayBuffer();
  return new Uint8Array(outBuf);
}

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, password } = event.data;
    const lower = fileName.toLowerCase();

    if (lower.endsWith(".rar") || lower.endsWith(".7z")) {
      throw new Error("RAR and 7z require libarchive WASM (coming soon). ZIP, TAR, TAR.GZ, and GZ are supported now.");
    }

    if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz") || lower.endsWith(".tar")) {
      workerScope.postMessage({ type: "progress", percent: 35, stage: "Decompressing TAR stream..." });
      const tarBytes = lower.endsWith(".tar") ? new Uint8Array(buffer) : await gunzip(buffer);
      const entries = parseTarEntries(tarBytes);
      if (entries.length === 0) throw new Error("No files found inside TAR archive.");

      if (entries.length === 1) {
        const outBuf = toTransferableBuffer(entries[0].data);
        const cleanName = entries[0].name.split("/").pop() || "extracted-file";
        workerScope.postMessage(
          {
            type: "success",
            fileName: cleanName,
            mimeType: "application/octet-stream",
            buffer: outBuf,
            meta: { entriesFound: 1 },
          },
          [outBuf]
        );
        return;
      }

      const zip = new JSZip();
      entries.forEach((e) => zip.file(e.name, e.data));
      const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
      const base = fileName.replace(/\.(tar\.gz|tgz|tar)$/i, "");
      workerScope.postMessage(
        {
          type: "success",
          fileName: `${base}-unpacked.zip`,
          mimeType: "application/zip",
          buffer: zipBuf,
          meta: { entriesExtracted: entries.length },
        },
        [zipBuf]
      );
      return;
    }

    if (lower.endsWith(".gz")) {
      workerScope.postMessage({ type: "progress", percent: 45, stage: "Decompressing GZIP stream..." });
      const raw = await gunzip(buffer);
      const outBuf = toTransferableBuffer(raw);
      const outName = fileName.replace(/\.gz$/i, "") || "unpacked-file";
      workerScope.postMessage(
        {
          type: "success",
          fileName: outName,
          mimeType: "application/octet-stream",
          buffer: outBuf,
        },
        [outBuf]
      );
      return;
    }

    // ZIP (supports AES/ZipCrypto password decryption via @zip.js/zip.js)
    workerScope.postMessage({ type: "progress", percent: 30, stage: "Reading ZIP entries..." });
    const reader = new ZipReader(new BlobReader(new Blob([buffer])), {
      password: password?.trim() ? password.trim() : undefined,
    });
    const entries = await reader.getEntries();
    const fileEntries = entries.filter((e): e is FileEntry => !e.directory);
    if (fileEntries.length === 0) {
      await reader.close();
      throw new Error("ZIP archive is empty.");
    }

    if (fileEntries.length === 1) {
      const entry = fileEntries[0];
      const data = await entry.getData(new Uint8ArrayWriter());
      await reader.close();
      const outBuf = toTransferableBuffer(data);
      const cleanName = entry.filename.split("/").pop() || "extracted-file";
      workerScope.postMessage(
        {
          type: "success",
          fileName: cleanName,
          mimeType: "application/octet-stream",
          buffer: outBuf,
          meta: { entriesExtracted: 1 },
        },
        [outBuf]
      );
      return;
    }

    const outZip = new JSZip();
    for (let i = 0; i < fileEntries.length; i++) {
      const entry = fileEntries[i];
      workerScope.postMessage({
        type: "progress",
        percent: 35 + Math.round(((i + 1) / fileEntries.length) * 55),
        stage: `Extracting ${entry.filename}...`,
      });
      const data = await entry.getData(new Uint8ArrayWriter());
      outZip.file(entry.filename, data);
    }
    await reader.close();

    const zipBuf = await outZip.generateAsync({ type: "arraybuffer" });
    const base = fileName.replace(/\.zip$/i, "");
    workerScope.postMessage(
      {
        type: "success",
        fileName: `${base}-extracted.zip`,
        mimeType: "application/zip",
        buffer: zipBuf,
        meta: { entriesExtracted: fileEntries.length },
      },
      [zipBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to unpack archive.",
    });
  }
};
