# Creative Tools — Antigravity Workspace Rules

## Core Architecture Constraints (Non-Negotiable)
1. **100% Client-Side Processing:** Never create backend API routes, cloud buckets, or external upload calls for file processing. Every conversion must execute inside browser RAM.
2. **Web Workers Only for Heavy Tasks:** All file parsing, encoding, compression, OCR, and AI inference must run in `src/workers/*.worker.ts` via `useToolWorker`. Never block the React main thread.
3. **Zero-Copy Memory Hygiene:** Always pass `ArrayBuffer` objects in the `postMessage(..., [buffer])` transfer list. Always revoke blob URLs and terminate workers on completion or cancel.
4. **Cross-Origin Isolation:** Keep `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless` intact in `next.config.ts` so `SharedArrayBuffer` works for `FFmpeg.wasm`.
5. **Lazy-Load Engines:** Never import heavy WASM/AI packages (`pdf-lib`, `ag-psd`, `@ffmpeg/ffmpeg`, `three`, `tesseract.js`, `onnxruntime-web`) in global layouts or the Hub page. Load them strictly inside their dedicated worker or dynamic import.

## UI & UX Rules
1. **Neo-Glass Aesthetic:** Maintain tactile Neumorphism + translucent Glassmorphism tokens, scroll-linked animations, Light/Dark modes, and the 8 per-studio colour palettes defined in `src/config/studios.ts`.
2. **Atomic Cards Only:** One standalone card per tool in `src/config/tools-registry.ts`. Plain-English verb-first titles with a compact glass tech badge.
3. **Single-Line Filter Bar:** Category filter pills (`All`, `Convert`, `Edit & Fix`, `Remove & Clean`, `Extract & Info`) must always stay on one horizontal row (`flex-nowrap whitespace-nowrap overflow-x-auto`).

## Execution & Verification Loop
1. Work strictly in Wave order from `STATE.md`.
2. When wiring a new tool, update its `status` from `"planned"` to `"live"` in `src/config/tools-registry.ts`.
3. After every milestone, run `npm run typecheck` and `npm run build`, fix all errors, and update `STATE.md`.
