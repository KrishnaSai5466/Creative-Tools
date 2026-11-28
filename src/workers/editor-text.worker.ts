import { parseSubtitles, serializeSubtitles, type SubFormat } from "@/lib/subtitle-core";
import { parseCsv, serializeCsv } from "@/lib/csv-core";
import {
  parse3dlLut,
  parseCubeLut,
  resizeLut,
  serialize3dl,
  serializeCube,
  type Lut3D,
} from "@/lib/lut-core";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface InputFile {
  name: string;
  type: string;
  buffer: ArrayBuffer;
}

interface EditorTextPayload {
  action: string;
  files: InputFile[];
  [key: string]: unknown;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<EditorTextPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const dec = new TextDecoder("utf-8");
const enc = new TextEncoder();

function respondText(
  fileName: string,
  mimeType: string,
  content: string,
  meta?: Record<string, string | number>
) {
  const buf = toTransferableBuffer(enc.encode(content));
  workerScope.postMessage({ type: "success", fileName, mimeType, buffer: buf, meta }, [buf]);
}

/* ---------- Timeline / EDL / XML / FCPXML Helpers ---------- */
interface TimelineClip {
  index: number;
  name: string;
  reel: string;
  srcIn: string;
  srcOut: string;
  recIn: string;
  recOut: string;
}

function tcToSec(tc: string, fps = 24): number {
  const parts = tc.replace(";", ":").split(":").map(Number);
  if (parts.length < 3 || parts.some(Number.isNaN)) return 0;
  const [h, m, s, f = 0] = parts;
  return h * 3600 + m * 60 + s + f / fps;
}

function secToChapter(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function parseTimeline(raw: string, name: string): { clips: TimelineClip[]; markers: { time: string; label: string }[] } {
  const clips: TimelineClip[] = [];
  const markers: { time: string; label: string }[] = [];
  const lower = name.toLowerCase();

  if (lower.endsWith(".edl") || /^\d{3}\s+\S+\s+[VA]/m.test(raw)) {
    const lines = raw.replace(/\r\n/g, "\n").split("\n");
    let currentClip: TimelineClip | null = null;
    for (const line of lines) {
      const m = line.match(
        /^(\d{3})\s+(\S+)\s+\S+\s+\S+(?:\s+\S+)?\s+(\d{2}:\d{2}:\d{2}[:;]\d{2})\s+(\d{2}:\d{2}:\d{2}[:;]\d{2})\s+(\d{2}:\d{2}:\d{2}[:;]\d{2})\s+(\d{2}:\d{2}:\d{2}[:;]\d{2})/
      );
      if (m) {
        currentClip = {
          index: Number(m[1]),
          reel: m[2],
          name: `Clip_${m[1]}`,
          srcIn: m[3],
          srcOut: m[4],
          recIn: m[5],
          recOut: m[6],
        };
        clips.push(currentClip);
      } else if (currentClip && line.includes("FROM CLIP NAME:")) {
        currentClip.name = line.split("FROM CLIP NAME:")[1].trim();
      } else if (line.includes("* LOC:")) {
        const loc = line.match(/LOC:\s*(\d{2}:\d{2}:\d{2}[:;]\d{2})\s+\S+\s+(.*)$/);
        if (loc) markers.push({ time: loc[1], label: loc[2].trim() });
      }
    }
    return { clips, markers };
  }

  // FCPXML / Premiere XML regex clip & marker extraction
  const clipRe = /<(?:asset-clip|clip|clipitem)\b([^>]*)>([\s\S]*?)<\/(?:asset-clip|clip|clipitem)>/gi;
  let idx = 1;
  let cm: RegExpExecArray | null;
  while ((cm = clipRe.exec(raw)) !== null) {
    const attrs = cm[1];
    const body = cm[2];
    const attrName = attrs.match(/\bname=["']([^"']+)["']/i)?.[1];
    const bodyName = body.match(/<name>([^<]+)<\/name>/i)?.[1];
    const offset = attrs.match(/\boffset=["']([^"']+)["']/i)?.[1] || "00:00:00:00";
    const dur = attrs.match(/\bduration=["']([^"']+)["']/i)?.[1] || "00:00:05:00";
    clips.push({
      index: idx++,
      name: (attrName || bodyName || `Clip_${idx}`).trim(),
      reel: "AX",
      srcIn: "00:00:00:00",
      srcOut: dur,
      recIn: offset,
      recOut: dur,
    });
  }

  const markerRe = /<marker\b([^>]*)(?:\/>|>([\s\S]*?)<\/marker>)/gi;
  let mm: RegExpExecArray | null;
  while ((mm = markerRe.exec(raw)) !== null) {
    const attrs = mm[1];
    const body = mm[2] || "";
    const label =
      attrs.match(/\bvalue=["']([^"']+)["']/i)?.[1] ||
      body.match(/<name>([^<]+)<\/name>/i)?.[1] ||
      "Marker";
    const start = attrs.match(/\bstart=["']([^"']+)["']/i)?.[1] || body.match(/<in>([^<]+)<\/in>/i)?.[1] || "00:00:00:00";
    markers.push({ time: start, label: label.trim() });
  }
  return { clips, markers };
}

/* ---------- Swatch Helpers (.ase / .aco / .gpl / CSS) ---------- */
interface SwatchColor {
  name: string;
  r: number;
  g: number;
  b: number;
}

function parseAse(buffer: ArrayBuffer): SwatchColor[] {
  const dv = new DataView(buffer);
  if (dec.decode(new Uint8Array(buffer, 0, 4)) !== "ASEF") {
    throw new Error("Invalid Adobe .ase swatch file.");
  }
  const blockCount = dv.getUint32(8, false);
  let off = 12;
  const colors: SwatchColor[] = [];

  for (let i = 0; i < blockCount && off + 6 <= buffer.byteLength; i++) {
    const type = dv.getUint16(off, false);
    const len = dv.getUint32(off + 2, false);
    off += 6;
    if (type === 0x0001 && off + len <= buffer.byteLength) {
      let pos = off;
      const nameLen = dv.getUint16(pos, false);
      pos += 2;
      let name = "";
      for (let c = 0; c < nameLen; c++) {
        const code = dv.getUint16(pos + c * 2, false);
        if (code) name += String.fromCharCode(code);
      }
      pos += nameLen * 2;
      const model = dec.decode(new Uint8Array(buffer, pos, 4));
      pos += 4;
      if (model === "RGB ") {
        const r = Math.round(dv.getFloat32(pos, false) * 255);
        const g = Math.round(dv.getFloat32(pos + 4, false) * 255);
        const b = Math.round(dv.getFloat32(pos + 8, false) * 255);
        colors.push({ name: name || `Color ${colors.length + 1}`, r, g, b });
      }
    }
    off += len;
  }
  return colors;
}

function parseAco(buffer: ArrayBuffer): SwatchColor[] {
  const dv = new DataView(buffer);
  const count = dv.getUint16(2, false);
  let off = 4;
  const colors: SwatchColor[] = [];
  for (let i = 0; i < count && off + 10 <= buffer.byteLength; i++) {
    const space = dv.getUint16(off, false);
    const w = dv.getUint16(off + 2, false);
    const x = dv.getUint16(off + 4, false);
    const y = dv.getUint16(off + 6, false);
    off += 10;
    if (space === 0) {
      colors.push({
        name: `Swatch ${i + 1}`,
        r: Math.round(w / 257),
        g: Math.round(x / 257),
        b: Math.round(y / 257),
      });
    }
  }
  return colors;
}

function parseGplOrCss(raw: string): SwatchColor[] {
  const colors: SwatchColor[] = [];
  const hexMatches = raw.matchAll(/(?:--([a-zA-Z0-9_-]+)\s*:\s*)?#([0-9a-fA-F]{6})\b/g);
  for (const m of hexMatches) {
    const n = parseInt(m[2], 16);
    colors.push({
      name: m[1] || `Color ${colors.length + 1}`,
      r: (n >> 16) & 255,
      g: (n >> 8) & 255,
      b: n & 255,
    });
  }
  if (colors.length > 0) return colors;
  for (const line of raw.split("\n")) {
    const gm = line.trim().match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(.*))?$/);
    if (gm) {
      colors.push({
        name: (gm[4] || `Color ${colors.length + 1}`).trim(),
        r: Number(gm[1]),
        g: Number(gm[2]),
        b: Number(gm[3]),
      });
    }
  }
  return colors;
}

workerScope.onmessage = async (event) => {
  try {
    const payload = event.data;
    const { action, files } = payload;
    if (!files?.length) throw new Error("Drop at least one file to process.");
    const f0 = files[0];
    const base = f0.name.replace(/\.[^/.]+$/, "");

    workerScope.postMessage({ type: "progress", percent: 30, stage: `Processing ${action}...` });

    switch (action) {
      case "subtitle-fps-drift": {
        const srcFps = Number(payload.sourceFps || 23.976);
        const dstFps = Number(payload.targetFps || 25);
        const ratio = srcFps / dstFps;
        const { format, cues } = parseSubtitles(f0.name, dec.decode(f0.buffer));
        if (cues.length === 0) throw new Error("No subtitle cues found.");
        const rescaled = cues.map((c) => ({
          startMs: Math.round(c.startMs * ratio),
          endMs: Math.round(c.endMs * ratio),
          text: c.text,
        }));
        respondText(`${base}-${dstFps}fps.${format}`, "text/plain", serializeSubtitles(rescaled, format), {
          cues: rescaled.length,
          ratio: ratio.toFixed(5),
        });
        return;
      }

      case "subtitle-dual-merge": {
        if (files.length < 2) throw new Error("Drop two subtitle files (Primary + Secondary language) to merge.");
        const primary = parseSubtitles(files[0].name, dec.decode(files[0].buffer));
        const secondary = parseSubtitles(files[1].name, dec.decode(files[1].buffer));
        const merged = primary.cues.map((c, idx) => {
          const match =
            secondary.cues.find((s) => Math.abs(s.startMs - c.startMs) <= 1500) || secondary.cues[idx];
          return {
            startMs: c.startMs,
            endMs: c.endMs,
            text: match ? `${c.text}\n${match.text}` : c.text,
          };
        });
        const outFmt = (primary.format === "vtt" ? "vtt" : "srt") as SubFormat;
        respondText(`bilingual-merged.${outFmt}`, "text/plain", serializeSubtitles(merged, outFmt), {
          cuesMerged: merged.length,
        });
        return;
      }

      case "timeline-convert": {
        const target = String(payload.targetFormat || "edl");
        const { clips } = parseTimeline(dec.decode(f0.buffer), f0.name);
        if (clips.length === 0) throw new Error("No timeline clips found in EDL/XML/FCPXML.");

        if (target === "edl") {
          const edl =
            `TITLE: ${base}\nFCM: NON-DROP FRAME\n\n` +
            clips
              .map(
                (c) =>
                  `${String(c.index).padStart(3, "0")}  ${c.reel.padEnd(8)} V     C        ${c.srcIn} ${c.srcOut} ${c.recIn} ${c.recOut}\n* FROM CLIP NAME: ${c.name}`
              )
              .join("\n\n") +
            "\n";
          respondText(`${base}.edl`, "text/plain", edl, { clips: clips.length });
          return;
        }
        const fcpxml = `<?xml version="1.0" encoding="UTF-8"?>\n<fcpxml version="1.9">\n  <resources><format id="r1" frameDuration="100/2400s" width="1920" height="1080"/></resources>\n  <library><event name="${base}"><project name="${base}"><sequence format="r1">\n    <spine>\n${clips.map((c) => `      <clip name="${c.name}" offset="${c.recIn}" duration="${c.srcOut}" />`).join("\n")}\n    </spine>\n  </sequence></project></event></library>\n</fcpxml>\n`;
        respondText(`${base}.fcpxml`, "application/xml", fcpxml, { clips: clips.length });
        return;
      }

      case "youtube-chapters": {
        const fps = Number(payload.fps || 24);
        const { clips, markers } = parseTimeline(dec.decode(f0.buffer), f0.name);
        const list = markers.length
          ? markers.map((m) => `${secToChapter(tcToSec(m.time, fps))} ${m.label}`)
          : clips.map((c) => `${secToChapter(tcToSec(c.recIn, fps))} ${c.name}`);
        if (list.length === 0) throw new Error("No markers or clips found to convert into chapters.");
        respondText(`${base}-youtube-chapters.txt`, "text/plain", list.join("\n") + "\n", {
          chapters: list.length,
        });
        return;
      }

      case "shot-list-csv": {
        const { clips } = parseTimeline(dec.decode(f0.buffer), f0.name);
        if (clips.length === 0) throw new Error("No clips found in timeline.");
        const rows = [
          ["Clip #", "Name", "Reel", "Src In", "Src Out", "Rec In", "Rec Out"],
          ...clips.map((c) => [c.index, c.name, c.reel, c.srcIn, c.srcOut, c.recIn, c.recOut]),
        ];
        respondText(`${base}-shotlist.csv`, "text/csv", serializeCsv(rows), { clips: clips.length });
        return;
      }

      case "comments-to-markers": {
        const rows = parseCsv(dec.decode(f0.buffer));
        if (rows.length < 2) throw new Error("CSV needs at least a header row and 1 comment row.");
        const markerLines = rows.slice(1).map((r, i) => {
          const tc = r[0] || "00:00:00:00";
          const note = r.slice(1).join(" - ").trim() || `Note ${i + 1}`;
          return `${String(i + 1).padStart(3, "0")}  AX       V     C        ${tc} ${tc} ${tc} ${tc}\n* LOC: ${tc} BLUE    ${note}`;
        });
        const edl = `TITLE: ${base}_Markers\nFCM: NON-DROP FRAME\n\n${markerLines.join("\n\n")}\n`;
        respondText(`${base}-markers.edl`, "text/plain", edl, { markers: markerLines.length });
        return;
      }

      case "lut-convert": {
        const target = String(payload.targetFormat || "cube");
        const lower = f0.name.toLowerCase();
        let lut: Lut3D;
        if (lower.endsWith(".png")) {
          const bmp = await createImageBitmap(new Blob([f0.buffer], { type: "image/png" }));
          const canvas = new OffscreenCanvas(bmp.width, bmp.height);
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            bmp.close();
            throw new Error("OffscreenCanvas unavailable.");
          }
          ctx.drawImage(bmp, 0, 0);
          bmp.close();
          const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const totalPx = canvas.width * canvas.height;
          const size = Math.round(Math.cbrt(totalPx));
          if (size < 2 || size * size * size !== totalPx) {
            throw new Error("PNG is not a valid square HaldCLUT (total pixels must equal N^3).");
          }
          const table: [number, number, number][] = [];
          for (let i = 0; i < data.length; i += 4) {
            table.push([data[i] / 255, data[i + 1] / 255, data[i + 2] / 255]);
          }
          lut = { size, title: base, table };
        } else if (lower.endsWith(".3dl")) {
          lut = parse3dlLut(dec.decode(f0.buffer));
        } else {
          lut = parseCubeLut(dec.decode(f0.buffer));
        }

        if (target === "3dl") {
          respondText(`${base}.3dl`, "text/plain", serialize3dl(lut), { gridSize: `${lut.size}pt` });
          return;
        }
        if (target === "hald") {
          const side = Math.ceil(Math.sqrt(lut.table.length));
          const canvas = new OffscreenCanvas(side, side);
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("OffscreenCanvas unavailable.");
          const img = ctx.createImageData(side, side);
          lut.table.forEach(([r, g, b], idx) => {
            img.data[idx * 4] = Math.max(0, Math.min(255, Math.round(r * 255)));
            img.data[idx * 4 + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
            img.data[idx * 4 + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
            img.data[idx * 4 + 3] = 255;
          });
          ctx.putImageData(img, 0, 0);
          const blob = await canvas.convertToBlob({ type: "image/png" });
          const outBuf = await blob.arrayBuffer();
          workerScope.postMessage(
            {
              type: "success",
              fileName: `${base}-hald.png`,
              mimeType: "image/png",
              buffer: outBuf,
              meta: { gridSize: `${lut.size}pt` },
            },
            [outBuf]
          );
          return;
        }
        respondText(`${base}.cube`, "text/plain", serializeCube(lut), { gridSize: `${lut.size}pt` });
        return;
      }

      case "lut-resize": {
        const newSize = Number(payload.targetSize || 33);
        const lut = parseCubeLut(dec.decode(f0.buffer));
        const resized = resizeLut(lut, newSize);
        respondText(`${base}-${newSize}pt.cube`, "text/plain", serializeCube(resized), {
          fromGrid: `${lut.size}pt`,
          toGrid: `${newSize}pt`,
        });
        return;
      }

      case "swatch-convert": {
        const target = String(payload.targetFormat || "css");
        const lower = f0.name.toLowerCase();
        const colors = lower.endsWith(".ase")
          ? parseAse(f0.buffer)
          : lower.endsWith(".aco")
            ? parseAco(f0.buffer)
            : parseGplOrCss(dec.decode(f0.buffer));
        if (colors.length === 0) throw new Error("No RGB swatches found in file.");

        const toHex = (c: SwatchColor) =>
          `#${[c.r, c.g, c.b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("").toUpperCase()}`;

        if (target === "gpl") {
          const gpl =
            `GIMP Palette\nName: ${base}\n#\n` +
            colors.map((c) => `${String(c.r).padStart(3)} ${String(c.g).padStart(3)} ${String(c.b).padStart(3)} ${c.name}`).join("\n") +
            "\n";
          respondText(`${base}.gpl`, "text/plain", gpl, { swatches: colors.length });
          return;
        }
        if (target === "json") {
          const json = JSON.stringify(
            colors.map((c) => ({ name: c.name, hex: toHex(c), rgb: [c.r, c.g, c.b] })),
            null,
            2
          );
          respondText(`${base}-swatches.json`, "application/json", json + "\n", { swatches: colors.length });
          return;
        }
        const css =
          `:root {\n` +
          colors
            .map((c, idx) => `  --swatch-${c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || idx + 1}: ${toHex(c)};`)
            .join("\n") +
          `\n}\n`;
        respondText(`${base}-swatches.css`, "text/css", css, { swatches: colors.length });
        return;
      }

      default:
        throw new Error(`Unsupported editor-text action: ${action}`);
    }
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Editor text engine failed.",
    });
  }
};
