import JSZip from "jszip";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface SvgCleanPayload {
  files: { name: string; buffer: ArrayBuffer }[];
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<SvgCleanPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

function cleanSvgMarkup(raw: string): string {
  return raw
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<metadata[\s\S]*?<\/metadata>/gi, "")
    .replace(/<sodipodi:namedview[\s\S]*?(?:\/>|<\/sodipodi:namedview>)/gi, "")
    .replace(/\s+(?:xmlns:(?:inkscape|sodipodi|sketch|dc|cc|rdf|i)|(?:inkscape|sodipodi|sketch):[a-zA-Z0-9_-]+)="[^"]*"/g, "")
    .replace(/<defs\s*\/>|<defs>\s*<\/defs>/gi, "")
    .replace(/>\s+</g, "><")
    .replace(/\s{2,}/g, " ")
    .trim();
}

workerScope.onmessage = async (event) => {
  try {
    const { files } = event.data;
    if (!files?.length) throw new Error("Drop at least one SVG file to clean.");

    const decoder = new TextDecoder("utf-8");
    const encoder = new TextEncoder();

    if (files.length === 1) {
      workerScope.postMessage({ type: "progress", percent: 50, stage: `Cleaning ${files[0].name}...` });
      const cleaned = cleanSvgMarkup(decoder.decode(files[0].buffer));
      const outBytes = encoder.encode(cleaned);
      const outBuf = toTransferableBuffer(outBytes);
      const savedBytes = Math.max(0, files[0].buffer.byteLength - outBytes.byteLength);
      const base = files[0].name.replace(/\.svg$/i, "");

      workerScope.postMessage(
        {
          type: "success",
          fileName: `${base}.min.svg`,
          mimeType: "image/svg+xml",
          buffer: outBuf,
          meta: { savedKB: Math.round(savedBytes / 1024), bytesOut: outBytes.byteLength },
        },
        [outBuf]
      );
      return;
    }

    const zip = new JSZip();
    let totalSaved = 0;
    for (let i = 0; i < files.length; i++) {
      const cleaned = cleanSvgMarkup(decoder.decode(files[i].buffer));
      const outBytes = encoder.encode(cleaned);
      totalSaved += Math.max(0, files[i].buffer.byteLength - outBytes.byteLength);
      const base = files[i].name.replace(/\.svg$/i, "");
      zip.file(`${base}.min.svg`, outBytes);
    }
    const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
    workerScope.postMessage(
      {
        type: "success",
        fileName: "cleaned-svgs.zip",
        mimeType: "application/zip",
        buffer: zipBuf,
        meta: { svgsCleaned: files.length, savedKB: Math.round(totalSaved / 1024) },
      },
      [zipBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to clean SVG.",
    });
  }
};
