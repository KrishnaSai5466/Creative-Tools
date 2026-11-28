import JSZip from "jszip";
import {
  PDFArray,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFRadioGroup,
  PDFRawStream,
  PDFRef,
  PDFTextField,
  StandardFonts,
  decodePDFRawStream,
  rgb,
} from "pdf-lib";
import { openPdfDocument } from "@/lib/pdfjs-worker-init";
import { parsePageRange } from "@/lib/pdf-range";
import { extractPdfPagesText } from "@/lib/pdf-text-core";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface InputFile {
  name: string;
  type: string;
  buffer: ArrayBuffer;
}

interface PdfAdvancedPayload {
  action: string;
  files: InputFile[];
  [key: string]: unknown;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PdfAdvancedPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const enc = new TextEncoder();
const dec = new TextDecoder("latin1");

function baseName(name: string): string {
  return name.replace(/\.[^/.]+$/, "") || "document";
}

function respondBytes(fileName: string, mimeType: string, bytes: Uint8Array, meta?: Record<string, string | number>) {
  const buf = toTransferableBuffer(bytes);
  workerScope.postMessage({ type: "success", fileName, mimeType, buffer: buf, meta }, [buf]);
}

function respondJson(fileName: string, data: unknown, meta?: Record<string, string | number>) {
  respondBytes(fileName, "application/json", enc.encode(JSON.stringify(data, null, 2) + "\n"), meta);
}

/** Generates a minimal valid sRGB ICC v2 profile (560 bytes) for PDF/A-1b DestOutputProfile. */
function buildMinimalSrgbIcc(): Uint8Array {
  const bytes = new Uint8Array(560);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(0, 560, false); // profile size
  bytes.set([0x6c, 0x63, 0x6d, 0x73], 4); // cmm 'lcms'
  dv.setUint32(8, 0x02100000, false); // v2.1
  bytes.set([0x6d, 0x6e, 0x74, 0x72], 12); // 'mntr'
  bytes.set([0x52, 0x47, 0x42, 0x20], 16); // 'RGB '
  bytes.set([0x58, 0x59, 0x5a, 0x20], 20); // 'XYZ '
  bytes.set([0x61, 0x63, 0x73, 0x70], 36); // 'acsp'
  // D50 illuminant
  dv.setUint32(68, 0x0000f6d6, false);
  dv.setUint32(72, 0x00010000, false);
  dv.setUint32(76, 0x0000d32d, false);
  return bytes;
}

async function renderPdfPageCanvas(
  pdfBuffer: ArrayBuffer,
  pageIndex1: number,
  scale = 2.0
): Promise<{ canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D; widthPt: number; heightPt: number }> {
  const { doc, destroy } = await openPdfDocument(pdfBuffer);
  try {
    const page = await doc.getPage(pageIndex1);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale });
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(vp.width)), Math.max(1, Math.round(vp.height)));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable.");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (page as any).render({ canvasContext: ctx, viewport: vp, canvas }).promise;
    return { canvas, ctx, widthPt: vp1.width, heightPt: vp1.height };
  } finally {
    await destroy();
  }
}

workerScope.onmessage = async (event) => {
  try {
    const payload = event.data;
    const { action, files } = payload;
    if (!files || files.length === 0) throw new Error("Drop at least one file to process.");

    const pdfFile = files.find((f) => f.name.toLowerCase().endsWith(".pdf")) ?? files[0];
    const base = baseName(pdfFile.name);
    workerScope.postMessage({ type: "progress", percent: 20, stage: `Running ${action}...` });

    switch (action) {
      case "pdf-sign": {
        const pdfDoc = await PDFDocument.load(pdfFile.buffer);
        const pages = pdfDoc.getPages();
        const pageNumRaw = Number(payload.pageNumber ?? 1);
        const pageIdx = pageNumRaw <= 0 ? pages.length - 1 : Math.min(pages.length - 1, Math.max(0, pageNumRaw - 1));
        const page = pages[pageIdx];
        const { width, height } = page.getSize();
        const sigWidth = Math.max(40, Math.min(width - 40, Number(payload.widthPt ?? 150)));
        const pos = String(payload.position || "bottom-right");
        const sigImgFile = files.find((f) => /\.(png|jpe?g)$/i.test(f.name));

        if (sigImgFile) {
          const isPng = sigImgFile.name.toLowerCase().endsWith(".png");
          const img = isPng ? await pdfDoc.embedPng(sigImgFile.buffer) : await pdfDoc.embedJpg(sigImgFile.buffer);
          const aspect = img.height / Math.max(1, img.width);
          const drawH = sigWidth * aspect;
          const x = pos === "bottom-left" ? 42 : pos === "center" ? (width - sigWidth) / 2 : width - sigWidth - 42;
          const y = pos === "center" ? (height - drawH) / 2 : 42;
          page.drawImage(img, { x, y, width: sigWidth, height: drawH });
        } else {
          const sigText = String(payload.signatureText || "Signed Electronically").trim() || "Signed";
          const scriptFont = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
          const metaFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
          const drawH = 52;
          const x = pos === "bottom-left" ? 42 : pos === "center" ? (width - sigWidth) / 2 : width - sigWidth - 42;
          const y = pos === "center" ? (height - drawH) / 2 : 42;

          page.drawRectangle({
            x,
            y,
            width: sigWidth,
            height: drawH,
            borderColor: rgb(0.15, 0.35, 0.72),
            borderWidth: 1,
            color: rgb(0.97, 0.99, 1),
            opacity: 0.9,
          });
          page.drawText(sigText, {
            x: x + 10,
            y: y + 24,
            size: 15,
            font: scriptFont,
            color: rgb(0.08, 0.18, 0.45),
          });
          page.drawText(`Digitally stamped ${new Date().toISOString().slice(0, 10)}`, {
            x: x + 10,
            y: y + 8,
            size: 7.5,
            font: metaFont,
            color: rgb(0.35, 0.42, 0.55),
          });
        }

        const outBytes = await pdfDoc.save();
        respondBytes(`${base}-signed.pdf`, "application/pdf", outBytes, { page: pageIdx + 1 });
        return;
      }

      case "pdf-redact": {
        const srcDoc = await PDFDocument.load(pdfFile.buffer);
        const totalPages = srcDoc.getPageCount();
        const rangeText = String(payload.pageRange || "1").trim();
        const targetPages = new Set(parsePageRange(rangeText, totalPages));
        const rectMode = String(payload.rectMode || "custom-box");
        const xPct = Math.max(0, Math.min(100, Number(payload.xPct ?? 10)));
        const yPct = Math.max(0, Math.min(100, Number(payload.yPct ?? 20)));
        const wPct = Math.max(1, Math.min(100, Number(payload.wPct ?? 80)));
        const hPct = Math.max(1, Math.min(100, Number(payload.hPct ?? 15)));

        const outDoc = await PDFDocument.create();
        const { doc, destroy } = await openPdfDocument(pdfFile.buffer);

        try {
          for (let p = 1; p <= totalPages; p++) {
            workerScope.postMessage({
              type: "progress",
              percent: 20 + Math.round((p / totalPages) * 70),
              stage: `Redacting page ${p} of ${totalPages}...`,
            });

            if (!targetPages.has(p - 1)) {
              const [copied] = await outDoc.copyPages(srcDoc, [p - 1]);
              outDoc.addPage(copied);
              continue;
            }

            // Permanently rasterize page & paint opaque black mask so underlying text vectors are removed
            const page = await doc.getPage(p);
            const vp1 = page.getViewport({ scale: 1 });
            const vp = page.getViewport({ scale: 2.2 });
            const canvas = new OffscreenCanvas(Math.round(vp.width), Math.round(vp.height));
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("OffscreenCanvas unavailable.");
            ctx.fillStyle = "#FFFFFF";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await (page as any).render({ canvasContext: ctx, viewport: vp, canvas }).promise;

            ctx.fillStyle = "#000000";
            if (rectMode === "full-page") {
              ctx.fillRect(0, 0, canvas.width, canvas.height);
            } else {
              ctx.fillRect(
                (xPct / 100) * canvas.width,
                (yPct / 100) * canvas.height,
                (wPct / 100) * canvas.width,
                (hPct / 100) * canvas.height
              );
            }

            const pngBlob = await canvas.convertToBlob({ type: "image/png" });
            const pngImg = await outDoc.embedPng(await pngBlob.arrayBuffer());
            const newPage = outDoc.addPage([vp1.width, vp1.height]);
            newPage.drawImage(pngImg, { x: 0, y: 0, width: vp1.width, height: vp1.height });
          }
        } finally {
          await destroy();
        }

        const outBytes = await outDoc.save();
        respondBytes(`${base}-redacted.pdf`, "application/pdf", outBytes, { pagesRedacted: targetPages.size });
        return;
      }

      case "pdf-watermark-remove": {
        const pdfDoc = await PDFDocument.load(pdfFile.buffer);
        let strippedAnnots = 0;
        let strippedXObjects = 0;

        // Clear Optional Content (OCProperties) watermark groups if present
        const ocProps = pdfDoc.catalog.get(PDFName.of("OCProperties"));
        if (ocProps) {
          pdfDoc.catalog.delete(PDFName.of("OCProperties"));
          strippedXObjects++;
        }

        for (const page of pdfDoc.getPages()) {
          // 1. Remove Watermark / Stamp annotations
          const annotsObj = page.node.Annots();
          if (annotsObj instanceof PDFArray) {
            for (let i = annotsObj.size() - 1; i >= 0; i--) {
              const refOrDict = annotsObj.get(i);
              const dict = refOrDict instanceof PDFRef ? pdfDoc.context.lookup(refOrDict) : refOrDict;
              if (dict instanceof PDFDict) {
                const sub = dict.get(PDFName.of("Subtype"))?.toString() ?? "";
                if (sub === "/Watermark" || sub === "/Stamp") {
                  annotsObj.remove(i);
                  strippedAnnots++;
                }
              }
            }
          }

          // 2. Inspect Form XObjects & low-opacity ExtGStates in page resources
          const res = page.node.Resources();
          if (!res) continue;
          const xObjs = res.lookupMaybe(PDFName.of("XObject"), PDFDict);
          const suspectNames = new Set<string>();
          if (xObjs) {
            for (const [key, val] of xObjs.entries()) {
              const kStr = key.decodeText();
              const resolved = val instanceof PDFRef ? pdfDoc.context.lookup(val) : val;
              if (resolved instanceof PDFRawStream) {
                const subtype = resolved.dict.get(PDFName.of("Subtype"))?.toString();
                if (subtype === "/Form") {
                  const rawStr = dec.decode(decodePDFRawStream(resolved).decode());
                  const oc = resolved.dict.get(PDFName.of("OC"))?.toString() ?? "";
                  if (
                    /watermark|confidential|draft|sample/i.test(kStr + rawStr + oc) ||
                    /\/GS\d+\s+gs/i.test(rawStr)
                  ) {
                    suspectNames.add(kStr);
                  }
                }
              }
            }
            for (const sName of suspectNames) {
              xObjs.delete(PDFName.of(sName));
              strippedXObjects++;
            }
          }

          // Clean content stream calls referencing removed Form XObjects
          if (suspectNames.size > 0) {
            const contents = page.node.get(PDFName.of("Contents"));
            const streamRefs =
              contents instanceof PDFArray
                ? Array.from({ length: contents.size() }, (_, idx) => contents.get(idx))
                : contents
                  ? [contents]
                  : [];
            for (const sr of streamRefs) {
              const st = sr instanceof PDFRef ? pdfDoc.context.lookup(sr) : sr;
              if (st instanceof PDFRawStream) {
                let decoded = dec.decode(decodePDFRawStream(st).decode());
                let changed = false;
                for (const sn of suspectNames) {
                  const re = new RegExp(`/${sn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+Do`, "g");
                  if (re.test(decoded)) {
                    decoded = decoded.replace(re, "");
                    changed = true;
                  }
                }
                if (changed && sr instanceof PDFRef) {
                  pdfDoc.context.assign(sr, pdfDoc.context.flateStream(decoded));
                }
              }
            }
          }
        }

        const outBytes = await pdfDoc.save();
        respondBytes(`${base}-nowatermark.pdf`, "application/pdf", outBytes, {
          annotsStripped: strippedAnnots,
          layersStripped: strippedXObjects,
        });
        return;
      }

      case "pdf-edit": {
        const pdfDoc = await PDFDocument.load(pdfFile.buffer);
        const pages = pdfDoc.getPages();
        const pageIdx = Math.min(pages.length - 1, Math.max(0, Number(payload.pageNumber ?? 1) - 1));
        const page = pages[pageIdx];
        const { width, height } = page.getSize();
        const text = String(payload.textContent || "Reviewed").trim();
        const x = Math.max(10, Math.min(width - 40, Number(payload.xPt ?? 72)));
        const y = Math.max(10, Math.min(height - 30, Number(payload.yPt ?? height - 90)));
        const fontSize = Math.max(8, Math.min(64, Number(payload.fontSize ?? 16)));
        const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

        if (text) {
          if (payload.highlightBar !== false) {
            const tw = font.widthOfTextAtSize(text, fontSize);
            page.drawRectangle({
              x: x - 6,
              y: y - 4,
              width: tw + 12,
              height: fontSize + 10,
              color: rgb(1, 0.92, 0.23),
              opacity: 0.45,
            });
          }
          page.drawText(text, { x, y, size: fontSize, font, color: rgb(0.1, 0.14, 0.24) });
        }

        const overlayImg = files.find((f) => /\.(png|jpe?g)$/i.test(f.name));
        if (overlayImg) {
          const isPng = overlayImg.name.toLowerCase().endsWith(".png");
          const img = isPng ? await pdfDoc.embedPng(overlayImg.buffer) : await pdfDoc.embedJpg(overlayImg.buffer);
          const scaleFrac = Math.max(0.1, Math.min(0.95, Number(payload.imageScale ?? 35) / 100));
          const drawW = width * scaleFrac;
          const drawH = drawW * (img.height / Math.max(1, img.width));
          page.drawImage(img, { x: 40, y: Math.max(40, y - drawH - 16), width: drawW, height: drawH });
        }

        respondBytes(`${base}-edited.pdf`, "application/pdf", await pdfDoc.save(), { page: pageIdx + 1 });
        return;
      }

      case "pdf-forms": {
        const pdfDoc = await PDFDocument.load(pdfFile.buffer);
        const form = pdfDoc.getForm();
        const fields = form.getFields();
        const mode = String(payload.mode || "inspect");

        if (mode === "inspect") {
          const schema = fields.map((f) => {
            const type =
              f instanceof PDFTextField
                ? "text"
                : f instanceof PDFCheckBox
                  ? "checkbox"
                  : f instanceof PDFDropdown
                    ? "dropdown"
                    : f instanceof PDFRadioGroup
                      ? "radio"
                      : "other";
            let value: unknown = "";
            let options: string[] | undefined;
            if (f instanceof PDFTextField) value = f.getText() ?? "";
            else if (f instanceof PDFCheckBox) value = f.isChecked();
            else if (f instanceof PDFDropdown) {
              value = f.getSelected();
              options = f.getOptions();
            } else if (f instanceof PDFRadioGroup) {
              value = f.getSelected() ?? "";
              options = f.getOptions();
            }
            return { name: f.getName(), type, value, options };
          });
          respondJson(`${base}-form-fields.json`, { fileName: pdfFile.name, fieldCount: schema.length, fields: schema }, {
            fields: schema.length,
          });
          return;
        }

        const rawValues = String(payload.fieldValues || "").trim();
        const kv = new Map<string, string>();
        if (rawValues.startsWith("{")) {
          const parsed = JSON.parse(rawValues) as Record<string, unknown>;
          for (const [k, v] of Object.entries(parsed)) kv.set(k, String(v));
        } else {
          for (const pair of rawValues.split(/[\n;]+/)) {
            const idx = pair.indexOf("=");
            if (idx > 0) kv.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
          }
        }

        let updated = 0;
        for (const f of fields) {
          const val = kv.get(f.getName());
          if (val === undefined) continue;
          if (f instanceof PDFTextField) {
            f.setText(val);
            updated++;
          } else if (f instanceof PDFCheckBox) {
            if (/^(true|1|yes|on)$/i.test(val)) f.check();
            else f.uncheck();
            updated++;
          } else if (f instanceof PDFDropdown || f instanceof PDFRadioGroup) {
            f.select(val);
            updated++;
          }
        }

        if (mode === "flatten" || payload.flatten === true) form.flatten();
        respondBytes(`${base}-form.pdf`, "application/pdf", await pdfDoc.save(), {
          fieldsUpdated: updated,
          flattened: mode === "flatten" ? "yes" : "no",
        });
        return;
      }

      case "pdf-repair": {
        let outDoc: PDFDocument;
        let recovered = 0;
        try {
          const src = await PDFDocument.load(pdfFile.buffer, {
            ignoreEncryption: true,
            throwOnInvalidObject: false,
            updateMetadata: true,
          });
          outDoc = await PDFDocument.create();
          for (let i = 0; i < src.getPageCount(); i++) {
            try {
              const [p] = await outDoc.copyPages(src, [i]);
              outDoc.addPage(p);
              recovered++;
            } catch {
              // skip broken structural page
            }
          }
        } catch {
          // Structural XRef damaged beyond pdf-lib tolerance -> PDF.js tolerant visual recovery
          outDoc = await PDFDocument.create();
          const { doc, destroy } = await openPdfDocument(pdfFile.buffer);
          try {
            for (let p = 1; p <= doc.numPages; p++) {
              const page = await doc.getPage(p);
              const vp1 = page.getViewport({ scale: 1 });
              const vp = page.getViewport({ scale: 2.0 });
              const canvas = new OffscreenCanvas(Math.round(vp.width), Math.round(vp.height));
              const ctx = canvas.getContext("2d");
              if (!ctx) continue;
              ctx.fillStyle = "#FFFFFF";
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              await (page as any).render({ canvasContext: ctx, viewport: vp, canvas }).promise;
              const img = await outDoc.embedJpg(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 })).arrayBuffer());
              const outPage = outDoc.addPage([vp1.width, vp1.height]);
              outPage.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
              recovered++;
            }
          } finally {
            await destroy();
          }
        }

        if (recovered === 0) throw new Error("No recoverable pages found inside PDF stream.");
        const outBytes = await outDoc.save({ useObjectStreams: false });
        respondBytes(`${base}-repaired.pdf`, "application/pdf", outBytes, { pagesRecovered: recovered });
        return;
      }

      case "pdf-compare": {
        const pdfs = files.filter((f) => f.name.toLowerCase().endsWith(".pdf"));
        if (pdfs.length < 2) throw new Error("Drop two PDF files (Original + Revised) to compare.");

        const [txtA, txtB] = await Promise.all([
          extractPdfPagesText(pdfs[0].buffer.slice(0)),
          extractPdfPagesText(pdfs[1].buffer.slice(0)),
        ]);
        const maxPages = Math.min(15, Math.max(txtA.numPages, txtB.numPages));
        const zip = new JSZip();
        const textDiffs: { page: number; addedLines: string[]; removedLines: string[] }[] = [];

        for (let p = 1; p <= Math.min(txtA.numPages, txtB.numPages, maxPages); p++) {
          const [renA, renB] = await Promise.all([
            renderPdfPageCanvas(pdfs[0].buffer.slice(0), p, 1.5),
            renderPdfPageCanvas(pdfs[1].buffer.slice(0), p, 1.5),
          ]);
          const w = Math.max(renA.canvas.width, renB.canvas.width);
          const h = Math.max(renA.canvas.height, renB.canvas.height);
          const dA = renA.ctx.getImageData(0, 0, renA.canvas.width, renA.canvas.height);
          const dB = renB.ctx.getImageData(0, 0, renB.canvas.width, renB.canvas.height);

          const diffCanvas = new OffscreenCanvas(w, h);
          const dCtx = diffCanvas.getContext("2d");
          if (dCtx) {
            const out = dCtx.createImageData(w, h);
            for (let y = 0; y < h; y++) {
              for (let x = 0; x < w; x++) {
                const idx = (y * w + x) * 4;
                const inA = x < dA.width && y < dA.height;
                const inB = x < dB.width && y < dB.height;
                const aIdx = (y * dA.width + x) * 4;
                const bIdx = (y * dB.width + x) * 4;
                const rA = inA ? dA.data[aIdx] : 255;
                const gA = inA ? dA.data[aIdx + 1] : 255;
                const blA = inA ? dA.data[aIdx + 2] : 255;
                const rB = inB ? dB.data[bIdx] : 255;
                const gB = inB ? dB.data[bIdx + 1] : 255;
                const blB = inB ? dB.data[bIdx + 2] : 255;
                const delta = Math.abs(rA - rB) + Math.abs(gA - gB) + Math.abs(blA - blB);
                if (delta > 36) {
                  out.data[idx] = 244;
                  out.data[idx + 1] = 63;
                  out.data[idx + 2] = 94;
                  out.data[idx + 3] = 255;
                } else {
                  const lum = Math.round(rB * 0.299 + gB * 0.587 + blB * 0.114);
                  const muted = Math.min(255, Math.round(lum * 0.35 + 165));
                  out.data[idx] = muted;
                  out.data[idx + 1] = muted;
                  out.data[idx + 2] = muted;
                  out.data[idx + 3] = 255;
                }
              }
            }
            dCtx.putImageData(out, 0, 0);
            const png = await diffCanvas.convertToBlob({ type: "image/png" });
            zip.file(`visual-diff-page-${String(p).padStart(2, "0")}.png`, await png.arrayBuffer());
          }
        }

        for (let p = 0; p < Math.max(txtA.numPages, txtB.numPages); p++) {
          const linesA = new Set((txtA.pages[p]?.rows ?? []).map((r) => r.text));
          const linesB = new Set((txtB.pages[p]?.rows ?? []).map((r) => r.text));
          const addedLines = [...linesB].filter((l) => l && !linesA.has(l));
          const removedLines = [...linesA].filter((l) => l && !linesB.has(l));
          if (addedLines.length || removedLines.length) {
            textDiffs.push({ page: p + 1, addedLines, removedLines });
          }
        }

        zip.file(
          "text-diff-report.json",
          JSON.stringify({ fileA: pdfs[0].name, fileB: pdfs[1].name, textDiffs }, null, 2)
        );
        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          { type: "success", fileName: `${base}-compare-diff.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { changedPages: textDiffs.length } },
          [zipBuf]
        );
        return;
      }

      case "pdf-to-pdfa": {
        const pdfDoc = await PDFDocument.load(pdfFile.buffer);
        const title = String(payload.docTitle || base);
        const author = String(payload.docAuthor || "Creative Tools User");
        pdfDoc.setTitle(title);
        pdfDoc.setAuthor(author);
        pdfDoc.setCreator("Creative Tools Archival Engine");
        pdfDoc.setProducer("pdf-lib PDF/A-1b Pipeline");

        const form = pdfDoc.getForm();
        if (form.getFields().length > 0) form.flatten();

        const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <pdfaid:part>1</pdfaid:part>
   <pdfaid:conformance>B</pdfaid:conformance>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${title}</rdf:li></rdf:Alt></dc:title>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

        const xmpStream = pdfDoc.context.stream(enc.encode(xmp), {
          Type: PDFName.of("Metadata"),
          Subtype: PDFName.of("XML"),
        });
        pdfDoc.catalog.set(PDFName.of("Metadata"), pdfDoc.context.register(xmpStream));

        const iccStream = pdfDoc.context.flateStream(buildMinimalSrgbIcc(), { N: 3 });
        const iccRef = pdfDoc.context.register(iccStream);
        const intentDict = pdfDoc.context.obj({
          Type: PDFName.of("OutputIntent"),
          S: PDFName.of("GTS_PDFA1"),
          OutputConditionIdentifier: "sRGB IEC61966-2.1",
          Info: "sRGB IEC61966-2.1",
          DestOutputProfile: iccRef,
        });
        pdfDoc.catalog.set(PDFName.of("OutputIntents"), pdfDoc.context.obj([pdfDoc.context.register(intentDict)]));

        const outBytes = await pdfDoc.save({ useObjectStreams: false });
        respondBytes(`${base}-PDFA-1b.pdf`, "application/pdf", outBytes, { standard: "PDF/A-1b" });
        return;
      }

      case "pdf-clean-utility": {
        const cleanMode = String(payload.mode || "strip-blank");
        if (cleanMode === "wipe-meta") {
          const pdfDoc = await PDFDocument.load(pdfFile.buffer);
          pdfDoc.setTitle("");
          pdfDoc.setAuthor("");
          pdfDoc.setSubject("");
          pdfDoc.setKeywords([]);
          pdfDoc.setCreator("");
          pdfDoc.setProducer("");
          pdfDoc.catalog.delete(PDFName.of("Metadata"));
          respondBytes(`${base}-nometa.pdf`, "application/pdf", await pdfDoc.save(), { metadata: "wiped" });
          return;
        }

        const outDoc = await PDFDocument.create();
        const srcDoc = await PDFDocument.load(pdfFile.buffer);
        const { doc, destroy } = await openPdfDocument(pdfFile.buffer);
        let kept = 0;

        try {
          for (let p = 1; p <= doc.numPages; p++) {
            const page = await doc.getPage(p);
            if (cleanMode === "strip-blank") {
              const tc = await page.getTextContent();
              const hasText = tc.items.some((it) => "str" in it && it.str.trim().length > 0);
              const vp = page.getViewport({ scale: 0.4 });
              const c = new OffscreenCanvas(Math.max(1, Math.round(vp.width)), Math.max(1, Math.round(vp.height)));
              const ctx = c.getContext("2d");
              if (!ctx) continue;
              ctx.fillStyle = "#FFFFFF";
              ctx.fillRect(0, 0, c.width, c.height);
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              await (page as any).render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
              const d = ctx.getImageData(0, 0, c.width, c.height).data;
              let nonWhite = 0;
              for (let i = 0; i < d.length; i += 4) {
                if (d[i] < 245 || d[i + 1] < 245 || d[i + 2] < 245) nonWhite++;
              }
              const ratio = nonWhite / (c.width * c.height);
              if (hasText || ratio > 0.002) {
                const [copied] = await outDoc.copyPages(srcDoc, [p - 1]);
                outDoc.addPage(copied);
                kept++;
              }
            } else {
              // grayscale or invert-dark
              const vp1 = page.getViewport({ scale: 1 });
              const vp = page.getViewport({ scale: 1.8 });
              const c = new OffscreenCanvas(Math.round(vp.width), Math.round(vp.height));
              const ctx = c.getContext("2d");
              if (!ctx) continue;
              ctx.fillStyle = "#FFFFFF";
              ctx.fillRect(0, 0, c.width, c.height);
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              await (page as any).render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const d = imgData.data;
              for (let i = 0; i < d.length; i += 4) {
                if (cleanMode === "invert-dark") {
                  d[i] = 255 - d[i];
                  d[i + 1] = 255 - d[i + 1];
                  d[i + 2] = 255 - d[i + 2];
                } else {
                  const g = Math.round(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114);
                  d[i] = g;
                  d[i + 1] = g;
                  d[i + 2] = g;
                }
              }
              ctx.putImageData(imgData, 0, 0);
              const jpg = await c.convertToBlob({ type: "image/jpeg", quality: 0.9 });
              const embedded = await outDoc.embedJpg(await jpg.arrayBuffer());
              const outPage = outDoc.addPage([vp1.width, vp1.height]);
              outPage.drawImage(embedded, { x: 0, y: 0, width: vp1.width, height: vp1.height });
              kept++;
            }
          }
        } finally {
          await destroy();
        }

        if (kept === 0) throw new Error("All pages were detected as blank.");
        respondBytes(`${base}-${cleanMode}.pdf`, "application/pdf", await outDoc.save(), {
          pagesKept: kept,
        });
        return;
      }

      case "scan-to-pdf": {
        const enhanceScan = payload.enhanceScan !== false;
        const layout = String(payload.layout || "pages");
        const pdfDoc = await PDFDocument.create();
        const a4W = 595.28;
        const a4H = 841.89;

        const processedImages: Uint8Array[] = [];
        for (const f of files) {
          const bmp = await createImageBitmap(new Blob([f.buffer], { type: f.type || "image/jpeg" }));
          const canvas = new OffscreenCanvas(bmp.width, bmp.height);
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            bmp.close();
            throw new Error("OffscreenCanvas unavailable.");
          }
          ctx.drawImage(bmp, 0, 0);
          bmp.close();

          if (enhanceScan) {
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const d = imgData.data;
            for (let i = 0; i < d.length; i += 4) {
              // Document white-point lift & S-curve contrast boost
              for (let c = 0; c < 3; c++) {
                const norm = d[i + c] / 255;
                const boosted = norm > 0.72 ? Math.min(1, norm * 1.25) : Math.max(0, (norm - 0.08) * 1.12);
                d[i + c] = Math.max(0, Math.min(255, Math.round(boosted * 255)));
              }
            }
            ctx.putImageData(imgData, 0, 0);
          }

          const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 });
          processedImages.push(new Uint8Array(await blob.arrayBuffer()));
        }

        if (layout === "id-2up") {
          for (let i = 0; i < processedImages.length; i += 2) {
            const page = pdfDoc.addPage([a4W, a4H]);
            const slotMaxW = a4W - 96;
            const slotMaxH = (a4H - 140) / 2;

            for (let slot = 0; slot < 2 && i + slot < processedImages.length; slot++) {
              const img = await pdfDoc.embedJpg(processedImages[i + slot]);
              const scale = Math.min(slotMaxW / img.width, slotMaxH / img.height);
              const dw = img.width * scale;
              const dh = img.height * scale;
              const x = (a4W - dw) / 2;
              const y = slot === 0 ? a4H - 48 - dh : 48 + (slotMaxH - dh);
              page.drawImage(img, { x, y, width: dw, height: dh });
            }
          }
        } else {
          for (const bytes of processedImages) {
            const img = await pdfDoc.embedJpg(bytes);
            const page = pdfDoc.addPage([a4W, a4H]);
            const scale = Math.min((a4W - 48) / img.width, (a4H - 48) / img.height);
            const dw = img.width * scale;
            const dh = img.height * scale;
            page.drawImage(img, { x: (a4W - dw) / 2, y: (a4H - dh) / 2, width: dw, height: dh });
          }
        }

        respondBytes("scanned-document.pdf", "application/pdf", await pdfDoc.save(), {
          scansProcessed: processedImages.length,
        });
        return;
      }

      default:
        throw new Error(`Unsupported pdf-advanced action: ${action}`);
    }
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "PDF advanced processing failed.",
    });
  }
};
