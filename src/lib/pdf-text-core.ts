import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { openPdfDocument } from "@/lib/pdfjs-worker-init";

export interface PdfSpan {
  str: string;
  x: number;
  y: number;
  fontSize: number;
  width: number;
}

export interface PdfTextRow {
  y: number;
  text: string;
  cells: string[];
  fontSize: number;
}

export interface ExtractedPdfContent {
  numPages: number;
  bodyFontSize: number;
  pages: {
    pageNumber: number;
    width: number;
    height: number;
    rows: PdfTextRow[];
  }[];
}

export interface PdfBlock {
  text: string;
  size?: number;
  bold?: boolean;
  color?: [number, number, number];
  spaceBefore?: number;
}

export function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "*")
    .replace(/\u2026/g, "...")
    .replace(/\t/g, "  ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ");
}

export function wrapLine(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  if (!text) return [""];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** Extracts position-grouped lines and table cells from every page of a PDF buffer. */
export async function extractPdfPagesText(buffer: ArrayBuffer): Promise<ExtractedPdfContent> {
  const { doc, destroy } = await openPdfDocument(buffer);
  const pages: ExtractedPdfContent["pages"] = [];
  const allSizes: number[] = [];

  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const spans: PdfSpan[] = [];

      for (const item of tc.items) {
        if ("str" in item && item.str.trim()) {
          const fontSize = Math.max(6, Math.hypot(item.transform[0], item.transform[1]) || item.height || 11);
          allSizes.push(fontSize);
          spans.push({
            str: item.str,
            x: item.transform[4],
            y: item.transform[5],
            fontSize,
            width: item.width || item.str.length * fontSize * 0.45,
          });
        }
      }

      const sorted = [...spans].sort((a, b) => (Math.abs(b.y - a.y) > 3 ? b.y - a.y : a.x - b.x));
      const groups: { y: number; items: PdfSpan[] }[] = [];
      for (const sp of sorted) {
        const match = groups.find((g) => Math.abs(g.y - sp.y) <= Math.max(3, sp.fontSize * 0.45));
        if (match) match.items.push(sp);
        else groups.push({ y: sp.y, items: [sp] });
      }

      const rows: PdfTextRow[] = groups.map((g) => {
        g.items.sort((a, b) => a.x - b.x);
        const cells: string[] = [];
        let curCell = "";
        let prevEnd = -Infinity;
        for (const it of g.items) {
          if (curCell && it.x - prevEnd > Math.max(12, it.fontSize * 1.1)) {
            cells.push(curCell.trim());
            curCell = it.str;
          } else {
            curCell = curCell ? `${curCell} ${it.str}` : it.str;
          }
          prevEnd = it.x + it.width;
        }
        if (curCell.trim()) cells.push(curCell.trim());

        const text = g.items.map((it) => it.str).join(" ").replace(/\s{2,}/g, " ").trim();
        const avgSize = g.items.reduce((s, it) => s + it.fontSize, 0) / Math.max(1, g.items.length);
        return { y: g.y, text, cells, fontSize: avgSize };
      });

      pages.push({ pageNumber: i, width: vp.width, height: vp.height, rows });
    }
  } finally {
    await destroy();
  }

  const sortedSizes = [...allSizes].sort((a, b) => a - b);
  const bodyFontSize = sortedSizes.length ? sortedSizes[Math.floor(sortedSizes.length * 0.5)] : 11;
  return { numPages: pages.length, bodyFontSize, pages };
}

/** Renders structured blocks into a paginated A4/Letter PDF byte array. */
export async function renderTextBlocksToPdf(
  blocks: PdfBlock[],
  pageSize: [number, number] = [595.28, 841.89]
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const regular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const [pageW, pageH] = pageSize;
  const margin = 48;
  const maxWidth = pageW - margin * 2;
  let page = pdfDoc.addPage([pageW, pageH]);
  let cursorY = pageH - margin;

  for (const blk of blocks) {
    const size = blk.size ?? 10.5;
    const font = blk.bold ? bold : regular;
    const [r, g, b] = blk.color ?? [0.1, 0.14, 0.22];
    cursorY -= blk.spaceBefore ?? 0;

    for (const rawParagraph of blk.text.replace(/\r\n/g, "\n").split("\n")) {
      const safe = sanitizeWinAnsi(rawParagraph);
      const wrapped = wrapLine(safe, font, size, maxWidth);
      const lh = size * 1.42;

      for (const line of wrapped) {
        if (cursorY - lh < margin) {
          page = pdfDoc.addPage([pageW, pageH]);
          cursorY = pageH - margin;
        }
        if (line.length > 0) {
          page.drawText(line, { x: margin, y: cursorY - size, size, font, color: rgb(r, g, b) });
        }
        cursorY -= lh;
      }
    }
  }
  return pdfDoc.save();
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/** Converts HTML/XHTML markup into headings and paragraphs for clean PDF layout. */
export function htmlToPdfBlocks(html: string): PdfBlock[] {
  const cleaned = html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|section)>/gi, "\n\n");

  const blocks: PdfBlock[] = [];
  const headingMatches = cleaned
    .replace(/<(h1|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, tag, inner) => `\n@@${tag.toUpperCase()}@@${inner}@@END@@\n`);

  for (const part of headingMatches.split("\n")) {
    const stripped = decodeHtmlEntities(part.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
    if (!stripped) continue;
    const hMatch = stripped.match(/^@@(H[1-3])@@([\s\S]*?)@@END@@$/);
    if (hMatch) {
      const lvl = hMatch[1];
      blocks.push({
        text: hMatch[2].trim(),
        size: lvl === "H1" ? 18 : lvl === "H2" ? 14 : 12,
        bold: true,
        color: [0.06, 0.12, 0.28],
        spaceBefore: 8,
      });
    } else {
      blocks.push({ text: stripped, size: 10.5, spaceBefore: 3 });
    }
  }
  return blocks;
}

