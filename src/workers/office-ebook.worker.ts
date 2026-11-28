import { Document, HeadingLevel, Packer, PageBreak, Paragraph, TextRun } from "docx";
import JSZip from "jszip";
import mammoth from "mammoth";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import PptxGenJS from "pptxgenjs";
import { readSheet } from "read-excel-file/web-worker";
import writeXlsxFile, { type SheetData } from "write-excel-file/universal";
import { parseCsv } from "@/lib/csv-core";
import { openPdfDocument } from "@/lib/pdfjs-worker-init";
import {
  decodeHtmlEntities,
  extractPdfPagesText,
  htmlToPdfBlocks,
  renderTextBlocksToPdf,
  sanitizeWinAnsi,
  type PdfBlock,
} from "@/lib/pdf-text-core";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface InputFile {
  name: string;
  type: string;
  buffer: ArrayBuffer;
}

interface OfficeEbookPayload {
  action: string;
  files: InputFile[];
  [key: string]: unknown;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<OfficeEbookPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8");

function baseName(name: string): string {
  return name.replace(/\.[^/.]+$/, "") || "document";
}

function respondBytes(fileName: string, mimeType: string, bytes: Uint8Array, meta?: Record<string, string | number>) {
  const buf = toTransferableBuffer(bytes);
  workerScope.postMessage({ type: "success", fileName, mimeType, buffer: buf, meta }, [buf]);
}

function respondText(fileName: string, mimeType: string, content: string, meta?: Record<string, string | number>) {
  respondBytes(fileName, mimeType, enc.encode(content), meta);
}

/* ---------- Legacy DOC Binary Fallback Printable Extractor ---------- */
function extractPrintableStrings(bytes: Uint8Array): string {
  const chunks: string[] = [];
  let cur = "";
  for (let i = 0; i < bytes.length - 1; i++) {
    const ch = bytes[i];
    if ((ch >= 32 && ch <= 126) || ch === 10 || ch === 13) {
      cur += String.fromCharCode(ch);
    } else {
      if (cur.trim().length > 18) chunks.push(cur.trim());
      cur = "";
    }
  }
  if (cur.trim().length > 18) chunks.push(cur.trim());
  return chunks.join("\n");
}

/* ---------- XML / PPTX Text Helpers ---------- */
function extractPptxSlideParagraphs(xml: string): string[] {
  const paras: string[] = [];
  const pRe = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/gi;
  let m: RegExpExecArray | null;
  while ((m = pRe.exec(xml)) !== null) {
    const runs = Array.from(m[1].matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gi), (r) =>
      decodeHtmlEntities(r[1])
    );
    const joined = runs.join("").trim();
    if (joined) paras.push(joined);
  }
  return paras;
}

function sortedSlideNames(zip: JSZip, prefix: string): string[] {
  return Object.keys(zip.files)
    .filter((k) => k.startsWith(prefix) && k.endsWith(".xml") && !k.includes("_rels"))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/* ---------- Email (.eml / .msg) Parser ---------- */
function decodeQuotedPrintable(input: string): string {
  return input
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function parseEml(raw: string): { headers: Record<string, string>; body: string } {
  const normalized = raw.replace(/\r\n/g, "\n");
  const splitIdx = normalized.indexOf("\n\n");
  const headerPart = splitIdx >= 0 ? normalized.slice(0, splitIdx) : normalized;
  let bodyPart = splitIdx >= 0 ? normalized.slice(splitIdx + 2) : "";

  const unfolded = headerPart.replace(/\n[ \t]+/g, " ");
  const headers: Record<string, string> = {};
  for (const line of unfolded.split("\n")) {
    const colon = line.indexOf(":");
    if (colon > 0) {
      headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
    }
  }

  const ct = headers["content-type"] || "";
  const boundaryMatch = ct.match(/boundary=["']?([^"';\s]+)["']?/i);
  if (boundaryMatch) {
    const parts = bodyPart.split(`--${boundaryMatch[1]}`).slice(1);
    let plain = "";
    let html = "";
    for (const part of parts) {
      if (part.trim().startsWith("--")) break;
      const pSplit = part.indexOf("\n\n");
      if (pSplit < 0) continue;
      const pHdr = part.slice(0, pSplit).toLowerCase();
      let pBody = part.slice(pSplit + 2);
      if (pHdr.includes("quoted-printable")) pBody = decodeQuotedPrintable(pBody);
      else if (pHdr.includes("base64")) {
        try {
          pBody = dec.decode(Uint8Array.from(atob(pBody.replace(/\s+/g, "")), (c) => c.charCodeAt(0)));
        } catch {
          // leave raw
        }
      }
      if (pHdr.includes("text/plain") && !plain) plain = pBody;
      if (pHdr.includes("text/html") && !html) html = pBody;
    }
    bodyPart =
      plain ||
      (html ? htmlToPdfBlocks(html).map((b) => b.text).join("\n\n") : bodyPart);
  } else if ((headers["content-transfer-encoding"] || "").toLowerCase().includes("quoted-printable")) {
    bodyPart = decodeQuotedPrintable(bodyPart);
  }

  return { headers, body: bodyPart.trim() };
}

function parseMsgBinary(bytes: Uint8Array): { subject: string; sender: string; body: string } {
  // Scan UTF-16LE and ASCII text runs from Microsoft CFBF .msg container cleanly
  const utf16Runs: string[] = [];
  let cur16 = "";
  for (let i = 0; i < bytes.length - 1; i += 2) {
    const code = bytes[i] | (bytes[i + 1] << 8);
    if ((code >= 32 && code <= 126) || code === 10 || code === 13) {
      cur16 += String.fromCharCode(code);
    } else {
      if (cur16.trim().length > 12 && !cur16.includes("__substg1.0")) utf16Runs.push(cur16.trim());
      cur16 = "";
    }
  }
  const unique = Array.from(new Set(utf16Runs)).filter((s) => !/^(Root Entry|__properties|__nameid)/i.test(s));
  return {
    subject: unique[0] || "Outlook Message (.msg)",
    sender: unique.find((s) => s.includes("@")) || "Unknown Sender",
    body: unique.slice(1).join("\n\n") || extractPrintableStrings(bytes),
  };
}

/* ---------- Escape XML Utility for EPUB ---------- */
function escXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

workerScope.onmessage = async (event) => {
  try {
    const payload = event.data;
    const { action, files } = payload;
    if (!files || files.length === 0) throw new Error("Drop at least one document file.");

    const f0 = files[0];
    const base = baseName(f0.name);
    workerScope.postMessage({ type: "progress", percent: 20, stage: `Processing ${action}...` });

    switch (action) {
      case "pdf-to-word": {
        const extracted = await extractPdfPagesText(f0.buffer);
        const children: Paragraph[] = [];
        extracted.pages.forEach((pg, idx) => {
          for (const r of pg.rows) {
            if (!r.text) continue;
            const heading =
              r.fontSize >= extracted.bodyFontSize * 1.45
                ? HeadingLevel.HEADING_1
                : r.fontSize >= extracted.bodyFontSize * 1.2
                  ? HeadingLevel.HEADING_2
                  : undefined;
            children.push(
              new Paragraph({
                heading,
                spacing: { after: 140 },
                children: [new TextRun({ text: r.text, size: heading ? undefined : 22 })],
              })
            );
          }
          if (idx < extracted.pages.length - 1) {
            children.push(new Paragraph({ children: [new PageBreak()] }));
          }
        });
        if (children.length === 0) {
          throw new Error("No extractable text found in PDF (use OCR for scanned PDFs).");
        }
        const doc = new Document({ sections: [{ children }] });
        const blob = await Packer.toBlob(doc);
        const buf = await blob.arrayBuffer();
        workerScope.postMessage(
          {
            type: "success",
            fileName: `${base}.docx`,
            mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            buffer: buf,
            meta: { pages: extracted.numPages },
          },
          [buf]
        );
        return;
      }

      case "word-to-pdf": {
        const ext = f0.name.split(".").pop()?.toLowerCase() ?? "";
        let blocks: PdfBlock[];
        if (ext === "docx") {
          const res = await mammoth.convertToHtml({ arrayBuffer: f0.buffer });
          blocks = htmlToPdfBlocks(res.value);
        } else {
          const text = extractPrintableStrings(new Uint8Array(f0.buffer));
          blocks = [{ text, size: 10.5 }];
        }
        if (blocks.length === 0) throw new Error("No readable content extracted from Word document.");
        const pdfBytes = await renderTextBlocksToPdf(blocks);
        respondBytes(`${base}.pdf`, "application/pdf", pdfBytes, { blocks: blocks.length });
        return;
      }

      case "excel-to-pdf": {
        const ext = f0.name.split(".").pop()?.toLowerCase() ?? "";
        let rows: string[][] = [];
        if (ext === "csv") {
          rows = parseCsv(dec.decode(f0.buffer));
        } else if (ext === "ods") {
          const zip = await JSZip.loadAsync(f0.buffer);
          const xml = await zip.file("content.xml")?.async("string");
          if (!xml) throw new Error("Invalid OpenDocument (.ods) archive.");
          const rowMatches = Array.from(xml.matchAll(/<table:table-row\b[^>]*>([\s\S]*?)<\/table:table-row>/gi));
          for (const rm of rowMatches) {
            const cells = Array.from(rm[1].matchAll(/<table:table-cell\b[^>]*>([\s\S]*?)<\/table:table-cell>/gi), (cm) =>
              decodeHtmlEntities(cm[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
            );
            if (cells.some(Boolean)) rows.push(cells);
          }
        } else {
          const sheet = await readSheet(f0.buffer);
          rows = sheet.map((r) => r.map((c) => (c === null || c === undefined ? "" : String(c))));
        }
        if (rows.length === 0) throw new Error("Spreadsheet has no rows.");

        const landscape = payload.orientation !== "portrait";
        const [pw, ph] = landscape ? [841.89, 595.28] : [595.28, 841.89];
        const margin = 36;
        const maxCols = Math.min(12, Math.max(...rows.map((r) => r.length)));
        const colW = (pw - margin * 2) / Math.max(1, maxCols);
        const rowH = 20;

        const pdfDoc = await PDFDocument.create();
        const reg = await pdfDoc.embedFont(StandardFonts.Helvetica);
        const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

        let page = pdfDoc.addPage([pw, ph]);
        let y = ph - margin;

        rows.forEach((r, rIdx) => {
          if (y - rowH < margin) {
            page = pdfDoc.addPage([pw, ph]);
            y = ph - margin;
          }
          if (rIdx === 0) {
            page.drawRectangle({ x: margin, y: y - rowH, width: pw - margin * 2, height: rowH, color: rgb(0.12, 0.22, 0.42) });
          } else if (rIdx % 2 === 1) {
            page.drawRectangle({ x: margin, y: y - rowH, width: pw - margin * 2, height: rowH, color: rgb(0.95, 0.97, 1) });
          }
          for (let c = 0; c < maxCols; c++) {
            const txt = sanitizeWinAnsi(r[c] ?? "").slice(0, Math.max(4, Math.floor(colW / 5)));
            page.drawText(txt, {
              x: margin + c * colW + 4,
              y: y - 14,
              size: 8.5,
              font: rIdx === 0 ? bold : reg,
              color: rIdx === 0 ? rgb(1, 1, 1) : rgb(0.12, 0.15, 0.22),
            });
          }
          y -= rowH;
        });

        respondBytes(`${base}-sheet.pdf`, "application/pdf", await pdfDoc.save(), { rows: rows.length });
        return;
      }

      case "pdf-to-excel": {
        const extracted = await extractPdfPagesText(f0.buffer);
        const tableRows: string[][] = [];
        for (const pg of extracted.pages) {
          for (const row of pg.rows) {
            if (row.cells.length > 0) tableRows.push(row.cells);
          }
        }
        if (tableRows.length === 0) throw new Error("No table/text rows detected in PDF.");
        const sheetData: SheetData = tableRows.map((r) =>
          r.map((cell) => {
            const n = Number(cell.replace(/,/g, ""));
            if (cell !== "" && !Number.isNaN(n) && /^-?\d+(?:\.\d+)?$/.test(cell.replace(/,/g, ""))) {
              return { value: n };
            }
            return { value: cell };
          })
        );
        const blob = await writeXlsxFile(sheetData).toBlob();
        const buf = await blob.arrayBuffer();
        workerScope.postMessage(
          {
            type: "success",
            fileName: `${base}-tables.xlsx`,
            mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            buffer: buf,
            meta: { rows: tableRows.length },
          },
          [buf]
        );
        return;
      }

      case "pptx-to-pdf": {
        const zip = await JSZip.loadAsync(f0.buffer);
        const slidePaths = sortedSlideNames(zip, "ppt/slides/slide");
        const slidesContent: { title: string; bullets: string[] }[] = [];

        if (slidePaths.length > 0) {
          for (const sp of slidePaths) {
            const xml = await zip.file(sp)?.async("string");
            if (!xml) continue;
            const paras = extractPptxSlideParagraphs(xml);
            slidesContent.push({ title: paras[0] || sp, bullets: paras.slice(1) });
          }
        } else {
          // .odp OpenDocument presentation fallback
          const odpXml = await zip.file("content.xml")?.async("string");
          if (odpXml) {
            const pages = Array.from(odpXml.matchAll(/<draw:page\b[^>]*>([\s\S]*?)<\/draw:page>/gi));
            pages.forEach((pm, i) => {
              const lines = Array.from(pm[1].matchAll(/<text:p\b[^>]*>([\s\S]*?)<\/text:p>/gi), (m) =>
                decodeHtmlEntities(m[1].replace(/<[^>]+>/g, "").trim())
              ).filter(Boolean);
              slidesContent.push({ title: lines[0] || `Slide ${i + 1}`, bullets: lines.slice(1) });
            });
          }
        }

        if (slidesContent.length === 0) throw new Error("No slides found inside deck.");
        const pdfDoc = await PDFDocument.create();
        const reg = await pdfDoc.embedFont(StandardFonts.Helvetica);
        const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

        slidesContent.forEach((s, idx) => {
          const page = pdfDoc.addPage([960, 540]);
          page.drawRectangle({ x: 0, y: 468, width: 960, height: 72, color: rgb(0.09, 0.16, 0.34) });
          page.drawText(sanitizeWinAnsi(s.title).slice(0, 80), {
            x: 42,
            y: 496,
            size: 22,
            font: bold,
            color: rgb(1, 1, 1),
          });
          let y = 430;
          for (const b of s.bullets) {
            if (y < 48) break;
            page.drawText(`* ${sanitizeWinAnsi(b).slice(0, 110)}`, {
              x: 48,
              y,
              size: 14,
              font: reg,
              color: rgb(0.14, 0.18, 0.25),
            });
            y -= 26;
          }
          page.drawText(`Slide ${idx + 1}`, { x: 880, y: 20, size: 10, font: reg, color: rgb(0.5, 0.55, 0.65) });
        });

        respondBytes(`${base}-slides.pdf`, "application/pdf", await pdfDoc.save(), { slides: slidesContent.length });
        return;
      }

      case "pdf-to-pptx": {
        const mode = String(payload.mode || "editable-text");
        const pptx = new PptxGenJS();
        pptx.layout = "LAYOUT_16x9";

        if (mode === "slide-images") {
          const { doc, destroy } = await openPdfDocument(f0.buffer);
          try {
            for (let p = 1; p <= doc.numPages; p++) {
              const page = await doc.getPage(p);
              const vp = page.getViewport({ scale: 1.6 });
              const canvas = new OffscreenCanvas(Math.round(vp.width), Math.round(vp.height));
              const ctx = canvas.getContext("2d");
              if (!ctx) continue;
              ctx.fillStyle = "#FFFFFF";
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              await (page as any).render({ canvasContext: ctx, viewport: vp, canvas }).promise;
              const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
              const bytes = new Uint8Array(await blob.arrayBuffer());
              let bin = "";
              for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
              const slide = pptx.addSlide();
              slide.addImage({ data: `image/jpeg;base64,${btoa(bin)}`, x: 0, y: 0, w: "100%", h: "100%" });
            }
          } finally {
            await destroy();
          }
        } else {
          const extracted = await extractPdfPagesText(f0.buffer);
          for (const pg of extracted.pages) {
            const slide = pptx.addSlide();
            const titleRow = pg.rows[0]?.text || `Slide ${pg.pageNumber}`;
            const bodyText = pg.rows
              .slice(1)
              .map((r) => r.text)
              .join("\n");
            slide.addText(titleRow, { x: 0.6, y: 0.4, w: 8.8, h: 0.8, fontSize: 22, bold: true, color: "1E293B" });
            if (bodyText) {
              slide.addText(bodyText, { x: 0.6, y: 1.35, w: 8.8, h: 3.9, fontSize: 13, color: "334155", valign: "top" });
            }
          }
        }

        const outData = await pptx.write({ outputType: "uint8array" });
        const bytes = outData instanceof Uint8Array ? outData : new Uint8Array(outData as ArrayBuffer);
        respondBytes(
          `${base}.pptx`,
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          bytes
        );
        return;
      }

      case "pptx-extract-notes": {
        const zip = await JSZip.loadAsync(f0.buffer);
        const slidePaths = sortedSlideNames(zip, "ppt/slides/slide");
        const notePaths = sortedSlideNames(zip, "ppt/notesSlides/notesSlide");
        if (slidePaths.length === 0) throw new Error("No slides found inside PPTX archive.");

        const mdSections: string[] = [`# Study Sheet: ${f0.name}`, ""];
        for (let i = 0; i < slidePaths.length; i++) {
          const slideXml = (await zip.file(slidePaths[i])?.async("string")) ?? "";
          const slideParas = extractPptxSlideParagraphs(slideXml);
          mdSections.push(`## Slide ${i + 1}: ${slideParas[0] || "Untitled"}`);
          for (const p of slideParas.slice(1)) mdSections.push(`- ${p}`);

          if (notePaths[i]) {
            const noteXml = (await zip.file(notePaths[i])?.async("string")) ?? "";
            const noteParas = extractPptxSlideParagraphs(noteXml).filter((n) => !/^\d+$/.test(n));
            if (noteParas.length) {
              mdSections.push("", "**Speaker Notes:**", ...noteParas.map((n) => `> ${n}`));
            }
          }
          mdSections.push("");
        }
        respondText(`${base}-notes.md`, "text/markdown", mdSections.join("\n") + "\n", {
          slides: slidePaths.length,
        });
        return;
      }

      case "epub-to-pdf": {
        const lower = f0.name.toLowerCase();
        let blocks: PdfBlock[] = [];

        if (lower.endsWith(".fb2")) {
          const xml = dec.decode(f0.buffer);
          blocks = htmlToPdfBlocks(xml);
        } else {
          const zip = await JSZip.loadAsync(f0.buffer);
          const xhtmlFiles = Object.keys(zip.files)
            .filter((k) => /\.(xhtml|html|htm)$/i.test(k) && !k.toLowerCase().includes("nav"))
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
          if (xhtmlFiles.length === 0) {
            throw new Error("Only unencrypted EPUB (.epub) and FictionBook (.fb2) archives are supported.");
          }
          for (const xf of xhtmlFiles) {
            const html = await zip.file(xf)?.async("string");
            if (html) blocks.push(...htmlToPdfBlocks(html));
          }
        }
        if (blocks.length === 0) throw new Error("No text chapters found inside e-book.");
        respondBytes(`${base}.pdf`, "application/pdf", await renderTextBlocksToPdf(blocks), { blocks: blocks.length });
        return;
      }

      case "pdf-to-epub": {
        const extracted = await extractPdfPagesText(f0.buffer);
        const zip = new JSZip();
        zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
        zip.file(
          "META-INF/container.xml",
          `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`
        );

        const manifestItems: string[] = [];
        const spineItems: string[] = [];
        const navItems: string[] = [];

        extracted.pages.forEach((pg, idx) => {
          const chapId = `chap_${idx + 1}`;
          const fileName = `chapter_${idx + 1}.xhtml`;
          const paras = pg.rows
            .map((r) => `<p>${escXml(r.text)}</p>`)
            .join("\n");
          const xhtml = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>Page ${pg.pageNumber}</title></head>
<body>
<h2>Page ${pg.pageNumber}</h2>
${paras || "<p></p>"}
</body>
</html>`;
          zip.file(`OEBPS/${fileName}`, xhtml);
          manifestItems.push(`    <item id="${chapId}" href="${fileName}" media-type="application/xhtml+xml"/>`);
          spineItems.push(`    <itemref idref="${chapId}"/>`);
          navItems.push(`      <li><a href="${fileName}">Page ${pg.pageNumber}</a></li>`);
        });

        zip.file(
          "OEBPS/nav.xhtml",
          `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>Navigation</title></head>
<body><nav epub:type="toc"><ol>\n${navItems.join("\n")}\n</ol></nav></body>
</html>`
        );

        zip.file(
          "OEBPS/content.opf",
          `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:${crypto.randomUUID()}</dc:identifier>
    <dc:title>${escXml(base)}</dc:title>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${manifestItems.join("\n")}
  </manifest>
  <spine>
${spineItems.join("\n")}
  </spine>
</package>`
        );

        const epubBuf = await zip.generateAsync({ type: "arraybuffer", mimeType: "application/epub+zip" });
        workerScope.postMessage(
          { type: "success", fileName: `${base}.epub`, mimeType: "application/epub+zip", buffer: epubBuf, meta: { chapters: extracted.numPages } },
          [epubBuf]
        );
        return;
      }

      case "email-to-pdf": {
        const isMsg = f0.name.toLowerCase().endsWith(".msg");
        const blocks: PdfBlock[] = [];
        if (isMsg) {
          const parsed = parseMsgBinary(new Uint8Array(f0.buffer));
          blocks.push({ text: parsed.subject, size: 16, bold: true, color: [0.06, 0.14, 0.35], spaceBefore: 4 });
          blocks.push({ text: `From: ${parsed.sender}`, size: 10, bold: true, spaceBefore: 6 });
          blocks.push({ text: parsed.body, size: 10.5, spaceBefore: 10 });
        } else {
          const parsed = parseEml(dec.decode(f0.buffer));
          blocks.push({
            text: parsed.headers.subject || f0.name,
            size: 16,
            bold: true,
            color: [0.06, 0.14, 0.35],
            spaceBefore: 4,
          });
          const headerLines = ["from", "to", "cc", "date"]
            .filter((k) => parsed.headers[k])
            .map((k) => `${k.toUpperCase()}: ${parsed.headers[k]}`)
            .join("\n");
          if (headerLines) blocks.push({ text: headerLines, size: 9.5, bold: true, spaceBefore: 6 });
          blocks.push({ text: parsed.body, size: 10.5, spaceBefore: 12 });
        }
        respondBytes(`${base}.pdf`, "application/pdf", await renderTextBlocksToPdf(blocks));
        return;
      }

      case "html-to-pdf": {
        let html = dec.decode(f0.buffer);
        if (f0.name.toLowerCase().endsWith(".mhtml")) {
          const htmlPart = html.match(/Content-Type:\s*text\/html[\s\S]*?\r?\n\r?\n([\s\S]*?)(?:\r?\n--|$)/i);
          if (htmlPart) html = decodeQuotedPrintable(htmlPart[1]);
        }
        const blocks = htmlToPdfBlocks(html);
        if (blocks.length === 0) throw new Error("No visible text content extracted from HTML.");
        respondBytes(`${base}.pdf`, "application/pdf", await renderTextBlocksToPdf(blocks), { blocks: blocks.length });
        return;
      }

      case "apple-pages-convert": {
        const zip = await JSZip.loadAsync(f0.buffer);
        const previewPdf =
          zip.file("QuickLook/Preview.pdf") ??
          Object.values(zip.files).find((zf) => zf.name.toLowerCase().endsWith("preview.pdf"));
        if (previewPdf) {
          const pdfBytes = await previewPdf.async("uint8array");
          respondBytes(`${base}.pdf`, "application/pdf", pdfBytes, { source: "iWork QuickLook Preview.pdf" });
          return;
        }
        const thumb =
          zip.file("QuickLook/Thumbnail.jpg") ??
          Object.values(zip.files).find((zf) => zf.name.toLowerCase().endsWith("thumbnail.jpg"));
        if (thumb) {
          const pdfDoc = await PDFDocument.create();
          const img = await pdfDoc.embedJpg(await thumb.async("uint8array"));
          const page = pdfDoc.addPage([img.width, img.height]);
          page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
          respondBytes(`${base}.pdf`, "application/pdf", await pdfDoc.save(), { source: "iWork QuickLook Thumbnail" });
          return;
        }
        const indexXml = await zip.file("index.xml")?.async("string");
        if (indexXml) {
          const blocks = htmlToPdfBlocks(indexXml);
          if (blocks.length > 0) {
            respondBytes(`${base}.pdf`, "application/pdf", await renderTextBlocksToPdf(blocks));
            return;
          }
        }
        throw new Error("iWork file contains no QuickLook/Preview.pdf or XML text stream.");
      }

      default:
        throw new Error(`Unsupported office-ebook action: ${action}`);
    }
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Office/eBook engine failed.",
    });
  }
};

