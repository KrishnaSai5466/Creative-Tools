import exifr from "exifr";
import * as dicomParser from "dicom-parser";
import { GIFEncoder, applyPalette, quantize } from "gifenc";
import { decompressFrames, parseGIF } from "gifuct-js";
import JSZip from "jszip";
import { parseCubeLut, sampleLutTrilinear } from "@/lib/lut-core";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface InputFile {
  name: string;
  type: string;
  buffer: ArrayBuffer;
}

interface ImageStudioPayload {
  action: string;
  files: InputFile[];
  [key: string]: unknown;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ImageStudioPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8");

function respondBlob(fileName: string, blob: Blob, meta?: Record<string, string | number>) {
  blob.arrayBuffer().then((buffer) => {
    workerScope.postMessage(
      { type: "success", fileName, mimeType: blob.type || "application/octet-stream", buffer, meta },
      [buffer]
    );
  });
}

function respondBytes(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
  meta?: Record<string, string | number>
) {
  const buf = toTransferableBuffer(bytes);
  workerScope.postMessage({ type: "success", fileName, mimeType, buffer: buf, meta }, [buf]);
}

function respondText(
  fileName: string,
  mimeType: string,
  content: string,
  meta?: Record<string, string | number>
) {
  respondBytes(fileName, mimeType, enc.encode(content), meta);
}

function baseName(name: string): string {
  return name.replace(/\.[^/.]+$/, "") || "image";
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16) || 255,
    parseInt(clean.slice(2, 4), 16) || 255,
    parseInt(clean.slice(4, 6), 16) || 255,
  ];
}

async function decodeBitmap(file: InputFile): Promise<ImageBitmap> {
  const blob = new Blob([file.buffer], { type: file.type || "image/png" });
  return createImageBitmap(blob);
}

/* ---------- Passport Corner-BFS Background Replacer ---------- */
function replaceBackdropFlood(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  replacementHex: string,
  tolerance = 46
) {
  const [tr, tg, tb] = hexToRgb(replacementHex);
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const seedIdx = 0;
  const sr = data[seedIdx];
  const sg = data[seedIdx + 1];
  const sb = data[seedIdx + 2];

  const pushIfMatch = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const pos = y * w + x;
    if (visited[pos]) return;
    const p = pos * 4;
    const dist = Math.hypot(data[p] - sr, data[p + 1] - sg, data[p + 2] - sb);
    if (dist <= tolerance) {
      visited[pos] = 1;
      queue[tail++] = pos;
    }
  };

  for (let x = 0; x < w; x++) {
    pushIfMatch(x, 0);
    pushIfMatch(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    pushIfMatch(0, y);
    pushIfMatch(w - 1, y);
  }

  while (head < tail) {
    const pos = queue[head++];
    const p = pos * 4;
    data[p] = tr;
    data[p + 1] = tg;
    data[p + 2] = tb;
    data[p + 3] = 255;
    const x = pos % w;
    const y = (pos - x) / w;
    pushIfMatch(x + 1, y);
    pushIfMatch(x - 1, y);
    pushIfMatch(x, y + 1);
    pushIfMatch(x, y - 1);
  }
}

/* ---------- Minimal Binary EXIF APP1 Writer for JPEG Patch ---------- */
function injectBasicExifJpeg(jpegBytes: Uint8Array, artist: string, copyright: string): Uint8Array {
  const asciiEntries: { tag: number; text: string }[] = [];
  if (artist.trim()) asciiEntries.push({ tag: 0x013b, text: artist.trim() });
  if (copyright.trim()) asciiEntries.push({ tag: 0x8298, text: copyright.trim() });
  if (asciiEntries.length === 0) return jpegBytes;

  const ifdOffset = 8;
  const dirSize = 2 + asciiEntries.length * 12 + 4;
  let strCursor = ifdOffset + dirSize;
  const encodedStrings = asciiEntries.map((e) => {
    const bytes = enc.encode(e.text + "\0");
    const entry = { tag: e.tag, bytes, offset: strCursor };
    strCursor += bytes.length;
    return entry;
  });

  const tiffLen = strCursor;
  const app1PayloadLen = 2 + 6 + tiffLen; // length field (2) + "Exif\0\0" (6) + TIFF
  const app1 = new Uint8Array(2 + app1PayloadLen);
  const dv = new DataView(app1.buffer);
  app1[0] = 0xff;
  app1[1] = 0xe1;
  dv.setUint16(2, app1PayloadLen, false);
  app1.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 4); // Exif\0\0
  const tStart = 10;
  app1.set([0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08], tStart); // Big-endian TIFF + IFD0@8
  dv.setUint16(tStart + ifdOffset, encodedStrings.length, false);
  encodedStrings.forEach((e, idx) => {
    const eOff = tStart + ifdOffset + 2 + idx * 12;
    dv.setUint16(eOff, e.tag, false);
    dv.setUint16(eOff + 2, 2, false); // ASCII
    dv.setUint32(eOff + 4, e.bytes.length, false);
    dv.setUint32(eOff + 8, e.offset, false);
    app1.set(e.bytes, tStart + e.offset);
  });

  // Insert APP1 right after JPEG SOI (0xFF 0xD8)
  const out = new Uint8Array(2 + app1.length + (jpegBytes.length - 2));
  out.set(jpegBytes.subarray(0, 2), 0);
  out.set(app1, 2);
  out.set(jpegBytes.subarray(2), 2 + app1.length);
  return out;
}

/* ---------- Binary Windows .ICO Multi-Size Writer ---------- */
function buildIcoContainer(pngImages: { size: number; bytes: Uint8Array }[]): Uint8Array {
  const headerSize = 6 + pngImages.length * 16;
  const totalBytes = headerSize + pngImages.reduce((s, i) => s + i.bytes.length, 0);
  const out = new Uint8Array(totalBytes);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0, true);
  dv.setUint16(2, 1, true); // Icon type
  dv.setUint16(4, pngImages.length, true);

  let dataOff = headerSize;
  pngImages.forEach((img, idx) => {
    const entryOff = 6 + idx * 16;
    out[entryOff] = img.size >= 256 ? 0 : img.size;
    out[entryOff + 1] = img.size >= 256 ? 0 : img.size;
    dv.setUint16(entryOff + 4, 1, true);
    dv.setUint16(entryOff + 6, 32, true);
    dv.setUint32(entryOff + 8, img.bytes.length, true);
    dv.setUint32(entryOff + 12, dataOff, true);
    out.set(img.bytes, dataOff);
    dataOff += img.bytes.length;
  });
  return out;
}

/* ---------- Embedded Preview JPEG Scanner for Camera RAW ---------- */
function extractLargestEmbeddedJpeg(bytes: Uint8Array): Uint8Array | null {
  let best: Uint8Array | null = null;
  for (let i = 0; i < bytes.length - 4; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      let end = -1;
      for (let j = i + 4; j < bytes.length - 1; j++) {
        if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) {
          end = j + 2;
          // Continue if inner thumbnail ended early; validate only large blocks
          if (end - i > 16384) break;
        }
      }
      if (end > i + 8192) {
        const candidate = bytes.subarray(i, end);
        if (!best || candidate.length > best.length) best = candidate;
        i = end;
      }
    }
  }
  return best;
}

workerScope.onmessage = async (event) => {
  try {
    const payload = event.data;
    const { action, files } = payload;

    const allowNoFile = action === "img-base64" && payload.mode === "decode";
    if (!allowNoFile && (!files || files.length === 0)) {
      throw new Error("Drop at least one image file to process.");
    }

    const f0 = files[0];
    const base = f0 ? baseName(f0.name) : "decoded-image";
    workerScope.postMessage({ type: "progress", percent: 25, stage: `Running ${action} in browser RAM...` });

    switch (action) {
      case "img-passport-sheet": {
        const bmp = await decodeBitmap(f0);
        const sheetW = payload.sheetSize === "4x6" ? 1200 : 2480;
        const sheetH = payload.sheetSize === "4x6" ? 1800 : 3508;
        const photoAspect = String(payload.photoAspect || "35x45");
        const photoW = photoAspect === "2x2" ? 600 : 413;
        const photoH = photoAspect === "2x2" ? 600 : 531;
        const count = Math.max(1, Math.min(12, Number(payload.photoCount || 8)));
        const bgColor = String(payload.bgColor || "#FFFFFF");

        const singleCanvas = new OffscreenCanvas(photoW, photoH);
        const sCtx = singleCanvas.getContext("2d");
        if (!sCtx) throw new Error("OffscreenCanvas unavailable.");
        const srcRatio = bmp.width / bmp.height;
        const dstRatio = photoW / photoH;
        let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
        if (srcRatio > dstRatio) {
          sw = bmp.height * dstRatio;
          sx = (bmp.width - sw) / 2;
        } else {
          sh = bmp.width / dstRatio;
          sy = (bmp.height - sh) / 2;
        }
        sCtx.drawImage(bmp, sx, sy, sw, sh, 0, 0, photoW, photoH);
        bmp.close();

        if (bgColor !== "keep") {
          const imgData = sCtx.getImageData(0, 0, photoW, photoH);
          replaceBackdropFlood(imgData.data, photoW, photoH, bgColor);
          sCtx.putImageData(imgData, 0, 0);
        }

        const sheet = new OffscreenCanvas(sheetW, sheetH);
        const ctx = sheet.getContext("2d");
        if (!ctx) throw new Error("OffscreenCanvas unavailable.");
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, sheetW, sheetH);

        const gap = 48;
        const cols = Math.max(1, Math.floor((sheetW - gap) / (photoW + gap)));
        const rowsNeeded = Math.ceil(count / cols);
        const totalGridW = Math.min(count, cols) * photoW + (Math.min(count, cols) - 1) * gap;
        const totalGridH = rowsNeeded * photoH + (rowsNeeded - 1) * gap;
        const startX = Math.max(24, (sheetW - totalGridW) / 2);
        const startY = Math.max(24, (sheetH - totalGridH) / 2);

        for (let i = 0; i < count; i++) {
          const r = Math.floor(i / cols);
          const c = i % cols;
          const x = startX + c * (photoW + gap);
          const y = startY + r * (photoH + gap);
          ctx.drawImage(singleCanvas, x, y);
          ctx.strokeStyle = "#CBD5E1";
          ctx.lineWidth = 2;
          ctx.strokeRect(x, y, photoW, photoH);
        }

        const outBlob = await sheet.convertToBlob({ type: "image/jpeg", quality: 0.95 });
        respondBlob(`${base}-passport-sheet.jpg`, outBlob, { photosTiled: count });
        return;
      }

      case "img-exif-view": {
        const mode = String(payload.outputMode || "report");
        if (mode === "patch-jpeg") {
          const bmp = await decodeBitmap(f0);
          const canvas = new OffscreenCanvas(bmp.width, bmp.height);
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            bmp.close();
            throw new Error("OffscreenCanvas unavailable.");
          }
          ctx.drawImage(bmp, 0, 0);
          bmp.close();
          const jpegBlob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.94 });
          const rawBytes = new Uint8Array(await jpegBlob.arrayBuffer());
          const patched = injectBasicExifJpeg(
            rawBytes,
            String(payload.artist || ""),
            String(payload.copyright || "")
          );
          respondBytes(`${base}-tagged.jpg`, "image/jpeg", patched, { exifUpdated: "Artist/Copyright" });
          return;
        }

        const tags = (await exifr.parse(f0.buffer, { iptc: true, xmp: true, gps: true, ihdr: true })) ?? {};
        const report = JSON.stringify({ fileName: f0.name, byteLength: f0.buffer.byteLength, metadata: tags }, null, 2) + "\n";
        respondText(`${base}-exif-report.json`, "application/json", report, {
          tagsFound: Object.keys(tags).length,
        });
        return;
      }

      case "img-raster-to-svg": {
        const bmp = await decodeBitmap(f0);
        const maxColors = Math.max(2, Math.min(16, Number(payload.colorCount || 6)));
        const skipBg = payload.skipBackground !== false;
        const scale = Math.min(1, 320 / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * scale));
        const h = Math.max(1, Math.round(bmp.height * scale));
        const canvas = new OffscreenCanvas(w, h);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          bmp.close();
          throw new Error("OffscreenCanvas unavailable.");
        }
        ctx.drawImage(bmp, 0, 0, w, h);
        bmp.close();
        const rgba = ctx.getImageData(0, 0, w, h).data;
        const palette = quantize(rgba, maxColors, { format: "rgb565" });
        const indexed = applyPalette(rgba, palette, "rgb565");

        const bgIdx = indexed[0];
        const pathsByColor = new Map<number, string[]>();
        for (let y = 0; y < h; y++) {
          let x = 0;
          while (x < w) {
            const idx = indexed[y * w + x];
            const alpha = rgba[(y * w + x) * 4 + 3];
            if (alpha < 20 || (skipBg && idx === bgIdx)) {
              x++;
              continue;
            }
            let runEnd = x + 1;
            while (
              runEnd < w &&
              indexed[y * w + runEnd] === idx &&
              rgba[(y * w + runEnd) * 4 + 3] >= 20
            ) {
              runEnd++;
            }
            const segs = pathsByColor.get(idx) ?? [];
            segs.push(`M${x} ${y}h${runEnd - x}v1h-${runEnd - x}z`);
            pathsByColor.set(idx, segs);
            x = runEnd;
          }
        }

        const pathEls = Array.from(pathsByColor.entries()).map(([idx, dList]) => {
          const [r, g, b] = palette[idx];
          const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
          return `  <path fill="${hex}" d="${dList.join("")}"/>`;
        });
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">\n${pathEls.join("\n")}\n</svg>\n`;
        respondText(`${base}-traced.svg`, "image/svg+xml", svg, { colors: pathEls.length });
        return;
      }

      case "img-raw-convert": {
        const bytes = new Uint8Array(f0.buffer);
        const jpeg = extractLargestEmbeddedJpeg(bytes);
        if (!jpeg) {
          throw new Error("No embedded preview JPEG stream found in this camera RAW file.");
        }
        const rawBlob = new Blob([toTransferableBuffer(jpeg)], { type: "image/jpeg" });
        const outFmt = String(payload.outputFormat || "image/jpeg");
        const ext = outFmt === "image/png" ? "png" : outFmt === "image/webp" ? "webp" : "jpg";
        const bmp = await createImageBitmap(rawBlob);
        const canvas = new OffscreenCanvas(bmp.width, bmp.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          bmp.close();
          throw new Error("OffscreenCanvas unavailable.");
        }
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        const outBlob = await canvas.convertToBlob({ type: outFmt, quality: 0.94 });
        respondBlob(`${base}.${ext}`, outBlob, { width: canvas.width, height: canvas.height });
        return;
      }

      case "img-gif-studio": {
        const mode = String(payload.mode || (f0.name.toLowerCase().endsWith(".gif") ? "split" : "create"));

        if (mode === "split") {
          const gif = parseGIF(f0.buffer);
          const frames = decompressFrames(gif, true);
          if (frames.length === 0) throw new Error("No frames found inside GIF.");
          const w = gif.lsd.width;
          const h = gif.lsd.height;
          const full = new OffscreenCanvas(w, h);
          const fCtx = full.getContext("2d");
          const patchCanvas = new OffscreenCanvas(w, h);
          const pCtx = patchCanvas.getContext("2d");
          if (!fCtx || !pCtx) throw new Error("OffscreenCanvas unavailable.");

          const zip = new JSZip();
          for (let i = 0; i < frames.length; i++) {
            const fr = frames[i];
            if (fr.disposalType === 2) fCtx.clearRect(0, 0, w, h);
            patchCanvas.width = fr.dims.width;
            patchCanvas.height = fr.dims.height;
            const imgData = new ImageData(new Uint8ClampedArray(fr.patch), fr.dims.width, fr.dims.height);
            pCtx.putImageData(imgData, 0, 0);
            fCtx.drawImage(patchCanvas, fr.dims.left, fr.dims.top);
            const pngBlob = await full.convertToBlob({ type: "image/png" });
            zip.file(`frame-${String(i + 1).padStart(3, "0")}.png`, await pngBlob.arrayBuffer());
          }
          const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
          workerScope.postMessage(
            { type: "success", fileName: `${base}-frames.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { frames: frames.length } },
            [zipBuf]
          );
          return;
        }

        if (mode === "reverse" || mode === "optimize") {
          const gif = parseGIF(f0.buffer);
          const frames = decompressFrames(gif, true);
          if (frames.length === 0) throw new Error("No frames found inside GIF.");
          const w = gif.lsd.width;
          const h = gif.lsd.height;
          const full = new OffscreenCanvas(w, h);
          const fCtx = full.getContext("2d");
          const patchCanvas = new OffscreenCanvas(w, h);
          const pCtx = patchCanvas.getContext("2d");
          if (!fCtx || !pCtx) throw new Error("OffscreenCanvas unavailable.");

          const composited: { data: Uint8ClampedArray; delay: number }[] = [];
          for (const fr of frames) {
            if (fr.disposalType === 2) fCtx.clearRect(0, 0, w, h);
            patchCanvas.width = fr.dims.width;
            patchCanvas.height = fr.dims.height;
            pCtx.putImageData(new ImageData(new Uint8ClampedArray(fr.patch), fr.dims.width, fr.dims.height), 0, 0);
            fCtx.drawImage(patchCanvas, fr.dims.left, fr.dims.top);
            composited.push({ data: fCtx.getImageData(0, 0, w, h).data, delay: fr.delay || 100 });
          }
          if (mode === "reverse") composited.reverse();

          const maxColors = mode === "optimize" ? Math.max(16, Math.min(256, Number(payload.maxColors || 96))) : 256;
          const step = mode === "optimize" && payload.dropFrames ? 2 : 1;
          const encoder = GIFEncoder();
          for (let i = 0; i < composited.length; i += step) {
            const c = composited[i];
            const palette = quantize(c.data, maxColors, { format: "rgb565" });
            const index = applyPalette(c.data, palette, "rgb565");
            encoder.writeFrame(index, w, h, { palette, delay: c.delay * step, repeat: 0 });
          }
          encoder.finish();
          respondBytes(`${base}-${mode}.gif`, "image/gif", encoder.bytes(), { frames: Math.ceil(composited.length / step) });
          return;
        }

        // Default: create animated GIF from multiple dropped images
        const delayMs = Math.max(20, Number(payload.delayMs || 300));
        const bmps = await Promise.all(files.map(decodeBitmap));
        const maxW = Math.min(720, Math.max(...bmps.map((b) => b.width)));
        const maxH = Math.min(720, Math.max(...bmps.map((b) => b.height)));
        const canvas = new OffscreenCanvas(maxW, maxH);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("OffscreenCanvas unavailable.");

        const encoder = GIFEncoder();
        for (const bmp of bmps) {
          ctx.clearRect(0, 0, maxW, maxH);
          const scale = Math.min(maxW / bmp.width, maxH / bmp.height);
          const dw = Math.round(bmp.width * scale);
          const dh = Math.round(bmp.height * scale);
          ctx.drawImage(bmp, Math.round((maxW - dw) / 2), Math.round((maxH - dh) / 2), dw, dh);
          bmp.close();
          const rgba = ctx.getImageData(0, 0, maxW, maxH).data;
          const palette = quantize(rgba, 256, { format: "rgba4444", oneBitAlpha: true });
          const index = applyPalette(rgba, palette, "rgba4444");
          encoder.writeFrame(index, maxW, maxH, { palette, delay: delayMs, repeat: 0 });
        }
        encoder.finish();
        respondBytes(`${base}-animated.gif`, "image/gif", encoder.bytes(), { frames: files.length });
        return;
      }

      case "img-favicon-pack": {
        const bmp = await decodeBitmap(f0);
        const sizes = [16, 32, 48, 64, 180, 192, 512];
        const zip = new JSZip();
        const icoFrames: { size: number; bytes: Uint8Array }[] = [];

        for (const sz of sizes) {
          const c = new OffscreenCanvas(sz, sz);
          const ctx = c.getContext("2d");
          if (!ctx) throw new Error("OffscreenCanvas unavailable.");
          ctx.drawImage(bmp, 0, 0, sz, sz);
          const blob = await c.convertToBlob({ type: "image/png" });
          const bytes = new Uint8Array(await blob.arrayBuffer());
          if (sz === 180) zip.file("apple-touch-icon.png", bytes);
          else if (sz === 192 || sz === 512) zip.file(`android-chrome-${sz}x${sz}.png`, bytes);
          else zip.file(`favicon-${sz}x${sz}.png`, bytes);
          if (sz <= 48) icoFrames.push({ size: sz, bytes });
        }
        bmp.close();

        zip.file("favicon.ico", buildIcoContainer(icoFrames));
        zip.file(
          "site.webmanifest",
          JSON.stringify(
            {
              name: "App",
              short_name: "App",
              icons: [
                { src: "/android-chrome-192x192.png", sizes: "192x192", type: "image/png" },
                { src: "/android-chrome-512x512.png", sizes: "512x512", type: "image/png" },
              ],
              theme_color: "#ffffff",
              background_color: "#ffffff",
              display: "standalone",
            },
            null,
            2
          )
        );
        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          { type: "success", fileName: `${base}-favicon-pack.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { iconsGenerated: sizes.length } },
          [zipBuf]
        );
        return;
      }

      case "img-collage-grid": {
        const mode = String(payload.layout || "stitch-vertical");
        const gap = Math.max(0, Number(payload.gapPx ?? 12));

        if (mode === "carousel-1x1" || mode === "carousel-4x5") {
          const bmp = await decodeBitmap(f0);
          const tileH = bmp.height;
          const tileW = mode === "carousel-4x5" ? Math.round((tileH * 4) / 5) : tileH;
          const count = Math.max(1, Math.floor(bmp.width / tileW));
          const zip = new JSZip();
          const tile = new OffscreenCanvas(tileW, tileH);
          const ctx = tile.getContext("2d");
          if (!ctx) throw new Error("OffscreenCanvas unavailable.");
          for (let i = 0; i < count; i++) {
            ctx.clearRect(0, 0, tileW, tileH);
            ctx.drawImage(bmp, i * tileW, 0, tileW, tileH, 0, 0, tileW, tileH);
            const blob = await tile.convertToBlob({ type: "image/png" });
            zip.file(`${base}-slide-${i + 1}.png`, await blob.arrayBuffer());
          }
          bmp.close();
          const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
          workerScope.postMessage(
            { type: "success", fileName: `${base}-carousel.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { slides: count } },
            [zipBuf]
          );
          return;
        }

        const bmps = await Promise.all(files.map(decodeBitmap));
        if (mode === "stitch-horizontal") {
          const targetH = Math.min(2048, Math.max(...bmps.map((b) => b.height)));
          const widths = bmps.map((b) => Math.round((b.width / b.height) * targetH));
          const totalW = widths.reduce((a, b) => a + b, 0) + gap * (bmps.length - 1);
          const canvas = new OffscreenCanvas(totalW, targetH);
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("OffscreenCanvas unavailable.");
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, totalW, targetH);
          let x = 0;
          bmps.forEach((b, i) => {
            ctx.drawImage(b, x, 0, widths[i], targetH);
            x += widths[i] + gap;
            b.close();
          });
          respondBlob(`${base}-horizontal.png`, await canvas.convertToBlob({ type: "image/png" }), { count: bmps.length });
          return;
        }

        const targetW = Math.min(2048, Math.max(...bmps.map((b) => b.width)));
        const heights = bmps.map((b) => Math.round((b.height / b.width) * targetW));
        const totalH = heights.reduce((a, b) => a + b, 0) + gap * (bmps.length - 1);
        const canvas = new OffscreenCanvas(targetW, totalH);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("OffscreenCanvas unavailable.");
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, targetW, totalH);
        let y = 0;
        bmps.forEach((b, i) => {
          ctx.drawImage(b, 0, y, targetW, heights[i]);
          y += heights[i] + gap;
          b.close();
        });
        respondBlob(`${base}-stitched.png`, await canvas.convertToBlob({ type: "image/png" }), { count: bmps.length });
        return;
      }

      case "img-base64": {
        const mode = String(payload.mode || "encode");
        if (mode === "decode") {
          const raw = String(payload.base64Input || "").trim();
          if (!raw) throw new Error("Paste a Base64 or data:image/...;base64, string to decode.");
          const dataUriMatch = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
          const b64 = (dataUriMatch ? dataUriMatch[2] : raw).replace(/\s+/g, "");
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          let mime = dataUriMatch?.[1] || "image/png";
          if (!dataUriMatch) {
            if (bytes[0] === 0xff && bytes[1] === 0xd8) mime = "image/jpeg";
            else if (dec.decode(bytes.subarray(0, 4)) === "RIFF") mime = "image/webp";
            else if (dec.decode(bytes.subarray(0, 4)).includes("<svg")) mime = "image/svg+xml";
          }
          const ext = mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : mime === "image/svg+xml" ? "svg" : "png";
          respondBytes(`decoded-image.${ext}`, mime, bytes, { bytes: bytes.length });
          return;
        }

        const bytes = new Uint8Array(f0.buffer);
        let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const mime = f0.type || "image/png";
        const dataUri = `data:${mime};base64,${btoa(bin)}`;
        respondText(`${base}-datauri.txt`, "text/plain", dataUri, { chars: dataUri.length });
        return;
      }

      case "img-dicom-convert": {
        const byteArray = new Uint8Array(f0.buffer);
        const dataSet = dicomParser.parseDicom(byteArray);
        const rows = dataSet.uint16("x00280010");
        const cols = dataSet.uint16("x00280011");
        const pixelEl = dataSet.elements.x7fe00010;
        if (!rows || !cols || !pixelEl) {
          throw new Error("DICOM file has no uncompressed pixel matrix element (7FE0,0010).");
        }

        const bits = dataSet.uint16("x00280100") ?? 8;
        const signed = (dataSet.uint16("x00280103") ?? 0) === 1;
        const spp = dataSet.uint16("x00280002") ?? 1;
        const slope = dataSet.floatString("x00281053") ?? 1;
        const intercept = dataSet.floatString("x00281052") ?? 0;
        const photo = dataSet.string("x00280004") || "";
        const invert = photo === "MONOCHROME1";

        const canvas = new OffscreenCanvas(cols, rows);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("OffscreenCanvas unavailable.");
        const outImg = ctx.createImageData(cols, rows);
        const nPx = rows * cols;

        if (spp === 3 && bits === 8) {
          const src = byteArray.subarray(pixelEl.dataOffset, pixelEl.dataOffset + nPx * 3);
          for (let i = 0; i < nPx; i++) {
            outImg.data[i * 4] = src[i * 3];
            outImg.data[i * 4 + 1] = src[i * 3 + 1];
            outImg.data[i * 4 + 2] = src[i * 3 + 2];
            outImg.data[i * 4 + 3] = 255;
          }
        } else {
          const values = new Float32Array(nPx);
          const dv = new DataView(byteArray.buffer, byteArray.byteOffset + pixelEl.dataOffset, pixelEl.length);
          let minV = Infinity;
          let maxV = -Infinity;
          for (let i = 0; i < nPx; i++) {
            const raw = bits > 8 ? (signed ? dv.getInt16(i * 2, true) : dv.getUint16(i * 2, true)) : byteArray[pixelEl.dataOffset + i];
            const val = raw * slope + intercept;
            values[i] = val;
            if (val < minV) minV = val;
            if (val > maxV) maxV = val;
          }
          const wc = dataSet.floatString("x00281050");
          const ww = dataSet.floatString("x00281051");
          const low = wc !== undefined && ww !== undefined ? wc - ww / 2 : minV;
          const span = wc !== undefined && ww !== undefined && ww > 0 ? ww : Math.max(1, maxV - minV);
          for (let i = 0; i < nPx; i++) {
            let norm = Math.max(0, Math.min(255, Math.round(((values[i] - low) / span) * 255)));
            if (invert) norm = 255 - norm;
            outImg.data[i * 4] = norm;
            outImg.data[i * 4 + 1] = norm;
            outImg.data[i * 4 + 2] = norm;
            outImg.data[i * 4 + 3] = 255;
          }
        }

        ctx.putImageData(outImg, 0, 0);
        const pngBlob = await canvas.convertToBlob({ type: "image/png" });
        const modality = dataSet.string("x00080060") || "DICOM";
        if (payload.includeAnonJson) {
          const zip = new JSZip();
          zip.file(`${base}.png`, await pngBlob.arrayBuffer());
          zip.file(
            `${base}-anonymized.json`,
            JSON.stringify(
              {
                modality,
                rows,
                columns: cols,
                bitsAllocated: bits,
                patientName: "[ANONYMIZED]",
                patientId: "[ANONYMIZED]",
                patientBirthDate: "[ANONYMIZED]",
              },
              null,
              2
            )
          );
          const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
          workerScope.postMessage(
            { type: "success", fileName: `${base}-dicom-anon.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { modality, anonymised: "true" } },
            [zipBuf]
          );
          return;
        }
        respondBlob(`${base}-anon.png`, pngBlob, { modality, width: cols, height: rows });
        return;
      }

      case "lut-preview": {
        const lutFile = files.find((f) => f.name.toLowerCase().endsWith(".cube"));
        const imgFile = files.find((f) => /\.(png|jpg|jpeg|webp)$/i.test(f.name));
        if (!lutFile || !imgFile) {
          throw new Error("Drop both a .cube LUT file and a still frame (.png/.jpg/.webp).");
        }
        const lut = parseCubeLut(dec.decode(lutFile.buffer));
        const bmp = await decodeBitmap(imgFile);
        const intensity = Math.max(0, Math.min(1, Number(payload.intensity ?? 100) / 100));
        const layout = String(payload.layout || "side-by-side");

        const w = bmp.width;
        const h = bmp.height;
        const origCanvas = new OffscreenCanvas(w, h);
        const oCtx = origCanvas.getContext("2d");
        if (!oCtx) {
          bmp.close();
          throw new Error("OffscreenCanvas unavailable.");
        }
        oCtx.drawImage(bmp, 0, 0);
        bmp.close();

        const origData = oCtx.getImageData(0, 0, w, h);
        const gradedData = new ImageData(new Uint8ClampedArray(origData.data), w, h);
        const d = gradedData.data;

        for (let i = 0; i < d.length; i += 4) {
          const [lr, lg, lb] = sampleLutTrilinear(lut, d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
          d[i] = Math.max(0, Math.min(255, Math.round(d[i] * (1 - intensity) + lr * 255 * intensity)));
          d[i + 1] = Math.max(0, Math.min(255, Math.round(d[i + 1] * (1 - intensity) + lg * 255 * intensity)));
          d[i + 2] = Math.max(0, Math.min(255, Math.round(d[i + 2] * (1 - intensity) + lb * 255 * intensity)));
        }

        if (layout === "graded-only") {
          oCtx.putImageData(gradedData, 0, 0);
          respondBlob(`${baseName(imgFile.name)}-graded.png`, await origCanvas.convertToBlob({ type: "image/png" }), {
            lut: lut.title,
          });
          return;
        }

        // Before/After split composite
        const splitX = Math.floor(w / 2);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < splitX; x++) {
            const p = (y * w + x) * 4;
            d[p] = origData.data[p];
            d[p + 1] = origData.data[p + 1];
            d[p + 2] = origData.data[p + 2];
          }
          const lineP = (y * w + splitX) * 4;
          d[lineP] = 255; d[lineP + 1] = 255; d[lineP + 2] = 255;
        }
        oCtx.putImageData(gradedData, 0, 0);
        respondBlob(`${baseName(imgFile.name)}-before-after.png`, await origCanvas.convertToBlob({ type: "image/png" }), {
          lut: lut.title,
          layout: "50/50 Split",
        });
        return;
      }

      default:
        throw new Error(`Unsupported image-studio action: ${action}`);
    }
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Image studio engine failed.",
    });
  }
};
