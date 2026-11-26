# Creative Tools — Wave 1 (100% Client-Side File Studio)

Zero-cloud, browser-RAM universal file engine built with **Next.js 15 (App Router)**, **TypeScript**, **Tailwind CSS**, and **Web Workers**.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Live Wave 1 Engines Included
- **Merge PDFs** (`src/workers/pdf-merge.worker.ts`) — `pdf-lib`
- **Split PDF Pages** (`src/workers/pdf-split.worker.ts`) — `pdf-lib` + `JSZip`
- **Extract PSD Layers** (`src/workers/psd-extract.worker.ts`) — `ag-psd` + `OffscreenCanvas` + `JSZip`
- **Compress & Convert Images** (`src/workers/image-opt.worker.ts`) — `createImageBitmap` + `OffscreenCanvas` + batch `JSZip`

All **181 atomic tool cards** across the **8 dedicated colour-themed studios** are registered in `src/config/tools-registry.ts`, ready for Wave 1–3 expansion in Antigravity.

## Deploy Outside (Free Tier)
1. Push this folder to a GitHub repository.
2. Connect to **Vercel** or **Cloudflare Pages** (build command: `npm run build`).
3. Zero backend servers or cloud storage buckets required.
