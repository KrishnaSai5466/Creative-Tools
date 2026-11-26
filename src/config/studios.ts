import type { StudioId } from "./tools-registry";

export interface StudioConfig {
  id: StudioId;
  name: string;
  shortName: string;
  route: string;
  tagline: string;
  description: string;
  emoji: string;
  accentHex: string;
  secondaryHex: string;
  rgb: string;
  rgb2: string;
  glowRgba: string;
  iconPaths: string[];
}

export const STUDIOS: StudioConfig[] = [
  {
    id: "documents",
    name: "Documents & E-books",
    shortName: "Documents",
    route: "/documents",
    tagline: "PDFs, Office Suites, Offline OCR & Document AI",
    description:
      "Merge, compress, repair, redact, translate, and convert PDFs or e-books completely offline without exposing sensitive records.",
    emoji: "📄",
    accentHex: "#0EA5E9",
    secondaryHex: "#38BDF8",
    rgb: "14, 165, 233",
    rgb2: "56, 189, 248",
    glowRgba: "rgba(14, 165, 233, 0.28)",
    iconPaths: [
      "M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z",
      "M9 13h6m-6 4h4m-4-8h2",
    ],
  },
  {
    id: "images",
    name: "Images & Icons",
    shortName: "Images",
    route: "/images",
    tagline: "Next-Gen Codecs, AI Cutouts & Visual Privacy",
    description:
      "Swap HEIC/WebP/AVIF/JXL, erase watermarks with WebGPU inpainting, trace vectors, and strip GPS EXIF in milliseconds.",
    emoji: "🖼️",
    accentHex: "#10B981",
    secondaryHex: "#14B8A6",
    rgb: "16, 185, 129",
    rgb2: "20, 184, 166",
    glowRgba: "rgba(16, 185, 129, 0.28)",
    iconPaths: [
      "M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z",
    ],
  },
  {
    id: "video",
    name: "Video",
    shortName: "Video",
    route: "/video",
    tagline: "FFmpeg.wasm, WebCodecs & Tracked Object Removal",
    description:
      "Remux containers in 2 seconds, track & erase moving watermarks, compress for Discord/WhatsApp, or transcribe via Whisper.",
    emoji: "🎬",
    accentHex: "#8B5CF6",
    secondaryHex: "#A855F7",
    rgb: "139, 92, 246",
    rgb2: "168, 85, 247",
    glowRgba: "rgba(139, 92, 246, 0.28)",
    iconPaths: [
      "M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z",
    ],
  },
  {
    id: "audio",
    name: "Audio",
    shortName: "Audio",
    route: "/audio",
    tagline: "Whisper Transcription, Stem Separation & Broadcast Prep",
    description:
      "Isolate vocals, normalise LUFS loudness, trim waveforms visually, remove dead air, and convert audio with zero latency.",
    emoji: "🎵",
    accentHex: "#F59E0B",
    secondaryHex: "#FB923C",
    rgb: "245, 158, 11",
    rgb2: "251, 146, 60",
    glowRgba: "rgba(245, 158, 11, 0.28)",
    iconPaths: [
      "M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3",
    ],
  },
  {
    id: "design",
    name: "Design & Fonts",
    shortName: "Design",
    route: "/design",
    tagline: "Break Proprietary Studio Format Lock-In",
    description:
      "Unpack Photoshop PSD layers, extract Illustrator AI vectors, convert CorelDRAW/Sketch, subset web fonts & prep CMYK print.",
    emoji: "🎨",
    accentHex: "#EC4899",
    secondaryHex: "#F43F5E",
    rgb: "236, 72, 153",
    rgb2: "244, 63, 94",
    glowRgba: "rgba(236, 72, 153, 0.28)",
    iconPaths: [
      "M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01",
    ],
  },
  {
    id: "editors",
    name: "Editors & Subtitles",
    shortName: "Editors",
    route: "/editors",
    tagline: "Post-Production Timelines, LUTs & Caption Mastery",
    description:
      "Move sequences across Premiere, Resolve & FCP, convert grading LUTs, sync drifted subtitles, and inspect deep codec specs.",
    emoji: "🎞️",
    accentHex: "#06B6D4",
    secondaryHex: "#3B82F6",
    rgb: "6, 182, 212",
    rgb2: "59, 130, 246",
    glowRgba: "rgba(6, 182, 212, 0.28)",
    iconPaths: [
      "M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z",
    ],
  },
  {
    id: "3d",
    name: "3D & Motion",
    shortName: "3D & Motion",
    route: "/3d",
    tagline: "Web 3D Optimisation, Apple AR, CAD & Lottie Studio",
    description:
      "Compress 50 MB GLBs down to 3 MB with Draco & KTX2, convert CAD STEP/OBJ/STL to USDZ, generate PBR maps & edit Lottie JSON.",
    emoji: "🧊",
    accentHex: "#84CC16",
    secondaryHex: "#22C55E",
    rgb: "132, 204, 22",
    rgb2: "34, 197, 94",
    glowRgba: "rgba(132, 204, 22, 0.28)",
    iconPaths: [
      "M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4",
    ],
  },
  {
    id: "data",
    name: "Data & Archives",
    shortName: "Data",
    route: "/data",
    tagline: "Private Datasets, Local Databases, Archives & Security",
    description:
      "Convert configs, query SQLite/Parquet with DuckDB-WASM, scrub PII before AI chats, unpack 7z/RAR, and inspect magic bytes.",
    emoji: "🗄️",
    accentHex: "#4F46E5",
    secondaryHex: "#0EA5E9",
    rgb: "79, 70, 229",
    rgb2: "14, 165, 233",
    glowRgba: "rgba(79, 70, 229, 0.28)",
    iconPaths: [
      "M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4",
    ],
  },
];

export const getStudioById = (id: string): StudioConfig | undefined =>
  STUDIOS.find((studio) => studio.id === id);
