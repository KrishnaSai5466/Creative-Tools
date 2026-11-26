import { openPdfDocument, pdfjsLib } from "@/lib/pdfjs-worker-init";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface AiToSvgPayload {
  fileName: string;
  buffer: ArrayBuffer;
  pageNumber?: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<AiToSvgPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

type Matrix = [number, number, number, number, number, number];

function mulMatrix(m1: Matrix, m2: Matrix): Matrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function colorToCss(arg: unknown): string {
  if (typeof arg === "string") return arg;
  if (Array.isArray(arg) && arg.length >= 3) {
    const r = Math.round(Number(arg[0]) <= 1 ? Number(arg[0]) * 255 : Number(arg[0]));
    const g = Math.round(Number(arg[1]) <= 1 ? Number(arg[1]) * 255 : Number(arg[1]));
    const b = Math.round(Number(arg[2]) <= 1 ? Number(arg[2]) * 255 : Number(arg[2]));
    return `rgb(${r},${g},${b})`;
  }
  return "#0f172a";
}

function drawOpsToSvgPath(data: number[]): string {
  const { DrawOPS } = pdfjsLib as unknown as {
    DrawOPS: {
      moveTo: number;
      lineTo: number;
      curveTo: number;
      quadraticCurveTo: number;
      closePath: number;
    };
  };
  const cmds: string[] = [];
  for (let i = 0; i < data.length; ) {
    const op = data[i++];
    if (op === DrawOPS.moveTo) {
      cmds.push(`M${data[i++].toFixed(2)} ${data[i++].toFixed(2)}`);
    } else if (op === DrawOPS.lineTo) {
      cmds.push(`L${data[i++].toFixed(2)} ${data[i++].toFixed(2)}`);
    } else if (op === DrawOPS.curveTo) {
      cmds.push(
        `C${data[i++].toFixed(2)} ${data[i++].toFixed(2)} ${data[i++].toFixed(2)} ${data[i++].toFixed(2)} ${data[i++].toFixed(2)} ${data[i++].toFixed(2)}`
      );
    } else if (op === DrawOPS.quadraticCurveTo) {
      cmds.push(
        `Q${data[i++].toFixed(2)} ${data[i++].toFixed(2)} ${data[i++].toFixed(2)} ${data[i++].toFixed(2)}`
      );
    } else if (op === DrawOPS.closePath) {
      cmds.push("Z");
    }
  }
  return cmds.join(" ");
}

workerScope.onmessage = async (event) => {
  try {
    const { fileName, buffer, pageNumber = 1 } = event.data;
    const head = new TextDecoder("ascii").decode(new Uint8Array(buffer, 0, Math.min(16, buffer.byteLength)));
    if (!head.includes("%PDF-")) {
      throw new Error("Legacy PostScript-only .ai files are not PDF-compatible. Re-save with 'Create PDF Compatible File' enabled.");
    }

    workerScope.postMessage({ type: "progress", percent: 25, stage: "Parsing Illustrator PDF vector stream..." });
    const { doc, destroy } = await openPdfDocument(buffer);
    const numPages = doc.numPages;
    const pageIdx = Math.max(1, Math.min(doc.numPages, pageNumber));
    const page = await doc.getPage(pageIdx);
    const viewport = page.getViewport({ scale: 1 });
    const opList = await page.getOperatorList();

    const { OPS } = pdfjsLib;
    const stack: { ctm: Matrix; fill: string; stroke: string; lineWidth: number }[] = [];
    let ctm: Matrix = [...(viewport.transform as Matrix)];
    let fill = "#0f172a";
    let stroke = "#0f172a";
    let lineWidth = 1;
    const svgPaths: string[] = [];

    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];
      if (fn === OPS.save) {
        stack.push({ ctm: [...ctm], fill, stroke, lineWidth });
      } else if (fn === OPS.restore) {
        const prev = stack.pop();
        if (prev) {
          ctm = prev.ctm;
          fill = prev.fill;
          stroke = prev.stroke;
          lineWidth = prev.lineWidth;
        }
      } else if (fn === OPS.transform && Array.isArray(args)) {
        ctm = mulMatrix(ctm, args as Matrix);
      } else if (fn === OPS.setFillRGBColor) {
        fill = colorToCss(args);
      } else if (fn === OPS.setStrokeRGBColor) {
        stroke = colorToCss(args);
      } else if (fn === OPS.setLineWidth && Array.isArray(args)) {
        lineWidth = Number(args[0]) || 1;
      } else if (fn === OPS.constructPath && Array.isArray(args)) {
        const paintOp = args[0] as number;
        const dataWrap = args[1] as [number[]] | undefined;
        const rawOps = dataWrap?.[0];
        if (!rawOps || rawOps.length === 0) continue;
        const d = drawOpsToSvgPath(rawOps);
        if (!d) continue;

        const isStroke =
          paintOp === OPS.stroke || paintOp === OPS.closeStroke || paintOp === OPS.fillStroke || paintOp === OPS.eoFillStroke;
        const isFill =
          paintOp === OPS.fill || paintOp === OPS.eoFill || paintOp === OPS.fillStroke || paintOp === OPS.eoFillStroke;
        const fillAttr = isFill ? fill : "none";
        const strokeAttr = isStroke ? stroke : "none";
        const fillRule = paintOp === OPS.eoFill || paintOp === OPS.eoFillStroke ? ' fill-rule="evenodd"' : "";
        svgPaths.push(
          `  <path d="${d}" transform="matrix(${ctm.map((n) => n.toFixed(4)).join(" ")})" fill="${fillAttr}" stroke="${strokeAttr}" stroke-width="${lineWidth}"${fillRule} />`
        );
      }
    }

    await destroy();
    if (svgPaths.length === 0) {
      throw new Error("No vector path curves found on this artboard.");
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewport.width.toFixed(2)} ${viewport.height.toFixed(2)}" width="${Math.round(viewport.width)}" height="${Math.round(viewport.height)}">\n${svgPaths.join("\n")}\n</svg>\n`;
    const outBuf = toTransferableBuffer(new TextEncoder().encode(svg));
    const base = fileName.replace(/\.(ai|pdf)$/i, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${base}.svg`,
        mimeType: "image/svg+xml",
        buffer: outBuf,
        meta: { pathsExtracted: svgPaths.length, artboards: numPages },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to extract SVG from Illustrator file.",
    });
  }
};
