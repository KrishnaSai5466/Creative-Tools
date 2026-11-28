import { WebIO, type Document } from "@gltf-transform/core";
import { EXTMeshoptCompression } from "@gltf-transform/extensions";
import { dedup, inspect, meshopt, prune, simplify, weld } from "@gltf-transform/functions";
import JSZip from "jszip";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { USDZExporter } from "three/examples/jsm/exporters/USDZExporter.js";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface InputFile {
  name: string;
  type: string;
  buffer: ArrayBuffer;
}

interface ThreeWorkerPayload {
  action: string;
  files: InputFile[];
  [key: string]: unknown;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ThreeWorkerPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8");

function baseName(name: string): string {
  return name.replace(/\.[^/.]+$/, "") || "model";
}

function respondBytes(fileName: string, mimeType: string, bytes: Uint8Array, meta?: Record<string, string | number>) {
  const buf = toTransferableBuffer(bytes);
  workerScope.postMessage({ type: "success", fileName, mimeType, buffer: buf, meta }, [buf]);
}

function respondJson(fileName: string, data: unknown, meta?: Record<string, string | number>) {
  respondBytes(fileName, "application/json", enc.encode(JSON.stringify(data, null, 2) + "\n"), meta);
}

/** Temporary OffscreenCanvas adapter only for Three.js exporters that probe `document.createElement("canvas")`. */
async function withTempCanvasDocument<T>(fn: () => Promise<T>): Promise<T> {
  const g = globalThis as unknown as { document?: unknown };
  const hadDoc = "document" in g;
  const prevDoc = g.document;
  if (!hadDoc) {
    g.document = {
      createElement: (tag: string) => (tag === "canvas" ? new OffscreenCanvas(1, 1) : {}),
    };
  }
  try {
    return await fn();
  } finally {
    if (!hadDoc) delete g.document;
    else g.document = prevDoc;
  }
}

async function createWebIO() {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  return new WebIO()
    .registerExtensions([EXTMeshoptCompression])
    .registerDependencies({
      "meshopt.decoder": MeshoptDecoder,
      "meshopt.encoder": MeshoptEncoder,
    });
}

async function parse3mfToGroup(buffer: ArrayBuffer): Promise<THREE.Group> {
  const zip = await JSZip.loadAsync(buffer);
  const modelFile =
    zip.file("3D/3dmodel.model") ??
    Object.values(zip.files).find((f) => f.name.toLowerCase().endsWith(".model"));
  if (!modelFile) throw new Error("No 3D model XML entry found inside .3mf archive.");

  const xml = await modelFile.async("string");
  const verts: number[] = [];
  for (const m of xml.matchAll(/<vertex\b[^>]*\bx=["']([^"']+)["'][^>]*\by=["']([^"']+)["'][^>]*\bz=["']([^"']+)["']/gi)) {
    verts.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
  }
  const indices: number[] = [];
  for (const m of xml.matchAll(/<triangle\b[^>]*\bv1=["'](\d+)["'][^>]*\bv2=["'](\d+)["'][^>]*\bv3=["'](\d+)["']/gi)) {
    indices.push(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));
  }
  if (verts.length === 0 || indices.length === 0) throw new Error("Empty mesh in .3mf file.");

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: 0x94a3b8 })));
  return group;
}

function parseDaeToGroup(xml: string): THREE.Group {
  const floatMatch = xml.match(/<float_array\b[^>]*>([\s\S]*?)<\/float_array>/i);
  if (!floatMatch) throw new Error("No geometry float_array found in Collada .dae file.");
  const floats = floatMatch[1].trim().split(/\s+/).map(Number);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(floats, 3));
  geom.computeVertexNormals();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: 0x94a3b8 })));
  return group;
}

async function loadAnyMeshGroup(file: InputFile): Promise<THREE.Group> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "glb" || ext === "gltf") {
    const gltf = await new GLTFLoader().parseAsync(file.buffer, "");
    const g = new THREE.Group();
    g.add(gltf.scene);
    return g;
  }
  if (ext === "obj") return new OBJLoader().parse(dec.decode(file.buffer));
  if (ext === "stl") {
    const geom = new STLLoader().parse(file.buffer);
    geom.computeVertexNormals();
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: 0x94a3b8 })));
    return g;
  }
  if (ext === "ply") {
    const geom = new PLYLoader().parse(file.buffer);
    geom.computeVertexNormals();
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: 0x94a3b8 })));
    return g;
  }
  if (ext === "fbx") return new FBXLoader().parse(file.buffer, "");
  if (ext === "3mf") return parse3mfToGroup(file.buffer);
  if (ext === "dae") return parseDaeToGroup(dec.decode(file.buffer));
  throw new Error(`Unsupported 3D file extension: .${ext}`);
}

async function exportGroupToGlb(group: THREE.Object3D): Promise<Uint8Array> {
  const exporter = new GLTFExporter();
  const ab = (await exporter.parseAsync(group, { binary: true })) as ArrayBuffer;
  return new Uint8Array(ab);
}

/* ---------- DXF & STEP CAD Parsers ---------- */
function parseDxfSegments(raw: string) {
  const lines = raw.replace(/\r\n/g, "\n").split("\n").map((s) => s.trim());
  const segments: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number }[] = [];
  let i = 0;
  while (i < lines.length - 1) {
    if (lines[i] === "0" && lines[i + 1] === "LINE") {
      let x1 = 0, y1 = 0, z1 = 0, x2 = 0, y2 = 0, z2 = 0;
      i += 2;
      while (i < lines.length - 1 && lines[i] !== "0") {
        const code = lines[i], val = parseFloat(lines[i + 1]);
        if (code === "10") x1 = val;
        else if (code === "20") y1 = val;
        else if (code === "30") z1 = val;
        else if (code === "11") x2 = val;
        else if (code === "21") y2 = val;
        else if (code === "31") z2 = val;
        i += 2;
      }
      segments.push({ x1, y1, z1, x2, y2, z2 });
      continue;
    }
    if (lines[i] === "0" && lines[i + 1] === "LWPOLYLINE") {
      const pts: { x: number; y: number }[] = [];
      let curX: number | null = null;
      let closed = false;
      i += 2;
      while (i < lines.length - 1 && lines[i] !== "0") {
        const code = lines[i], val = lines[i + 1];
        if (code === "70" && (parseInt(val, 10) & 1) === 1) closed = true;
        else if (code === "10") curX = parseFloat(val);
        else if (code === "20" && curX !== null) {
          pts.push({ x: curX, y: parseFloat(val) });
          curX = null;
        }
        i += 2;
      }
      for (let p = 0; p < pts.length - 1; p++) {
        segments.push({ x1: pts[p].x, y1: pts[p].y, z1: 0, x2: pts[p + 1].x, y2: pts[p + 1].y, z2: 0 });
      }
      if (closed && pts.length > 2) {
        segments.push({ x1: pts[pts.length - 1].x, y1: pts[pts.length - 1].y, z1: 0, x2: pts[0].x, y2: pts[0].y, z2: 0 });
      }
      continue;
    }
    if (lines[i] === "0" && lines[i + 1] === "CIRCLE") {
      let cx = 0, cy = 0, r = 10;
      i += 2;
      while (i < lines.length - 1 && lines[i] !== "0") {
        const code = lines[i], val = parseFloat(lines[i + 1]);
        if (code === "10") cx = val;
        else if (code === "20") cy = val;
        else if (code === "40") r = val;
        i += 2;
      }
      const steps = 32;
      for (let s = 0; s < steps; s++) {
        const a0 = (s / steps) * Math.PI * 2;
        const a1 = ((s + 1) / steps) * Math.PI * 2;
        segments.push({
          x1: cx + Math.cos(a0) * r,
          y1: cy + Math.sin(a0) * r,
          z1: 0,
          x2: cx + Math.cos(a1) * r,
          y2: cy + Math.sin(a1) * r,
          z2: 0,
        });
      }
      continue;
    }
    i++;
  }
  return segments;
}

/* ---------- Pure-TS SVG Path/Shape Parser -> THREE.Shape ---------- */
function parseSvgShapes(svgText: string): THREE.Shape[] {
  const shapes: THREE.Shape[] = [];

  for (const m of svgText.matchAll(/<rect\b([^>]*)>/gi)) {
    const attrs = m[1];
    const x = parseFloat(attrs.match(/\bx=["']([-\d.]+)/i)?.[1] || "0");
    const y = parseFloat(attrs.match(/\by=["']([-\d.]+)/i)?.[1] || "0");
    const w = parseFloat(attrs.match(/\bwidth=["']([\d.]+)/i)?.[1] || "40");
    const h = parseFloat(attrs.match(/\bheight=["']([\d.]+)/i)?.[1] || "40");
    const s = new THREE.Shape();
    s.moveTo(x, -y);
    s.lineTo(x + w, -y);
    s.lineTo(x + w, -(y + h));
    s.lineTo(x, -(y + h));
    s.closePath();
    shapes.push(s);
  }

  for (const m of svgText.matchAll(/<circle\b([^>]*)>/gi)) {
    const attrs = m[1];
    const cx = parseFloat(attrs.match(/\bcx=["']([-\d.]+)/i)?.[1] || "0");
    const cy = parseFloat(attrs.match(/\bcy=["']([-\d.]+)/i)?.[1] || "0");
    const r = parseFloat(attrs.match(/\br=["']([\d.]+)/i)?.[1] || "20");
    const s = new THREE.Shape();
    s.absarc(cx, -cy, r, 0, Math.PI * 2, false);
    shapes.push(s);
  }

  for (const m of svgText.matchAll(/<path\b[^>]*\bd=["']([^"']+)["']/gi)) {
    const d = m[1];
    const cmds = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
    let idx = 0;
    let cx = 0, cy = 0, sx = 0, sy = 0;
    let currentShape: THREE.Shape | null = null;
    let cmd = "M";

    const nextNum = () => parseFloat(cmds[idx++] || "0");
    while (idx < cmds.length) {
      if (/^[a-zA-Z]$/.test(cmds[idx])) cmd = cmds[idx++];
      if (cmd === "M" || cmd === "m") {
        const nx = nextNum() + (cmd === "m" ? cx : 0);
        const ny = nextNum() + (cmd === "m" ? cy : 0);
        currentShape = new THREE.Shape();
        currentShape.moveTo(nx, -ny);
        shapes.push(currentShape);
        cx = sx = nx;
        cy = sy = ny;
        cmd = cmd === "m" ? "l" : "L";
      } else if ((cmd === "L" || cmd === "l") && currentShape) {
        const nx = nextNum() + (cmd === "l" ? cx : 0);
        const ny = nextNum() + (cmd === "l" ? cy : 0);
        currentShape.lineTo(nx, -ny);
        cx = nx; cy = ny;
      } else if ((cmd === "H" || cmd === "h") && currentShape) {
        const nx = nextNum() + (cmd === "h" ? cx : 0);
        currentShape.lineTo(nx, -cy);
        cx = nx;
      } else if ((cmd === "V" || cmd === "v") && currentShape) {
        const ny = nextNum() + (cmd === "v" ? cy : 0);
        currentShape.lineTo(cx, -ny);
        cy = ny;
      } else if ((cmd === "C" || cmd === "c") && currentShape) {
        const rel = cmd === "c";
        const x1 = nextNum() + (rel ? cx : 0), y1 = nextNum() + (rel ? cy : 0);
        const x2 = nextNum() + (rel ? cx : 0), y2 = nextNum() + (rel ? cy : 0);
        const x = nextNum() + (rel ? cx : 0), y = nextNum() + (rel ? cy : 0);
        currentShape.bezierCurveTo(x1, -y1, x2, -y2, x, -y);
        cx = x; cy = y;
      } else if ((cmd === "Q" || cmd === "q") && currentShape) {
        const rel = cmd === "q";
        const x1 = nextNum() + (rel ? cx : 0), y1 = nextNum() + (rel ? cy : 0);
        const x = nextNum() + (rel ? cx : 0), y = nextNum() + (rel ? cy : 0);
        currentShape.quadraticCurveTo(x1, -y1, x, -y);
        cx = x; cy = y;
      } else if ((cmd === "Z" || cmd === "z") && currentShape) {
        currentShape.closePath();
        cx = sx; cy = sy;
      } else {
        idx++;
      }
    }
  }
  return shapes;
}

/* ---------- HDR Tone Mapping ---------- */
function toneMapRgbaFromHdr(
  data: ArrayLike<number>,
  width: number,
  height: number,
  exposureEV: number
): Uint8ClampedArray {
  const exposure = Math.pow(2, exposureEV);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * 4;
    for (let c = 0; c < 3; c++) {
      const v = Number(data[s + c]) * exposure;
      // ACES Filmic approximation
      const a = 2.51, b = 0.03, cc = 2.43, d = 0.59, e = 0.14;
      const tm = Math.max(0, Math.min(1, (v * (a * v + b)) / (v * (cc * v + d) + e)));
      out[s + c] = Math.round(Math.pow(tm, 1 / 2.2) * 255);
    }
    out[s + 3] = 255;
  }
  return out;
}

workerScope.onmessage = async (event) => {
  try {
    const payload = event.data;
    const { action, files } = payload;
    if (!files || files.length === 0) throw new Error("Drop at least one 3D / CAD / motion file.");
    const f0 = files[0];
    const base = baseName(f0.name);

    workerScope.postMessage({ type: "progress", percent: 20, stage: `Running ${action} in Web Worker...` });

    switch (action) {
      case "glb-draco-compress": {
        const io = await createWebIO();
        const doc = await io.readBinary(new Uint8Array(f0.buffer));
        const level = payload.level === "medium" ? "medium" : "high";
        await doc.transform(weld(), prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level }));
        const outBytes = await io.writeBinary(doc);
        const origKB = Math.round(f0.buffer.byteLength / 1024);
        const newKB = Math.round(outBytes.byteLength / 1024);
        respondBytes(`${base}-meshopt.glb`, "model/gltf-binary", outBytes, {
          savedKB: Math.max(0, origKB - newKB),
          reduction: `${Math.max(0, Math.round((1 - outBytes.byteLength / Math.max(1, f0.buffer.byteLength)) * 100))}%`,
        });
        return;
      }

      case "mesh-to-glb": {
        const group = await loadAnyMeshGroup(f0);
        const glb = await exportGroupToGlb(group);
        respondBytes(`${base}.glb`, "model/gltf-binary", glb, { convertedFrom: f0.name.split(".").pop()?.toUpperCase() || "MESH" });
        return;
      }

      case "glb-to-usdz": {
        const usdzBytes = await withTempCanvasDocument(async () => {
          const group = await loadAnyMeshGroup(f0);
          const exporter = new USDZExporter();
          return exporter.parseAsync(group);
        });
        respondBytes(`${base}.usdz`, "model/vnd.usdz+zip", usdzBytes, { appleQuickLook: "ready" });
        return;
      }

      case "cad-step-convert": {
        const ext = f0.name.split(".").pop()?.toLowerCase() ?? "";
        const target = String(payload.targetFormat || (ext === "dxf" ? "svg" : "glb"));

        if (ext === "dxf") {
          const segs = parseDxfSegments(dec.decode(f0.buffer));
          if (segs.length === 0) throw new Error("No DXF LINE / LWPOLYLINE / CIRCLE entities found.");

          if (target === "svg") {
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (const s of segs) {
              minX = Math.min(minX, s.x1, s.x2); maxX = Math.max(maxX, s.x1, s.x2);
              minY = Math.min(minY, s.y1, s.y2); maxY = Math.max(maxY, s.y1, s.y2);
            }
            const w = Math.max(1, maxX - minX);
            const h = Math.max(1, maxY - minY);
            const paths = segs.map(
              (s) =>
                `<line x1="${(s.x1 - minX).toFixed(2)}" y1="${(maxY - s.y1).toFixed(2)}" x2="${(s.x2 - minX).toFixed(2)}" y2="${(maxY - s.y2).toFixed(2)}" />`
            );
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${w + 8} ${h + 8}" fill="none" stroke="#0F172A" stroke-width="${(Math.max(w, h) * 0.004).toFixed(3)}">\n  ${paths.join("\n  ")}\n</svg>\n`;
            respondBytes(`${base}.svg`, "image/svg+xml", enc.encode(svg), { entities: segs.length });
            return;
          }

          const positions = new Float32Array(segs.length * 6);
          segs.forEach((s, idx) => {
            positions.set([s.x1, s.y1, s.z1, s.x2, s.y2, s.z2], idx * 6);
          });
          const geom = new THREE.BufferGeometry();
          geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
          const lineSeg = new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ color: 0x38bdf8 }));
          const glb = await exportGroupToGlb(lineSeg);
          respondBytes(`${base}.glb`, "model/gltf-binary", glb, { segments: segs.length });
          return;
        }

        // STEP / IGES ASCII CARTESIAN_POINT wireframe/point-cloud extractor
        const raw = dec.decode(f0.buffer);
        const pts: number[] = [];
        if (ext === "iges") {
          for (const m of raw.matchAll(/^110,([-\d.eEdD+]+),([-\d.eEdD+]+),([-\d.eEdD+]+),([-\d.eEdD+]+),([-\d.eEdD+]+),([-\d.eEdD+]+)/gm)) {
            pts.push(...m.slice(1, 7).map((v) => parseFloat(v.replace(/d/i, "e"))));
          }
        } else {
          for (const m of raw.matchAll(/CARTESIAN_POINT\s*\([^,]*,\s*\(\s*([-\d.eE+]+)\s*,\s*([-\d.eE+]+)\s*,\s*([-\d.eE+]+)\s*\)\s*\)/gi)) {
            pts.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
          }
        }
        if (pts.length === 0) throw new Error("No CARTESIAN_POINT / IGES 110 CAD entities found.");

        const geom = new THREE.BufferGeometry();
        geom.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
        const cloud = new THREE.Points(geom, new THREE.PointsMaterial({ color: 0x38bdf8, size: 1.5 }));
        const glb = await exportGroupToGlb(cloud);
        respondBytes(`${base}-cad.glb`, "model/gltf-binary", glb, { pointsExtracted: Math.round(pts.length / 3) });
        return;
      }

      case "model-3d-inspect": {
        const ext = f0.name.split(".").pop()?.toLowerCase() ?? "";
        if (ext === "glb" || ext === "gltf") {
          const io = await createWebIO();
          const doc = await io.readBinary(new Uint8Array(f0.buffer));
          const report = inspect(doc);
          respondJson(`${base}-inspect.json`, report, {
            meshes: report.meshes.properties.length,
            textures: report.textures.properties.length,
          });
          return;
        }
        const group = await loadAnyMeshGroup(f0);
        const box = new THREE.Box3().setFromObject(group);
        const size = new THREE.Vector3();
        box.getSize(size);
        let triangles = 0, vertices = 0, meshes = 0;
        group.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            meshes++;
            const pos = o.geometry.attributes.position;
            if (pos) vertices += pos.count;
            triangles += o.geometry.index ? Math.round(o.geometry.index.count / 3) : pos ? Math.round(pos.count / 3) : 0;
          }
        });
        respondJson(
          `${base}-inspect.json`,
          { fileName: f0.name, meshes, vertices, triangles, boundingBox: { x: size.x, y: size.y, z: size.z } },
          { triangles, vertices }
        );
        return;
      }

      case "glb-texture-opt": {
        const io = await createWebIO();
        const doc = await io.readBinary(new Uint8Array(f0.buffer));
        const maxDim = Math.max(256, Number(payload.maxResolution || 1024));
        const quality = Math.max(0.4, Math.min(1, Number(payload.webpQuality ?? 85) / 100));

        let optimized = 0;
        for (const tex of doc.getRoot().listTextures()) {
          const imgBytes = tex.getImage();
          if (!imgBytes) continue;
          const bmp = await createImageBitmap(new Blob([toTransferableBuffer(imgBytes)], { type: tex.getMimeType() || "image/png" }));
          const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
          const w = Math.max(1, Math.round(bmp.width * scale));
          const h = Math.max(1, Math.round(bmp.height * scale));
          const c = new OffscreenCanvas(w, h);
          const ctx = c.getContext("2d");
          if (ctx) {
            ctx.drawImage(bmp, 0, 0, w, h);
            const webp = await c.convertToBlob({ type: "image/webp", quality });
            tex.setImage(new Uint8Array(await webp.arrayBuffer()));
            tex.setMimeType("image/webp");
            optimized++;
          }
          bmp.close();
        }
        const outBytes = await io.writeBinary(doc);
        respondBytes(`${base}-texopt.glb`, "model/gltf-binary", outBytes, { texturesOptimized: optimized });
        return;
      }

      case "glb-texture-extract": {
        const io = await createWebIO();
        const doc = await io.readBinary(new Uint8Array(f0.buffer));
        const mode = String(payload.mode || "extract");
        const textures = doc.getRoot().listTextures();

        if (mode === "swap") {
          const replacementImg = files.find((f) => /\.(png|jpe?g|webp)$/i.test(f.name));
          if (!replacementImg) throw new Error("Drop both a .glb model and a replacement PNG/JPG/WebP texture image.");
          if (textures.length === 0) throw new Error("This GLB contains no embedded textures to swap.");
          const texIndex = Math.max(0, Math.min(textures.length - 1, Number(payload.textureIndex || 0)));
          textures[texIndex].setImage(new Uint8Array(replacementImg.buffer));
          textures[texIndex].setMimeType(replacementImg.type || "image/png");
          const outBytes = await io.writeBinary(doc);
          respondBytes(`${base}-swapped.glb`, "model/gltf-binary", outBytes, { swappedIndex: texIndex });
          return;
        }

        const zip = new JSZip();
        textures.forEach((t, idx) => {
          const bytes = t.getImage();
          if (!bytes) return;
          const mime = t.getMimeType() || "image/png";
          const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
          zip.file(`${t.getName() || `texture_${idx}`}.${ext}`, bytes);
        });
        if (textures.length === 0) throw new Error("No embedded textures found inside GLB.");
        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          { type: "success", fileName: `${base}-textures.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { textures: textures.length } },
          [zipBuf]
        );
        return;
      }

      case "mesh-decimate": {
        const ext = f0.name.split(".").pop()?.toLowerCase() ?? "";
        const glbBuf = ext === "glb" || ext === "gltf" ? new Uint8Array(f0.buffer) : await exportGroupToGlb(await loadAnyMeshGroup(f0));
        const io = await createWebIO();
        const doc: Document = await io.readBinary(glbBuf);
        const ratio = Math.max(0.05, Math.min(0.95, Number(payload.keepPercent ?? 50) / 100));
        await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02 }), prune());
        const outBytes = await io.writeBinary(doc);
        respondBytes(`${base}-decimated-${Math.round(ratio * 100)}pct.glb`, "model/gltf-binary", outBytes, {
          targetRatio: `${Math.round(ratio * 100)}%`,
        });
        return;
      }

      case "print-3d-check": {
        const group = await loadAnyMeshGroup(f0);
        const scaleAction = String(payload.scaleAction || "report");
        const factor = scaleAction === "inch-to-mm" ? 25.4 : scaleAction === "mm-to-inch" ? 1 / 25.4 : 1;

        if (factor !== 1) group.scale.multiplyScalar(factor);
        group.updateMatrixWorld(true);

        const edgeCounts = new Map<string, number>();
        let signedVol = 0;
        let triangles = 0;
        const hashVert = (x: number, y: number, z: number) =>
          `${Math.round(x * 1e3)}_${Math.round(y * 1e3)}_${Math.round(z * 1e3)}`;
        const addEdge = (a: string, b: string) => {
          const key = a < b ? `${a}|${b}` : `${b}|${a}`;
          edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
        };

        const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3();
        group.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            const g = o.geometry;
            const pos = g.attributes.position;
            if (!pos) return;
            const idx = g.index;
            const count = idx ? idx.count : pos.count;
            for (let i = 0; i < count; i += 3) {
              const ia = idx ? idx.getX(i) : i;
              const ib = idx ? idx.getX(i + 1) : i + 1;
              const ic = idx ? idx.getX(i + 2) : i + 2;
              pA.fromBufferAttribute(pos, ia).applyMatrix4(o.matrixWorld);
              pB.fromBufferAttribute(pos, ib).applyMatrix4(o.matrixWorld);
              pC.fromBufferAttribute(pos, ic).applyMatrix4(o.matrixWorld);
              const hA = hashVert(pA.x, pA.y, pA.z);
              const hB = hashVert(pB.x, pB.y, pB.z);
              const hC = hashVert(pC.x, pC.y, pC.z);
              addEdge(hA, hB); addEdge(hB, hC); addEdge(hC, hA);
              signedVol += pA.dot(pB.clone().cross(pC)) / 6;
              triangles++;
            }
          }
        });

        let openEdges = 0, nonManifoldEdges = 0;
        for (const c of edgeCounts.values()) {
          if (c === 1) openEdges++;
          else if (c > 2) nonManifoldEdges++;
        }
        const volCm3 = Math.abs(signedVol) / 1000;
        const plaGrams = Number((volCm3 * 1.24).toFixed(2));
        const box = new THREE.Box3().setFromObject(group);
        const size = new THREE.Vector3();
        box.getSize(size);

        if (scaleAction !== "report") {
          const stlBytes = new STLExporter().parse(group, { binary: true }) as DataView;
          const bytes = new Uint8Array(stlBytes.buffer, stlBytes.byteOffset, stlBytes.byteLength);
          respondBytes(`${base}-${scaleAction}.stl`, "model/stl", bytes, {
            watertight: openEdges === 0 && nonManifoldEdges === 0 ? "YES" : "NO",
            plaGrams,
          });
          return;
        }

        respondJson(
          `${base}-print-check.json`,
          {
            fileName: f0.name,
            triangles,
            watertightManifold: openEdges === 0 && nonManifoldEdges === 0,
            openBoundaryEdges: openEdges,
            nonManifoldEdges,
            boundingBoxMm: { x: Number(size.x.toFixed(2)), y: Number(size.y.toFixed(2)), z: Number(size.z.toFixed(2)) },
            volumeCm3: Number(volCm3.toFixed(2)),
            estimatedPlaWeightGrams: plaGrams,
          },
          { watertight: openEdges === 0 && nonManifoldEdges === 0 ? "YES" : "NO", plaGrams }
        );
        return;
      }

      case "mesh-axis-fix": {
        const group = await loadAnyMeshGroup(f0);
        const upAxis = String(payload.axisSwap || "z-to-y");
        if (upAxis === "z-to-y") group.rotation.x = -Math.PI / 2;
        else if (upAxis === "y-to-z") group.rotation.x = Math.PI / 2;
        group.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(group);
        const center = new THREE.Vector3();
        box.getCenter(center);
        group.position.x -= center.x;
        group.position.z -= center.z;
        group.position.y -= box.min.y; // snap to Y=0 floor

        const glb = await exportGroupToGlb(group);
        respondBytes(`${base}-origin-fixed.glb`, "model/gltf-binary", glb, { axis: upAxis });
        return;
      }

      case "svg-to-3d-extrude": {
        const shapes = parseSvgShapes(dec.decode(f0.buffer));
        if (shapes.length === 0) throw new Error("No closed SVG <path>/<rect>/<circle> shapes found.");
        const depth = Math.max(1, Number(payload.extrudeDepth ?? 10));
        const bevel = payload.bevel !== false;
        const geom = new THREE.ExtrudeGeometry(shapes, {
          depth,
          bevelEnabled: bevel,
          bevelThickness: bevel ? 0.8 : 0,
          bevelSize: bevel ? 0.6 : 0,
          bevelSegments: 2,
        });
        geom.center();
        const mesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: 0x38bdf8 }));

        if (payload.outputFormat === "glb") {
          respondBytes(`${base}-extruded.glb`, "model/gltf-binary", await exportGroupToGlb(mesh), { shapes: shapes.length });
          return;
        }
        const stlView = new STLExporter().parse(mesh, { binary: true }) as DataView;
        respondBytes(
          `${base}-extruded.stl`,
          "model/stl",
          new Uint8Array(stlView.buffer, stlView.byteOffset, stlView.byteLength),
          { shapes: shapes.length }
        );
        return;
      }

      case "image-to-pbr": {
        const bmp = await createImageBitmap(new Blob([f0.buffer], { type: f0.type || "image/png" }));
        const w = Math.min(2048, bmp.width);
        const h = Math.min(2048, bmp.height);
        const c = new OffscreenCanvas(w, h);
        const ctx = c.getContext("2d");
        if (!ctx) {
          bmp.close();
          throw new Error("OffscreenCanvas unavailable.");
        }
        ctx.drawImage(bmp, 0, 0, w, h);
        bmp.close();

        const src = ctx.getImageData(0, 0, w, h).data;
        const heightF = new Float32Array(w * h);
        for (let i = 0; i < w * h; i++) {
          const p = i * 4;
          heightF[i] = (0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2]) / 255;
        }
        const samp = (x: number, y: number) => heightF[((y + h) % h) * w + ((x + w) % w)];
        const strength = Math.max(0.5, Number(payload.normalStrength ?? 2.5));

        const mkPng = async (fillFn: (out: Uint8ClampedArray, x: number, y: number, idx: number) => void) => {
          const img = ctx.createImageData(w, h);
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) fillFn(img.data, x, y, (y * w + x) * 4);
          }
          ctx.putImageData(img, 0, 0);
          return (await c.convertToBlob({ type: "image/png" })).arrayBuffer();
        };

        const zip = new JSZip();
        zip.file("height.png", await mkPng((o, x, y, i) => {
          const v = Math.round(heightF[y * w + x] * 255);
          o[i] = o[i + 1] = o[i + 2] = v; o[i + 3] = 255;
        }));
        zip.file("roughness.png", await mkPng((o, x, y, i) => {
          const v = Math.round((1 - heightF[y * w + x] * 0.75) * 255);
          o[i] = o[i + 1] = o[i + 2] = v; o[i + 3] = 255;
        }));
        zip.file("normal.png", await mkPng((o, x, y, i) => {
          const dx = (samp(x + 1, y - 1) + 2 * samp(x + 1, y) + samp(x + 1, y + 1)) -
                     (samp(x - 1, y - 1) + 2 * samp(x - 1, y) + samp(x - 1, y + 1));
          const dy = (samp(x - 1, y + 1) + 2 * samp(x, y + 1) + samp(x + 1, y + 1)) -
                     (samp(x - 1, y - 1) + 2 * samp(x, y - 1) + samp(x + 1, y - 1));
          const nx = -dx * strength;
          const ny = -dy * strength;
          const nz = 1.0;
          const inv = 1 / Math.hypot(nx, ny, nz);
          o[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
          o[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
          o[i + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
          o[i + 3] = 255;
        }));
        zip.file("ao.png", await mkPng((o, x, y, i) => {
          const avg = (samp(x - 1, y) + samp(x + 1, y) + samp(x, y - 1) + samp(x, y + 1) + samp(x, y)) / 5;
          const ao = Math.max(0, Math.min(255, Math.round((1 - Math.max(0, avg - heightF[y * w + x]) * 3.5) * 255)));
          o[i] = o[i + 1] = o[i + 2] = ao; o[i + 3] = 255;
        }));

        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          { type: "success", fileName: `${base}-pbr-maps.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { maps: 4 } },
          [zipBuf]
        );
        return;
      }

      case "hdri-convert": {
        const lower = f0.name.toLowerCase();
        const tex = lower.endsWith(".exr")
          ? new EXRLoader().setDataType(THREE.FloatType).parse(f0.buffer)
          : new HDRLoader().setDataType(THREE.FloatType).parse(f0.buffer);
        const w = tex.width ?? 0;
        const h = tex.height ?? 0;
        const texData = tex.data;
        if (!w || !h || !texData) {
          throw new Error("Could not decode HDR/EXR pixel matrix.");
        }
        const rgba = toneMapRgbaFromHdr(texData, w, h, Number(payload.exposureEV ?? 0));

        const c = new OffscreenCanvas(w, h);
        const ctx = c.getContext("2d");
        if (!ctx) throw new Error("OffscreenCanvas unavailable.");
        // RGBELoader parses bottom-up -> flip vertically so equirectangular output matches top-down PNG
        const img = new ImageData(new Uint8ClampedArray(rgba), w, h);
        const srcC = new OffscreenCanvas(w, h);
        srcC.getContext("2d")!.putImageData(img, 0, 0);
        ctx.translate(0, h);
        ctx.scale(1, -1);
        ctx.drawImage(srcC, 0, 0);

        const mime = payload.outputFormat === "jpeg" ? "image/jpeg" : "image/png";
        const ext = payload.outputFormat === "jpeg" ? "jpg" : "png";
        const blob = await c.convertToBlob({ type: mime, quality: 0.94 });
        const buf = await blob.arrayBuffer();
        workerScope.postMessage(
          { type: "success", fileName: `${base}-tonemapped.${ext}`, mimeType: mime, buffer: buf, meta: { width: w, height: h } },
          [buf]
        );
        return;
      }

      case "lottie-studio": {
        let jsonText = "";
        if (f0.name.toLowerCase().endsWith(".lottie")) {
          const z = await JSZip.loadAsync(f0.buffer);
          const anim = Object.values(z.files).find((zf) => zf.name.startsWith("animations/") && zf.name.endsWith(".json"));
          if (!anim) throw new Error("No animations/*.json found inside .lottie archive.");
          jsonText = await anim.async("string");
        } else {
          jsonText = dec.decode(f0.buffer);
        }

        const lottie = JSON.parse(jsonText) as Record<string, unknown>;
        const speed = Math.max(0.25, Math.min(4, Number(payload.speedMultiplier ?? 1)));
        if (typeof lottie.fr === "number") lottie.fr = Number((lottie.fr * speed).toFixed(2));

        const targetHex = String(payload.recolorHex || "").trim().replace("#", "");
        let colorsUpdated = 0;
        if (/^[0-9a-fA-F]{6}$/.test(targetHex)) {
          const tr = parseInt(targetHex.slice(0, 2), 16) / 255;
          const tg = parseInt(targetHex.slice(2, 4), 16) / 255;
          const tb = parseInt(targetHex.slice(4, 6), 16) / 255;
          const visit = (node: unknown) => {
            if (!node || typeof node !== "object") return;
            if (Array.isArray(node)) {
              node.forEach(visit);
              return;
            }
            const obj = node as Record<string, unknown>;
            if ((obj.ty === "fl" || obj.ty === "st") && obj.c && typeof obj.c === "object") {
              const c = obj.c as { k?: unknown };
              if (Array.isArray(c.k) && c.k.length >= 3 && typeof c.k[0] === "number") {
                c.k[0] = tr;
                c.k[1] = tg;
                c.k[2] = tb;
                colorsUpdated++;
              }
            }
            Object.values(obj).forEach(visit);
          };
          visit(lottie);
        }

        respondJson(`${base}-edited.json`, lottie, { fps: Number(lottie.fr || 30), colorsUpdated });
        return;
      }

      case "sprite-rive-tool": {
        if (f0.name.toLowerCase().endsWith(".riv")) {
          const bytes = new Uint8Array(f0.buffer);
          const magic = dec.decode(bytes.subarray(0, 4));
          if (magic !== "RIVE") throw new Error("Invalid .riv binary file (missing RIVE header).");
          const strings = Array.from(dec.decode(bytes).matchAll(/[A-Za-z][A-Za-z0-9 _-]{2,32}/g), (m) => m[0]);
          respondJson(
            `${base}-rive-inspect.json`,
            {
              fileName: f0.name,
              format: "Rive Binary (.riv)",
              bytes: bytes.length,
              versionMajor: bytes[4],
              versionMinor: bytes[5],
              extractedSymbols: Array.from(new Set(strings)).slice(0, 60),
            },
            { format: `Rive v${bytes[4]}.${bytes[5]}` }
          );
          return;
        }

        const mode = String(payload.mode || (files.length > 1 ? "pack" : "split"));
        if (mode === "pack") {
          const bmps = await Promise.all(
            files.map((f) => createImageBitmap(new Blob([f.buffer], { type: f.type || "image/png" })))
          );
          const cellW = Math.max(...bmps.map((b) => b.width));
          const cellH = Math.max(...bmps.map((b) => b.height));
          const cols = Math.ceil(Math.sqrt(bmps.length));
          const rows = Math.ceil(bmps.length / cols);

          const c = new OffscreenCanvas(cols * cellW, rows * cellH);
          const ctx = c.getContext("2d");
          if (!ctx) throw new Error("OffscreenCanvas unavailable.");
          const atlas: Record<string, { x: number; y: number; w: number; h: number }> = {};
          bmps.forEach((b, idx) => {
            const x = (idx % cols) * cellW;
            const y = Math.floor(idx / cols) * cellH;
            ctx.drawImage(b, x, y);
            atlas[files[idx].name] = { x, y, w: b.width, h: b.height };
            b.close();
          });

          const zip = new JSZip();
          zip.file(`${base}-spritesheet.png`, await (await c.convertToBlob({ type: "image/png" })).arrayBuffer());
          zip.file("atlas.json", JSON.stringify({ cellW, cellH, cols, rows, frames: atlas }, null, 2));
          const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
          workerScope.postMessage(
            { type: "success", fileName: `${base}-spritepack.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { frames: files.length } },
            [zipBuf]
          );
          return;
        }

        // Split sprite sheet by cols x rows
        const cols = Math.max(1, Number(payload.cols || 4));
        const rows = Math.max(1, Number(payload.rows || 4));
        const bmp = await createImageBitmap(new Blob([f0.buffer], { type: f0.type || "image/png" }));
        const fw = Math.max(1, Math.floor(bmp.width / cols));
        const fh = Math.max(1, Math.floor(bmp.height / rows));
        const cell = new OffscreenCanvas(fw, fh);
        const ctx = cell.getContext("2d");
        if (!ctx) {
          bmp.close();
          throw new Error("OffscreenCanvas unavailable.");
        }
        const zip = new JSZip();
        let count = 0;
        for (let r = 0; r < rows; r++) {
          for (let col = 0; col < cols; col++) {
            ctx.clearRect(0, 0, fw, fh);
            ctx.drawImage(bmp, col * fw, r * fh, fw, fh, 0, 0, fw, fh);
            const blob = await cell.convertToBlob({ type: "image/png" });
            zip.file(`frame-${String(++count).padStart(3, "0")}.png`, await blob.arrayBuffer());
          }
        }
        bmp.close();
        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          { type: "success", fileName: `${base}-frames.zip`, mimeType: "application/zip", buffer: zipBuf, meta: { frames: count } },
          [zipBuf]
        );
        return;
      }

      default:
        throw new Error(`Unsupported three-3d action: ${action}`);
    }
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "3D engine processing failed.",
    });
  }
};
