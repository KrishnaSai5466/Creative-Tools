# Project State — Creative Tools

## Current Phase
- Phase: Wave 1 Expansion (38 Live Tools / 22 Wave 1 Remaining)
- Active Stack: Next.js 15 (App Router), TypeScript, Tailwind CSS, Web Workers

## Completed
- [x] Next.js 15 project with COOP/COEP headers (`next.config.ts`)
- [x] Full Neo-Glass Interactive Studio UI ported (`Plus Jakarta Sans` + `Inter`, 3 parallax orbs, scroll progress bar, 2-row `TopDock` with `/` search, Web Audio sound FX, Frost/Obsidian themes, Light Blue `documents` palette, 6-badge Privacy Passport, 3D tilt + spotlight `NeoCard`s, Hub Roulette + Bubble Sandbox + 8 dedicated Studio Toys, confetti & toast feedback)
- [x] Full 181-card atomic registry (`src/config/tools-registry.ts`)
- [x] Strict single-line 5-pill filter bar + live global and in-page search
- [x] Magic-byte Hub auto-router (`src/lib/file-router.ts`)
- [x] Modular worker dispatch & per-tool options (`src/lib/worker-dispatch.ts`, `src/components/workbench/ToolOptionsPanel.tsx`)
- [x] Live Worker (Documents): `pdf-merge`, `pdf-split`, `pdf-reorder`, `pdf-remove-pages`, `pdf-watermark-add`, `pdf-page-numbers`, `pdf-crop`, `pdf-compress`, `jpg-to-pdf`, `txt-to-pdf`, `md-to-pdf` (`pdf-lib`), `pdf-protect` (`@pdfsmaller/pdf-encrypt`), `pdf-unlock` (`@pdfsmaller/pdf-decrypt`), `pdf-to-jpg`, `pdf-to-txt`, `pdf-to-markdown` (`pdfjs-dist` + `OffscreenCanvas`)
- [x] Live Worker (Design): `psd-extract` & `psd-to-image` (`ag-psd` + `OffscreenCanvas`), `palette-extract` (`OffscreenCanvas` quantized JSON/CSS tokens), `ai-to-svg` (`pdfjs-dist` `DrawOPS` path extractor)
- [x] Live Worker (Images): `image-opt` (`img-compress`, `img-convert`), `img-exif-strip`, `img-resize`, `img-crop-rotate`, `img-white-bg-signature`, `img-watermark-add`, `img-privacy-blur`, `img-exam-photo` (`OffscreenCanvas` + `JSZip`), `img-svg-clean` (SVG XML sanitizer)
- [x] Live Worker (Editors): `subtitle-convert`, `subtitle-shift`, `subtitle-clean-script` (SRT/VTT/ASS/SBV parser & serializer)
- [x] Live Worker (Data): `file-encrypt-aes` (Web Crypto `PBKDF2` + `AES-256-GCM`), `archive-create` & `archive-unpack` (`@zip.js/zip.js` AES-256 ZIP + `DecompressionStream` GZIP + USTAR TAR), `data-table-convert` (RFC-4180 CSV / `read-excel-file` + `write-excel-file` XLSX / JSON), `qr-barcode-tool` (`qrcode` SVG/PNG + `jsqr` decoder)

## Browser & Library Quirks Noted
- **TypeScript 5.7+ `ArrayBufferLike`:** `Uint8Array.buffer` is typed as `ArrayBuffer | SharedArrayBuffer`; `toTransferableBuffer()` ensures a non-shared transferable `ArrayBuffer` for `postMessage(..., [buf])`.
- **`ag-psd` `PixelData` vs DOM `ImageData`:** `ag-psd` returns `PixelData` without `colorSpace` and supports 8/16/32-bit arrays; `pixelDataToImageData()` normalizes channels into a standard `ImageData` before `OffscreenCanvas.putImageData`.
- **PDF Encryption (`pdf-lib` limitation):** `pdf-lib` v1.17.1 does not implement PDF encryption, so `pdf-protect` / `pdf-unlock` use `@pdfsmaller/pdf-encrypt` and `@pdfsmaller/pdf-decrypt` (pure `crypto.subtle` AES-256 R=6 & RC4).
- **PDF.js v6 inside Web Workers:** `openPdfDocument()` binds `globalThis.pdfjsWorker = pdfjsWorker` from `pdfjs-dist/legacy/build/pdf.worker.mjs` and sets `disableFontFace: true` so `PDF.js` runs directly inside our dedicated worker without nested worker URLs or `document.fonts`; cleanup uses `doc.cleanup()` + `task.destroy()`.
- **Nested Web Workers in `@zip.js/zip.js`:** `configure({ useWebWorkers: false })` is set so `@zip.js/zip.js` does not spawn nested sub-workers.
- **`archive-unpack` Format Support:** Unpacks `.zip` (including password-protected AES/ZipCrypto), `.tar`, `.tar.gz`/`.tgz`, and `.gz` natively; `.rar` and `.7z` require `libarchive` WASM and fail explicitly with a clear notice.
- **Next.js 15 `.next` Incremental Cache:** Adding `next/font/google` / root layout client wrappers on top of a prior `.next` folder can trigger `Invariant: no direct app page entry found for /_not-found` during `next build`; deleting `.next` and rebuilding resolves it cleanly.

## Next Up (Wave 1 Batch 4 — FFmpeg.wasm Video/Audio + Remaining Wave 1)
- [ ] Wire `video-compress`, `video-extract-audio`, `video-remux`, `video-trim`, `video-to-gif`, `video-remove-watermark-static`, `video-mute`, `video-frame-grab` (`@ffmpeg/ffmpeg` + `OffscreenCanvas`)
- [ ] Wire `audio-convert`, `audio-trim`, `audio-compress` (`@ffmpeg/ffmpeg` + Web Audio)
- [ ] Wire `pdf-sign`, `pdf-redact`, `pdf-watermark-remove`, `pdf-to-word`, `word-to-pdf`, `font-convert`, `mediainfo-inspect`
- [ ] Wire `pdf-ocr` & `img-ocr` (`tesseract.js`) and `img-remove-bg` & `img-remove-watermark` (WebGPU / ONNX)
