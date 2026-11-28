import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { openPdfDocument } from "@/lib/pdfjs-worker-init";
import { extractPdfPagesText, renderTextBlocksToPdf } from "@/lib/pdf-text-core";
import { parseSubtitles, serializeSubtitles } from "@/lib/subtitle-core";
import { getTransformersPipeline, postWorkerProgress } from "@/lib/ai-runtime";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface InputFile {
  name: string;
  type: string;
  buffer: ArrayBuffer;
}

interface AiOcrNlpPayload {
  action: "pdf-ocr" | "img-ocr" | "pdf-ai-local" | "subtitle-translate";
  files: InputFile[];
  [key: string]: unknown;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<AiOcrNlpPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8");

function baseName(name: string): string {
  return name.replace(/\.[^/.]+$/, "") || "output";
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

function respondText(
  fileName: string,
  mimeType: string,
  text: string,
  meta?: Record<string, string | number>
) {
  respondBytes(fileName, mimeType, enc.encode(text), meta);
}

const MARIAN_SUPPORTED = new Set([
  "en-es",
  "en-fr",
  "en-de",
  "en-hi",
  "en-it",
  "en-ru",
  "en-pt",
  "es-en",
  "fr-en",
  "de-en",
  "hi-en",
]);

const NLLB_CODES: Record<string, string> = {
  en: "eng_Latn",
  es: "spa_Latn",
  fr: "fra_Latn",
  de: "deu_Latn",
  hi: "hin_Deva",
  ja: "jpn_Jpan",
  zh: "zho_Hans",
  ko: "kor_Hang",
  pt: "por_Latn",
  it: "ita_Latn",
  ru: "rus_Cyrl",
  ar: "arb_Arab",
};

function resolveTranslationSpec(srcLang: string, tgtLang: string): {
  model: string;
  callOpts: Record<string, unknown>;
} {
  const pair = `${srcLang}-${tgtLang}`;
  if (MARIAN_SUPPORTED.has(pair)) {
    return {
      model: `Xenova/opus-mt-${srcLang}-${tgtLang}`,
      callOpts: {},
    };
  }
  return {
    model: "Xenova/nllb-200-distilled-600M",
    callOpts: {
      src_lang: NLLB_CODES[srcLang] || "eng_Latn",
      tgt_lang: NLLB_CODES[tgtLang] || "spa_Latn",
    },
  };
}

function extractiveSummaryFallback(rawText: string, maxSentences = 6): string {
  const sentences = rawText
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 24);
  if (sentences.length <= maxSentences) return sentences.join("\n\n");

  const freq = new Map<string, number>();
  for (const s of sentences) {
    for (const w of s.toLowerCase().match(/[a-z]{4,}/g) || []) {
      freq.set(w, (freq.get(w) || 0) + 1);
    }
  }
  const scored = sentences.map((s, idx) => {
    const words = s.toLowerCase().match(/[a-z]{4,}/g) || [];
    const score =
      words.reduce((acc, w) => acc + (freq.get(w) || 0), 0) / Math.max(1, words.length);
    return { s, idx, score };
  });
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSentences)
    .sort((a, b) => a.idx - b.idx)
    .map((x) => `- ${x.s}`)
    .join("\n");
}

async function createTesseractWorker(lang: string, basePct = 10, spanPct = 35) {
  const Tesseract = await import("tesseract.js");
  postWorkerProgress(
    workerScope,
    basePct,
    `Downloading local OCR language model (${lang}) to browser cache...`
  );
  return await Tesseract.createWorker(lang, 1, {
    logger: (m) => {
      const p = typeof m.progress === "number" ? m.progress : 0;
      const stage =
        m.status === "loading tesseract core" ||
        m.status === "loading language traineddata" ||
        m.status === "initializing tesseract"
          ? `Downloading local model to browser cache (${m.status})...`
          : `OCR processing (${m.status || "recognizing"})...`;
      postWorkerProgress(workerScope, basePct + p * spanPct, stage);
    },
  });
}

async function handlePdfOcr(file: InputFile, payload: AiOcrNlpPayload) {
  const lang = String(payload.language || "eng");
  const outputFormat = String(payload.outputFormat || "searchable-pdf");
  const maxPages = Math.max(1, Math.min(50, Number(payload.maxPages || 25)));
  const scale = Number(payload.dpiScale || 2.0);

  postWorkerProgress(workerScope, 5, "Loading PDF pages for local OCR...");
  const { doc, destroy } = await openPdfDocument(file.buffer);
  const ocrWorker = await createTesseractWorker(lang, 8, 28);

  try {
    const totalPages = Math.min(doc.numPages, maxPages);
    const pageTexts: string[] = [];
    const mergedPdf = outputFormat === "searchable-pdf" ? await PDFDocument.create() : null;

    for (let i = 1; i <= totalPages; i++) {
      const pctBase = 38 + ((i - 1) / totalPages) * 56;
      postWorkerProgress(workerScope, pctBase, `Running OCR on page ${i} of ${totalPages}...`);

      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale });
      const canvas = new OffscreenCanvas(
        Math.max(1, Math.round(vp.width)),
        Math.max(1, Math.round(vp.height))
      );
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable.");
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (page as any).render({ canvasContext: ctx, viewport: vp, canvas }).promise;

      const blob = await canvas.convertToBlob({ type: "image/png" });
      const res = await ocrWorker.recognize(
        blob,
        { pdfTitle: `${baseName(file.name)} (OCR)` },
        { text: true, pdf: outputFormat === "searchable-pdf" }
      );
      pageTexts.push(`--- Page ${i} ---\n${res.data.text.trim()}`);

      if (mergedPdf && res.data.pdf && res.data.pdf.length > 0) {
        const subDoc = await PDFDocument.load(new Uint8Array(res.data.pdf));
        const copied = await mergedPdf.copyPages(subDoc, subDoc.getPageIndices());
        for (const p of copied) mergedPdf.addPage(p);
      }
    }

    const base = baseName(file.name);
    if (mergedPdf && mergedPdf.getPageCount() > 0) {
      postWorkerProgress(workerScope, 96, "Finalizing searchable PDF...");
      const pdfBytes = await mergedPdf.save();
      respondBytes(`${base}-ocr-searchable.pdf`, "application/pdf", pdfBytes, {
        pagesProcessed: totalPages,
        language: lang,
        mode: "Searchable PDF",
      });
      return;
    }

    if (outputFormat === "searchable-pdf") {
      const fallbackBytes = await renderTextBlocksToPdf([
        { text: `${file.name} - OCR Text`, size: 14, bold: true },
        { text: pageTexts.join("\n\n"), size: 10 },
      ]);
      respondBytes(`${base}-ocr-searchable.pdf`, "application/pdf", fallbackBytes, {
        pagesProcessed: totalPages,
        language: lang,
      });
      return;
    }

    respondText(`${base}-ocr.txt`, "text/plain", pageTexts.join("\n\n") + "\n", {
      pagesProcessed: totalPages,
      language: lang,
    });
  } finally {
    await ocrWorker.terminate().catch(() => {});
    await destroy();
  }
}

async function handleImgOcr(files: InputFile[], payload: AiOcrNlpPayload) {
  const lang = String(payload.language || "eng");
  const outputFormat = String(payload.outputFormat || "txt");
  const ocrWorker = await createTesseractWorker(lang, 8, 36);

  try {
    const textSections: string[] = [];
    const jsonResults: { file: string; confidence: number; text: string }[] = [];

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      postWorkerProgress(
        workerScope,
        46 + Math.round((i / Math.max(1, files.length)) * 48),
        `Extracting text from ${f.name} (${i + 1}/${files.length})...`
      );
      const blob = new Blob([f.buffer], { type: f.type || "image/png" });
      const res = await ocrWorker.recognize(blob, undefined, { text: true });
      const cleaned = res.data.text.trim();
      textSections.push(files.length > 1 ? `=== ${f.name} ===\n${cleaned}` : cleaned);
      jsonResults.push({
        file: f.name,
        confidence: Math.round(res.data.confidence || 0),
        text: cleaned,
      });
    }

    const base = baseName(files[0].name);
    if (outputFormat === "json") {
      respondText(
        files.length > 1 ? "ocr-batch-results.json" : `${base}-ocr.json`,
        "application/json",
        JSON.stringify(jsonResults, null, 2) + "\n",
        { filesProcessed: files.length, language: lang }
      );
      return;
    }

    if (files.length > 1 && outputFormat === "zip-txt") {
      const zip = new JSZip();
      for (const r of jsonResults) {
        zip.file(`${baseName(r.file)}-ocr.txt`, r.text + "\n");
      }
      const zipBytes = await zip.generateAsync({ type: "uint8array" });
      respondBytes("ocr-extracted-texts.zip", "application/zip", zipBytes, {
        filesProcessed: files.length,
        language: lang,
      });
      return;
    }

    respondText(
      files.length > 1 ? "ocr-combined.txt" : `${base}-ocr.txt`,
      "text/plain",
      textSections.join("\n\n") + "\n",
      { filesProcessed: files.length, language: lang }
    );
  } finally {
    await ocrWorker.terminate().catch(() => {});
  }
}

async function handlePdfAiLocal(file: InputFile, payload: AiOcrNlpPayload) {
  const mode = String(payload.task || "summarize");
  const sourceLang = String(payload.sourceLang || "en");
  const targetLang = String(payload.targetLang || "es");
  const preferredDevice = String(payload.device || "auto");
  const builtinOutput = String(payload.builtinOutput || "").trim();

  postWorkerProgress(workerScope, 6, "Extracting document text...");
  let sourceText = "";
  if (file.name.toLowerCase().endsWith(".pdf")) {
    const parsed = await extractPdfPagesText(file.buffer);
    sourceText = parsed.pages
      .map((p) => p.rows.map((r) => r.text).join("\n"))
      .join("\n\n")
      .trim();
  } else {
    sourceText = dec.decode(file.buffer).trim();
  }

  if (!sourceText) {
    throw new Error(
      "No selectable text found in document. Run 'Scan OCR (PDF to Text)' first if this is a scanned PDF."
    );
  }

  const base = baseName(file.name);
  if (builtinOutput) {
    postWorkerProgress(workerScope, 95, "Formatting browser built-in AI result...");
    const md = `# ${file.name} (${mode === "translate" ? `Translated → ${targetLang}` : "AI Summary"})\n\n*Engine: Browser Built-in AI*\n\n${builtinOutput}\n`;
    respondText(`${base}-${mode}.md`, "text/markdown", md, { engine: "Browser Built-in AI" });
    return;
  }

  if (mode === "translate") {
    const spec = resolveTranslationSpec(sourceLang, targetLang);
    let deviceUsed = "WASM CPU";
    let translatedText = "";
    try {
      const { pipe, device } = await getTransformersPipeline({
        task: "translation",
        model: spec.model,
        preferredDevice,
        onProgress: (p, s) => postWorkerProgress(workerScope, p, s),
      });
      deviceUsed = device === "webgpu" ? "WebGPU" : "WASM CPU";

      const paragraphs = sourceText
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
        .slice(0, 40);
      const outParts: string[] = [];
      for (let i = 0; i < paragraphs.length; i++) {
        postWorkerProgress(
          workerScope,
          62 + Math.round((i / Math.max(1, paragraphs.length)) * 34),
          `Translating block ${i + 1}/${paragraphs.length}...`
        );
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const res = await (pipe as any)(paragraphs[i].slice(0, 750), spec.callOpts);
        const txt = Array.isArray(res) ? res[0]?.translation_text : res?.translation_text;
        outParts.push(txt || paragraphs[i]);
      }
      translatedText = outParts.join("\n\n");
    } catch (err) {
      throw new Error(
        `Local translation model failed to load/run (${err instanceof Error ? err.message : "network/cache error"}).`
      );
    }

    const md = `# ${file.name} (${sourceLang.toUpperCase()} → ${targetLang.toUpperCase()})\n\n*Engine: ${spec.model} (${deviceUsed})*\n\n${translatedText}\n`;
    respondText(`${base}-${targetLang}.md`, "text/markdown", md, {
      engine: deviceUsed,
      model: spec.model,
    });
    return;
  }

  // Summarization mode
  let summary = "";
  let engineLabel = "Xenova/distilbart-cnn-6-6";
  try {
    const { pipe, device } = await getTransformersPipeline({
      task: "summarization",
      model: "Xenova/distilbart-cnn-6-6",
      preferredDevice,
      onProgress: (p, s) => postWorkerProgress(workerScope, p, s),
    });
    engineLabel = `Xenova/distilbart-cnn-6-6 (${device === "webgpu" ? "WebGPU" : "WASM CPU"})`;

    const chunks: string[] = [];
    for (let i = 0; i < Math.min(sourceText.length, 9000); i += 1800) {
      chunks.push(sourceText.slice(i, i + 1800));
    }
    const summaries: string[] = [];
    for (let i = 0; i < chunks.length; i++) {
      postWorkerProgress(
        workerScope,
        64 + Math.round((i / chunks.length) * 32),
        `Summarizing section ${i + 1}/${chunks.length}...`
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const out = await (pipe as any)(chunks[i], { max_new_tokens: 130, min_new_tokens: 30 });
      const text = Array.isArray(out) ? out[0]?.summary_text : out?.summary_text;
      if (text) summaries.push(text.trim());
    }
    summary = summaries.join("\n\n") || extractiveSummaryFallback(sourceText);
  } catch {
    postWorkerProgress(workerScope, 85, "Model cache unavailable; running offline extractive summary...");
    engineLabel = "Offline Extractive Fallback";
    summary = extractiveSummaryFallback(sourceText, 8);
  }

  const md = `# Summary: ${file.name}\n\n*Engine: ${engineLabel}*\n\n${summary}\n`;
  respondText(`${base}-summary.md`, "text/markdown", md, { engine: engineLabel });
}

async function handleSubtitleTranslate(file: InputFile, payload: AiOcrNlpPayload) {
  const sourceLang = String(payload.sourceLang || "en");
  const targetLang = String(payload.targetLang || "es");
  const preferredDevice = String(payload.device || "auto");
  const builtinTranslatedLines = payload.builtinTranslatedLines as string[] | undefined;

  const rawText = dec.decode(file.buffer);
  const { format, cues } = parseSubtitles(file.name, rawText);
  if (cues.length === 0) {
    throw new Error("No valid subtitle cues found in uploaded .srt/.vtt file.");
  }

  const outFormat = format === "vtt" ? "vtt" : "srt";
  const ext = outFormat;
  const base = baseName(file.name);

  if (Array.isArray(builtinTranslatedLines) && builtinTranslatedLines.length === cues.length) {
    const outCues = cues.map((c, idx) => ({
      ...c,
      text: builtinTranslatedLines[idx] || c.text,
    }));
    const serialized = serializeSubtitles(outCues, outFormat);
    respondText(`${base}-${targetLang}.${ext}`, outFormat === "vtt" ? "text/vtt" : "application/x-subrip", serialized, {
      cues: cues.length,
      engine: "Browser Built-in Translator",
    });
    return;
  }

  const spec = resolveTranslationSpec(sourceLang, targetLang);
  const { pipe, device } = await getTransformersPipeline({
    task: "translation",
    model: spec.model,
    preferredDevice,
    onProgress: (p, s) => postWorkerProgress(workerScope, p, s),
  });

  const translatedCues = [];
  for (let i = 0; i < cues.length; i++) {
    if (i % 4 === 0 || i === cues.length - 1) {
      postWorkerProgress(
        workerScope,
        60 + Math.round(((i + 1) / cues.length) * 38),
        `Translating subtitle cue ${i + 1}/${cues.length}...`
      );
    }
    const cleanCue = cues[i].text.replace(/\n+/g, " ").trim();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await (pipe as any)(cleanCue, spec.callOpts);
    const tx = Array.isArray(res) ? res[0]?.translation_text : res?.translation_text;
    translatedCues.push({
      ...cues[i],
      text: (tx || cues[i].text).trim(),
    });
  }

  const serialized = serializeSubtitles(translatedCues, outFormat);
  respondText(
    `${base}-${targetLang}.${ext}`,
    outFormat === "vtt" ? "text/vtt" : "application/x-subrip",
    serialized,
    {
      cues: translatedCues.length,
      engine: device === "webgpu" ? "WebGPU" : "WASM CPU",
      model: spec.model,
    }
  );
}

workerScope.onmessage = async (ev: MessageEvent<AiOcrNlpPayload>) => {
  const payload = ev.data;
  try {
    switch (payload.action) {
      case "pdf-ocr":
        await handlePdfOcr(payload.files[0], payload);
        break;
      case "img-ocr":
        await handleImgOcr(payload.files, payload);
        break;
      case "pdf-ai-local":
        await handlePdfAiLocal(payload.files[0], payload);
        break;
      case "subtitle-translate":
        await handleSubtitleTranslate(payload.files[0], payload);
        break;
      default:
        throw new Error(`Unsupported AI OCR/NLP action: ${String(payload.action)}`);
    }
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "AI OCR/NLP worker failed.",
    });
  }
};

