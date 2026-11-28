import JSZip from "jszip";
import { parseSubtitles, serializeSubtitles, type SubFormat } from "@/lib/subtitle-core";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface SubtitlePayload {
  mode: "convert" | "shift" | "clean-script";
  files: { name: string; buffer: ArrayBuffer }[];
  targetFormat?: SubFormat;
  offsetMs?: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<SubtitlePayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event) => {
  try {
    const { mode, files, targetFormat = "vtt", offsetMs = 0 } = event.data;
    if (!files?.length) throw new Error("Drop a subtitle file (.srt, .vtt, .ass, .sbv).");

    const decoder = new TextDecoder("utf-8");
    const encoder = new TextEncoder();

    if (mode === "clean-script") {
      const { cues } = parseSubtitles(files[0].name, decoder.decode(files[0].buffer));
      if (cues.length === 0) throw new Error("No subtitle cues found in file.");
      const transcript = cues
        .map((c) => c.text.replace(/<[^>]+>/g, "").replace(/\{[^}]*\}/g, "").trim())
        .filter(Boolean)
        .join("\n");
      const outBuf = toTransferableBuffer(encoder.encode(transcript + "\n"));
      const base = files[0].name.replace(/\.[^/.]+$/, "");
      workerScope.postMessage(
        {
          type: "success",
          fileName: `${base}-transcript.txt`,
          mimeType: "text/plain",
          buffer: outBuf,
          meta: { cuesExtracted: cues.length },
        },
        [outBuf]
      );
      return;
    }

    if (mode === "shift") {
      const { format, cues } = parseSubtitles(files[0].name, decoder.decode(files[0].buffer));
      if (cues.length === 0) throw new Error("No subtitle cues found to shift.");
      const shifted = cues.map((c) => ({
        startMs: Math.max(0, c.startMs + offsetMs),
        endMs: Math.max(0, c.endMs + offsetMs),
        text: c.text,
      }));
      const outStr = serializeSubtitles(shifted, format);
      const outBuf = toTransferableBuffer(encoder.encode(outStr));
      const base = files[0].name.replace(/\.[^/.]+$/, "");
      workerScope.postMessage(
        {
          type: "success",
          fileName: `${base}-synced.${format}`,
          mimeType: "text/plain",
          buffer: outBuf,
          meta: { cuesShifted: shifted.length, offsetMs },
        },
        [outBuf]
      );
      return;
    }

    // Convert mode
    if (files.length === 1) {
      const { cues } = parseSubtitles(files[0].name, decoder.decode(files[0].buffer));
      if (cues.length === 0) throw new Error("No subtitle cues parsed.");
      const outStr = serializeSubtitles(cues, targetFormat);
      const outBuf = toTransferableBuffer(encoder.encode(outStr));
      const base = files[0].name.replace(/\.[^/.]+$/, "");
      workerScope.postMessage(
        {
          type: "success",
          fileName: `${base}.${targetFormat}`,
          mimeType: "text/plain",
          buffer: outBuf,
          meta: { cues: cues.length, format: targetFormat.toUpperCase() },
        },
        [outBuf]
      );
      return;
    }

    const zip = new JSZip();
    for (const f of files) {
      const { cues } = parseSubtitles(f.name, decoder.decode(f.buffer));
      const base = f.name.replace(/\.[^/.]+$/, "");
      zip.file(`${base}.${targetFormat}`, serializeSubtitles(cues, targetFormat));
    }
    const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
    workerScope.postMessage(
      {
        type: "success",
        fileName: `subtitles-${targetFormat}.zip`,
        mimeType: "application/zip",
        buffer: zipBuf,
        meta: { filesConverted: files.length },
      },
      [zipBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Subtitle processing failed.",
    });
  }
};
