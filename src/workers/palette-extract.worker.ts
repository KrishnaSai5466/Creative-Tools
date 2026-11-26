import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface PalettePayload {
  fileName: string;
  fileType: string;
  buffer: ArrayBuffer;
  colorCount?: number;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PalettePayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

function rgbToHsl(r: number, g: number, b: number): string {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
  }
  return `hsl(${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
}

workerScope.onmessage = async (event) => {
  try {
    const { fileName, fileType, buffer, colorCount = 6 } = event.data;
    workerScope.postMessage({ type: "progress", percent: 30, stage: "Sampling image pixels..." });

    const bitmap = await createImageBitmap(new Blob([buffer], { type: fileType || "image/png" }));
    const sampleSize = 96;
    const canvas = new OffscreenCanvas(sampleSize, sampleSize);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      throw new Error("OffscreenCanvas 2D context unavailable.");
    }
    ctx.drawImage(bitmap, 0, 0, sampleSize, sampleSize);
    bitmap.close();

    const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);
    const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      // Quantize to 24-step grid to cluster near-identical tones
      const qr = Math.min(255, Math.round(data[i] / 24) * 24);
      const qg = Math.min(255, Math.round(data[i + 1] / 24) * 24);
      const qb = Math.min(255, Math.round(data[i + 2] / 24) * 24);
      const key = `${qr},${qg},${qb}`;
      const prev = buckets.get(key);
      if (prev) {
        prev.count++;
      } else {
        buckets.set(key, { r: qr, g: qg, b: qb, count: 1 });
      }
    }

    const sorted = Array.from(buckets.values()).sort((a, b) => b.count - a.count);
    const picked: { r: number; g: number; b: number }[] = [];
    for (const cand of sorted) {
      const tooClose = picked.some(
        (p) => Math.hypot(p.r - cand.r, p.g - cand.g, p.b - cand.b) < 48
      );
      if (!tooClose) {
        picked.push({ r: cand.r, g: cand.g, b: cand.b });
        if (picked.length >= colorCount) break;
      }
    }

    const palette = picked.map((c, idx) => ({
      token: `brand-${idx + 1}`,
      hex: rgbToHex(c.r, c.g, c.b),
      rgb: `rgb(${c.r}, ${c.g}, ${c.b})`,
      hsl: rgbToHsl(c.r, c.g, c.b),
    }));

    const outJson = JSON.stringify(
      {
        source: fileName,
        palette,
        cssVariables: palette.map((p) => `--color-${p.token}: ${p.hex};`).join("\n"),
      },
      null,
      2
    );

    const outBytes = new TextEncoder().encode(outJson);
    const outBuf = toTransferableBuffer(outBytes);
    const base = fileName.replace(/\.[^/.]+$/, "");

    workerScope.postMessage(
      {
        type: "success",
        fileName: `${base}-palette.json`,
        mimeType: "application/json",
        buffer: outBuf,
        meta: { colors: palette.map((p) => p.hex).join(" ") },
      },
      [outBuf]
    );
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Failed to extract palette.",
    });
  }
};
