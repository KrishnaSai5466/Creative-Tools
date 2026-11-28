import JSZip from "jszip";
import * as opentype from "opentype.js";
import { cmyk, PDFDocument } from "pdf-lib";
import { compress as woff2Compress, decompress as woff2Decompress } from "woff2-encoder";
import { openPdfDocument } from "@/lib/pdfjs-worker-init";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface InputFile {
  name: string;
  type: string;
  buffer: ArrayBuffer;
}

interface DesignFontPayload {
  action: string;
  files: InputFile[];
  [key: string]: unknown;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<DesignFontPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8");

function baseName(name: string): string {
  return name.replace(/\.[^/.]+$/, "") || "design-asset";
}

function respondBytes(fileName: string, mimeType: string, bytes: Uint8Array, meta?: Record<string, string | number>) {
  const buf = toTransferableBuffer(bytes);
  workerScope.postMessage({ type: "success", fileName, mimeType, buffer: buf, meta }, [buf]);
}

function respondText(fileName: string, mimeType: string, content: string, meta?: Record<string, string | number>) {
  respondBytes(fileName, mimeType, enc.encode(content), meta);
}

async function respondBlob(fileName: string, blob: Blob, meta?: Record<string, string | number>) {
  const buf = await blob.arrayBuffer();
  workerScope.postMessage(
    { type: "success", fileName, mimeType: blob.type || "application/octet-stream", buffer: buf, meta },
    [buf]
  );
}

/* ---------- Font Helpers (SFNT / WOFF 1.0 / WOFF2) ---------- */
async function readStreamBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.length;
    }
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

async function deflateZlib(bytes: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("deflate");
  const writer = cs.writable.getWriter();
  await writer.write(new Uint8Array(toTransferableBuffer(bytes)));
  await writer.close();
  return readStreamBytes(cs.readable);
}

async function inflateZlib(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate");
  const writer = ds.writable.getWriter();
  await writer.write(new Uint8Array(toTransferableBuffer(bytes)));
  await writer.close();
  return readStreamBytes(ds.readable);
}

async function unwrapWoff1ToSfnt(woffBytes: Uint8Array): Promise<Uint8Array> {
  const dv = new DataView(woffBytes.buffer, woffBytes.byteOffset, woffBytes.byteLength);
  const flavor = dv.getUint32(4, false);
  const numTables = dv.getUint16(12, false);
  const totalSfntSize = dv.getUint32(16, false);

  const out = new Uint8Array(totalSfntSize);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, flavor, false);
  outDv.setUint16(4, numTables, false);
  const entrySel = Math.floor(Math.log2(numTables));
  const searchRange = (1 << entrySel) * 16;
  outDv.setUint16(6, searchRange, false);
  outDv.setUint16(8, entrySel, false);
  outDv.setUint16(10, numTables * 16 - searchRange, false);

  let dataOff = 12 + numTables * 16;
  for (let i = 0; i < numTables; i++) {
    const recOff = 44 + i * 20;
    const tag = dv.getUint32(recOff, false);
    const offset = dv.getUint32(recOff + 4, false);
    const compLen = dv.getUint32(recOff + 8, false);
    const origLen = dv.getUint32(recOff + 12, false);
    const checksum = dv.getUint32(recOff + 16, false);

    const slice = woffBytes.subarray(offset, offset + compLen);
    const rawTable = compLen < origLen ? await inflateZlib(slice) : slice;

    const dirOff = 12 + i * 16;
    outDv.setUint32(dirOff, tag, false);
    outDv.setUint32(dirOff + 4, checksum, false);
    outDv.setUint32(dirOff + 8, dataOff, false);
    outDv.setUint32(dirOff + 12, origLen, false);
    out.set(rawTable.subarray(0, origLen), dataOff);
    dataOff += (origLen + 3) & ~3;
  }
  return out.subarray(0, Math.min(totalSfntSize, dataOff));
}

async function wrapSfntToWoff1(sfntBytes: Uint8Array): Promise<Uint8Array> {
  const dv = new DataView(sfntBytes.buffer, sfntBytes.byteOffset, sfntBytes.byteLength);
  const flavor = dv.getUint32(0, false);
  const numTables = dv.getUint16(4, false);

  const tables: { tag: number; checksum: number; origLen: number; compBytes: Uint8Array }[] = [];
  for (let i = 0; i < numTables; i++) {
    const dOff = 12 + i * 16;
    const tag = dv.getUint32(dOff, false);
    const checksum = dv.getUint32(dOff + 4, false);
    const offset = dv.getUint32(dOff + 8, false);
    const length = dv.getUint32(dOff + 12, false);
    const raw = sfntBytes.subarray(offset, offset + length);
    const deflated = await deflateZlib(raw);
    tables.push({
      tag,
      checksum,
      origLen: length,
      compBytes: deflated.length < raw.length ? deflated : raw,
    });
  }

  const hdrPlusDir = 44 + numTables * 20;
  const totalWoff = tables.reduce((s, t) => s + ((t.compBytes.length + 3) & ~3), hdrPlusDir);
  const out = new Uint8Array(totalWoff);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, 0x774f4646, false); // 'wOFF'
  outDv.setUint32(4, flavor, false);
  outDv.setUint32(8, totalWoff, false);
  outDv.setUint16(12, numTables, false);
  outDv.setUint32(16, sfntBytes.length, false);
  outDv.setUint16(20, 1, false);

  let cursor = hdrPlusDir;
  tables.forEach((t, idx) => {
    const rec = 44 + idx * 20;
    outDv.setUint32(rec, t.tag, false);
    outDv.setUint32(rec + 4, cursor, false);
    outDv.setUint32(rec + 8, t.compBytes.length, false);
    outDv.setUint32(rec + 12, t.origLen, false);
    outDv.setUint32(rec + 16, t.checksum, false);
    out.set(t.compBytes, cursor);
    cursor += (t.compBytes.length + 3) & ~3;
  });
  return out;
}

async function decodeToSfntBytes(buffer: ArrayBuffer): Promise<Uint8Array> {
  const bytes = new Uint8Array(buffer);
  const sig = dec.decode(bytes.subarray(0, 4));
  if (sig === "wOF2") return woff2Decompress(bytes);
  if (sig === "wOFF") return unwrapWoff1ToSfnt(bytes);
  return bytes;
}

/* ---------- SVG Dimensions & Recolor Helpers ---------- */
function ensureSvgDimensions(svgText: string, targetWidthPx?: number): { svg: string; width: number; height: number } {
  const vbMatch = svgText.match(/viewBox=["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
  const wMatch = svgText.match(/\bwidth=["']([\d.]+)(?:px)?["']/i);
  const hMatch = svgText.match(/\bheight=["']([\d.]+)(?:px)?["']/i);
  let origW = vbMatch ? parseFloat(vbMatch[1]) : wMatch ? parseFloat(wMatch[1]) : 512;
  let origH = vbMatch ? parseFloat(vbMatch[2]) : hMatch ? parseFloat(hMatch[2]) : 512;
  if (!origW || origW <= 0) origW = 512;
  if (!origH || origH <= 0) origH = 512;

  const w = targetWidthPx ? targetWidthPx : Math.round(origW);
  const h = targetWidthPx ? Math.max(1, Math.round((origH / origW) * targetWidthPx)) : Math.round(origH);

  let updated = svgText;
  if (!/<svg\b[^>]*\bxmlns=/i.test(updated)) {
    updated = updated.replace(/<svg\b/i, `<svg xmlns="http://www.w3.org/2000/svg"`);
  }
  updated = updated.replace(/\s(width|height)=["'][^"']*["']/gi, "");
  updated = updated.replace(/<svg\b/i, `<svg width="${w}" height="${h}"`);
  return { svg: updated, width: w, height: h };
}

/* ---------- PNG pHYs (300 DPI) & JPEG JFIF 300 DPI Patcher ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32Bytes(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function setPng300Dpi(pngBytes: Uint8Array, dpi = 300): Uint8Array {
  const ppm = Math.round(dpi / 0.0254); // 11811 px/m for 300 DPI
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9, false);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
  dv.setUint32(8, ppm, false);
  dv.setUint32(12, ppm, false);
  chunk[16] = 1; // meter unit
  dv.setUint32(17, crc32Bytes(chunk.subarray(4, 17)), false);

  // Strip any existing pHYs and insert right after IHDR (byte 33)
  const parts: Uint8Array[] = [pngBytes.subarray(0, 8)];
  let pos = 8;
  const inDv = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  let inserted = false;
  while (pos + 12 <= pngBytes.length) {
    const len = inDv.getUint32(pos, false);
    const type = dec.decode(pngBytes.subarray(pos + 4, pos + 8));
    const fullLen = 12 + len;
    if (pos + fullLen > pngBytes.length) break;
    if (type !== "pHYs") {
      parts.push(pngBytes.subarray(pos, pos + fullLen));
    }
    if (type === "IHDR" && !inserted) {
      parts.push(chunk);
      inserted = true;
    }
    pos += fullLen;
  }
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function setJpeg300Dpi(jpgBytes: Uint8Array, dpi = 300): Uint8Array {
  const out = new Uint8Array(jpgBytes);
  // OffscreenCanvas emits JFIF APP0 right at offset 2: FF E0 LL LL 'JFIF\0' 01 01 units Xd(2) Yd(2)
  if (out[2] === 0xff && out[3] === 0xe0 && dec.decode(out.subarray(6, 10)) === "JFIF") {
    const dv = new DataView(out.buffer);
    out[13] = 1; // dots per inch
    dv.setUint16(14, dpi, false);
    dv.setUint16(16, dpi, false);
  }
  return out;
}

/* ---------- Legacy EPS Vector Parser -> SVG ---------- */
function parseEpsToSvg(raw: string): string {
  const bbMatch = raw.match(/%%(?:HiRes)?BoundingBox:\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/);
  const llx = bbMatch ? parseFloat(bbMatch[1]) : 0;
  const lly = bbMatch ? parseFloat(bbMatch[2]) : 0;
  const urx = bbMatch ? parseFloat(bbMatch[3]) : 612;
  const ury = bbMatch ? parseFloat(bbMatch[4]) : 792;
  const w = Math.max(1, urx - llx);
  const h = Math.max(1, ury - lly);
  const tx = (x: number) => (x - llx).toFixed(2);
  const ty = (y: number) => (ury - y).toFixed(2);

  const tokens = raw
    .replace(/%[^\r\n]*/g, " ")
    .replace(/[{}[\]]/g, " ")
    .trim()
    .split(/\s+/);

  const stack: number[] = [];
  let currentD = "";
  let fillHex = "#0F172A";
  const paths: string[] = [];

  for (const tok of tokens) {
    const n = Number(tok);
    if (!Number.isNaN(n)) {
      stack.push(n);
      continue;
    }
    if ((tok === "moveto" || tok === "m") && stack.length >= 2) {
      const y = stack.pop()!;
      const x = stack.pop()!;
      currentD += `M${tx(x)} ${ty(y)} `;
    } else if ((tok === "lineto" || tok === "l") && stack.length >= 2) {
      const y = stack.pop()!;
      const x = stack.pop()!;
      currentD += `L${tx(x)} ${ty(y)} `;
    } else if ((tok === "curveto" || tok === "c") && stack.length >= 6) {
      const y3 = stack.pop()!, x3 = stack.pop()!;
      const y2 = stack.pop()!, x2 = stack.pop()!;
      const y1 = stack.pop()!, x1 = stack.pop()!;
      currentD += `C${tx(x1)} ${ty(y1)} ${tx(x2)} ${ty(y2)} ${tx(x3)} ${ty(y3)} `;
    } else if (tok === "closepath" || tok === "h") {
      currentD += "Z ";
    } else if (tok === "setrgbcolor" && stack.length >= 3) {
      const b = Math.round(Math.max(0, Math.min(1, stack.pop()!)) * 255);
      const g = Math.round(Math.max(0, Math.min(1, stack.pop()!)) * 255);
      const r = Math.round(Math.max(0, Math.min(1, stack.pop()!)) * 255);
      fillHex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    } else if ((tok === "fill" || tok === "eofill") && currentD.trim()) {
      paths.push(`<path d="${currentD.trim()}" fill="${fillHex}" />`);
      currentD = "";
    } else if (tok === "stroke" && currentD.trim()) {
      paths.push(`<path d="${currentD.trim()}" fill="none" stroke="${fillHex}" stroke-width="1.5" />`);
      currentD = "";
    } else if (tok === "newpath") {
      currentD = "";
    }
  }
  if (currentD.trim()) {
    paths.push(`<path d="${currentD.trim()}" fill="none" stroke="${fillHex}" stroke-width="1.5" />`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${Math.round(w)}" height="${Math.round(h)}">\n  ${paths.join("\n  ")}\n</svg>\n`;
}

/* ---------- GIMP XCF Native Layer Decoder ---------- */
function decodeXcfRle(src: Uint8Array, pos: number, expectedLen: number): { plane: Uint8Array; nextPos: number } {
  const plane = new Uint8Array(expectedLen);
  let out = 0;
  let p = pos;
  while (out < expectedLen && p < src.length) {
    const n = src[p++];
    if (n >= 128) {
      let count = 256 - n;
      if (count === 128 && p + 2 <= src.length) {
        count = (src[p] << 8) | src[p + 1];
        p += 2;
      }
      for (let i = 0; i < count && out < expectedLen && p < src.length; i++) {
        plane[out++] = src[p++];
      }
    } else {
      let count = n + 1;
      if (count === 128 && p + 2 <= src.length) {
        count = (src[p] << 8) | src[p + 1];
        p += 2;
      }
      const val = src[p++];
      for (let i = 0; i < count && out < expectedLen; i++) {
        plane[out++] = val;
      }
    }
  }
  return { plane, nextPos: p };
}

function decodeXcfToImageData(bytes: Uint8Array): ImageData {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dec.decode(bytes.subarray(0, 8)) !== "gimp xcf") {
    throw new Error("Invalid GIMP XCF header.");
  }
  const version = dec.decode(bytes.subarray(9, 13));
  const use64 = version >= "v011";
  const readPtr = (off: number) => (use64 ? Number(dv.getBigUint64(off, false)) : dv.getUint32(off, false));
  const ptrSize = use64 ? 8 : 4;

  const width = dv.getUint32(14, false);
  const height = dv.getUint32(18, false);
  let compression = 0;

  let pos = 26;
  while (pos + 8 <= bytes.length) {
    const propType = dv.getUint32(pos, false);
    const propLen = dv.getUint32(pos + 4, false);
    if (propType === 0) {
      pos += 8;
      break;
    }
    if (propType === 17 && propLen >= 1) compression = bytes[pos + 8];
    pos += 8 + propLen;
  }

  const firstLayerPtr = readPtr(pos);
  if (!firstLayerPtr) throw new Error("XCF has no layers.");
  const lw = dv.getUint32(firstLayerPtr, false);
  const lh = dv.getUint32(firstLayerPtr + 4, false);
  const bppMap = [3, 4, 1, 2, 1, 2];
  const ltype = dv.getUint32(firstLayerPtr + 8, false);
  const bpp = bppMap[ltype] ?? 4;

  let lp = firstLayerPtr + 12;
  const nameLen = dv.getUint32(lp, false);
  lp += 4 + nameLen;
  while (lp + 8 <= bytes.length) {
    const pt = dv.getUint32(lp, false);
    const pl = dv.getUint32(lp + 4, false);
    lp += 8 + pl;
    if (pt === 0) break;
  }

  const hierPtr = readPtr(lp);
  const hLevelPtr = readPtr(hierPtr + 12);
  let tp = hLevelPtr + 8;

  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 255; rgba[i + 1] = 255; rgba[i + 2] = 255; rgba[i + 3] = 255;
  }

  const cols = Math.ceil(lw / 64);
  const rows = Math.ceil(lh / 64);
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const tileOff = readPtr(tp);
      tp += ptrSize;
      if (!tileOff) break;
      const tw = Math.min(64, lw - tx * 64);
      const th = Math.min(64, lh - ty * 64);
      const nPx = tw * th;

      const planes: Uint8Array[] = [];
      let cur = tileOff;
      for (let ch = 0; ch < bpp; ch++) {
        if (compression === 1) {
          const decP = decodeXcfRle(bytes, cur, nPx);
          planes.push(decP.plane);
          cur = decP.nextPos;
        } else {
          planes.push(bytes.subarray(cur, cur + nPx));
          cur += nPx;
        }
      }
      for (let y = 0; y < th && ty * 64 + y < height; y++) {
        for (let x = 0; x < tw && tx * 64 + x < width; x++) {
          const si = y * tw + x;
          const di = ((ty * 64 + y) * width + (tx * 64 + x)) * 4;
          rgba[di] = planes[0]?.[si] ?? 0;
          rgba[di + 1] = bpp >= 3 ? (planes[1]?.[si] ?? 0) : rgba[di];
          rgba[di + 2] = bpp >= 3 ? (planes[2]?.[si] ?? 0) : rgba[di];
          rgba[di + 3] = bpp === 4 ? (planes[3]?.[si] ?? 255) : bpp === 2 ? (planes[1]?.[si] ?? 255) : 255;
        }
      }
    }
  }
  return new ImageData(rgba, width, height);
}

/* ---------- Embedded Image Preview Scanner ---------- */
function findAllPngAndJpg(bytes: Uint8Array): { ext: string; data: Uint8Array }[] {
  const results: { ext: string; data: Uint8Array }[] = [];
  for (let i = 0; i < bytes.length - 8; i++) {
    if (bytes[i] === 0x89 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x4e && bytes[i + 3] === 0x47) {
      // Find IEND
      for (let j = i + 8; j < bytes.length - 7; j++) {
        if (bytes[j] === 0x49 && bytes[j + 1] === 0x45 && bytes[j + 2] === 0x4e && bytes[j + 3] === 0x44) {
          results.push({ ext: "png", data: bytes.subarray(i, j + 8) });
          i = j + 8;
          break;
        }
      }
    } else if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      for (let j = i + 4; j < bytes.length - 1; j++) {
        if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) {
          if (j + 2 - i > 4096) results.push({ ext: "jpg", data: bytes.subarray(i, j + 2) });
          i = j + 2;
          break;
        }
      }
    }
  }
  return results;
}

workerScope.onmessage = async (event) => {
  try {
    const payload = event.data;
    const { action, files } = payload;
    if (!files || files.length === 0) throw new Error("Drop at least one design or font file.");

    const f0 = files[0];
    const base = baseName(f0.name);
    workerScope.postMessage({ type: "progress", percent: 25, stage: `Running ${action}...` });

    switch (action) {
      case "font-convert": {
        const target = String(payload.targetFormat || "woff2");
        const convertOne = async (f: InputFile) => {
          const sfnt = await decodeToSfntBytes(f.buffer);
          const stem = baseName(f.name);
          if (target === "woff2") {
            return { name: `${stem}.woff2`, mime: "font/woff2", bytes: await woff2Compress(sfnt) };
          }
          if (target === "woff") {
            return { name: `${stem}.woff`, mime: "font/woff", bytes: await wrapSfntToWoff1(sfnt) };
          }
          if (target === "otf") {
            const parsed = opentype.parse(toTransferableBuffer(sfnt));
            return { name: `${stem}.otf`, mime: "font/otf", bytes: new Uint8Array(parsed.toArrayBuffer()) };
          }
          return { name: `${stem}.ttf`, mime: "font/ttf", bytes: sfnt };
        };

        if (files.length === 1) {
          const out = await convertOne(f0);
          respondBytes(out.name, out.mime, out.bytes, { format: target.toUpperCase() });
          return;
        }
        const zip = new JSZip();
        for (const f of files) {
          const out = await convertOne(f);
          zip.file(out.name, out.bytes);
        }
        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          { type: "success", fileName: `converted-fonts-${target}.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { fonts: files.length } },
          [zipBuf]
        );
        return;
      }

      case "font-subset": {
        const sfnt = await decodeToSfntBytes(f0.buffer);
        const font = opentype.parse(toTransferableBuffer(sfnt));
        const customText = String(payload.subsetText || "").trim();
        const preset = String(payload.preset || "latin-basic");
        const charsStr =
          customText ||
          (preset === "digits"
            ? "0123456789.,+-%$€£¥₹ "
            : "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,!?-_'\"():;/");

        const notdef = font.glyphs.get(0);
        const picked = [notdef];
        const seen = new Set<number>([0]);
        for (const ch of new Set(Array.from(charsStr))) {
          const g = font.charToGlyph(ch);
          if (g && !seen.has(g.index)) {
            seen.add(g.index);
            picked.push(g);
          }
        }

        const subsetFont = new opentype.Font({
          familyName: font.names.fontFamily?.en || base,
          styleName: font.names.fontSubfamily?.en || "Regular",
          unitsPerEm: font.unitsPerEm,
          ascender: font.ascender,
          descender: font.descender,
          glyphs: picked,
        });

        const subsetSfnt = new Uint8Array(subsetFont.toArrayBuffer());
        const target = String(payload.targetFormat || "woff2");
        if (target === "ttf") {
          respondBytes(`${base}-subset.ttf`, "font/ttf", subsetSfnt, {
            originalGlyphs: font.numGlyphs,
            subsetGlyphs: picked.length,
          });
          return;
        }
        const woff2Bytes = await woff2Compress(subsetSfnt);
        respondBytes(`${base}-subset.woff2`, "font/woff2", woff2Bytes, {
          originalGlyphs: font.numGlyphs,
          subsetGlyphs: picked.length,
        });
        return;
      }

      case "font-inspector": {
        const sfnt = await decodeToSfntBytes(f0.buffer);
        const font = opentype.parse(toTransferableBuffer(sfnt));
        const family = font.names.fontFamily?.en || base;
        const style = font.names.fontSubfamily?.en || "Regular";
        const sample = String(payload.sampleText || "The quick brown fox jumps 0123456789");
        const pathSvg = font.getPath(sample, 24, 90, 44).toSVG(2);
        const svgDoc = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 140" width="1100" height="140">\n  <rect width="100%" height="100%" fill="#0F172A"/>\n  <g fill="#F8FAFC">${pathSvg}</g>\n</svg>\n`;
        const css = `@font-face {\n  font-family: "${family}";\n  src: url("${f0.name}") format("${f0.name.split(".").pop()?.toLowerCase() === "woff2" ? "woff2" : "truetype"}");\n  font-weight: 400;\n  font-style: ${style.toLowerCase().includes("italic") ? "italic" : "normal"};\n  font-display: swap;\n}\n`;
        const metrics = {
          family,
          style,
          numGlyphs: font.numGlyphs,
          unitsPerEm: font.unitsPerEm,
          ascender: font.ascender,
          descender: font.descender,
          tables: Object.keys(font.tables),
        };

        const zip = new JSZip();
        zip.file(`${base}-preview.svg`, svgDoc);
        zip.file("font-face.css", css);
        zip.file("metrics.json", JSON.stringify(metrics, null, 2));
        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          { type: "success", fileName: `${base}-font-lab.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { glyphs: font.numGlyphs, family } },
          [zipBuf]
        );
        return;
      }

      case "eps-to-svg": {
        const raw = dec.decode(f0.buffer);
        const svg = parseEpsToSvg(raw);
        respondText(`${base}.svg`, "image/svg+xml", svg, { converted: "EPS → SVG" });
        return;
      }

      case "svg-recolor": {
        let svg = dec.decode(f0.buffer);
        const newColor = String(payload.targetColor || "#2563EB").trim();
        const findColor = String(payload.findColor || "").trim();

        if (findColor) {
          const escaped = findColor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          svg = svg.replace(new RegExp(escaped, "gi"), newColor);
        } else {
          svg = svg.replace(/\b(fill|stroke)=["'](?!none|transparent|url\()[^"']+["']/gi, `$1="${newColor}"`);
        }

        if (payload.outputFormat === "png-300dpi") {
          const { svg: sized, width, height } = ensureSvgDimensions(svg, 1200);
          const bmp = await createImageBitmap(new Blob([sized], { type: "image/svg+xml" }));
          const c = new OffscreenCanvas(width, height);
          const ctx = c.getContext("2d");
          if (!ctx) {
            bmp.close();
            throw new Error("OffscreenCanvas unavailable.");
          }
          ctx.drawImage(bmp, 0, 0, width, height);
          bmp.close();
          const pngBytes = setPng300Dpi(new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer()), 300);
          respondBytes(`${base}-300dpi.png`, "image/png", pngBytes, { width, height, dpi: 300 });
          return;
        }
        respondText(`${base}-recolored.svg`, "image/svg+xml", svg, { color: newColor });
        return;
      }

      case "app-asset-slicer": {
        let blobInput: Blob;
        if (f0.name.toLowerCase().endsWith(".svg")) {
          const { svg } = ensureSvgDimensions(dec.decode(f0.buffer), 1024);
          blobInput = new Blob([svg], { type: "image/svg+xml" });
        } else {
          blobInput = new Blob([f0.buffer], { type: f0.type || "image/png" });
        }
        const bmp = await createImageBitmap(blobInput);
        const basePx = Math.max(16, Math.min(512, Number(payload.baseSizePx ?? 64)));
        const zip = new JSZip();

        const renderSize = async (w: number, h: number) => {
          const c = new OffscreenCanvas(w, h);
          const ctx = c.getContext("2d");
          if (!ctx) throw new Error("OffscreenCanvas unavailable.");
          ctx.drawImage(bmp, 0, 0, w, h);
          return (await c.convertToBlob({ type: "image/png" })).arrayBuffer();
        };

        for (const mult of [1, 2, 3]) {
          zip.file(`ios/${base}@${mult}x.png`, await renderSize(basePx * mult, basePx * mult));
        }
        const densities: [string, number][] = [
          ["drawable-mdpi", 1],
          ["drawable-hdpi", 1.5],
          ["drawable-xhdpi", 2],
          ["drawable-xxhdpi", 3],
          ["drawable-xxxhdpi", 4],
        ];
        for (const [dir, mult] of densities) {
          const sz = Math.round(basePx * mult);
          zip.file(`android/${dir}/${base}.png`, await renderSize(sz, sz));
        }
        bmp.close();

        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          { type: "success", fileName: `${base}-mobile-assets.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { files: 8, basePx } },
          [zipBuf]
        );
        return;
      }

      case "ico-wmf-unpack": {
        const lower = f0.name.toLowerCase();
        const bytes = new Uint8Array(f0.buffer);
        const zip = new JSZip();
        let count = 0;

        if (lower.endsWith(".ico")) {
          const dv = new DataView(f0.buffer);
          const nImages = dv.getUint16(4, true);
          for (let i = 0; i < nImages; i++) {
            const off = 6 + i * 16;
            const w = bytes[off] || 256;
            const h = bytes[off + 1] || 256;
            const size = dv.getUint32(off + 8, true);
            const dataOff = dv.getUint32(off + 12, true);
            const slice = bytes.subarray(dataOff, dataOff + size);
            if (slice[0] === 0x89 && slice[1] === 0x50) {
              zip.file(`${base}-${w}x${h}.png`, slice);
              count++;
            } else {
              zip.file(`${base}-${w}x${h}.bmp.dib`, slice);
              count++;
            }
          }
        } else if (lower.endsWith(".icns")) {
          const dv = new DataView(f0.buffer);
          let pos = 8;
          while (pos + 8 <= bytes.length) {
            const type = dec.decode(bytes.subarray(pos, pos + 4));
            const len = dv.getUint32(pos + 4, false);
            if (len < 8 || pos + len > bytes.length) break;
            const slice = bytes.subarray(pos + 8, pos + len);
            if (slice[0] === 0x89 && slice[1] === 0x50) {
              zip.file(`${base}-${type}.png`, slice);
              count++;
            }
            pos += len;
          }
        } else {
          // .wmf / .emf embedded images + text summary
          const imgs = findAllPngAndJpg(bytes);
          imgs.forEach((im, idx) => {
            zip.file(`${base}-embedded-${idx + 1}.${im.ext}`, im.data);
            count++;
          });
          if (count === 0) {
            zip.file(`${base}-vector-info.txt`, `Parsed ${f0.name} (${bytes.length} bytes). No embedded raster PNG/JPG streams.`);
            count = 1;
          }
        }

        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          { type: "success", fileName: `${base}-unpacked.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { layers: count } },
          [zipBuf]
        );
        return;
      }

      case "print-cmyk-dpi": {
        let srcBmp: ImageBitmap;
        if (f0.name.toLowerCase().endsWith(".pdf")) {
          const { doc, destroy } = await openPdfDocument(f0.buffer);
          try {
            const page = await doc.getPage(1);
            const vp = page.getViewport({ scale: 2.0 });
            const c = new OffscreenCanvas(Math.round(vp.width), Math.round(vp.height));
            const ctx = c.getContext("2d");
            if (!ctx) throw new Error("OffscreenCanvas unavailable.");
            ctx.fillStyle = "#FFFFFF";
            ctx.fillRect(0, 0, c.width, c.height);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await (page as any).render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
            srcBmp = await createImageBitmap(c);
          } finally {
            await destroy();
          }
        } else {
          srcBmp = await createImageBitmap(new Blob([f0.buffer], { type: f0.type || "image/png" }));
        }

        const bleedPx = payload.addBleedMarks !== false ? 36 : 0; // ~3mm @ 300 DPI
        const outW = srcBmp.width + bleedPx * 2;
        const outH = srcBmp.height + bleedPx * 2;
        const canvas = new OffscreenCanvas(outW, outH);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          srcBmp.close();
          throw new Error("OffscreenCanvas unavailable.");
        }
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, outW, outH);
        ctx.drawImage(srcBmp, bleedPx, bleedPx);
        srcBmp.close();

        if (bleedPx > 0) {
          ctx.strokeStyle = "#0F172A";
          ctx.lineWidth = 2;
          const drawMark = (x1: number, y1: number, x2: number, y2: number) => {
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          };
          drawMark(0, bleedPx, 24, bleedPx);
          drawMark(bleedPx, 0, bleedPx, 24);
          drawMark(outW, bleedPx, outW - 24, bleedPx);
          drawMark(outW - bleedPx, 0, outW - bleedPx, 24);
          drawMark(0, outH - bleedPx, 24, outH - bleedPx);
          drawMark(bleedPx, outH, bleedPx, outH - 24);
          drawMark(outW, outH - bleedPx, outW - 24, outH - bleedPx);
          drawMark(outW - bleedPx, outH, outW - bleedPx, outH - 24);
        }

        const targetFmt = String(payload.targetFormat || "png-300dpi");
        if (targetFmt === "pdf-print") {
          const jpgBlob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.96 });
          const pdfDoc = await PDFDocument.create();
          const img = await pdfDoc.embedJpg(await jpgBlob.arrayBuffer());
          const ptW = (outW / 300) * 72;
          const ptH = (outH / 300) * 72;
          const page = pdfDoc.addPage([ptW, ptH]);
          page.drawImage(img, { x: 0, y: 0, width: ptW, height: ptH });
          // Registration bar using real PDF DeviceCMYK color space
          page.drawRectangle({ x: 8, y: 4, width: 14, height: 4, color: cmyk(1, 0, 0, 0) });
          page.drawRectangle({ x: 24, y: 4, width: 14, height: 4, color: cmyk(0, 1, 0, 0) });
          page.drawRectangle({ x: 40, y: 4, width: 14, height: 4, color: cmyk(0, 0, 1, 0) });
          page.drawRectangle({ x: 56, y: 4, width: 14, height: 4, color: cmyk(0, 0, 0, 1) });
          respondBytes(`${base}-print-ready.pdf`, "application/pdf", await pdfDoc.save(), { dpi: 300 });
          return;
        }

        if (targetFmt === "jpg-300dpi") {
          const jpgBytes = setJpeg300Dpi(new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.96 })).arrayBuffer()), 300);
          respondBytes(`${base}-300dpi.jpg`, "image/jpeg", jpgBytes, { dpi: 300, width: outW, height: outH });
          return;
        }

        const pngBytes = setPng300Dpi(new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer()), 300);
        respondBytes(`${base}-300dpi.png`, "image/png", pngBytes, { dpi: 300, width: outW, height: outH });
        return;
      }

      case "wcag-contrast-sim": {
        const mode = String(payload.mode || "protanopia");
        const bmp = await createImageBitmap(new Blob([f0.buffer], { type: f0.type || "image/png" }));
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        const ctx = c.getContext("2d");
        if (!ctx) {
          bmp.close();
          throw new Error("OffscreenCanvas unavailable.");
        }
        ctx.drawImage(bmp, 0, 0);
        bmp.close();

        const imgData = ctx.getImageData(0, 0, c.width, c.height);
        const d = imgData.data;

        if (mode === "contrast-audit") {
          const lum = (r: number, g: number, b: number) => {
            const ch = [r / 255, g / 255, b / 255].map((v) =>
              v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
            );
            return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
          };
          let minL = 1, maxL = 0;
          let darkRgb: [number, number, number] = [0, 0, 0];
          let lightRgb: [number, number, number] = [255, 255, 255];
          const step = Math.max(4, Math.floor(d.length / 40000) * 4);
          for (let i = 0; i < d.length; i += step) {
            const L = lum(d[i], d[i + 1], d[i + 2]);
            if (L < minL) {
              minL = L;
              darkRgb = [d[i], d[i + 1], d[i + 2]];
            }
            if (L > maxL) {
              maxL = L;
              lightRgb = [d[i], d[i + 1], d[i + 2]];
            }
          }
          const ratio = Number(((maxL + 0.05) / (minL + 0.05)).toFixed(2));
          respondText(
            `${base}-wcag-audit.json`,
            "application/json",
            JSON.stringify(
              {
                fileName: f0.name,
                contrastRatio: ratio,
                wcagAA: ratio >= 4.5 ? "PASS" : "FAIL",
                wcagAAA: ratio >= 7.0 ? "PASS" : "FAIL",
                wcagLargeAA: ratio >= 3.0 ? "PASS" : "FAIL",
                darkestSampleRgb: darkRgb,
                lightestSampleRgb: lightRgb,
              },
              null,
              2
            ) + "\n",
            { contrastRatio: ratio, wcagAA: ratio >= 4.5 ? "PASS" : "FAIL" }
          );
          return;
        }

        // Colorblind simulation 3x3 matrices (Machado / Vienot approximations)
        const matrices: Record<string, number[]> = {
          protanopia: [0.567, 0.433, 0, 0.558, 0.442, 0, 0, 0.242, 0.758],
          deuteranopia: [0.625, 0.375, 0, 0.7, 0.3, 0, 0, 0.3, 0.7],
          tritanopia: [0.95, 0.05, 0, 0, 0.433, 0.567, 0, 0.475, 0.525],
        };
        const m = matrices[mode] ?? matrices.protanopia;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], g = d[i + 1], b = d[i + 2];
          d[i] = Math.min(255, Math.round(r * m[0] + g * m[1] + b * m[2]));
          d[i + 1] = Math.min(255, Math.round(r * m[3] + g * m[4] + b * m[5]));
          d[i + 2] = Math.min(255, Math.round(r * m[6] + g * m[7] + b * m[8]));
        }
        ctx.putImageData(imgData, 0, 0);
        await respondBlob(`${base}-${mode}.png`, await c.convertToBlob({ type: "image/png" }), { simulation: mode });
        return;
      }

      case "indesign-inspect": {
        const lower = f0.name.toLowerCase();
        const zipOut = new JSZip();
        let extracted = 0;

        if (lower.endsWith(".idml")) {
          const z = await JSZip.loadAsync(f0.buffer);
          const storyTexts: string[] = [];
          for (const path of Object.keys(z.files).sort()) {
            if (path.startsWith("Stories/") && path.endsWith(".xml")) {
              const xml = await z.file(path)?.async("string");
              if (xml) {
                const runs = Array.from(xml.matchAll(/<Content>([\s\S]*?)<\/Content>/gi), (m) => m[1]);
                if (runs.length) storyTexts.push(`## ${path}\n${runs.join(" ")}`);
              }
            } else if (/\.(png|jpe?g)$/i.test(path)) {
              zipOut.file(path.split("/").pop() || "preview.jpg", await z.file(path)!.async("uint8array"));
              extracted++;
            }
          }
          zipOut.file(`${base}-stories.md`, storyTexts.join("\n\n") || "No story XML text found.");
          zipOut.file("structure.json", JSON.stringify({ entries: Object.keys(z.files).slice(0, 120) }, null, 2));
        } else {
          // .indd binary XMP <xmpGImg:image> & embedded previews
          const raw = dec.decode(f0.buffer);
          const xmpImg = raw.match(/<xmpGImg:image>([\s\S]*?)<\/xmpGImg:image>/);
          if (xmpImg) {
            const b64 = xmpImg[1].replace(/&#xA;/g, "").replace(/\s+/g, "");
            const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            zipOut.file(`${base}-xmp-preview.jpg`, bin);
            extracted++;
          }
          const embedded = findAllPngAndJpg(new Uint8Array(f0.buffer));
          embedded.forEach((e, idx) => {
            zipOut.file(`${base}-preview-${idx + 1}.${e.ext}`, e.data);
            extracted++;
          });
          if (extracted === 0) {
            zipOut.file("inspect-note.txt", `Inspected ${f0.name} (${f0.buffer.byteLength} bytes). No embedded JPEG/XMP preview present.`);
          }
        }

        const zipBuf = await zipOut.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          { type: "success", fileName: `${base}-indesign.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { previewsFound: extracted } },
          [zipBuf]
        );
        return;
      }

      case "corel-sketch-preview": {
        const lower = f0.name.toLowerCase();
        if (lower.endsWith(".xcf")) {
          const imgData = decodeXcfToImageData(new Uint8Array(f0.buffer));
          const c = new OffscreenCanvas(imgData.width, imgData.height);
          const ctx = c.getContext("2d");
          if (!ctx) throw new Error("OffscreenCanvas unavailable.");
          ctx.putImageData(imgData, 0, 0);
          await respondBlob(`${base}-xcf-preview.png`, await c.convertToBlob({ type: "image/png" }), {
            width: imgData.width,
            height: imgData.height,
          });
          return;
        }

        const zipOut = new JSZip();
        let count = 0;
        const bytes = new Uint8Array(f0.buffer);
        // .sketch, modern .cdr, or ZIP-based .fig
        if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
          const z = await JSZip.loadAsync(f0.buffer);
          for (const path of Object.keys(z.files)) {
            if (/\.(png|jpe?g|svg)$/i.test(path)) {
              zipOut.file(path.replace(/\//g, "_"), await z.file(path)!.async("uint8array"));
              count++;
            }
          }
          const docJson = z.file("document.json");
          if (docJson) zipOut.file("document.json", await docJson.async("uint8array"));
        } else {
          const imgs = findAllPngAndJpg(bytes);
          imgs.forEach((im, idx) => {
            zipOut.file(`${base}-preview-${idx + 1}.${im.ext}`, im.data);
            count++;
          });
        }
        if (count === 0) throw new Error("No embedded preview image or ZIP layer found in design file.");
        const zipBuf = await zipOut.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          { type: "success", fileName: `${base}-previews.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { previewsExtracted: count } },
          [zipBuf]
        );
        return;
      }

      default:
        throw new Error(`Unsupported design-font action: ${action}`);
    }
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Design/font worker failed.",
    });
  }
};

