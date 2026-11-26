import type { StudioId } from "@/config/tools-registry";

export interface DetectedFileRoute {
  studioId: StudioId;
  recommendedToolId: string;
  detectedFormat: string;
  matchedBy: "magic-bytes" | "extension" | "fallback";
}

function bytesMatch(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((val, idx) => bytes[offset + idx] === val);
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.slice(start, start + length));
}

export async function detectFileRoute(file: File): Promise<DetectedFileRoute> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const headerBuf = await file.slice(0, 32).arrayBuffer();
  const b = new Uint8Array(headerBuf);

  if (bytesMatch(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return { studioId: "documents", recommendedToolId: "pdf-split", detectedFormat: "PDF", matchedBy: "magic-bytes" };
  }
  if (bytesMatch(b, [0x38, 0x42, 0x50, 0x53])) {
    return { studioId: "design", recommendedToolId: "psd-extract-layers", detectedFormat: "PSD", matchedBy: "magic-bytes" };
  }
  if (bytesMatch(b, [0x89, 0x50, 0x4e, 0x47])) {
    return { studioId: "images", recommendedToolId: "img-compress", detectedFormat: "PNG", matchedBy: "magic-bytes" };
  }
  if (bytesMatch(b, [0xff, 0xd8, 0xff])) {
    return { studioId: "images", recommendedToolId: "img-compress", detectedFormat: "JPG", matchedBy: "magic-bytes" };
  }
  if (readAscii(b, 0, 4) === "RIFF" && readAscii(b, 8, 4) === "WEBP") {
    return { studioId: "images", recommendedToolId: "img-convert", detectedFormat: "WebP", matchedBy: "magic-bytes" };
  }
  if (readAscii(b, 0, 4) === "GIF8") {
    return { studioId: "images", recommendedToolId: "img-gif-studio", detectedFormat: "GIF", matchedBy: "magic-bytes" };
  }
  if (readAscii(b, 4, 4) === "ftyp") {
    const brand = readAscii(b, 8, 4).toLowerCase();
    if (["heic", "heix", "hevc", "mif1", "avif"].includes(brand)) {
      return { studioId: "images", recommendedToolId: "img-convert", detectedFormat: brand.toUpperCase(), matchedBy: "magic-bytes" };
    }
    if (brand === "m4a ") {
      return { studioId: "audio", recommendedToolId: "audio-convert", detectedFormat: "M4A", matchedBy: "magic-bytes" };
    }
    return { studioId: "video", recommendedToolId: "video-compress", detectedFormat: "MP4/MOV", matchedBy: "magic-bytes" };
  }
  if (bytesMatch(b, [0x1a, 0x45, 0xdf, 0xa3])) {
    return { studioId: "video", recommendedToolId: "video-remux", detectedFormat: ext === "mkv" ? "MKV" : "WebM", matchedBy: "magic-bytes" };
  }
  if (readAscii(b, 0, 4) === "RIFF" && readAscii(b, 8, 4) === "WAVE") {
    return { studioId: "audio", recommendedToolId: "audio-convert", detectedFormat: "WAV", matchedBy: "magic-bytes" };
  }
  if (readAscii(b, 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) {
    return { studioId: "audio", recommendedToolId: "audio-trim", detectedFormat: "MP3", matchedBy: "magic-bytes" };
  }
  if (readAscii(b, 0, 4) === "glTF") {
    return { studioId: "3d", recommendedToolId: "glb-draco-compress", detectedFormat: "GLB", matchedBy: "magic-bytes" };
  }
  if (readAscii(b, 0, 15) === "SQLite format 3") {
    return { studioId: "data", recommendedToolId: "sqlite-export", detectedFormat: "SQLite", matchedBy: "magic-bytes" };
  }
  if (bytesMatch(b, [0x50, 0x4b, 0x03, 0x04])) {
    if (["docx", "pptx", "xlsx", "epub", "pages"].includes(ext)) {
      return { studioId: "documents", recommendedToolId: "word-to-pdf", detectedFormat: ext.toUpperCase(), matchedBy: "magic-bytes" };
    }
    return { studioId: "data", recommendedToolId: "archive-unpack", detectedFormat: "ZIP", matchedBy: "magic-bytes" };
  }

  const extMap: Record<string, { studioId: StudioId; toolId: string }> = {
    srt: { studioId: "editors", toolId: "subtitle-convert" },
    vtt: { studioId: "editors", toolId: "subtitle-convert" },
    cube: { studioId: "editors", toolId: "lut-convert" },
    edl: { studioId: "editors", toolId: "timeline-convert" },
    svg: { studioId: "images", toolId: "img-svg-clean" },
    ai: { studioId: "design", toolId: "ai-to-svg" },
    ttf: { studioId: "design", toolId: "font-convert" },
    otf: { studioId: "design", toolId: "font-convert" },
    obj: { studioId: "3d", toolId: "mesh-to-glb" },
    stl: { studioId: "3d", toolId: "mesh-to-glb" },
    md: { studioId: "documents", toolId: "md-to-pdf" },
    csv: { studioId: "data", toolId: "data-table-convert" },
    json: { studioId: "data", toolId: "config-convert" },
    yaml: { studioId: "data", toolId: "config-convert" },
  };

  if (extMap[ext]) {
    return {
      studioId: extMap[ext].studioId,
      recommendedToolId: extMap[ext].toolId,
      detectedFormat: ext.toUpperCase(),
      matchedBy: "extension",
    };
  }

  return {
    studioId: "data",
    recommendedToolId: "magic-byte-id",
    detectedFormat: ext ? ext.toUpperCase() : "UNKNOWN",
    matchedBy: "fallback",
  };
}
