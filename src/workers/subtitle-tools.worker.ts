import JSZip from "jszip";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

type SubFormat = "srt" | "vtt" | "ass" | "sbv";

interface SubtitlePayload {
  mode: "convert" | "shift" | "clean-script";
  files: { name: string; buffer: ArrayBuffer }[];
  targetFormat?: SubFormat;
  offsetMs?: number;
}

interface Cue {
  startMs: number;
  endMs: number;
  text: string;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<SubtitlePayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

function parseTimestampToMs(raw: string): number {
  const clean = raw.trim().replace(",", ".");
  const parts = clean.split(":");
  if (parts.length === 3) {
    const h = parseInt(parts[0], 10) || 0;
    const m = parseInt(parts[1], 10) || 0;
    const s = parseFloat(parts[2]) || 0;
    return Math.round((h * 3600 + m * 60 + s) * 1000);
  }
  if (parts.length === 2) {
    const m = parseInt(parts[0], 10) || 0;
    const s = parseFloat(parts[1]) || 0;
    return Math.round((m * 60 + s) * 1000);
  }
  return 0;
}

function formatMs(ms: number, sep: "," | ".", padHour2 = true): string {
  const clamped = Math.max(0, Math.round(ms));
  const h = Math.floor(clamped / 3600000);
  const m = Math.floor((clamped % 3600000) / 60000);
  const s = Math.floor((clamped % 60000) / 1000);
  const rem = clamped % 1000;
  const hStr = padHour2 ? String(h).padStart(2, "0") : String(h);
  return `${hStr}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}${sep}${String(rem).padStart(3, "0")}`;
}

function detectFormat(name: string, text: string): SubFormat {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "vtt" || text.trimStart().startsWith("WEBVTT")) return "vtt";
  if (ext === "ass" || text.includes("[Script Info]")) return "ass";
  if (ext === "sbv") return "sbv";
  return "srt";
}

function parseSubtitles(name: string, raw: string): { format: SubFormat; cues: Cue[] } {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const format = detectFormat(name, text);
  const cues: Cue[] = [];

  if (format === "ass") {
    for (const line of text.split("\n")) {
      if (!line.startsWith("Dialogue:")) continue;
      const body = line.slice("Dialogue:".length).trim();
      const cols = body.split(",");
      if (cols.length < 10) continue;
      const startMs = parseTimestampToMs(cols[1]);
      const endMs = parseTimestampToMs(cols[2]);
      const cueText = cols.slice(9).join(",").replace(/\\N/gi, "\n").replace(/\{[^}]*\}/g, "");
      cues.push({ startMs, endMs, text: cueText.trim() });
    }
    return { format, cues };
  }

  const blocks = text.split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trimEnd());
    const timeIdx = lines.findIndex((l) => l.includes("-->") || (format === "sbv" && /^\d+:\d{2}:\d{2}\.\d+,\d+:\d{2}:\d{2}\.\d+/.test(l)));
    if (timeIdx === -1) continue;
    const timeLine = lines[timeIdx];
    const [startRaw, endRaw] = timeLine.includes("-->")
      ? timeLine.split("-->").map((s) => s.trim().split(/\s+/)[0])
      : timeLine.split(",");
    const cueText = lines.slice(timeIdx + 1).join("\n").trim();
    if (!cueText) continue;
    cues.push({
      startMs: parseTimestampToMs(startRaw),
      endMs: parseTimestampToMs(endRaw),
      text: cueText,
    });
  }
  return { format, cues };
}

function serializeSubtitles(cues: Cue[], format: SubFormat): string {
  if (format === "vtt") {
    return (
      "WEBVTT\n\n" +
      cues
        .map((c, i) => `${i + 1}\n${formatMs(c.startMs, ".")} --> ${formatMs(c.endMs, ".")}\n${c.text}`)
        .join("\n\n") +
      "\n"
    );
  }
  if (format === "sbv") {
    return (
      cues
        .map((c) => `${formatMs(c.startMs, ".", false)},${formatMs(c.endMs, ".", false)}\n${c.text}`)
        .join("\n\n") + "\n"
    );
  }
  if (format === "ass") {
    const header = `[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,2,2,10,10,10,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
    const fmtAss = (ms: number) => {
      const s = formatMs(ms, ".", false);
      return s.slice(0, -1); // centiseconds
    };
    return (
      header +
      cues
        .map((c) => `Dialogue: 0,${fmtAss(c.startMs)},${fmtAss(c.endMs)},Default,,0,0,0,,${c.text.replace(/\n/g, "\\N")}`)
        .join("\n") +
      "\n"
    );
  }
  return (
    cues
      .map((c, i) => `${i + 1}\n${formatMs(c.startMs, ",")} --> ${formatMs(c.endMs, ",")}\n${c.text}`)
      .join("\n\n") + "\n"
  );
}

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
