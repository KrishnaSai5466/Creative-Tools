import JSZip from "jszip";
import { BlobReader, TextWriter, ZipReader, configure } from "@zip.js/zip.js";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { readSheet } from "read-excel-file/web-worker";
import { parseCsv, serializeCsv } from "@/lib/csv-core";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

configure({ useWebWorkers: false });

interface InputFile {
  name: string;
  type: string;
  buffer: ArrayBuffer;
}

interface DataEnginePayload {
  action: string;
  files: InputFile[];
  [key: string]: unknown;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<DataEnginePayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const dec = new TextDecoder("utf-8");
const enc = new TextEncoder();

function respondText(
  fileName: string,
  mimeType: string,
  content: string,
  meta?: Record<string, string | number>
) {
  const buf = toTransferableBuffer(enc.encode(content));
  workerScope.postMessage({ type: "success", fileName, mimeType, buffer: buf, meta }, [buf]);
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

/* ---------- Config Convert Helpers (JSON / YAML / TOML / XML / ENV) ---------- */
function parseScalar(raw: string): unknown {
  const t = raw.trim();
  if (t === "true") return true;
  if (t === "false") return false;
  if (t === "null" || t === "~") return null;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  if (t.startsWith("[") && t.endsWith("]")) {
    try {
      return JSON.parse(t.replace(/'/g, '"'));
    } catch {
      return t.slice(1, -1).split(",").map((s) => parseScalar(s));
    }
  }
  return t;
}

function parseYamlSimple(raw: string): unknown {
  const lines = raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => l.trim() && !l.trim().startsWith("#"));
  const root: Record<string, unknown> = {};
  const stack: { indent: number; target: Record<string, unknown> | unknown[] }[] = [
    { indent: -1, target: root },
  ];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const indent = line.search(/\S/);
    const trimmed = line.trim();

    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1].target;

    if (trimmed.startsWith("- ")) {
      const val = trimmed.slice(2).trim();
      if (Array.isArray(parent)) {
        parent.push(parseScalar(val));
      }
      continue;
    }

    const colonIdx = trimmed.indexOf(":");
    if (colonIdx === -1) continue;
    const key = trimmed.slice(0, colonIdx).trim().replace(/^["']|["']$/g, "");
    const rest = trimmed.slice(colonIdx + 1).trim();

    if (rest === "" && !Array.isArray(parent)) {
      const nextLine = lines[i + 1];
      const nextIsArray = nextLine && nextLine.trim().startsWith("- ");
      const child: Record<string, unknown> | unknown[] = nextIsArray ? [] : {};
      parent[key] = child;
      stack.push({ indent, target: child });
    } else if (!Array.isArray(parent)) {
      parent[key] = parseScalar(rest);
    }
  }
  return root;
}

function toYaml(val: unknown, indent = 0): string {
  const sp = "  ".repeat(indent);
  if (Array.isArray(val)) {
    if (val.length === 0) return "[]";
    return val
      .map((item) =>
        typeof item === "object" && item !== null
          ? `${sp}-\n${toYaml(item, indent + 1)}`
          : `${sp}- ${JSON.stringify(item)}`
      )
      .join("\n");
  }
  if (val && typeof val === "object") {
    return Object.entries(val as Record<string, unknown>)
      .map(([k, v]) =>
        typeof v === "object" && v !== null
          ? `${sp}${k}:\n${toYaml(v, indent + 1)}`
          : `${sp}${k}: ${typeof v === "string" && /[:#\s]/.test(v) ? JSON.stringify(v) : String(v)}`
      )
      .join("\n");
  }
  return String(val);
}

function parseTomlSimple(raw: string): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  let current: Record<string, unknown> = root;
  for (const line of raw.replace(/\r\n/g, "\n").split("\n")) {
    const clean = line.replace(/#.*$/, "").trim();
    if (!clean) continue;
    if (clean.startsWith("[") && clean.endsWith("]")) {
      const section = clean.slice(1, -1).trim();
      const parts = section.split(".");
      let cursor = root;
      for (const p of parts) {
        if (!cursor[p] || typeof cursor[p] !== "object") cursor[p] = {};
        cursor = cursor[p] as Record<string, unknown>;
      }
      current = cursor;
      continue;
    }
    const eq = clean.indexOf("=");
    if (eq !== -1) {
      const k = clean.slice(0, eq).trim();
      const v = clean.slice(eq + 1).trim();
      current[k] = parseScalar(v);
    }
  }
  return root;
}

function toToml(obj: Record<string, unknown>, prefix = ""): string {
  const scalars: string[] = [];
  const sections: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const path = prefix ? `${prefix}.${k}` : k;
      sections.push(`[${path}]\n${toToml(v as Record<string, unknown>, path)}`);
    } else {
      scalars.push(`${k} = ${JSON.stringify(v)}`);
    }
  }
  return [...scalars, ...sections].join("\n\n").trim() + "\n";
}

function parseEnvSimple(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.replace(/\r\n/g, "\n").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function toEnv(obj: Record<string, unknown>, prefix = ""): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const key = (prefix ? `${prefix}_${k}` : k).toUpperCase().replace(/[^A-Z0-9_]/g, "_");
    if (v && typeof v === "object" && !Array.isArray(v)) {
      lines.push(toEnv(v as Record<string, unknown>, key).trimEnd());
    } else {
      const str = String(v ?? "");
      lines.push(`${key}=${/\s|#/.test(str) ? JSON.stringify(str) : str}`);
    }
  }
  return lines.join("\n") + "\n";
}

function parseXmlSimple(raw: string): unknown {
  const clean = raw.replace(/<\?[\s\S]*?\?>/g, "").replace(/<!--[\s\S]*?-->/g, "").trim();
  const tagRe = /<([a-zA-Z0-9_:-]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g;
  const result: Record<string, unknown> = {};
  let matched = false;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(clean)) !== null) {
    matched = true;
    const [, tag, inner] = m;
    const child = parseXmlSimple(inner);
    if (tag in result) {
      const existing = result[tag];
      result[tag] = Array.isArray(existing) ? [...existing, child] : [existing, child];
    } else {
      result[tag] = child;
    }
  }
  if (!matched) return parseScalar(clean);
  const keys = Object.keys(result);
  return keys.length === 1 && keys[0] === "root" ? result.root : result;
}

function toXml(val: unknown, tag = "root", indent = 0): string {
  const sp = "  ".repeat(indent);
  if (Array.isArray(val)) {
    return val.map((item) => toXml(item, "item", indent)).join("\n");
  }
  if (val && typeof val === "object") {
    const body = Object.entries(val as Record<string, unknown>)
      .map(([k, v]) => toXml(v, k.replace(/[^a-zA-Z0-9_-]/g, "_"), indent + 1))
      .join("\n");
    return `${sp}<${tag}>\n${body}\n${sp}</${tag}>`;
  }
  const escaped = String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `${sp}<${tag}>${escaped}</${tag}>`;
}

/* ---------- Pure TS MD5 + CRC32 ---------- */
function crc32Hex(bytes: Uint8Array): string {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
}

function md5Hex(data: Uint8Array): string {
  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000));
  const bitLen = data.length * 8;
  const padLen = (((data.length + 8) >>> 6) + 1) * 64;
  const msg = new Uint8Array(padLen);
  msg.set(data);
  msg[data.length] = 0x80;
  const dv = new DataView(msg.buffer);
  dv.setUint32(padLen - 8, bitLen >>> 0, true);
  dv.setUint32(padLen - 4, Math.floor(bitLen / 0x100000000), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < padLen; offset += 64) {
    const M = Array.from({ length: 16 }, (_, j) => dv.getUint32(offset + j * 4, true));
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;
    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      const dTemp = D;
      D = C;
      C = B;
      const sum = (A + F + K[i] + M[g]) >>> 0;
      B = (B + ((sum << s[i]) | (sum >>> (32 - s[i])))) >>> 0;
      A = dTemp;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, a0, true);
  outDv.setUint32(4, b0, true);
  outDv.setUint32(8, c0, true);
  outDv.setUint32(12, d0, true);
  return Array.from(out, (b) => b.toString(16).padStart(2, "0")).join("");
}

/* ---------- Main Action Router ---------- */
workerScope.onmessage = async (event) => {
  try {
    const payload = event.data;
    const { action, files } = payload;
    if (!files?.length) throw new Error("Drop at least one file to process.");
    const f0 = files[0];
    const base = f0.name.replace(/\.[^/.]+$/, "");

    workerScope.postMessage({ type: "progress", percent: 25, stage: `Running ${action}...` });

    switch (action) {
      case "config-convert": {
        const target = String(payload.targetFormat || "yaml");
        const ext = f0.name.split(".").pop()?.toLowerCase() ?? "";
        const raw = dec.decode(f0.buffer);
        let data: unknown;
        if (ext === "json") data = JSON.parse(raw);
        else if (ext === "toml") data = parseTomlSimple(raw);
        else if (ext === "xml") data = parseXmlSimple(raw);
        else if (ext === "env") data = parseEnvSimple(raw);
        else data = parseYamlSimple(raw);

        const obj =
          data && typeof data === "object" && !Array.isArray(data)
            ? (data as Record<string, unknown>)
            : { root: data };

        let out = "";
        let mime = "text/plain";
        if (target === "json") {
          out = JSON.stringify(data, null, 2) + "\n";
          mime = "application/json";
        } else if (target === "toml") {
          out = toToml(obj);
        } else if (target === "xml") {
          out = `<?xml version="1.0" encoding="UTF-8"?>\n${toXml(data, "root")}\n`;
          mime = "application/xml";
        } else if (target === "env") {
          out = toEnv(obj);
        } else {
          out = toYaml(data) + "\n";
        }
        respondText(`${base}.${target}`, mime, out, { targetFormat: target.toUpperCase() });
        return;
      }

      case "csv-clean-merge": {
        const dedupe = payload.dedupe !== false;
        const trimCells = payload.trimCells !== false;
        let headers: string[] | null = null;
        const seen = new Set<string>();
        const mergedRows: string[][] = [];

        for (const f of files) {
          const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
          const rows: string[][] =
            ext === "xlsx"
              ? (await readSheet(f.buffer)).map((r) => r.map((c) => String(c ?? "")))
              : parseCsv(dec.decode(f.buffer));
          if (rows.length === 0) continue;

          const [hdr, ...body] = rows;
          const cleanHdr = hdr.map((c) => (trimCells ? c.trim() : c));
          if (!headers) {
            headers = cleanHdr;
            mergedRows.push(cleanHdr);
          }

          const startRows = body;
          for (const r of startRows) {
            const cleaned = r.map((c) => (trimCells ? c.trim() : c));
            if (cleaned.every((c) => c === "")) continue;
            const key = JSON.stringify(cleaned);
            if (dedupe && seen.has(key)) continue;
            seen.add(key);
            mergedRows.push(cleaned);
          }
        }
        if (mergedRows.length === 0) throw new Error("No rows found across selected tables.");
        respondText("merged-cleaned.csv", "text/csv", serializeCsv(mergedRows), {
          filesMerged: files.length,
          outputRows: mergedRows.length - 1,
        });
        return;
      }

      case "pii-scrubber": {
        let text = dec.decode(f0.buffer);
        let count = 0;
        const sub = (re: RegExp, replacement: string) => {
          text = text.replace(re, () => {
            count++;
            return replacement;
          });
        };
        if (payload.scrubEmails !== false) {
          sub(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]");
        }
        if (payload.scrubPhones !== false) {
          sub(/(?<!\w)(\+?\d{1,3}[-.\s]?)?(\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}|\d{5}[-.\s]\d{5})(?!\w)/g, "[REDACTED_PHONE]");
        }
        if (payload.scrubIds !== false) {
          sub(/\b\d{3}-\d{2}-\d{4}\b/g, "[REDACTED_SSN]");
          sub(/\b(?:\d{4}[-\s]?){3}\d{4}\b/g, "[REDACTED_CARD]");
        }
        if (payload.scrubTokens !== false) {
          sub(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]");
          sub(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "[REDACTED_IP]");
        }
        const ext = f0.name.split(".").pop() || "txt";
        respondText(`${base}-scrubbed.${ext}`, f0.type || "text/plain", text, { redactions: count });
        return;
      }

      case "schema-type-gen": {
        const target = String(payload.targetLang || "typescript");
        const typeName = String(payload.typeName || "GeneratedRecord").replace(/[^a-zA-Z0-9_]/g, "") || "RecordItem";
        const ext = f0.name.split(".").pop()?.toLowerCase() ?? "";
        const raw = dec.decode(f0.buffer);
        let sample: Record<string, unknown> = {};

        if (ext === "csv") {
          const rows = parseCsv(raw);
          if (rows.length < 2) throw new Error("CSV needs a header row and at least 1 data row.");
          rows[0].forEach((h, i) => {
            sample[h || `col_${i + 1}`] = parseScalar(rows[1][i] ?? "");
          });
        } else {
          const parsed = ext === "yaml" || ext === "yml" ? parseYamlSimple(raw) : JSON.parse(raw);
          const item = Array.isArray(parsed) ? parsed[0] : parsed;
          if (!item || typeof item !== "object") throw new Error("Expected a JSON/YAML object or array of objects.");
          sample = item as Record<string, unknown>;
        }

        const entries = Object.entries(sample);
        let out = "";
        let outExt = "ts";
        if (target === "zod") {
          const fields = entries.map(([k, v]) => {
            const z = typeof v === "number" ? "z.number()" : typeof v === "boolean" ? "z.boolean()" : Array.isArray(v) ? "z.array(z.unknown())" : "z.string()";
            return `  ${k}: ${z},`;
          });
          out = `import { z } from "zod";\n\nexport const ${typeName}Schema = z.object({\n${fields.join("\n")}\n});\n`;
        } else if (target === "pydantic") {
          outExt = "py";
          const fields = entries.map(([k, v]) => {
            const py = typeof v === "number" ? (Number.isInteger(v) ? "int" : "float") : typeof v === "boolean" ? "bool" : Array.isArray(v) ? "list" : "str";
            return `    ${k}: ${py}`;
          });
          out = `from pydantic import BaseModel\n\nclass ${typeName}(BaseModel):\n${fields.join("\n")}\n`;
        } else if (target === "sql") {
          outExt = "sql";
          const cols = entries.map(([k, v]) => {
            const sqlType = typeof v === "number" ? (Number.isInteger(v) ? "INTEGER" : "DOUBLE PRECISION") : typeof v === "boolean" ? "BOOLEAN" : "TEXT";
            return `  ${k} ${sqlType}`;
          });
          out = `CREATE TABLE ${typeName.toLowerCase()} (\n${cols.join(",\n")}\n);\n`;
        } else {
          const fields = entries.map(([k, v]) => {
            const ts = typeof v === "number" ? "number" : typeof v === "boolean" ? "boolean" : Array.isArray(v) ? "unknown[]" : v && typeof v === "object" ? "Record<string, unknown>" : "string";
            return `  ${k}: ${ts};`;
          });
          out = `export interface ${typeName} {\n${fields.join("\n")}\n}\n`;
        }
        respondText(`${base}-schema.${outExt}`, "text/plain", out, { fields: entries.length, target });
        return;
      }

      case "magic-byte-id": {
        const bytes = new Uint8Array(f0.buffer, 0, Math.min(256, f0.buffer.byteLength));
        const hex = Array.from(bytes.slice(0, 32), (b) => b.toString(16).padStart(2, "0").toUpperCase()).join(" ");
        const ascii = Array.from(bytes.slice(0, 32), (b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : ".")).join("");
        const starts = (sig: number[], off = 0) =>
          bytes.length >= off + sig.length && sig.every((v, i) => bytes[off + i] === v);
        const textHead = dec.decode(bytes.slice(0, 64)).trimStart();

        let detected = "Unknown / Binary Blob";
        if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) detected = "PDF Document (.pdf)";
        else if (starts([0x89, 0x50, 0x4e, 0x47])) detected = "PNG Image (.png)";
        else if (starts([0xff, 0xd8, 0xff])) detected = "JPEG Image (.jpg)";
        else if (starts([0x38, 0x42, 0x50, 0x53])) detected = "Adobe Photoshop (.psd)";
        else if (starts([0x47, 0x49, 0x46, 0x38])) detected = "GIF Image (.gif)";
        else if (starts([0x50, 0x4b, 0x03, 0x04])) detected = "ZIP / Office OpenXML Container (.zip/.docx/.xlsx/.apk)";
        else if (starts([0x1f, 0x8b])) detected = "GZIP Compressed Archive (.gz)";
        else if (starts([0x52, 0x61, 0x72, 0x21])) detected = "RAR Archive (.rar)";
        else if (starts([0x37, 0x7a, 0xbc, 0xaf])) detected = "7-Zip Archive (.7z)";
        else if (starts([0x1a, 0x45, 0xdf, 0xa3])) detected = "Matroska / WebM Media (.mkv/.webm)";
        else if (ascii.slice(4, 8) === "ftyp") detected = `ISO Base Media / MP4 / MOV / HEIC (${ascii.slice(8, 12)})`;
        else if (starts([0x53, 0x51, 0x4c, 0x69, 0x74, 0x65])) detected = "SQLite 3 Database (.sqlite/.db)";
        else if (starts([0x67, 0x6c, 0x54, 0x46])) detected = "Binary glTF 3D Model (.glb)";
        else if (starts([0x77, 0x4f, 0x46, 0x32])) detected = "WOFF2 Web Font (.woff2)";
        else if (starts([0x49, 0x44, 0x33])) detected = "MP3 Audio with ID3 Tag (.mp3)";
        else if (starts([0x4d, 0x5a])) detected = "Windows PE Executable / DLL (.exe/.dll)";
        else if (starts([0x7f, 0x45, 0x4c, 0x46])) detected = "Linux ELF Binary";
        else if (bytes.length > 132 && starts([0x44, 0x49, 0x43, 0x4d], 128)) detected = "Medical DICOM Image (.dcm)";
        else if (textHead.startsWith("<svg")) detected = "SVG Vector Graphic (.svg)";
        else if (textHead.startsWith("{") || textHead.startsWith("[")) detected = "JSON Data (.json)";
        else if (textHead.startsWith("<?xml") || textHead.startsWith("<")) detected = "XML / HTML Markup";

        const report = JSON.stringify(
          {
            fileName: f0.name,
            byteLength: f0.buffer.byteLength,
            detectedFormat: detected,
            first32BytesHex: hex,
            asciiPreview: ascii,
          },
          null,
          2
        );
        respondText(`${base}-magic-report.json`, "application/json", report + "\n", {
          detectedFormat: detected,
        });
        return;
      }

      case "vcard-to-csv": {
        const unfolded = dec.decode(f0.buffer).replace(/\r\n[ \t]/g, "").replace(/\r\n/g, "\n");
        const cards = unfolded.split(/BEGIN:VCARD/i).slice(1);
        const rows: string[][] = [["Full Name", "Phone", "Email", "Organization", "Title", "Address", "Note"]];
        for (const card of cards) {
          const getField = (prefix: string) => {
            const match = card.match(new RegExp(`^${prefix}(?:;[^:]*)?:(.*)$`, "im"));
            return match ? match[1].trim() : "";
          };
          rows.push([
            getField("FN") || getField("N").replace(/;/g, " ").trim(),
            getField("TEL"),
            getField("EMAIL"),
            getField("ORG").replace(/;/g, " "),
            getField("TITLE"),
            getField("ADR").replace(/;/g, " ").trim(),
            getField("NOTE"),
          ]);
        }
        if (rows.length <= 1) throw new Error("No vCard contacts found in file.");
        respondText(`${base}-contacts.csv`, "text/csv", serializeCsv(rows), { contacts: rows.length - 1 });
        return;
      }

      case "ics-to-csv": {
        const unfolded = dec.decode(f0.buffer).replace(/\r\n[ \t]/g, "").replace(/\r\n/g, "\n");
        const events = unfolded.split(/BEGIN:VEVENT/i).slice(1);
        const rows: string[][] = [["Summary", "Start", "End", "Location", "Status", "Organizer", "Description"]];
        for (const ev of events) {
          const endIdx = ev.search(/END:VEVENT/i);
          const block = endIdx >= 0 ? ev.slice(0, endIdx) : ev;
          const getField = (prefix: string) => {
            const match = block.match(new RegExp(`^${prefix}(?:;[^:]*)?:(.*)$`, "im"));
            return match ? match[1].replace(/\\n/g, " ").replace(/\\,/g, ",").trim() : "";
          };
          rows.push([
            getField("SUMMARY"),
            getField("DTSTART"),
            getField("DTEND"),
            getField("LOCATION"),
            getField("STATUS"),
            getField("ORGANIZER").replace(/^mailto:/i, ""),
            getField("DESCRIPTION"),
          ]);
        }
        if (rows.length <= 1) throw new Error("No calendar VEVENT entries found.");
        respondText(`${base}-events.csv`, "text/csv", serializeCsv(rows), { events: rows.length - 1 });
        return;
      }

      case "geo-convert": {
        const target = String(payload.targetFormat || "geojson");
        const raw = dec.decode(f0.buffer);
        const ext = f0.name.split(".").pop()?.toLowerCase() ?? "";

        interface GeoFeature {
          type: "Feature";
          properties: Record<string, unknown>;
          geometry: { type: string; coordinates: unknown };
        }
        const features: GeoFeature[] = [];

        if (ext === "geojson" || raw.trimStart().startsWith("{")) {
          const gj = JSON.parse(raw);
          const list = gj.type === "FeatureCollection" ? gj.features : [gj];
          for (const f of list) {
            if (f?.geometry) features.push(f);
          }
        } else if (ext === "kml" || raw.includes("<kml")) {
          const pmRe = /<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi;
          let m: RegExpExecArray | null;
          while ((m = pmRe.exec(raw)) !== null) {
            const block = m[1];
            const name = block.match(/<name>([\s\S]*?)<\/name>/i)?.[1]?.trim() || "Placemark";
            const coordStr = block.match(/<coordinates>([\s\S]*?)<\/coordinates>/i)?.[1]?.trim();
            if (!coordStr) continue;
            const pts = coordStr.split(/\s+/).map((p) => p.split(",").map(Number).filter((n) => !Number.isNaN(n)));
            if (pts.length === 1) {
              features.push({ type: "Feature", properties: { name }, geometry: { type: "Point", coordinates: pts[0] } });
            } else {
              features.push({ type: "Feature", properties: { name }, geometry: { type: "LineString", coordinates: pts } });
            }
          }
        } else {
          // GPX
          const ptRe = /<(trkpt|wpt|rtept)\s+[^>]*lat=["']([^"']+)["'][^>]*lon=["']([^"']+)["'][^>]*>([\s\S]*?)<\/\1>|<(trkpt|wpt|rtept)\s+[^>]*lat=["']([^"']+)["'][^>]*lon=["']([^"']+)["'][^>]*\/>/gi;
          const trackCoords: number[][] = [];
          let m: RegExpExecArray | null;
          while ((m = ptRe.exec(raw)) !== null) {
            const tag = (m[1] || m[5]).toLowerCase();
            const lat = parseFloat(m[2] || m[6]);
            const lon = parseFloat(m[3] || m[7]);
            const inner = m[4] || "";
            const eleM = inner.match(/<ele>([^<]+)<\/ele>/i);
            const coord = eleM ? [lon, lat, parseFloat(eleM[1])] : [lon, lat];
            if (tag === "wpt") {
              const name = inner.match(/<name>([^<]+)<\/name>/i)?.[1] || "Waypoint";
              features.push({ type: "Feature", properties: { name }, geometry: { type: "Point", coordinates: coord } });
            } else {
              trackCoords.push(coord);
            }
          }
          if (trackCoords.length > 0) {
            features.push({ type: "Feature", properties: { name: base }, geometry: { type: "LineString", coordinates: trackCoords } });
          }
        }

        if (features.length === 0) throw new Error("No coordinates or placemarks found in geo file.");

        if (target === "gpx") {
          const wpts = features
            .filter((f) => f.geometry.type === "Point")
            .map((f) => {
              const [lon, lat] = f.geometry.coordinates as number[];
              return `  <wpt lat="${lat}" lon="${lon}"><name>${String(f.properties?.name || "Point")}</name></wpt>`;
            });
          const trks = features
            .filter((f) => f.geometry.type === "LineString")
            .map((f) => {
              const pts = (f.geometry.coordinates as number[][])
                .map(([lon, lat]) => `      <trkpt lat="${lat}" lon="${lon}" />`)
                .join("\n");
              return `  <trk><name>${String(f.properties?.name || "Track")}</name><trkseg>\n${pts}\n  </trkseg></trk>`;
            });
          const gpx = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Creative Tools">\n${[...wpts, ...trks].join("\n")}\n</gpx>\n`;
          respondText(`${base}.gpx`, "application/gpx+xml", gpx, { features: features.length });
          return;
        }

        const geojson = JSON.stringify({ type: "FeatureCollection", features }, null, 2) + "\n";
        respondText(`${base}.geojson`, "application/geo+json", geojson, { features: features.length });
        return;
      }

      case "chat-export-pdf": {
        const raw = dec.decode(f0.buffer);
        const messages: { sender: string; time: string; text: string }[] = [];

        if (f0.name.toLowerCase().endsWith(".json") || raw.trimStart().startsWith("{")) {
          const json = JSON.parse(raw);
          const arr = Array.isArray(json.messages) ? json.messages : Array.isArray(json) ? json : [];
          for (const m of arr) {
            const txt = typeof m.text === "string" ? m.text : Array.isArray(m.text) ? m.text.map((p: unknown) => (typeof p === "string" ? p : (p as { text?: string })?.text || "")).join("") : "";
            if (!txt.trim()) continue;
            messages.push({
              sender: String(m.from || m.sender || "User"),
              time: String(m.date || m.timestamp || ""),
              text: txt.trim(),
            });
          }
        } else {
          const waRe = /^\[?(\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?)\]?\s*(?:-|\])\s*([^:]+):\s*(.*)$/;
          for (const line of raw.replace(/\r\n/g, "\n").split("\n")) {
            const match = line.match(waRe);
            if (match) {
              messages.push({ time: match[1], sender: match[2].trim(), text: match[3] });
            } else if (messages.length > 0 && line.trim()) {
              messages[messages.length - 1].text += "\n" + line.trim();
            }
          }
        }

        if (messages.length === 0) throw new Error("No WhatsApp or Telegram chat messages parsed.");

        const pdfDoc = await PDFDocument.create();
        const reg = await pdfDoc.embedFont(StandardFonts.Helvetica);
        const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
        const sanitize = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, " ");
        const wrap = (txt: string, font: PDFFont, size: number, maxW: number) => {
          const out: string[] = [];
          for (const para of txt.split("\n")) {
            let cur = "";
            for (const w of para.split(/\s+/)) {
              const cand = cur ? `${cur} ${w}` : w;
              if (font.widthOfTextAtSize(cand, size) <= maxW) cur = cand;
              else {
                if (cur) out.push(cur);
                cur = w;
              }
            }
            if (cur) out.push(cur);
          }
          return out.length ? out : [""];
        };

        let page = pdfDoc.addPage([595.28, 841.89]);
        let y = 795;
        for (const msg of messages) {
          const header = sanitize(`[${msg.time}] ${msg.sender}`);
          const bodyLines = wrap(sanitize(msg.text), reg, 10, 500);
          const needed = 16 + bodyLines.length * 14 + 8;
          if (y - needed < 48) {
            page = pdfDoc.addPage([595.28, 841.89]);
            y = 795;
          }
          page.drawText(header, { x: 48, y, size: 9.5, font: bold, color: rgb(0.12, 0.25, 0.55) });
          y -= 14;
          for (const bl of bodyLines) {
            page.drawText(bl, { x: 48, y, size: 10, font: reg, color: rgb(0.12, 0.14, 0.2) });
            y -= 13.5;
          }
          y -= 6;
        }
        const pdfBytes = await pdfDoc.save();
        respondBytes(`${base}-chat.pdf`, "application/pdf", pdfBytes, { messages: messages.length });
        return;
      }

      case "ssl-cert-convert": {
        const lower = f0.name.toLowerCase();
        if (lower.endsWith(".pfx") || lower.endsWith(".p12")) {
          throw new Error("Encrypted PKCS#12 (.pfx) envelopes require OpenSSL/forge; PEM ↔ DER conversion is supported.");
        }
        const rawText = dec.decode(f0.buffer);
        const pemMatch = rawText.match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]+?)-----END \1-----/);
        if (pemMatch) {
          const b64 = pemMatch[2].replace(/\s+/g, "");
          const binStr = atob(b64);
          const der = new Uint8Array(binStr.length);
          for (let i = 0; i < binStr.length; i++) der[i] = binStr.charCodeAt(i);
          respondBytes(`${base}.der`, "application/pkix-cert", der, {
            converted: "PEM → DER",
            label: pemMatch[1],
            asn1Tag: `0x${der[0]?.toString(16).toUpperCase()}`,
          });
          return;
        }
        // DER -> PEM
        const bytes = new Uint8Array(f0.buffer);
        const label = String(payload.pemLabel || "CERTIFICATE");
        let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const b64 = btoa(bin).match(/.{1,64}/g)?.join("\n") ?? "";
        const pem = `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----\n`;
        respondText(`${base}.pem`, "application/x-pem-file", pem, { converted: "DER → PEM" });
        return;
      }

      case "checksum-verify": {
        const bytes = new Uint8Array(f0.buffer);
        const toHex = (buf: ArrayBuffer) =>
          Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
        const [sha256Buf, sha512Buf] = await Promise.all([
          crypto.subtle.digest("SHA-256", bytes),
          crypto.subtle.digest("SHA-512", bytes),
        ]);
        const sha256 = toHex(sha256Buf);
        const sha512 = toHex(sha512Buf);
        const md5 = md5Hex(bytes);
        const crc32 = crc32Hex(bytes);
        const expected = String(payload.expectedHash || "").trim().toLowerCase();
        const match = expected
          ? [sha256, sha512, md5, crc32].includes(expected)
            ? "MATCH"
            : "MISMATCH"
          : "Not provided";
        const report = JSON.stringify(
          { fileName: f0.name, bytes: bytes.length, sha256, sha512, md5, crc32, verification: match },
          null,
          2
        );
        respondText(`${base}-checksums.json`, "application/json", report + "\n", {
          sha256: sha256.slice(0, 16) + "...",
          match,
        });
        return;
      }

      case "jwt-har-inspector": {
        const raw = dec.decode(f0.buffer).trim();
        if (f0.name.toLowerCase().endsWith(".har") || raw.includes('"entries"')) {
          const har = JSON.parse(raw);
          const secretHeaders = new Set(["authorization", "cookie", "set-cookie", "x-api-key", "x-auth-token"]);
          let stripped = 0;
          const entries = har?.log?.entries ?? [];
          for (const e of entries) {
            for (const list of [e.request?.headers, e.response?.headers]) {
              if (!Array.isArray(list)) continue;
              for (const h of list) {
                if (h?.name && secretHeaders.has(String(h.name).toLowerCase())) {
                  h.value = "[REDACTED]";
                  stripped++;
                }
              }
            }
          }
          respondText(`${base}-clean.har`, "application/json", JSON.stringify(har, null, 2) + "\n", {
            secretsStripped: stripped,
          });
          return;
        }
        const jwtMatch = raw.match(/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/);
        if (!jwtMatch) throw new Error("No HAR log or JWT token found in file.");
        const [hdr, pay, sig] = jwtMatch[0].split(".");
        const decodeB64Url = (s: string) => {
          const pad = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
          return JSON.parse(dec.decode(Uint8Array.from(atob(pad), (c) => c.charCodeAt(0))));
        };
        const decoded = {
          header: decodeB64Url(hdr),
          payload: decodeB64Url(pay),
          signaturePresent: Boolean(sig),
          note: "Signature not verified offline without secret/public key.",
        };
        respondText(`${base}-jwt-decoded.json`, "application/json", JSON.stringify(decoded, null, 2) + "\n", {
          alg: String(decoded.header?.alg || "unknown"),
        });
        return;
      }

      case "file-split-rejoin": {
        const mode = String(payload.mode || (files.length > 1 ? "rejoin" : "split"));
        if (mode === "rejoin") {
          const sorted = [...files].sort((a, b) =>
            a.name.localeCompare(b.name, undefined, { numeric: true })
          );
          const totalLen = sorted.reduce((acc, f) => acc + f.buffer.byteLength, 0);
          const out = new Uint8Array(totalLen);
          let off = 0;
          for (const part of sorted) {
            out.set(new Uint8Array(part.buffer), off);
            off += part.buffer.byteLength;
          }
          const cleanName = sorted[0].name.replace(/\.part\d+$/i, "") || "rejoined-file.bin";
          respondBytes(cleanName, "application/octet-stream", out, { partsJoined: sorted.length });
          return;
        }

        const chunkMB = Math.max(1, Number(payload.chunkSizeMB || 5));
        const chunkBytes = chunkMB * 1024 * 1024;
        const src = new Uint8Array(f0.buffer);
        const totalParts = Math.ceil(src.length / chunkBytes);
        const zip = new JSZip();
        for (let i = 0; i < totalParts; i++) {
          const slice = src.subarray(i * chunkBytes, (i + 1) * chunkBytes);
          zip.file(`${f0.name}.part${String(i + 1).padStart(3, "0")}`, slice, { compression: "STORE" });
        }
        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          {
            type: "success",
            fileName: `${f0.name}-parts.zip`,
            mimeType: "application/zip",
            buffer: zipBuf,
            meta: { parts: totalParts, chunkMB },
          },
          [zipBuf]
        );
        return;
      }

      case "bulk-rename-zip": {
        const prefix = String(payload.prefix || "");
        const suffix = String(payload.suffix || "");
        const find = String(payload.find || "");
        const replaceWith = String(payload.replaceWith || "");
        const addNumbers = payload.addNumbers !== false;

        const zip = new JSZip();
        files.forEach((f, idx) => {
          const dot = f.name.lastIndexOf(".");
          const stem = dot > 0 ? f.name.slice(0, dot) : f.name;
          const ext = dot > 0 ? f.name.slice(dot) : "";
          let nextStem = find ? stem.split(find).join(replaceWith) : stem;
          const numPrefix = addNumbers ? `${String(idx + 1).padStart(3, "0")}_` : "";
          nextStem = `${numPrefix}${prefix}${nextStem}${suffix}`;
          zip.file(`${nextStem}${ext}`, f.buffer);
        });
        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          {
            type: "success",
            fileName: "renamed-files.zip",
            mimeType: "application/zip",
            buffer: zipBuf,
            meta: { filesRenamed: files.length },
          },
          [zipBuf]
        );
        return;
      }

      case "pkg-inspector": {
        const bytes = new Uint8Array(f0.buffer);
        const lower = f0.name.toLowerCase();

        if (lower.endsWith(".iso")) {
          const pvdOff = 16 * 2048;
          if (bytes.length < pvdOff + 2048 || dec.decode(bytes.subarray(pvdOff + 1, pvdOff + 6)) !== "CD001") {
            throw new Error("Invalid ISO-9660 image (CD001 primary volume descriptor not found).");
          }
          const volumeId = dec.decode(bytes.subarray(pvdOff + 40, pvdOff + 72)).trim();
          const publisher = dec.decode(bytes.subarray(pvdOff + 318, pvdOff + 446)).trim();
          const report = JSON.stringify(
            { format: "ISO-9660", fileName: f0.name, sizeMB: (bytes.length / 1048576).toFixed(2), volumeId, publisher },
            null,
            2
          );
          respondText(`${base}-iso-info.json`, "application/json", report + "\n", { volumeId: volumeId || "ISO" });
          return;
        }

        // APK, IPA, CRX (find PK\x03\x04 offset in case CRX has prefix header)
        let pkOffset = 0;
        for (let i = 0; i < Math.min(bytes.length - 4, 4096); i++) {
          if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x03 && bytes[i + 3] === 0x04) {
            pkOffset = i;
            break;
          }
        }
        const reader = new ZipReader(new BlobReader(new Blob([bytes.subarray(pkOffset)])));
        const entries = await reader.getEntries();
        let manifest: unknown = null;
        const mfEntry = entries.find((e) => !e.directory && e.filename === "manifest.json");
        if (mfEntry && !mfEntry.directory) {
          try {
            manifest = JSON.parse(await mfEntry.getData(new TextWriter()));
          } catch {
            manifest = null;
          }
        }
        const summary = {
          fileName: f0.name,
          totalEntries: entries.length,
          manifest,
          sampleEntries: entries.slice(0, 80).map((e) => ({
            path: e.filename,
            sizeBytes: e.uncompressedSize,
          })),
        };
        await reader.close();
        respondText(`${base}-package-inspect.json`, "application/json", JSON.stringify(summary, null, 2) + "\n", {
          entries: entries.length,
        });
        return;
      }

      default:
        throw new Error(`Unsupported data-engine action: ${action}`);
    }
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Data engine processing failed.",
    });
  }
};
