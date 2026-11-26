import { openPdfDocument } from "@/lib/pdfjs-worker-init";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface ExtractTextPayload {
  fileName: string;
  buffer: ArrayBuffer;
  mode: "txt" | "markdown";
}

interface TextSpan {
  str: string;
  x: number;
  y: number;
  fontSize: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ExtractTextPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

function groupLines(spans: TextSpan[]): { text: string; fontSize: number }[] {
  const sorted = [...spans].sort((a, b) => (Math.abs(b.y - a.y) > 3 ? b.y - a.y : a.x - b.x));
  const lines: { y: number; items: TextSpan[] }[] = [];

  for (const span of sorted) {
    if (!span.str) continue;
    const match = lines.find((l) => Math.abs(l.y - span.y) <= Math.max(3, span.fontSize * 0.45));
    if (match) {
      match.items.push(span);
    } else {
      lines.push({ y: span.y, items: [span] });
    }
  }

  return lines.map((line) => {
    line.items.sort((a, b) => a.x - b.x);
    const text = line.items.map((it) => it.str).join(" ").replace(/\s{2,}/g, " ").trim();
    const avgSize =
      line.items.reduce((acc, it) => acc + it.fontSize, 0) / Math.max(1, line.items.length);
    return { text, fontSize: avgSize };
  });
}

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, mode } = event.data;
    workerScope.postMessage({ type: "progress", percent: 15, stage: "Extracting PDF text layers..." });

    const { doc, destroy } = await openPdfDocument(buffer);
    const total = doc.numPages;
    const pageOutputs: string[] = [];
    const allSizes: number[] = [];

    const perPageLines: { text: string; fontSize: number }[][] = [];
    for (let i = 1; i <= total; i++) {
      workerScope.postMessage({
        type: "progress",
        percent: 20 + Math.round((i / total) * 65),
        stage: `Reading page ${i} of ${total}...`,
      });
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const spans: TextSpan[] = [];

      for (const item of tc.items) {
        if ("str" in item && item.str.trim()) {
          const size = Math.max(6, Math.hypot(item.transform[0], item.transform[1]) || item.height || 11);
          allSizes.push(size);
          spans.push({
            str: item.str,
            x: item.transform[4],
            y: item.transform[5],
            fontSize: size,
          });
        }
      }
      perPageLines.push(groupLines(spans));
    }

    await destroy();

    const sortedSizes = [...allSizes].sort((a, b) => a - b);
    const bodySize = sortedSizes.length ? sortedSizes[Math.floor(sortedSizes.length * 0.5)] : 11;

    perPageLines.forEach((lines, idx) => {
      if (mode === "txt") {
        pageOutputs.push(lines.map((l) => l.text).join("\n"));
      } else {
        const mdLines = lines.map((l) => {
          if (l.fontSize >= bodySize * 1.55) return `# ${l.text}`;
          if (l.fontSize >= bodySize * 1.3) return `## ${l.text}`;
          if (l.fontSize >= bodySize * 1.15 && l.text.length < 90) return `### ${l.text}`;
          return l.text;
        });
        pageOutputs.push(`<!-- Page ${idx + 1} -->\n\n${mdLines.join("\n\n")}`);
      }
    });

    const combined =
      mode === "txt" ? pageOutputs.join("\n\n") + "\n" : pageOutputs.join("\n\n---\n\n") + "\n";
    if (!combined.trim()) {
      throw new Error("No embedded digital text found (this PDF may be a scanned image — use OCR).");
    }

    const outBuf = toTransferableBuffer(new TextEncoder().encode(combined));
    const base = fileName.replace(/\.pdf$/i, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: mode === "markdown" ? `${base}.md` : `${base}.txt`,
        mimeType: mode === "markdown" ? "text/markdown" : "text/plain",
        buffer: outBuf,
        meta: { pages: total, characters: combined.length },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to extract PDF text.",
    });
  }
};
