import type { ToolDefinition } from "@/config/tools-registry";
import { decodeAudioToTransferablePcm, rasterizeSvgFileToPng } from "@/lib/audio-dsp-client";
import { parseSubtitles } from "@/lib/subtitle-core";
import type { PdfPageInfo } from "@/lib/worker-types";

export interface ReorderGridItem extends PdfPageInfo {
  rotateDeg: 0 | 90 | 180 | 270;
}

export interface ToolOptionsState {
  // pdf-split
  splitMode: "range" | "burst";
  pageRange: string;
  // pdf-remove-pages
  pagesToRemove: string;
  // pdf-watermark-add
  watermarkText: string;
  watermarkOpacity: number;
  watermarkAngle: number;
  watermarkSize: number;
  // pdf-page-numbers
  pageNumPosition: "bottom-center" | "bottom-right" | "top-right";
  pageNumFormat: "number" | "x-of-n" | "page-x";
  pageNumStart: number;
  // pdf-crop
  cropMarginPt: number;
  // jpg-to-pdf
  pdfPageMode: "a4" | "fit";
  // txt-to-pdf / md-to-pdf
  textFontSize: number;
  // pdf-protect & pdf-unlock & pdf-compress
  userPassword: string;
  ownerPassword: string;
  showPasswords: boolean;
  allowPrinting: boolean;
  allowCopying: boolean;
  allowModifying: boolean;
  unlockPassword: string;
  compressStripMeta: boolean;
  // pdf-reorder
  reorderPages: ReorderGridItem[];
  // image-opt & psd-to-image
  imgFormat: "image/webp" | "image/jpeg" | "image/png";
  imgQuality: number;
  maxWidth: string;
  // img-exif-strip
  exifQuality: number;
  // img-resize
  resizeMode: "dimensions" | "percent";
  resizeWidth: string;
  resizeHeight: string;
  resizeKeepAspect: boolean;
  resizePercent: number;
  // img-crop-rotate
  editRotateDeg: 0 | 90 | 180 | 270;
  editFlipH: boolean;
  editFlipV: boolean;
  editAspect: "original" | "1:1" | "16:9" | "9:16" | "4:3" | "4:5";
  // img-white-bg-signature
  sigThreshold: number;
  // img-watermark-add
  imgWatermarkText: string;
  imgWatermarkMode: "corner" | "tiled";
  imgWatermarkOpacity: number;
  // img-privacy-blur
  blurRegion: "center" | "top" | "bottom" | "full";
  blurBlockSize: number;
  // img-exam-photo
  examWidth: number;
  examHeight: number;
  examMaxKB: number;
  // palette-extract
  paletteCount: number;
  // subtitle tools
  subTargetFormat: "srt" | "vtt" | "ass" | "sbv";
  subOffsetMs: number;
  // archive tools
  archiveName: string;
  archivePassword: string;
  // file-encrypt-aes
  aesMode: "encrypt" | "decrypt";
  aesPassword: string;
  // pdf-to-jpg
  pdfImageFormat: "image/png" | "image/jpeg";
  pdfImageScale: number;
  // data-table-convert
  tableTargetFormat: "csv" | "xlsx" | "json";
  // qr-barcode-tool
  qrMode: "generate" | "decode";
  qrText: string;
  qrOutputFormat: "svg" | "png";
  qrErrorLevel: "L" | "M" | "Q" | "H";
}

export const DEFAULT_TOOL_OPTIONS: ToolOptionsState = {
  splitMode: "range",
  pageRange: "1-2",
  pagesToRemove: "1",
  watermarkText: "CONFIDENTIAL",
  watermarkOpacity: 25,
  watermarkAngle: -35,
  watermarkSize: 42,
  pageNumPosition: "bottom-center",
  pageNumFormat: "x-of-n",
  pageNumStart: 1,
  cropMarginPt: 24,
  pdfPageMode: "a4",
  textFontSize: 11,
  userPassword: "",
  ownerPassword: "",
  showPasswords: false,
  allowPrinting: true,
  allowCopying: false,
  allowModifying: false,
  unlockPassword: "",
  compressStripMeta: true,
  reorderPages: [],
  imgFormat: "image/webp",
  imgQuality: 82,
  maxWidth: "",
  exifQuality: 92,
  resizeMode: "dimensions",
  resizeWidth: "1200",
  resizeHeight: "",
  resizeKeepAspect: true,
  resizePercent: 50,
  editRotateDeg: 0,
  editFlipH: false,
  editFlipV: false,
  editAspect: "original",
  sigThreshold: 205,
  imgWatermarkText: "CREATIVE TOOLS",
  imgWatermarkMode: "corner",
  imgWatermarkOpacity: 40,
  blurRegion: "center",
  blurBlockSize: 18,
  examWidth: 200,
  examHeight: 230,
  examMaxKB: 50,
  paletteCount: 6,
  subTargetFormat: "vtt",
  subOffsetMs: 500,
  archiveName: "creative-tools-bundle",
  archivePassword: "",
  aesMode: "encrypt",
  aesPassword: "",
  pdfImageFormat: "image/png",
  pdfImageScale: 1.5,
  tableTargetFormat: "csv",
  qrMode: "generate",
  qrText: "https://creative-tools.local",
  qrOutputFormat: "svg",
  qrErrorLevel: "M",
};

export interface PreparedWorkerJob {
  createWorker: () => Worker;
  payload: unknown;
  transferables: Transferable[];
  filesCount: number;
}

export interface WorkerExtraData {
  maskBytes?: Uint8Array;
  maskWidth?: number;
  maskHeight?: number;
}

export async function prepareWorkerJob(
  tool: ToolDefinition,
  files: File[],
  opts: ToolOptionsState,
  schemaValues: Record<string, string | number | boolean> = {},
  extraData: WorkerExtraData = {}
): Promise<PreparedWorkerJob | null> {
  const allowNoFile =
    (tool.workerId === "qr-barcode-tool" && opts.qrMode === "generate") ||
    (tool.id === "img-base64" && schemaValues.mode === "decode") ||
    (tool.id === "text-to-audio" && String(schemaValues.textInput ?? "").trim().length > 0);
  if (!tool.workerId || (files.length === 0 && !allowNoFile)) return null;

  switch (tool.workerId) {
    case "pdf-merge": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-merge.worker.ts", import.meta.url)),
        payload: { files: prepared },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "pdf-split": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-split.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          mode: opts.splitMode,
          pageRange: opts.pageRange,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "pdf-protect": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-protect.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          userPassword: opts.userPassword,
          ownerPassword: opts.ownerPassword,
          allowPrinting: opts.allowPrinting,
          allowCopying: opts.allowCopying,
          allowModifying: opts.allowModifying,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "pdf-reorder": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-reorder.worker.ts", import.meta.url)),
        payload: {
          action: "process",
          fileName: files[0].name,
          buffer: buf,
          pages: opts.reorderPages.map((p) => ({
            sourceIndex: p.sourceIndex,
            rotateDeg: p.rotateDeg,
          })),
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "pdf-watermark-add": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-watermark.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          text: opts.watermarkText,
          opacity: opts.watermarkOpacity / 100,
          angle: opts.watermarkAngle,
          fontSize: opts.watermarkSize,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "pdf-remove-pages": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-remove-pages.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          pagesToRemove: opts.pagesToRemove,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "pdf-page-numbers": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-page-numbers.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          position: opts.pageNumPosition,
          format: opts.pageNumFormat,
          startAt: opts.pageNumStart,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "pdf-crop": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-crop.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          topPt: opts.cropMarginPt,
          rightPt: opts.cropMarginPt,
          bottomPt: opts.cropMarginPt,
          leftPt: opts.cropMarginPt,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "jpg-to-pdf": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/images-to-pdf.worker.ts", import.meta.url)),
        payload: { files: prepared, pageMode: opts.pdfPageMode },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "text-to-pdf": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/text-to-pdf.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          isMarkdown: tool.id === "md-to-pdf",
          fontSize: opts.textFontSize,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "psd-extract": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/psd-extract.worker.ts", import.meta.url)),
        payload: { fileName: files[0].name, buffer: buf },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "psd-to-image": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/psd-to-image.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          outputFormat: opts.imgFormat,
          quality: opts.imgQuality / 100,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "image-opt": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/image-opt.worker.ts", import.meta.url)),
        payload: {
          files: prepared,
          outputFormat: opts.imgFormat,
          quality: opts.imgQuality / 100,
          maxWidth: opts.maxWidth ? parseInt(opts.maxWidth, 10) : undefined,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "img-exif-strip": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/img-exif-strip.worker.ts", import.meta.url)),
        payload: { files: prepared, quality: opts.exifQuality / 100 },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "img-resize": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/img-resize.worker.ts", import.meta.url)),
        payload: {
          files: prepared,
          mode: opts.resizeMode,
          targetWidth: opts.resizeWidth ? parseInt(opts.resizeWidth, 10) : undefined,
          targetHeight: opts.resizeHeight ? parseInt(opts.resizeHeight, 10) : undefined,
          keepAspect: opts.resizeKeepAspect,
          scalePercent: opts.resizePercent,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "img-crop-rotate": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/img-crop-rotate.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          fileType: files[0].type,
          buffer: buf,
          rotateDeg: opts.editRotateDeg,
          flipH: opts.editFlipH,
          flipV: opts.editFlipV,
          aspectRatio: opts.editAspect,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "img-white-bg-signature": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/img-signature.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          fileType: files[0].type,
          buffer: buf,
          threshold: opts.sigThreshold,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "file-encrypt-aes": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/file-aes.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          mode: opts.aesMode,
          password: opts.aesPassword,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "pdf-unlock": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-unlock.worker.ts", import.meta.url)),
        payload: { fileName: files[0].name, buffer: buf, password: opts.unlockPassword },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "pdf-compress": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-compress.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          stripMetadata: opts.compressStripMeta,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "img-watermark-add": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/img-watermark.worker.ts", import.meta.url)),
        payload: {
          files: prepared,
          text: opts.imgWatermarkText,
          mode: opts.imgWatermarkMode,
          opacity: opts.imgWatermarkOpacity / 100,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "img-privacy-blur": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/img-privacy-blur.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          fileType: files[0].type,
          buffer: buf,
          region: opts.blurRegion,
          blockSize: opts.blurBlockSize,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "img-exam-photo": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/img-exam-photo.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          fileType: files[0].type,
          buffer: buf,
          targetWidth: opts.examWidth,
          targetHeight: opts.examHeight,
          maxKB: opts.examMaxKB,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "img-svg-clean": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/img-svg-clean.worker.ts", import.meta.url)),
        payload: { files: prepared },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "palette-extract": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/palette-extract.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          fileType: files[0].type,
          buffer: buf,
          colorCount: opts.paletteCount,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "subtitle-convert":
    case "subtitle-shift":
    case "subtitle-clean-script": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, buffer: await f.arrayBuffer() }))
      );
      const mode =
        tool.workerId === "subtitle-shift"
          ? "shift"
          : tool.workerId === "subtitle-clean-script"
            ? "clean-script"
            : "convert";
      return {
        createWorker: () => new Worker(new URL("@/workers/subtitle-tools.worker.ts", import.meta.url)),
        payload: {
          mode,
          files: prepared,
          targetFormat: opts.subTargetFormat,
          offsetMs: opts.subOffsetMs,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "archive-create": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/archive-create.worker.ts", import.meta.url)),
        payload: {
          files: prepared,
          archiveName: opts.archiveName,
          password: opts.archivePassword,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "archive-unpack": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/archive-unpack.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          password: opts.archivePassword,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "pdf-to-jpg": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-to-images.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          format: opts.pdfImageFormat,
          scale: opts.pdfImageScale,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "pdf-to-txt":
    case "pdf-to-markdown": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-extract-text.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          mode: tool.workerId === "pdf-to-markdown" ? "markdown" : "txt",
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "ai-to-svg": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/ai-to-svg.worker.ts", import.meta.url)),
        payload: { fileName: files[0].name, buffer: buf },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "data-table-convert": {
      const buf = await files[0].arrayBuffer();
      return {
        createWorker: () => new Worker(new URL("@/workers/data-table.worker.ts", import.meta.url)),
        payload: {
          fileName: files[0].name,
          buffer: buf,
          targetFormat: opts.tableTargetFormat,
        },
        transferables: [buf],
        filesCount: 1,
      };
    }
    case "qr-barcode-tool": {
      if (opts.qrMode === "decode") {
        const buf = await files[0].arrayBuffer();
        return {
          createWorker: () => new Worker(new URL("@/workers/qr-code.worker.ts", import.meta.url)),
          payload: {
            mode: "decode",
            file: { name: files[0].name, type: files[0].type, buffer: buf },
          },
          transferables: [buf],
          filesCount: 1,
        };
      }
      return {
        createWorker: () => new Worker(new URL("@/workers/qr-code.worker.ts", import.meta.url)),
        payload: {
          mode: "generate",
          text: opts.qrText,
          outputFormat: opts.qrOutputFormat,
          errorLevel: opts.qrErrorLevel,
        },
        transferables: [],
        filesCount: 1,
      };
    }
    case "data-engine": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/data-engine.worker.ts", import.meta.url)),
        payload: {
          action: tool.id,
          files: prepared,
          ...schemaValues,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "editor-text": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/editor-text.worker.ts", import.meta.url)),
        payload: {
          action: tool.id,
          files: prepared,
          ...schemaValues,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "ffmpeg-engine": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/ffmpeg-engine.worker.ts", import.meta.url)),
        payload: {
          action: tool.id,
          files: prepared,
          ...schemaValues,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "image-studio": {
      const prepared = await Promise.all(
        files.map(async (f) => {
          if (tool.id === "img-favicon-pack" && f.name.toLowerCase().endsWith(".svg")) {
            return rasterizeSvgFileToPng(f, 512);
          }
          return { name: f.name, type: f.type, buffer: await f.arrayBuffer() };
        })
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/image-studio.worker.ts", import.meta.url)),
        payload: {
          action: tool.id,
          files: prepared,
          ...schemaValues,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: Math.max(1, files.length),
      };
    }
    case "audio-dsp": {
      if (tool.id === "mediainfo-inspect" || tool.id === "audio-id3-meta") {
        const rawBuffer = await files[0].arrayBuffer();
        return {
          createWorker: () => new Worker(new URL("@/workers/audio-dsp.worker.ts", import.meta.url)),
          payload: {
            action: tool.id,
            fileName: files[0].name,
            rawBuffer,
            ...schemaValues,
          },
          transferables: [rawBuffer],
          filesCount: 1,
        };
      }
      const pcm = await decodeAudioToTransferablePcm(files[0]);
      return {
        createWorker: () => new Worker(new URL("@/workers/audio-dsp.worker.ts", import.meta.url)),
        payload: {
          action: tool.id,
          fileName: files[0].name,
          sampleRate: pcm.sampleRate,
          channels: pcm.channels,
          ...schemaValues,
        },
        transferables: pcm.transferables,
        filesCount: 1,
      };
    }
    case "pdf-advanced": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/pdf-advanced.worker.ts", import.meta.url)),
        payload: {
          action: tool.id,
          files: prepared,
          ...schemaValues,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "office-ebook": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/office-ebook.worker.ts", import.meta.url)),
        payload: {
          action: tool.id,
          files: prepared,
          ...schemaValues,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "design-font": {
      const prepared = await Promise.all(
        files.map(async (f) => {
          const isSvg = f.name.toLowerCase().endsWith(".svg");
          if (
            isSvg &&
            (tool.id === "app-asset-slicer" ||
              (tool.id === "svg-recolor" && schemaValues.mode === "png"))
          ) {
            return rasterizeSvgFileToPng(f, 1024);
          }
          return { name: f.name, type: f.type, buffer: await f.arrayBuffer() };
        })
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/design-font.worker.ts", import.meta.url)),
        payload: {
          action: tool.id,
          files: prepared,
          ...schemaValues,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "sqlite-engine": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/sqlite-engine.worker.ts", import.meta.url)),
        payload: {
          action: tool.id,
          files: prepared,
          ...schemaValues,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "three-3d": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      return {
        createWorker: () => new Worker(new URL("@/workers/three-3d.worker.ts", import.meta.url)),
        payload: {
          action: tool.id,
          files: prepared,
          ...schemaValues,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "ai-ocr-nlp": {
      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      let builtinOutput = "";
      let builtinTranslatedLines: string[] | undefined;

      if (tool.id === "pdf-ai-local" && files[0] && !files[0].name.toLowerCase().endsWith(".pdf")) {
        const { tryBrowserBuiltinLanguageAi } = await import("@/lib/ai-client-helpers");
        const rawTxt = await files[0].text();
        const res = await tryBrowserBuiltinLanguageAi({
          mode: schemaValues.task === "translate" ? "translate" : "summarize",
          text: rawTxt,
          sourceLang: String(schemaValues.sourceLang || "en"),
          targetLang: String(schemaValues.targetLang || "es"),
        });
        if (res) builtinOutput = res;
      } else if (tool.id === "subtitle-translate" && files[0]) {
        const { tryBrowserBuiltinLanguageAi } = await import("@/lib/ai-client-helpers");
        const rawTxt = await files[0].text();
        const { cues } = parseSubtitles(files[0].name, rawTxt);
        if (cues.length > 0) {
          const firstProbe = await tryBrowserBuiltinLanguageAi({
            mode: "translate",
            text: cues[0].text,
            sourceLang: String(schemaValues.sourceLang || "en"),
            targetLang: String(schemaValues.targetLang || "es"),
          });
          if (firstProbe) {
            const lines: string[] = [firstProbe];
            for (let i = 1; i < cues.length; i++) {
              const t = await tryBrowserBuiltinLanguageAi({
                mode: "translate",
                text: cues[i].text,
                sourceLang: String(schemaValues.sourceLang || "en"),
                targetLang: String(schemaValues.targetLang || "es"),
              });
              lines.push(t || cues[i].text);
            }
            builtinTranslatedLines = lines;
          }
        }
      }

      return {
        createWorker: () => new Worker(new URL("@/workers/ai-ocr-nlp.worker.ts", import.meta.url)),
        payload: {
          action: tool.id,
          files: prepared,
          ...schemaValues,
          builtinOutput,
          builtinTranslatedLines,
        },
        transferables: prepared.map((p) => p.buffer),
        filesCount: files.length,
      };
    }
    case "ai-vision-audio": {
      if (tool.id === "audio-to-text" || tool.id === "video-to-text") {
        const { extractMono16kPcm } = await import("@/lib/ai-client-helpers");
        const pcm = await extractMono16kPcm(files[0]);
        const pcmCopy = new Float32Array(pcm.samples);
        return {
          createWorker: () =>
            new Worker(new URL("@/workers/ai-vision-audio.worker.ts", import.meta.url)),
          payload: {
            action: tool.id,
            files: [],
            fileName: files[0].name,
            sampleRate: pcm.sampleRate,
            pcmBuffer: pcmCopy.buffer,
            ...schemaValues,
          },
          transferables: [pcmCopy.buffer],
          filesCount: 1,
        };
      }

      if (tool.id === "audio-vocal-split") {
        const pcm = await decodeAudioToTransferablePcm(files[0]);
        return {
          createWorker: () =>
            new Worker(new URL("@/workers/ai-vision-audio.worker.ts", import.meta.url)),
          payload: {
            action: tool.id,
            files: [],
            fileName: files[0].name,
            sampleRate: pcm.sampleRate,
            channels: pcm.channels,
            ...schemaValues,
          },
          transferables: pcm.transferables,
          filesCount: 1,
        };
      }

      const prepared = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, buffer: await f.arrayBuffer() }))
      );
      const transferables: ArrayBuffer[] = prepared.map((p) => p.buffer);
      let maskBuffer: ArrayBuffer | undefined;
      if (tool.id === "img-remove-watermark" && extraData.maskBytes) {
        const copy = new Uint8Array(extraData.maskBytes);
        maskBuffer = copy.buffer;
        transferables.push(maskBuffer);
      }

      return {
        createWorker: () =>
          new Worker(new URL("@/workers/ai-vision-audio.worker.ts", import.meta.url)),
        payload: {
          action: tool.id,
          files: prepared,
          maskBuffer,
          maskWidth: extraData.maskWidth,
          maskHeight: extraData.maskHeight,
          ...schemaValues,
        },
        transferables,
        filesCount: Math.max(1, files.length),
      };
    }
    default:
      return null;
  }
}
