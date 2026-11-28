# Creative Tools — 100% Client-Side File & Media Studio

Zero-cloud, browser-RAM creative workstation built with **Next.js 15 (App Router)**, **TypeScript**, **Tailwind CSS**, and **Shared Web Workers** (`181 / 181` live tools across `8` colour-themed studios, zero backend API routes).

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Architecture Highlights
- **181 Live Local Tools Across 8 Studios:** Documents, Images, Video, Audio, Design, Editors, 3D, and Data — all defined in `src/config/tools-registry.ts` and routed via `src/lib/worker-dispatch.ts`.
- **Shared Worker Engines & Client Bridges (`src/workers/`):**
  - `pdf-advanced.worker.ts` & `office-ebook.worker.ts` (`pdf-lib`, `pdfjs-dist`, `docx`, `mammoth`, `pptxgenjs`, `read-excel-file`, `write-excel-file`)
  - `image-studio.worker.ts` & `design-font.worker.ts` (`OffscreenCanvas`, `ag-psd`, `exifr`, `gifenc`, `gifuct-js`, `dicom-parser`, `opentype.js`, `woff2-encoder`)
  - `ffmpeg-engine.worker.ts` & `audio-dsp.worker.ts` (`@ffmpeg/ffmpeg` staged in `public/ffmpeg/`, plus zero-copy `AudioContext` PCM DSP)
  - `three-3d.worker.ts` & lazy `ModelViewerPreview.tsx` (`three`, `@gltf-transform/core`, `meshoptimizer`)
  - `data-engine.worker.ts`, `editor-text.worker.ts`, & `sqlite-engine.worker.ts` (`sql.js` at `public/sql-wasm.wasm`, `hyparquet`, `@zip.js/zip.js`, `jsqr`, `qrcode`, Web Crypto `AES-256-GCM`)
  - `ai-ocr-nlp.worker.ts` & `ai-vision-audio.worker.ts` (`tesseract.js` v7, `@huggingface/transformers` v4 WebGPU/WASM auto-fallback, `onnxruntime-web`, plus interactive `MaskBrushCanvas` & `VideoBoxPicker`)
- **Cross-Origin Isolation:** `next.config.ts` and `public/_headers` configure `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless` for `SharedArrayBuffer` (`FFmpeg.wasm`), multi-threaded ONNX/WASM, and WebGPU.

## Deployment Guide

### Option 1: Vercel (Recommended)
Vercel natively supports Next.js 15 App Router, `next.config.ts` custom `headers()`, and all static assets in `public/` without size restrictions.

1. Push the repository to GitHub (or connect locally with `npx vercel`).
2. Import the project in **Vercel** with:
   - **Framework Preset:** `Next.js`
   - **Build Command:** `npm run build`
   - **Output Directory:** `.next` (default)
3. Deploy — `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless` are applied automatically by `next.config.ts`, and `public/ffmpeg/ffmpeg-core.wasm` (30.7 MiB) + `public/sql-wasm.wasm` (672 KiB) are served same-origin.
4. No environment variables, backend databases, or cloud storage buckets are needed.

### Option 2: Cloudflare Pages
Cloudflare Pages requires `@cloudflare/next-on-pages` for Next.js App Router **and** has a **25 MiB per-file limit** on Pages static assets:

1. Keep `public/_headers` intact (already staged with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless`).
2. Host `public/ffmpeg/ffmpeg-core.wasm` (30.7 MiB — exceeds Cloudflare Pages' 25 MiB single-file limit) on **Cloudflare R2** (with CORS `Access-Control-Allow-Origin: *`) or split/strip it before deploying, and point `ffmpeg-engine.worker.ts` + `ai-client-helpers.ts` to that R2 URL (`COEP: credentialless` permits cross-origin WASM cleanly).
3. Configure Cloudflare Pages build settings:
   - **Build Command:** `npx @cloudflare/next-on-pages`
   - **Build Output Directory:** `.vercel/output/static`
   - **Compatibility Flag:** `nodejs_compat` enabled in Pages Functions settings.

## Verification

```bash
npm run typecheck
npm run build
```
