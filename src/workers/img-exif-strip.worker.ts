import JSZip from "jszip";
import type { WorkerResponse } from "@/lib/worker-types";

interface ExifStripPayload {
  files: { name: string; type: string; buffer: ArrayBuffer }[];
  quality?: number; // 0.5 to 1.0 for lossy formats (JPEG/WebP)
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ExifStripPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

type OutputMime = "image/jpeg" | "image/png" | "image/webp";

function resolveOutputFormat(file: { name: string; type: string }): { mime: OutputMime; ext: string } {
  const lower = file.name.toLowerCase();
  if (file.type === "image/jpeg" || lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (file.type === "image/webp" || lower.endsWith(".webp")) {
    return { mime: "image/webp", ext: "webp" };
  }
  return { mime: "image/png", ext: "png" };
}

function countMetadataChunks(buffer: ArrayBuffer): number {
  const bytes = new Uint8Array(buffer);
  let count = 0;

  // JPEG: scan marker segments until SOS (0xFFDA)
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 3 < bytes.length) {
      if (bytes[i] !== 0xff) break;
      const marker = bytes[i + 1];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
      if (segLen < 2) break;
      // APP1 (EXIF/XMP), APP2 (ICC), APP12/APP13 (IPTC/Photoshop), COM (Comment)
      if (marker === 0xe1 || marker === 0xe2 || marker === 0xec || marker === 0xed || marker === 0xfe) {
        count++;
      }
      i += 2 + segLen;
    }
    return count;
  }

  // PNG: walk chunks after 8-byte signature
  if (
    bytes.length >= 16 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    let i = 8;
    const metaTypes = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "iCCP", "tIME"]);
    while (i + 8 <= bytes.length) {
      const len =
        ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
      const chunkType = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
      if (metaTypes.has(chunkType)) count++;
      if (chunkType === "IEND") break;
      i += 12 + len;
    }
    return count;
  }

  // WebP: RIFF container chunks
  if (
    bytes.length >= 16 &&
    String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === "RIFF" &&
    String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === "WEBP"
  ) {
    let i = 12;
    const metaTypes = new Set(["EXIF", "XMP ", "ICCP"]);
    while (i + 8 <= bytes.length) {
      const chunkType = String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
      const len =
        (bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | (bytes[i + 7] << 24)) >>> 0;
      if (metaTypes.has(chunkType)) count++;
      i += 8 + len + (len % 2);
    }
    return count;
  }

  return 0;
}

async function stripSingleImage(
  file: { name: string; type: string; buffer: ArrayBuffer },
  quality: number
) {
  const metadataChunks = countMetadataChunks(file.buffer);
  const { mime, ext } = resolveOutputFormat(file);
  const inputBlob = new Blob([file.buffer], { type: file.type || mime });

  // Bake EXIF orientation into the pixel buffer before re-encoding without metadata.
  const bitmap = await createImageBitmap(inputBlob, { imageOrientation: "from-image" });
  const width = bitmap.width;
  const height = bitmap.height;

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("OffscreenCanvas 2D context unavailable.");
  }

  if (mime === "image/jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const outBlob = await canvas.convertToBlob({ type: mime, quality });
  const base = file.name.replace(/\.[^/.]+$/, "");
  return {
    outName: `${base}-clean.${ext}`,
    mime,
    blob: outBlob,
    width,
    height,
    metadataChunks,
    savedBytes: Math.max(0, file.buffer.byteLength - outBlob.size),
  };
}

workerScope.onmessage = async (event) => {
  try {
    const { files, quality = 0.92 } = event.data;
    if (!files?.length) {
      throw new Error("Drop at least one image to strip EXIF & privacy metadata.");
    }

    if (files.length === 1) {
      workerScope.postMessage({
        type: "progress",
        percent: 40,
        stage: `Wiping EXIF/metadata from ${files[0].name}...`,
      });
      const res = await stripSingleImage(files[0], quality);
      const outBuf = await res.blob.arrayBuffer();
      workerScope.postMessage(
        {
          type: "success",
          fileName: res.outName,
          mimeType: res.mime,
          buffer: outBuf,
          meta: {
            metadataChunksStripped: res.metadataChunks,
            dimensions: `${res.width}x${res.height}`,
            savedKB: Math.round(res.savedBytes / 1024),
          },
        },
        [outBuf]
      );
      return;
    }

    const zip = new JSZip();
    let totalSaved = 0;
    let totalChunks = 0;
    const seenNames = new Map<string, number>();

    for (let i = 0; i < files.length; i++) {
      workerScope.postMessage({
        type: "progress",
        percent: 10 + Math.round(((i + 1) / files.length) * 78),
        stage: `Cleaning ${i + 1}/${files.length}: ${files[i].name}`,
      });
      const res = await stripSingleImage(files[i], quality);
      totalSaved += res.savedBytes;
      totalChunks += res.metadataChunks;

      const count = seenNames.get(res.outName) ?? 0;
      seenNames.set(res.outName, count + 1);
      const uniqueName =
        count === 0 ? res.outName : res.outName.replace(/(\.[^.]+)$/, `_${count + 1}$1`);
      zip.file(uniqueName, res.blob);
    }

    workerScope.postMessage({
      type: "progress",
      percent: 92,
      stage: "Packing clean images into ZIP...",
    });
    const zipBuf = await zip.generateAsync({ type: "arraybuffer" });

    workerScope.postMessage(
      {
        type: "success",
        fileName: "exif-cleaned-images.zip",
        mimeType: "application/zip",
        buffer: zipBuf,
        meta: {
          imagesCleaned: files.length,
          metadataChunksStripped: totalChunks,
          savedKB: Math.round(totalSaved / 1024),
        },
      },
      [zipBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to strip EXIF metadata.",
    });
  }
};

