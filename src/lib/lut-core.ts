export interface Lut3D {
  size: number;
  title: string;
  table: [number, number, number][];
}

export function parseCubeLut(raw: string): Lut3D {
  let size = 0;
  let title = "CreativeToolsLUT";
  const table: [number, number, number][] = [];
  for (const line of raw.replace(/\r\n/g, "\n").split("\n")) {
    const clean = line.replace(/#.*$/, "").trim();
    if (!clean) continue;
    if (clean.startsWith("TITLE")) {
      title = clean.replace(/^TITLE\s+/, "").replace(/^"|"$/g, "");
    } else if (clean.startsWith("LUT_3D_SIZE")) {
      size = parseInt(clean.split(/\s+/)[1], 10);
    } else if (/^[-\d.eE]+\s+[-\d.eE]+\s+[-\d.eE]+$/.test(clean)) {
      const [r, g, b] = clean.split(/\s+/).map(Number);
      table.push([r, g, b]);
    }
  }
  if (!size) size = Math.round(Math.cbrt(table.length));
  if (size < 2 || table.length < size * size * size) {
    throw new Error("Invalid .cube 3D LUT (missing LUT_3D_SIZE or incomplete RGB table).");
  }
  return { size, title, table };
}

export function parse3dlLut(raw: string): Lut3D {
  const lines = raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.replace(/#.*$/, "").trim())
    .filter(Boolean);
  const table: [number, number, number][] = [];
  for (const line of lines) {
    const nums = line.split(/\s+/).map(Number);
    if (nums.length === 3 && nums.every((n) => !Number.isNaN(n))) {
      table.push([nums[0], nums[1], nums[2]]);
    }
  }
  const actualMax = Math.max(...table.flat(), 1);
  const scale = actualMax > 1023 ? 4095 : actualMax > 255 ? 1023 : 255;
  const norm = table.map(([r, g, b]) => [r / scale, g / scale, b / scale] as [number, number, number]);
  const size = Math.round(Math.cbrt(norm.length));
  if (size < 2 || norm.length < size * size * size) {
    throw new Error("Invalid .3dl LUT file.");
  }
  return { size, title: "Converted3DL", table: norm };
}

export function sampleLutTrilinear(lut: Lut3D, r: number, g: number, b: number): [number, number, number] {
  const n = lut.size;
  const xr = Math.max(0, Math.min(n - 1, r * (n - 1)));
  const yg = Math.max(0, Math.min(n - 1, g * (n - 1)));
  const zb = Math.max(0, Math.min(n - 1, b * (n - 1)));
  const r0 = Math.floor(xr);
  const g0 = Math.floor(yg);
  const b0 = Math.floor(zb);
  const r1 = Math.min(n - 1, r0 + 1);
  const g1 = Math.min(n - 1, g0 + 1);
  const b1 = Math.min(n - 1, b0 + 1);
  const fr = xr - r0;
  const fg = yg - g0;
  const fb = zb - b0;

  const at = (ri: number, gi: number, bi: number) => lut.table[bi * n * n + gi * n + ri];
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const c00 = at(r0, g0, b0)[c] * (1 - fr) + at(r1, g0, b0)[c] * fr;
    const c10 = at(r0, g1, b0)[c] * (1 - fr) + at(r1, g1, b0)[c] * fr;
    const c01 = at(r0, g0, b1)[c] * (1 - fr) + at(r1, g0, b1)[c] * fr;
    const c11 = at(r0, g1, b1)[c] * (1 - fr) + at(r1, g1, b1)[c] * fr;
    const c0 = c00 * (1 - fg) + c10 * fg;
    const c1 = c01 * (1 - fg) + c11 * fg;
    out[c] = c0 * (1 - fb) + c1 * fb;
  }
  return out;
}

export function resizeLut(lut: Lut3D, newSize: number): Lut3D {
  const table: [number, number, number][] = [];
  for (let b = 0; b < newSize; b++) {
    for (let g = 0; g < newSize; g++) {
      for (let r = 0; r < newSize; r++) {
        table.push(sampleLutTrilinear(lut, r / (newSize - 1), g / (newSize - 1), b / (newSize - 1)));
      }
    }
  }
  return { size: newSize, title: `${lut.title}_${newSize}pt`, table };
}

export function serializeCube(lut: Lut3D): string {
  const lines = [`TITLE "${lut.title}"`, `LUT_3D_SIZE ${lut.size}`, ""];
  for (const [r, g, b] of lut.table) {
    lines.push(`${r.toFixed(6)} ${g.toFixed(6)} ${b.toFixed(6)}`);
  }
  return lines.join("\n") + "\n";
}

export function serialize3dl(lut: Lut3D): string {
  const n = lut.size;
  const header = Array.from({ length: n }, (_, i) => Math.round((i / (n - 1)) * 1023)).join(" ");
  const rows = lut.table.map(([r, g, b]) =>
    [r, g, b].map((v) => Math.max(0, Math.min(4095, Math.round(v * 4095)))).join(" ")
  );
  return `${header}\n${rows.join("\n")}\n`;
}
