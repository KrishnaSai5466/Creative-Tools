export type StudioId =
  | "documents"
  | "images"
  | "video"
  | "audio"
  | "design"
  | "editors"
  | "3d"
  | "data";

export type ToolCategory = "convert" | "edit" | "remove" | "extract";
export type ToolStatus = "live" | "planned";
export type RolloutWave = 1 | 2 | 3;

export type ToolWorkerId =
  | "pdf-merge"
  | "pdf-split"
  | "pdf-protect"
  | "pdf-unlock"
  | "pdf-compress"
  | "pdf-reorder"
  | "pdf-watermark-add"
  | "pdf-remove-pages"
  | "pdf-page-numbers"
  | "pdf-crop"
  | "jpg-to-pdf"
  | "pdf-to-jpg"
  | "pdf-to-txt"
  | "pdf-to-markdown"
  | "text-to-pdf"
  | "psd-extract"
  | "psd-to-image"
  | "ai-to-svg"
  | "palette-extract"
  | "image-opt"
  | "img-exif-strip"
  | "img-resize"
  | "img-crop-rotate"
  | "img-white-bg-signature"
  | "img-watermark-add"
  | "img-privacy-blur"
  | "img-exam-photo"
  | "img-svg-clean"
  | "subtitle-convert"
  | "subtitle-shift"
  | "subtitle-clean-script"
  | "archive-create"
  | "archive-unpack"
  | "data-table-convert"
  | "qr-barcode-tool"
  | "file-encrypt-aes"
  | "data-engine"
  | "editor-text"
  | "ffmpeg-engine"
  | "image-studio"
  | "audio-dsp"
  | "client-media"
  | "pdf-advanced"
  | "office-ebook"
  | "design-font"
  | "sqlite-engine"
  | "three-3d"
  | "client-3d"
  | "ai-ocr-nlp"
  | "ai-vision-audio"
  | "client-video-track";

export type ToolOptionField =
  | {
    key: string;
    label: string;
    type: "select";
    defaultValue: string;
    options: { label: string; value: string }[];
  }
  | {
    key: string;
    label: string;
    type: "range" | "number";
    defaultValue: number;
    min?: number;
    max?: number;
    step?: number;
    unit?: string;
  }
  | {
    key: string;
    label: string;
    type: "text";
    defaultValue: string;
    placeholder?: string;
    required?: boolean;
  }
  | {
    key: string;
    label: string;
    type: "toggle";
    defaultValue: boolean;
  };

export interface ToolDefinition {
  id: string;
  studioId: StudioId;
  title: string;
  description: string;
  badge: string;
  category: ToolCategory;
  wave: RolloutWave;
  status: ToolStatus;
  accepts: string[];
  multiple?: boolean;
  workerId?: ToolWorkerId;
  optionsSchema?: ToolOptionField[];
  maxRecommendedMB: number;
  requiresCOI?: boolean;
  requiresWebGPU?: boolean;
}

export const TOOLS_REGISTRY: ToolDefinition[] = [
  { "id": "pdf-merge", "studioId": "documents", "title": "Merge PDFs", "description": "Combine multiple PDF documents into a single ordered file.", "badge": "PDF + PDF", "category": "edit", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 250, "multiple": true, "workerId": "pdf-merge" },
  { "id": "pdf-split", "studioId": "documents", "title": "Split PDF Pages", "description": "Extract specific page ranges or burst every page into a ZIP.", "badge": "Range / ZIP", "category": "edit", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 250, "workerId": "pdf-split" },
  { "id": "pdf-compress", "studioId": "documents", "title": "Compress PDF", "description": "Shrink heavy PDF files while preserving readable text and visuals.", "badge": "Stream Opt", "category": "edit", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 200, "workerId": "pdf-compress" },
  { "id": "pdf-remove-pages", "studioId": "documents", "title": "Delete PDF Pages", "description": "Remove unwanted pages from any PDF in seconds.", "badge": "Page Picker", "category": "remove", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 250, "workerId": "pdf-remove-pages" },
  { "id": "pdf-reorder", "studioId": "documents", "title": "Reorder & Rotate PDF", "description": "Drag pages into a new sequence or fix sideways scans.", "badge": "Visual Grid", "category": "edit", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 250, "workerId": "pdf-reorder" },
  { "id": "pdf-to-word", "studioId": "documents", "title": "PDF to Word", "description": "Turn PDF documents into editable Word (.docx) files locally.", "badge": "PDF → DOCX", "category": "convert", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 100, "workerId": "office-ebook" },
  { "id": "word-to-pdf", "studioId": "documents", "title": "Word to PDF", "description": "Convert .docx documents into clean, shareable PDFs.", "badge": "DOCX → PDF", "category": "convert", "wave": 1, "status": "live", "accepts": [".docx", ".doc"], "maxRecommendedMB": 100, "workerId": "office-ebook" },
  { "id": "pdf-to-jpg", "studioId": "documents", "title": "PDF to Images", "description": "Export every PDF page as crisp PNG or JPG images.", "badge": "PDF → PNG/JPG", "category": "convert", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 150, "workerId": "pdf-to-jpg" },
  { "id": "jpg-to-pdf", "studioId": "documents", "title": "Images to PDF", "description": "Combine photos or scanned sheets into one clean PDF.", "badge": "JPG/PNG → PDF", "category": "convert", "wave": 1, "status": "live", "accepts": [".jpg", ".jpeg", ".png", ".webp"], "maxRecommendedMB": 150, "multiple": true, "workerId": "jpg-to-pdf" },
  { "id": "pdf-to-markdown", "studioId": "documents", "title": "PDF to Markdown", "description": "Extract structured headings and body text into clean .md.", "badge": "PDF → MD", "category": "convert", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 100, "workerId": "pdf-to-markdown" },
  { "id": "md-to-pdf", "studioId": "documents", "title": "Markdown to PDF", "description": "Render Markdown notes into styled, print-ready PDFs.", "badge": "MD → PDF", "category": "convert", "wave": 1, "status": "live", "accepts": [".md", ".markdown"], "maxRecommendedMB": 50, "workerId": "text-to-pdf" },
  { "id": "txt-to-pdf", "studioId": "documents", "title": "Plain Text to PDF", "description": "Convert .txt notes into formatted, paginated PDF documents.", "badge": "TXT → PDF", "category": "convert", "wave": 1, "status": "live", "accepts": [".txt"], "maxRecommendedMB": 50, "workerId": "text-to-pdf" },
  { "id": "pdf-to-txt", "studioId": "documents", "title": "Extract Text from PDF", "description": "Pull clean plain text out of any digital PDF document.", "badge": "PDF → TXT", "category": "extract", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 150, "workerId": "pdf-to-txt" },
  {
    "id": "pdf-ocr",
    "studioId": "documents",
    "title": "Scan OCR (PDF to Text)",
    "description": "Make scanned PDFs and receipts searchable using local OCR.",
    "badge": "Tesseract WASM",
    "category": "extract",
    "wave": 1,
    "status": "live",
    "accepts": [".pdf"],
    "maxRecommendedMB": 100,
    "workerId": "ai-ocr-nlp",
    "optionsSchema": [
      {
        "key": "outputFormat",
        "label": "Output Format",
        "type": "select",
        "defaultValue": "searchable-pdf",
        "options": [
          { "label": "Searchable PDF (Embedded Text Layer)", "value": "searchable-pdf" },
          { "label": "Plain Extracted Text (.txt)", "value": "txt" }
        ]
      },
      {
        "key": "language",
        "label": "OCR Language",
        "type": "select",
        "defaultValue": "eng",
        "options": [
          { "label": "English (eng)", "value": "eng" },
          { "label": "Hindi (hin)", "value": "hin" },
          { "label": "Spanish (spa)", "value": "spa" },
          { "label": "French (fra)", "value": "fra" },
          { "label": "German (deu)", "value": "deu" },
          { "label": "Japanese (jpn)", "value": "jpn" }
        ]
      },
      { "key": "maxPages", "label": "Max Pages to OCR", "type": "number", "defaultValue": 25, "min": 1, "max": 50 }
    ]
  },
  { "id": "pdf-protect", "studioId": "documents", "title": "Password-Protect PDF", "description": "Lock sensitive PDFs with AES-256 encryption offline.", "badge": "AES-256", "category": "edit", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 200, "workerId": "pdf-protect" },
  { "id": "pdf-unlock", "studioId": "documents", "title": "Unlock PDF Password", "description": "Remove password restrictions from PDFs you own.", "badge": "Decrypt", "category": "remove", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 200, "workerId": "pdf-unlock" },
  {
    "id": "pdf-sign",
    "studioId": "documents",
    "title": "Sign PDF Document",
    "description": "Draw, type, or stamp your signature onto any PDF page.",
    "badge": "E-Sign",
    "category": "edit",
    "wave": 1,
    "status": "live",
    "accepts": [".pdf", ".png", ".jpg", ".jpeg"],
    "maxRecommendedMB": 150,
    "multiple": true,
    "workerId": "pdf-advanced",
    "optionsSchema": [
      { "key": "signatureText", "label": "Signature Text (if no PNG logo dropped)", "type": "text", "defaultValue": "Signed Electronically", "placeholder": "Your Full Name" },
      { "key": "pageNumber", "label": "Page Number (0 = last page)", "type": "number", "defaultValue": 1, "min": 0, "max": 500 },
      {
        "key": "position",
        "label": "Placement",
        "type": "select",
        "defaultValue": "bottom-right",
        "options": [
          { "label": "Bottom Right", "value": "bottom-right" },
          { "label": "Bottom Left", "value": "bottom-left" },
          { "label": "Centered", "value": "center" }
        ]
      },
      { "key": "widthPt", "label": "Stamp Width", "type": "number", "defaultValue": 150, "min": 40, "max": 400, "unit": "pt" }
    ]
  },
  {
    "id": "pdf-redact",
    "studioId": "documents",
    "title": "Redact Sensitive Text",
    "description": "Permanently black out confidential lines without cloud leaks.",
    "badge": "Local Redact",
    "category": "remove",
    "wave": 1,
    "status": "live",
    "accepts": [".pdf"],
    "maxRecommendedMB": 150,
    "workerId": "pdf-advanced",
    "optionsSchema": [
      { "key": "pageRange", "label": "Target Pages", "type": "text", "defaultValue": "1", "placeholder": "e.g. 1, 3-4" },
      {
        "key": "rectMode",
        "label": "Redaction Mode",
        "type": "select",
        "defaultValue": "custom-box",
        "options": [
          { "label": "Black Out Box & Rasterise Page", "value": "custom-box" },
          { "label": "Black Out Entire Selected Pages", "value": "full-page" }
        ]
      },
      { "key": "xPct", "label": "Box X (% from Left)", "type": "number", "defaultValue": 10, "min": 0, "max": 100, "unit": "%" },
      { "key": "yPct", "label": "Box Y (% from Top)", "type": "number", "defaultValue": 20, "min": 0, "max": 100, "unit": "%" },
      { "key": "wPct", "label": "Box Width (%)", "type": "number", "defaultValue": 80, "min": 1, "max": 100, "unit": "%" },
      { "key": "hPct", "label": "Box Height (%)", "type": "number", "defaultValue": 15, "min": 1, "max": 100, "unit": "%" }
    ]
  },
  { "id": "pdf-watermark-add", "studioId": "documents", "title": "Add PDF Watermark", "description": "Stamp text or logo watermarks across selected PDF pages.", "badge": "Stamp Layer", "category": "edit", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 150, "workerId": "pdf-watermark-add" },
  { "id": "pdf-watermark-remove", "studioId": "documents", "title": "Remove PDF Watermark", "description": "Strip background stamp layers and watermark annotations.", "badge": "Layer Strip", "category": "remove", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 150, "workerId": "pdf-advanced" },
  { "id": "pdf-page-numbers", "studioId": "documents", "title": "Add Page Numbers", "description": "Insert clean page numbering or Bates stamps onto PDFs.", "badge": "Numbering", "category": "edit", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 150, "workerId": "pdf-page-numbers" },
  { "id": "pdf-crop", "studioId": "documents", "title": "Crop PDF Margins", "description": "Trim excess white margins uniformly across all pages.", "badge": "Trim Box", "category": "edit", "wave": 1, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 150, "workerId": "pdf-crop" },
  {
    "id": "pdf-edit",
    "studioId": "documents",
    "title": "Freeform Edit PDF",
    "description": "Add text boxes, highlights, shapes, and images anywhere.",
    "badge": "Canvas Editor",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".pdf", ".png", ".jpg", ".jpeg"],
    "maxRecommendedMB": 150,
    "multiple": true,
    "workerId": "pdf-advanced",
    "optionsSchema": [
      { "key": "pageNumber", "label": "Target Page", "type": "number", "defaultValue": 1, "min": 1, "max": 500 },
      { "key": "textContent", "label": "Text Annotation", "type": "text", "defaultValue": "Approved & Reviewed", "placeholder": "Enter annotation text" },
      { "key": "xPt", "label": "X Position (pt)", "type": "number", "defaultValue": 72, "min": 10, "max": 800 },
      { "key": "yPt", "label": "Y Position from Bottom (pt)", "type": "number", "defaultValue": 720, "min": 10, "max": 820 },
      { "key": "fontSize", "label": "Font Size", "type": "number", "defaultValue": 16, "min": 8, "max": 64, "unit": "pt" },
      { "key": "highlightBar", "label": "Add yellow highlight box behind text", "type": "toggle", "defaultValue": true }
    ]
  },
  {
    "id": "pdf-forms",
    "studioId": "documents",
    "title": "Fill & Flatten PDF Forms",
    "description": "Fill interactive AcroForms or flatten fields to lock edits.",
    "badge": "AcroForm",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".pdf"],
    "maxRecommendedMB": 150,
    "workerId": "pdf-advanced",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "AcroForm Operation",
        "type": "select",
        "defaultValue": "inspect",
        "options": [
          { "label": "Inspect Form Fields → JSON Schema", "value": "inspect" },
          { "label": "Fill Form Fields → Editable PDF", "value": "fill" },
          { "label": "Fill & Permanently Flatten Form", "value": "flatten" }
        ]
      },
      { "key": "fieldValues", "label": "Field Values (Name=Value; Check=true)", "type": "text", "defaultValue": "", "placeholder": "FullName=Alex Mercer; Agree=true" }
    ]
  },
  { "id": "pdf-repair", "studioId": "documents", "title": "Repair Corrupted PDF", "description": "Rebuild broken cross-reference tables and recover streams.", "badge": "XRef Rebuild", "category": "edit", "wave": 2, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 150, "workerId": "pdf-advanced" },
  { "id": "pdf-compare", "studioId": "documents", "title": "Compare Two PDFs", "description": "Highlight visual and text differences side-by-side.", "badge": "Visual Diff", "category": "extract", "wave": 2, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 150, "multiple": true, "workerId": "pdf-advanced" },
  {
    "id": "pdf-to-pdfa",
    "studioId": "documents",
    "title": "Convert PDF to PDF/A",
    "description": "Create archival-grade PDFs for universities and legal portals.",
    "badge": "ISO Archival",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".pdf"],
    "maxRecommendedMB": 150,
    "workerId": "pdf-advanced",
    "optionsSchema": [
      { "key": "docTitle", "label": "Archival Title", "type": "text", "defaultValue": "", "placeholder": "Defaults to filename" },
      { "key": "docAuthor", "label": "Author / Organization", "type": "text", "defaultValue": "Creative Tools User", "placeholder": "Author name" }
    ]
  },
  {
    "id": "excel-to-pdf",
    "studioId": "documents",
    "title": "Excel to PDF",
    "description": "Turn spreadsheets into clean, paginated landscape/portrait PDFs.",
    "badge": "XLSX → PDF",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".xlsx", ".xls", ".ods", ".csv"],
    "maxRecommendedMB": 80,
    "workerId": "office-ebook",
    "optionsSchema": [
      {
        "key": "orientation",
        "label": "Page Orientation",
        "type": "select",
        "defaultValue": "landscape",
        "options": [
          { "label": "Landscape (Best for Wide Tables)", "value": "landscape" },
          { "label": "Portrait", "value": "portrait" }
        ]
      }
    ]
  },
  { "id": "pdf-to-excel", "studioId": "documents", "title": "PDF Tables to Excel", "description": "Detect table grids in PDFs and export clean .xlsx sheets.", "badge": "PDF → XLSX", "category": "convert", "wave": 2, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 100, "workerId": "office-ebook" },
  { "id": "pptx-to-pdf", "studioId": "documents", "title": "PowerPoint to PDF", "description": "Convert slide decks (.pptx/.odp) into shareable PDFs.", "badge": "PPTX → PDF", "category": "convert", "wave": 2, "status": "live", "accepts": [".pptx", ".odp"], "maxRecommendedMB": 120, "workerId": "office-ebook" },
  {
    "id": "pdf-to-pptx",
    "studioId": "documents",
    "title": "PDF to PowerPoint",
    "description": "Reconstruct PDF pages into editable PowerPoint slides.",
    "badge": "PDF → PPTX",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".pdf"],
    "maxRecommendedMB": 120,
    "workerId": "office-ebook",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "Slide Conversion Mode",
        "type": "select",
        "defaultValue": "editable-text",
        "options": [
          { "label": "Editable Text Boxes", "value": "editable-text" },
          { "label": "High-Fidelity Slide Images", "value": "slide-images" }
        ]
      }
    ]
  },
  { "id": "pptx-extract-notes", "studioId": "documents", "title": "Extract Slide Notes", "description": "Pull all slide text and speaker notes into a study sheet.", "badge": "PPTX → MD", "category": "extract", "wave": 2, "status": "live", "accepts": [".pptx"], "maxRecommendedMB": 100, "workerId": "office-ebook" },
  { "id": "epub-to-pdf", "studioId": "documents", "title": "E-Book to PDF", "description": "Convert EPUB, MOBI, AZW3, or FB2 e-books into PDF.", "badge": "EPUB → PDF", "category": "convert", "wave": 2, "status": "live", "accepts": [".epub", ".fb2"], "maxRecommendedMB": 100, "workerId": "office-ebook" },
  { "id": "pdf-to-epub", "studioId": "documents", "title": "PDF to E-Book (EPUB)", "description": "Reflow PDF text for comfortable reading on Kindle or Kobo.", "badge": "PDF → EPUB", "category": "convert", "wave": 2, "status": "live", "accepts": [".pdf"], "maxRecommendedMB": 100, "workerId": "office-ebook" },
  { "id": "email-to-pdf", "studioId": "documents", "title": "Email (.eml/.msg) to PDF", "description": "Archive Outlook or standard emails into printable PDFs.", "badge": "EML/MSG → PDF", "category": "convert", "wave": 2, "status": "live", "accepts": [".eml", ".msg"], "maxRecommendedMB": 80, "workerId": "office-ebook" },
  { "id": "html-to-pdf", "studioId": "documents", "title": "HTML / MHTML to PDF", "description": "Turn saved web pages into clean, clutter-free documents.", "badge": "HTML → PDF", "category": "convert", "wave": 2, "status": "live", "accepts": [".html", ".htm", ".mhtml"], "maxRecommendedMB": 60, "workerId": "office-ebook" },
  { "id": "apple-pages-convert", "studioId": "documents", "title": "Apple iWork to PDF", "description": "Open and convert .pages, .numbers, and .key files on any OS.", "badge": "iWork → PDF", "category": "convert", "wave": 2, "status": "live", "accepts": [".pages", ".numbers", ".key"], "maxRecommendedMB": 100, "workerId": "office-ebook" },
  {
    "id": "scan-to-pdf",
    "studioId": "documents",
    "title": "Camera Scan & ID Merger",
    "description": "Capture notes via camera or merge front/back ID onto one page.",
    "badge": "Live Scan",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".jpg", ".jpeg", ".png", ".webp"],
    "maxRecommendedMB": 80,
    "multiple": true,
    "workerId": "pdf-advanced",
    "optionsSchema": [
      {
        "key": "layout",
        "label": "Page Layout",
        "type": "select",
        "defaultValue": "id-2up",
        "options": [
          { "label": "2-Up Front & Back ID Merger (Single A4)", "value": "id-2up" },
          { "label": "Full-Page Document Scans (1 per page)", "value": "pages" }
        ]
      },
      { "key": "enhanceScan", "label": "Boost document contrast & whiten shadows", "type": "toggle", "defaultValue": true }
    ]
  },
  {
    "id": "pdf-clean-utility",
    "studioId": "documents",
    "title": "Remove Blank Pages & Meta",
    "description": "Strip blank scans, hidden metadata, or invert to dark/greyscale.",
    "badge": "Ink Saver",
    "category": "remove",
    "wave": 2,
    "status": "live",
    "accepts": [".pdf"],
    "maxRecommendedMB": 150,
    "workerId": "pdf-advanced",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "Cleaning Utility",
        "type": "select",
        "defaultValue": "strip-blank",
        "options": [
          { "label": "Detect & Remove Blank Pages", "value": "strip-blank" },
          { "label": "Wipe Document Metadata & XMP", "value": "wipe-meta" },
          { "label": "Ink-Saver Greyscale Render", "value": "grayscale" },
          { "label": "Invert Dark-Mode Slides for Printing", "value": "invert-dark" }
        ]
      }
    ]
  },
  {
    "id": "pdf-ai-local",
    "studioId": "documents",
    "title": "Offline Translate & Summary",
    "description": "Translate or summarise documents locally via Browser AI or Transformers WebGPU.",
    "badge": "On-Device AI",
    "category": "extract",
    "wave": 3,
    "status": "live",
    "accepts": [".pdf", ".txt", ".md"],
    "maxRecommendedMB": 80,
    "requiresWebGPU": true,
    "workerId": "ai-ocr-nlp",
    "optionsSchema": [
      {
        "key": "task",
        "label": "AI Mode",
        "type": "select",
        "defaultValue": "summarize",
        "options": [
          { "label": "Summarize Key Points (.md)", "value": "summarize" },
          { "label": "Translate Document (.md)", "value": "translate" }
        ]
      },
      {
        "key": "sourceLang",
        "label": "Source Language (Translate)",
        "type": "select",
        "defaultValue": "en",
        "options": [
          { "label": "English", "value": "en" },
          { "label": "Spanish", "value": "es" },
          { "label": "French", "value": "fr" },
          { "label": "German", "value": "de" },
          { "label": "Hindi", "value": "hi" }
        ]
      },
      {
        "key": "targetLang",
        "label": "Target Language (Translate)",
        "type": "select",
        "defaultValue": "es",
        "options": [
          { "label": "Spanish (es)", "value": "es" },
          { "label": "French (fr)", "value": "fr" },
          { "label": "German (de)", "value": "de" },
          { "label": "Hindi (hi)", "value": "hi" },
          { "label": "English (en)", "value": "en" },
          { "label": "Japanese (ja)", "value": "ja" },
          { "label": "Chinese (zh)", "value": "zh" }
        ]
      },
      {
        "key": "device",
        "label": "Compute Backend",
        "type": "select",
        "defaultValue": "auto",
        "options": [
          { "label": "Auto (WebGPU with WASM Fallback)", "value": "auto" },
          { "label": "Force WASM CPU", "value": "wasm" }
        ]
      }
    ]
  },
  { "id": "img-compress", "studioId": "images", "title": "Compress Images", "description": "Shrink PNG, JPG, and WebP file weight up to 80% in browser RAM.", "badge": "OffscreenCanvas", "category": "edit", "wave": 1, "status": "live", "accepts": [".png", ".jpg", ".jpeg", ".webp"], "maxRecommendedMB": 150, "multiple": true, "workerId": "image-opt" },
  { "id": "img-convert", "studioId": "images", "title": "Convert Image Format", "description": "Swap seamlessly between PNG, JPG, WebP, AVIF, and HEIC.", "badge": "Universal", "category": "convert", "wave": 1, "status": "live", "accepts": [".png", ".jpg", ".jpeg", ".webp", ".avif", ".bmp"], "maxRecommendedMB": 150, "multiple": true, "workerId": "image-opt" },
  { "id": "img-resize", "studioId": "images", "title": "Bulk Resize Images", "description": "Resize single photos or batches to exact pixel width and height.", "badge": "Batch Scale", "category": "edit", "wave": 1, "status": "live", "accepts": [".png", ".jpg", ".jpeg", ".webp"], "maxRecommendedMB": 150, "multiple": true, "workerId": "img-resize" },
  { "id": "img-crop-rotate", "studioId": "images", "title": "Crop, Rotate & Flip", "description": "Trim framing or fix upside-down photos losslessly.", "badge": "Aspect Presets", "category": "edit", "wave": 1, "status": "live", "accepts": [".png", ".jpg", ".jpeg", ".webp"], "maxRecommendedMB": 120, "workerId": "img-crop-rotate" },
  {
    "id": "img-remove-bg",
    "studioId": "images",
    "title": "Remove Image Background",
    "description": "Instant local AI cutout for portraits and products via WebGPU.",
    "badge": "WebGPU AI",
    "category": "remove",
    "wave": 1,
    "status": "live",
    "accepts": [".png", ".jpg", ".jpeg", ".webp"],
    "maxRecommendedMB": 80,
    "requiresWebGPU": true,
    "workerId": "ai-vision-audio",
    "optionsSchema": [
      {
        "key": "model",
        "label": "Segmentation Model",
        "type": "select",
        "defaultValue": "Xenova/modnet",
        "options": [
          { "label": "MODNet Fast (~25 MB cache)", "value": "Xenova/modnet" },
          { "label": "BRIA RMBG 1.4 Studio (~170 MB cache)", "value": "briaai/RMBG-1.4" }
        ]
      },
      {
        "key": "device",
        "label": "Compute Backend",
        "type": "select",
        "defaultValue": "auto",
        "options": [
          { "label": "Auto (WebGPU with WASM Fallback)", "value": "auto" },
          { "label": "Force WASM CPU", "value": "wasm" }
        ]
      }
    ]
  },
  {
    "id": "img-remove-watermark",
    "studioId": "images",
    "title": "Remove Image Watermark",
    "description": "Brush over watermarks, dates, or objects to erase seamlessly.",
    "badge": "LaMa Inpaint",
    "category": "remove",
    "wave": 1,
    "status": "live",
    "accepts": [".png", ".jpg", ".jpeg", ".webp"],
    "maxRecommendedMB": 80,
    "requiresWebGPU": true,
    "workerId": "ai-vision-audio",
    "optionsSchema": [
      { "key": "smoothPasses", "label": "Blend & Diffusion Passes", "type": "range", "defaultValue": 16, "min": 4, "max": 32, "step": 2 }
    ]
  },
  { "id": "img-white-bg-signature", "studioId": "images", "title": "Transparent Signature Maker", "description": "1-click white background removal for scanned paper signatures.", "badge": "Alpha Cutout", "category": "remove", "wave": 1, "status": "live", "accepts": [".png", ".jpg", ".jpeg"], "maxRecommendedMB": 50, "workerId": "img-white-bg-signature" },
  { "id": "img-exam-photo", "studioId": "images", "title": "Exam & Visa Photo Resizer", "description": "Hit strict portal dimensions and 20 KB / 50 KB size limits.", "badge": "Exact KB Cap", "category": "edit", "wave": 1, "status": "live", "accepts": [".png", ".jpg", ".jpeg"], "maxRecommendedMB": 50, "workerId": "img-exam-photo" },
  {
    "id": "img-passport-sheet",
    "studioId": "images",
    "title": "Passport Photo Sheet",
    "description": "Replace background and tile 4–8 passport photos onto A4/4x6.",
    "badge": "Print Sheet",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".png", ".jpg", ".jpeg"],
    "maxRecommendedMB": 60,
    "workerId": "image-studio",
    "optionsSchema": [
      {
        "key": "sheetSize",
        "label": "Print Paper Size",
        "type": "select",
        "defaultValue": "a4",
        "options": [
          { "label": "A4 Print Sheet (2480×3508 px)", "value": "a4" },
          { "label": "4×6 Photo Card (1200×1800 px)", "value": "4x6" }
        ]
      },
      {
        "key": "photoAspect",
        "label": "Photo Standard",
        "type": "select",
        "defaultValue": "35x45",
        "options": [
          { "label": "35×45 mm (EU / India / UK)", "value": "35x45" },
          { "label": "2×2 inch (US Visa)", "value": "2x2" }
        ]
      },
      {
        "key": "photoCount",
        "label": "Photos Per Sheet",
        "type": "select",
        "defaultValue": "8",
        "options": [
          { "label": "8 Photos", "value": "8" },
          { "label": "6 Photos", "value": "6" },
          { "label": "4 Photos", "value": "4" }
        ]
      },
      {
        "key": "bgColor",
        "label": "Backdrop Colour",
        "type": "select",
        "defaultValue": "#FFFFFF",
        "options": [
          { "label": "Pure White (#FFFFFF)", "value": "#FFFFFF" },
          { "label": "Soft Blue Studio (#E0F2FE)", "value": "#E0F2FE" },
          { "label": "Keep Original Backdrop", "value": "keep" }
        ]
      }
    ]
  },
  { "id": "img-exif-strip", "studioId": "images", "title": "Strip EXIF Privacy Data", "description": "Wipe GPS location, camera serials, and timestamps before sharing.", "badge": "EXIF Wipe", "category": "remove", "wave": 1, "status": "live", "accepts": [".jpg", ".jpeg", ".png", ".webp"], "maxRecommendedMB": 150, "multiple": true, "workerId": "img-exif-strip" },
  {
    "id": "img-exif-view",
    "studioId": "images",
    "title": "Inspect & Edit EXIF",
    "description": "View camera settings, shutter speed, and update copyright tags.",
    "badge": "EXIF/IPTC",
    "category": "extract",
    "wave": 2,
    "status": "live",
    "accepts": [".jpg", ".jpeg", ".tiff", ".webp", ".png"],
    "maxRecommendedMB": 100,
    "workerId": "image-studio",
    "optionsSchema": [
      {
        "key": "outputMode",
        "label": "Operation Mode",
        "type": "select",
        "defaultValue": "report",
        "options": [
          { "label": "Inspect Full EXIF/IPTC/GPS Report (.json)", "value": "report" },
          { "label": "Write Artist & Copyright Tags → JPEG", "value": "patch-jpeg" }
        ]
      },
      { "key": "artist", "label": "Artist / Photographer (for Write mode)", "type": "text", "defaultValue": "", "placeholder": "e.g. Alex Mercer" },
      { "key": "copyright", "label": "Copyright Notice (for Write mode)", "type": "text", "defaultValue": "", "placeholder": "e.g. 2026 All Rights Reserved" }
    ]
  },
  {
    "id": "img-ocr",
    "studioId": "images",
    "title": "Extract Text from Image",
    "description": "Copy text out of screenshots, whiteboards, and receipts.",
    "badge": "OCR WASM",
    "category": "extract",
    "wave": 1,
    "status": "live",
    "accepts": [".png", ".jpg", ".jpeg", ".webp"],
    "maxRecommendedMB": 80,
    "multiple": true,
    "workerId": "ai-ocr-nlp",
    "optionsSchema": [
      {
        "key": "language",
        "label": "OCR Language",
        "type": "select",
        "defaultValue": "eng",
        "options": [
          { "label": "English (eng)", "value": "eng" },
          { "label": "Hindi (hin)", "value": "hin" },
          { "label": "Spanish (spa)", "value": "spa" },
          { "label": "French (fra)", "value": "fra" },
          { "label": "German (deu)", "value": "deu" },
          { "label": "Japanese (jpn)", "value": "jpn" }
        ]
      },
      {
        "key": "outputFormat",
        "label": "Output Format",
        "type": "select",
        "defaultValue": "txt",
        "options": [
          { "label": "Combined Plain Text (.txt)", "value": "txt" },
          { "label": "JSON with Confidence Scores", "value": "json" },
          { "label": "Batch TXT ZIP (multiple images)", "value": "zip-txt" }
        ]
      }
    ]
  },
  { "id": "img-watermark-add", "studioId": "images", "title": "Add Watermark to Images", "description": "Stamp logos or tiled text across photo batches with opacity.", "badge": "Batch Stamp", "category": "edit", "wave": 1, "status": "live", "accepts": [".png", ".jpg", ".jpeg", ".webp"], "maxRecommendedMB": 150, "multiple": true, "workerId": "img-watermark-add" },
  { "id": "img-privacy-blur", "studioId": "images", "title": "Blur Faces & Sensitive Info", "description": "Pixelate faces, number plates, or account numbers in screenshots.", "badge": "Privacy Brush", "category": "remove", "wave": 1, "status": "live", "accepts": [".png", ".jpg", ".jpeg", ".webp"], "maxRecommendedMB": 100, "workerId": "img-privacy-blur" },
  { "id": "img-svg-clean", "studioId": "images", "title": "Clean & Optimise SVG", "description": "Strip bloated editor tags and metadata for fast web loading.", "badge": "SVGO WASM", "category": "remove", "wave": 1, "status": "live", "accepts": [".svg"], "maxRecommendedMB": 40, "multiple": true, "workerId": "img-svg-clean" },
  {
    "id": "img-raster-to-svg",
    "studioId": "images",
    "title": "Trace Image to SVG",
    "description": "Convert PNG/JPG logos and sketches into editable vector paths.",
    "badge": "Vector Trace",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".png", ".jpg", ".jpeg", ".webp"],
    "maxRecommendedMB": 50,
    "workerId": "image-studio",
    "optionsSchema": [
      { "key": "colorCount", "label": "Palette Colors", "type": "range", "defaultValue": 6, "min": 2, "max": 16, "step": 1 },
      { "key": "skipBackground", "label": "Drop top-left background color", "type": "toggle", "defaultValue": true }
    ]
  },
  {
    "id": "img-upscale",
    "studioId": "images",
    "title": "AI Image Upscaler (2x/4x)",
    "description": "Sharpen low-res logos and old photos locally on your GPU.",
    "badge": "Real-ESRGAN",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".png", ".jpg", ".jpeg", ".webp"],
    "maxRecommendedMB": 60,
    "requiresWebGPU": true,
    "workerId": "ai-vision-audio",
    "optionsSchema": [
      {
        "key": "scale",
        "label": "Upscale Factor",
        "type": "select",
        "defaultValue": "2",
        "options": [
          { "label": "2x Super Resolution", "value": "2" },
          { "label": "4x Ultra Upscale", "value": "4" }
        ]
      },
      {
        "key": "engine",
        "label": "Upscale Engine",
        "type": "select",
        "defaultValue": "ai",
        "options": [
          { "label": "Swin2SR Neural AI (with CPU fallback)", "value": "ai" },
          { "label": "Instant Catmull-Rom + Unsharp (0 MB)", "value": "fast-bicubic" }
        ]
      },
      {
        "key": "device",
        "label": "Compute Backend",
        "type": "select",
        "defaultValue": "auto",
        "options": [
          { "label": "Auto (WebGPU with WASM Fallback)", "value": "auto" },
          { "label": "Force WASM CPU", "value": "wasm" }
        ]
      }
    ]
  },
  {
    "id": "img-raw-convert",
    "studioId": "images",
    "title": "Camera RAW to JPG/PNG",
    "description": "Convert Sony ARW, Canon CR2/CR3, Nikon NEF, and DNG locally.",
    "badge": "RAW Preview",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".arw", ".cr2", ".cr3", ".nef", ".dng"],
    "maxRecommendedMB": 200,
    "workerId": "image-studio",
    "optionsSchema": [
      {
        "key": "outputFormat",
        "label": "Output Image Format",
        "type": "select",
        "defaultValue": "image/jpeg",
        "options": [
          { "label": "JPEG (.jpg)", "value": "image/jpeg" },
          { "label": "PNG (.png)", "value": "image/png" },
          { "label": "WebP (.webp)", "value": "image/webp" }
        ]
      }
    ]
  },
  {
    "id": "img-gif-studio",
    "studioId": "images",
    "title": "GIF Maker & Optimiser",
    "description": "Build GIFs from images, split frames, reverse, or shrink weight.",
    "badge": "gifenc / gifuct",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".gif", ".png", ".jpg", ".webp"],
    "maxRecommendedMB": 100,
    "multiple": true,
    "workerId": "image-studio",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "GIF Operation",
        "type": "select",
        "defaultValue": "create",
        "options": [
          { "label": "Build Animated GIF from Images", "value": "create" },
          { "label": "Split GIF Frames → PNG ZIP", "value": "split" },
          { "label": "Reverse Animated GIF", "value": "reverse" },
          { "label": "Optimise / Shrink GIF Palette", "value": "optimize" }
        ]
      },
      { "key": "delayMs", "label": "Frame Delay (Create mode)", "type": "number", "defaultValue": 300, "min": 20, "max": 3000, "step": 20, "unit": "ms" },
      {
        "key": "maxColors",
        "label": "Max Palette Colors (Optimise)",
        "type": "select",
        "defaultValue": "96",
        "options": [
          { "label": "256 Colors (Full)", "value": "256" },
          { "label": "128 Colors (Crisp)", "value": "128" },
          { "label": "96 Colors (Balanced)", "value": "96" },
          { "label": "64 Colors (Compact)", "value": "64" }
        ]
      },
      { "key": "dropFrames", "label": "Drop every 2nd frame (Optimise)", "type": "toggle", "defaultValue": false }
    ]
  },
  { "id": "img-favicon-pack", "studioId": "images", "title": "Favicon & App Icon Pack", "description": "Generate .ico, .icns, and manifest icon packs from one image.", "badge": "ICO + Manifest", "category": "convert", "wave": 2, "status": "live", "accepts": [".png", ".svg", ".jpg", ".webp"], "maxRecommendedMB": 40, "workerId": "image-studio" },
  {
    "id": "img-collage-grid",
    "studioId": "images",
    "title": "Collage & Carousel Splitter",
    "description": "Stitch screenshots together or split panoramas into swipe tiles.",
    "badge": "Grid / Stitch",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".png", ".jpg", ".jpeg", ".webp"],
    "maxRecommendedMB": 120,
    "multiple": true,
    "workerId": "image-studio",
    "optionsSchema": [
      {
        "key": "layout",
        "label": "Layout / Split Mode",
        "type": "select",
        "defaultValue": "stitch-vertical",
        "options": [
          { "label": "Stitch Vertically (Screenshot Stack)", "value": "stitch-vertical" },
          { "label": "Stitch Horizontally (Side-by-Side)", "value": "stitch-horizontal" },
          { "label": "Split Panorama → 1:1 Carousel ZIP", "value": "carousel-1x1" },
          { "label": "Split Panorama → 4:5 Portrait ZIP", "value": "carousel-4x5" }
        ]
      },
      { "key": "gapPx", "label": "Gap Spacing (Stitch)", "type": "number", "defaultValue": 12, "min": 0, "max": 120, "step": 2, "unit": "px" }
    ]
  },
  {
    "id": "img-base64",
    "studioId": "images",
    "title": "Image to Base64 / Data URI",
    "description": "Encode images into inline CSS/HTML strings or decode back.",
    "badge": "Base64 URI",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".png", ".jpg", ".svg", ".webp"],
    "maxRecommendedMB": 30,
    "workerId": "image-studio",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "Mode",
        "type": "select",
        "defaultValue": "encode",
        "options": [
          { "label": "Encode Image → Base64 Data URI (.txt)", "value": "encode" },
          { "label": "Decode Pasted Base64 → Image File", "value": "decode" }
        ]
      },
      { "key": "base64Input", "label": "Base64 / Data URI Input (for Decode)", "type": "text", "defaultValue": "", "placeholder": "Paste data:image/png;base64,... or raw base64" }
    ]
  },
  {
    "id": "img-dicom-convert",
    "studioId": "images",
    "title": "Medical DICOM to PNG",
    "description": "View X-rays/MRIs (.dcm), anonymise headers, and export PNGs.",
    "badge": "DICOM Local",
    "category": "convert",
    "wave": 3,
    "status": "live",
    "accepts": [".dcm"],
    "maxRecommendedMB": 150,
    "workerId": "image-studio",
    "optionsSchema": [
      { "key": "includeAnonJson", "label": "Include anonymized metadata JSON in ZIP", "type": "toggle", "defaultValue": false }
    ]
  },
  {
    "id": "video-compress",
    "studioId": "video",
    "title": "Compress Video",
    "description": "Shrink large phone clips to fit WhatsApp, Discord, or email.",
    "badge": "FFmpeg.wasm",
    "category": "edit",
    "wave": 1,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm", ".mkv"],
    "maxRecommendedMB": 500,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "crf",
        "label": "Compression Strength",
        "type": "select",
        "defaultValue": "28",
        "options": [
          { "label": "High Compression (CRF 28 — WhatsApp/Email)", "value": "28" },
          { "label": "Balanced Quality (CRF 22)", "value": "22" },
          { "label": "Maximum Shrink (CRF 32)", "value": "32" }
        ]
      },
      {
        "key": "maxHeight",
        "label": "Target Resolution Cap",
        "type": "select",
        "defaultValue": "",
        "options": [
          { "label": "Keep Original Resolution", "value": "" },
          { "label": "Downscale to 1080p", "value": "1080" },
          { "label": "Downscale to 720p", "value": "720" },
          { "label": "Downscale to 480p", "value": "480" }
        ]
      }
    ]
  },
  {
    "id": "video-extract-audio",
    "studioId": "video",
    "title": "Extract Audio from Video",
    "description": "Strip clean MP3, WAV, or AAC audio tracks in seconds.",
    "badge": "Video → Audio",
    "category": "extract",
    "wave": 1,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm", ".mkv"],
    "maxRecommendedMB": 500,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "audioFormat",
        "label": "Output Audio Format",
        "type": "select",
        "defaultValue": "mp3",
        "options": [
          { "label": "MP3 (High Quality)", "value": "mp3" },
          { "label": "WAV (Uncompressed PCM)", "value": "wav" },
          { "label": "M4A / AAC (192 kbps)", "value": "m4a" },
          { "label": "FLAC (Lossless)", "value": "flac" }
        ]
      }
    ]
  },
  {
    "id": "video-remux",
    "studioId": "video",
    "title": "Lossless MKV/MOV to MP4",
    "description": "Swap video containers in 2 seconds with zero re-encoding loss.",
    "badge": "Zero-Loss Mux",
    "category": "convert",
    "wave": 1,
    "status": "live",
    "accepts": [".mkv", ".mov", ".avi", ".flv", ".ts", ".webm"],
    "maxRecommendedMB": 600,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "targetContainer",
        "label": "Target Container",
        "type": "select",
        "defaultValue": "mp4",
        "options": [
          { "label": "MP4 (.mp4)", "value": "mp4" },
          { "label": "Matroska (.mkv)", "value": "mkv" },
          { "label": "QuickTime (.mov)", "value": "mov" }
        ]
      }
    ]
  },
  {
    "id": "video-trim",
    "studioId": "video",
    "title": "Trim & Cut Video",
    "description": "Millisecond start/end clipping with fast keyframe copy.",
    "badge": "Fast Cut",
    "category": "edit",
    "wave": 1,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm"],
    "maxRecommendedMB": 500,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      { "key": "startTime", "label": "Start Time (HH:MM:SS)", "type": "text", "defaultValue": "00:00:00", "placeholder": "00:00:05" },
      { "key": "endTime", "label": "End Time (HH:MM:SS)", "type": "text", "defaultValue": "00:00:15", "placeholder": "Leave blank for end" },
      { "key": "fastCopy", "label": "Fast keyframe stream copy (instant)", "type": "toggle", "defaultValue": true }
    ]
  },
  {
    "id": "video-to-gif",
    "studioId": "video",
    "title": "Video to Animated GIF",
    "description": "Turn short clips into smooth 30/60fps GIFs with dithering.",
    "badge": "MP4 → GIF",
    "category": "convert",
    "wave": 1,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm"],
    "maxRecommendedMB": 200,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "fps",
        "label": "GIF Frame Rate",
        "type": "select",
        "defaultValue": "15",
        "options": [
          { "label": "12 fps (Compact)", "value": "12" },
          { "label": "15 fps (Balanced)", "value": "15" },
          { "label": "24 fps (Smooth)", "value": "24" }
        ]
      },
      {
        "key": "width",
        "label": "Width Scale",
        "type": "select",
        "defaultValue": "480",
        "options": [
          { "label": "480 px Wide", "value": "480" },
          { "label": "640 px Wide", "value": "640" },
          { "label": "320 px Compact", "value": "320" },
          { "label": "Original Width", "value": "-1" }
        ]
      }
    ]
  },
  {
    "id": "video-remove-watermark-static",
    "studioId": "video",
    "title": "Remove Static Watermark",
    "description": "Erase fixed corner logos or date stamps via pixel interpolation.",
    "badge": "Delogo Filter",
    "category": "remove",
    "wave": 1,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm"],
    "maxRecommendedMB": 400,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      { "key": "x", "label": "Box X Offset", "type": "number", "defaultValue": 20, "min": 0, "max": 3840, "unit": "px" },
      { "key": "y", "label": "Box Y Offset", "type": "number", "defaultValue": 20, "min": 0, "max": 2160, "unit": "px" },
      { "key": "w", "label": "Box Width", "type": "number", "defaultValue": 160, "min": 4, "max": 1920, "unit": "px" },
      { "key": "h", "label": "Box Height", "type": "number", "defaultValue": 50, "min": 4, "max": 1080, "unit": "px" }
    ]
  },
  {
    "id": "video-remove-watermark-track",
    "studioId": "video",
    "title": "Track & Erase Moving Object",
    "description": "Lock onto a moving watermark and inpaint every frame locally.",
    "badge": "Track + Inpaint",
    "category": "remove",
    "wave": 3,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm"],
    "maxRecommendedMB": 250,
    "requiresCOI": true,
    "requiresWebGPU": true,
    "workerId": "client-video-track",
    "optionsSchema": [
      { "key": "fps", "label": "Processing Frame Rate", "type": "range", "defaultValue": 12, "min": 6, "max": 24, "step": 2, "unit": "fps" },
      { "key": "maxSeconds", "label": "Clip Length Cap (RAM Guard)", "type": "range", "defaultValue": 12, "min": 3, "max": 25, "step": 1, "unit": "sec" },
      { "key": "searchRadius", "label": "Optical Track Search Window", "type": "range", "defaultValue": 32, "min": 16, "max": 64, "step": 4, "unit": "px" }
    ]
  },
  {
    "id": "video-to-text",
    "studioId": "video",
    "title": "Video to Text & Subtitles",
    "description": "Transcribe spoken video into clean .txt or .srt offline.",
    "badge": "Whisper Local",
    "category": "extract",
    "wave": 2,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm", ".mkv"],
    "maxRecommendedMB": 400,
    "requiresCOI": true,
    "requiresWebGPU": true,
    "workerId": "ai-vision-audio",
    "optionsSchema": [
      {
        "key": "outputFormat",
        "label": "Output Format",
        "type": "select",
        "defaultValue": "srt",
        "options": [
          { "label": "SubRip Subtitles (.srt)", "value": "srt" },
          { "label": "WebVTT Subtitles (.vtt)", "value": "vtt" },
          { "label": "Plain Transcript (.txt)", "value": "txt" }
        ]
      },
      {
        "key": "modelSize",
        "label": "Whisper Model",
        "type": "select",
        "defaultValue": "Xenova/whisper-tiny",
        "options": [
          { "label": "Whisper Tiny Multilingual (~45 MB)", "value": "Xenova/whisper-tiny" },
          { "label": "Whisper Base Multilingual (~85 MB)", "value": "Xenova/whisper-base" }
        ]
      },
      {
        "key": "language",
        "label": "Spoken Language",
        "type": "select",
        "defaultValue": "auto",
        "options": [
          { "label": "Auto-Detect", "value": "auto" },
          { "label": "English", "value": "en" },
          { "label": "Hindi", "value": "hi" },
          { "label": "Spanish", "value": "es" },
          { "label": "French", "value": "fr" },
          { "label": "German", "value": "de" }
        ]
      },
      {
        "key": "device",
        "label": "Compute Backend",
        "type": "select",
        "defaultValue": "auto",
        "options": [
          { "label": "Auto (WebGPU with WASM Fallback)", "value": "auto" },
          { "label": "Force WASM CPU", "value": "wasm" }
        ]
      }
    ]
  },
  { "id": "video-burn-subs", "studioId": "video", "title": "Burn Subtitles onto Video", "description": "Hardcode .srt/.vtt captions onto clips with custom styling.", "badge": "Hardsub", "category": "edit", "wave": 2, "status": "live", "accepts": [".mp4", ".mov", ".webm", ".mkv", ".srt", ".vtt", ".ass"], "maxRecommendedMB": 400, "multiple": true, "requiresCOI": true, "workerId": "ffmpeg-engine" },
  {
    "id": "video-aspect-crop",
    "studioId": "video",
    "title": "Reframe 16:9 to 9:16 / 1:1",
    "description": "Crop horizontal videos for Reels, Shorts, and square feeds.",
    "badge": "Social Ratio",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm"],
    "maxRecommendedMB": 400,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "aspectRatio",
        "label": "Target Aspect Ratio",
        "type": "select",
        "defaultValue": "9:16",
        "options": [
          { "label": "9:16 Vertical (Reels / Shorts / TikTok)", "value": "9:16" },
          { "label": "1:1 Square Feed", "value": "1:1" },
          { "label": "4:5 Portrait Feed", "value": "4:5" },
          { "label": "16:9 Widescreen", "value": "16:9" }
        ]
      }
    ]
  },
  {
    "id": "video-resize-res",
    "studioId": "video",
    "title": "Downscale Video Resolution",
    "description": "Scale heavy 4K clips down to crisp 1080p, 720p, or 480p.",
    "badge": "4K → 1080p",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm"],
    "maxRecommendedMB": 500,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "targetHeight",
        "label": "Target Resolution",
        "type": "select",
        "defaultValue": "1080",
        "options": [
          { "label": "1080p Full HD", "value": "1080" },
          { "label": "720p HD", "value": "720" },
          { "label": "480p SD", "value": "480" },
          { "label": "360p Compact", "value": "360" }
        ]
      }
    ]
  },
  {
    "id": "video-add-audio",
    "studioId": "video",
    "title": "Add Music or Voiceover",
    "description": "Mix or replace a video's audio track with volume balance.",
    "badge": "Audio Mix",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm", ".mkv", ".mp3", ".wav", ".m4a", ".aac", ".ogg"],
    "maxRecommendedMB": 400,
    "multiple": true,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "Audio Mode",
        "type": "select",
        "defaultValue": "replace",
        "options": [
          { "label": "Replace Original Audio", "value": "replace" },
          { "label": "Mix Over Original Audio", "value": "mix" }
        ]
      },
      { "key": "audioVolume", "label": "Added Track Volume", "type": "range", "defaultValue": 100, "min": 10, "max": 200, "step": 5, "unit": "%" }
    ]
  },
  {
    "id": "video-add-watermark",
    "studioId": "video",
    "title": "Add Logo or Text Watermark",
    "description": "Overlay brand logos or corner captions onto video clips.",
    "badge": "Overlay",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm", ".png", ".jpg", ".webp"],
    "maxRecommendedMB": 400,
    "multiple": true,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      { "key": "watermarkText", "label": "Watermark Text (used if no PNG logo dropped)", "type": "text", "defaultValue": "Creative Tools", "placeholder": "Text watermark" },
      {
        "key": "position",
        "label": "Overlay Position",
        "type": "select",
        "defaultValue": "bottom-right",
        "options": [
          { "label": "Bottom Right", "value": "bottom-right" },
          { "label": "Top Left", "value": "top-left" },
          { "label": "Centered", "value": "center" }
        ]
      }
    ]
  },
  { "id": "video-mute", "studioId": "video", "title": "Mute Video Audio", "description": "Strip the audio stream instantly without touching video quality.", "badge": "Stream Drop", "category": "remove", "wave": 1, "status": "live", "accepts": [".mp4", ".mov", ".webm", ".mkv"], "maxRecommendedMB": 500, "requiresCOI": true, "workerId": "ffmpeg-engine" },
  {
    "id": "video-merge",
    "studioId": "video",
    "title": "Merge Video Clips",
    "description": "Join multiple clips sequentially into one seamless MP4.",
    "badge": "Concat",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm"],
    "maxRecommendedMB": 500,
    "multiple": true,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      { "key": "reencode", "label": "Normalize to 720p H.264 (for mismatched clip specs)", "type": "toggle", "defaultValue": false }
    ]
  },
  {
    "id": "video-split-chunks",
    "studioId": "video",
    "title": "Split Video by Time or MB",
    "description": "Auto-chop long videos into 30s status clips or 25 MB parts.",
    "badge": "Auto Segment",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm"],
    "maxRecommendedMB": 500,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      { "key": "segmentSeconds", "label": "Clip Segment Length", "type": "number", "defaultValue": 30, "min": 2, "max": 600, "step": 1, "unit": "sec" }
    ]
  },
  {
    "id": "video-rotate-flip",
    "studioId": "video",
    "title": "Rotate, Flip & Reverse",
    "description": "Fix sideways phone videos or create boomerang reverse loops.",
    "badge": "Transform",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm"],
    "maxRecommendedMB": 400,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "transform",
        "label": "Video Transform",
        "type": "select",
        "defaultValue": "rot90",
        "options": [
          { "label": "Rotate 90° Clockwise", "value": "rot90" },
          { "label": "Rotate 180°", "value": "rot180" },
          { "label": "Rotate 90° Counter-Clockwise", "value": "rot270" },
          { "label": "Flip Horizontally (Mirror)", "value": "hflip" },
          { "label": "Flip Vertically", "value": "vflip" },
          { "label": "Reverse Video + Audio", "value": "reverse" }
        ]
      }
    ]
  },
  {
    "id": "video-speed",
    "studioId": "video",
    "title": "Change Video Speed",
    "description": "Speed up timelapses or create smooth slow-motion clips.",
    "badge": "0.25x – 4x",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm"],
    "maxRecommendedMB": 400,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "speed",
        "label": "Playback Speed Multiplier",
        "type": "select",
        "defaultValue": "2",
        "options": [
          { "label": "0.25x Ultra Slow Motion", "value": "0.25" },
          { "label": "0.5x Slow Motion", "value": "0.5" },
          { "label": "1.5x Fast Playback", "value": "1.5" },
          { "label": "2x Timelapse", "value": "2" },
          { "label": "4x Hyperlapse", "value": "4" }
        ]
      }
    ]
  },
  {
    "id": "video-frame-grab",
    "studioId": "video",
    "title": "High-Res Frame Grabber",
    "description": "Extract razor-sharp PNG thumbnails from exact video frames.",
    "badge": "PNG Stills",
    "category": "extract",
    "wave": 1,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm"],
    "maxRecommendedMB": 500,
    "workerId": "client-media",
    "optionsSchema": [
      { "key": "timeSec", "label": "Capture Timestamp", "type": "number", "defaultValue": 1, "min": 0, "max": 7200, "step": 0.1, "unit": "sec" },
      {
        "key": "format",
        "label": "Image Format",
        "type": "select",
        "defaultValue": "png",
        "options": [
          { "label": "Lossless PNG (.png)", "value": "png" },
          { "label": "JPEG Still (.jpg)", "value": "jpeg" }
        ]
      }
    ]
  },
  {
    "id": "video-vfr-to-cfr",
    "studioId": "video",
    "title": "Fix Variable Frame Rate",
    "description": "Convert VFR phone/screen clips to CFR to stop timeline drift.",
    "badge": "VFR → CFR",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp4", ".mov", ".mkv"],
    "maxRecommendedMB": 400,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "fps",
        "label": "Constant Target FPS",
        "type": "select",
        "defaultValue": "30",
        "options": [
          { "label": "30 fps (Standard)", "value": "30" },
          { "label": "60 fps (High Frame Rate)", "value": "60" },
          { "label": "24 fps (Cinema)", "value": "24" }
        ]
      }
    ]
  },
  {
    "id": "video-audio-sync",
    "studioId": "video",
    "title": "Fix Audio/Video Delay",
    "description": "Shift out-of-sync audio forward or back by milliseconds.",
    "badge": "Offset Sync",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp4", ".mov", ".mkv"],
    "maxRecommendedMB": 500,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      { "key": "offsetMs", "label": "Audio Delay (+ delays / - advances)", "type": "number", "defaultValue": 250, "min": -10000, "max": 10000, "step": 50, "unit": "ms" }
    ]
  },
  {
    "id": "video-chroma-key",
    "studioId": "video",
    "title": "Remove Green Screen",
    "description": "Key out green/blue backdrops and export transparent WebM.",
    "badge": "Chroma Key",
    "category": "remove",
    "wave": 3,
    "status": "live",
    "accepts": [".mp4", ".mov", ".webm"],
    "maxRecommendedMB": 300,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "keyColor",
        "label": "Backdrop Color",
        "type": "select",
        "defaultValue": "0x00FF00",
        "options": [
          { "label": "Chroma Green (0x00FF00)", "value": "0x00FF00" },
          { "label": "Chroma Blue (0x0000FF)", "value": "0x0000FF" }
        ]
      },
      { "key": "similarity", "label": "Color Similarity", "type": "range", "defaultValue": 0.15, "min": 0.02, "max": 0.45, "step": 0.01 },
      { "key": "blend", "label": "Edge Feather Blend", "type": "range", "defaultValue": 0.08, "min": 0, "max": 0.3, "step": 0.01 }
    ]
  },
  { "id": "video-crop-bars", "studioId": "video", "title": "Auto-Crop Black Bars", "description": "Detect and remove letterbox or pillarbox bars automatically.", "badge": "CropDetect", "category": "remove", "wave": 2, "status": "live", "accepts": [".mp4", ".mov", ".mkv"], "maxRecommendedMB": 400, "requiresCOI": true, "workerId": "ffmpeg-engine" },
  { "id": "video-strip-meta", "studioId": "video", "title": "Strip Video Metadata", "description": "Remove phone model, GPS location, and capture date tags.", "badge": "Header Wipe", "category": "remove", "wave": 2, "status": "live", "accepts": [".mp4", ".mov", ".mkv"], "maxRecommendedMB": 500, "requiresCOI": true, "workerId": "ffmpeg-engine" },
  {
    "id": "video-screen-record",
    "studioId": "video",
    "title": "Local Screen & Cam Recorder",
    "description": "Record your screen or webcam locally and edit immediately.",
    "badge": "MediaRecorder",
    "category": "extract",
    "wave": 2,
    "status": "live",
    "accepts": [],
    "maxRecommendedMB": 500,
    "workerId": "client-media",
    "optionsSchema": [
      {
        "key": "source",
        "label": "Capture Source",
        "type": "select",
        "defaultValue": "screen",
        "options": [
          { "label": "Screen / Window / Tab (DisplayMedia)", "value": "screen" },
          { "label": "Webcam + Mic (UserMedia)", "value": "camera" }
        ]
      },
      { "key": "includeAudio", "label": "Capture system / microphone audio", "type": "toggle", "defaultValue": true },
      { "key": "durationLimitSec", "label": "Max Auto-Stop Duration", "type": "number", "defaultValue": 60, "min": 5, "max": 600, "step": 5, "unit": "sec" }
    ]
  },
  {
    "id": "audio-convert",
    "studioId": "audio",
    "title": "Convert Audio Format",
    "description": "Transcode between WAV, FLAC, MP3, AAC, OGG, M4A, and CAF.",
    "badge": "Universal Audio",
    "category": "convert",
    "wave": 1,
    "status": "live",
    "accepts": [".mp3", ".wav", ".flac", ".m4a", ".ogg", ".aac", ".caf"],
    "maxRecommendedMB": 300,
    "multiple": true,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "targetFormat",
        "label": "Target Audio Format",
        "type": "select",
        "defaultValue": "mp3",
        "options": [
          { "label": "MP3 (.mp3)", "value": "mp3" },
          { "label": "WAV PCM (.wav)", "value": "wav" },
          { "label": "FLAC Lossless (.flac)", "value": "flac" },
          { "label": "M4A / AAC (.m4a)", "value": "m4a" },
          { "label": "OGG Vorbis (.ogg)", "value": "ogg" },
          { "label": "AAC ADTS (.aac)", "value": "aac" },
          { "label": "Core Audio (.caf)", "value": "caf" }
        ]
      }
    ]
  },
  {
    "id": "audio-trim",
    "studioId": "audio",
    "title": "Visual Waveform Trimmer",
    "description": "Scrub waveforms to cut ringtones, intros, or clean clips.",
    "badge": "Web Audio",
    "category": "edit",
    "wave": 1,
    "status": "live",
    "accepts": [".mp3", ".wav", ".m4a", ".ogg", ".flac"],
    "maxRecommendedMB": 250,
    "workerId": "audio-dsp",
    "optionsSchema": [
      { "key": "startSec", "label": "Start Time", "type": "number", "defaultValue": 0, "min": 0, "max": 7200, "step": 0.5, "unit": "sec" },
      { "key": "endSec", "label": "End Time (0 = track end)", "type": "number", "defaultValue": 15, "min": 0, "max": 7200, "step": 0.5, "unit": "sec" }
    ]
  },
  {
    "id": "audio-to-text",
    "studioId": "audio",
    "title": "Audio to Text Transcript",
    "description": "Transcribe voice notes, lectures, and podcasts 100% offline.",
    "badge": "Whisper WASM",
    "category": "extract",
    "wave": 2,
    "status": "live",
    "accepts": [".mp3", ".wav", ".m4a", ".ogg", ".flac"],
    "maxRecommendedMB": 250,
    "requiresWebGPU": true,
    "workerId": "ai-vision-audio",
    "optionsSchema": [
      {
        "key": "outputFormat",
        "label": "Output Format",
        "type": "select",
        "defaultValue": "txt",
        "options": [
          { "label": "Plain Transcript (.txt)", "value": "txt" },
          { "label": "SubRip Subtitles (.srt)", "value": "srt" },
          { "label": "WebVTT Captions (.vtt)", "value": "vtt" }
        ]
      },
      {
        "key": "modelSize",
        "label": "Whisper Model",
        "type": "select",
        "defaultValue": "Xenova/whisper-tiny",
        "options": [
          { "label": "Whisper Tiny Multilingual (~45 MB)", "value": "Xenova/whisper-tiny" },
          { "label": "Whisper Base Multilingual (~85 MB)", "value": "Xenova/whisper-base" }
        ]
      },
      {
        "key": "language",
        "label": "Spoken Language",
        "type": "select",
        "defaultValue": "auto",
        "options": [
          { "label": "Auto-Detect", "value": "auto" },
          { "label": "English", "value": "en" },
          { "label": "Hindi", "value": "hi" },
          { "label": "Spanish", "value": "es" },
          { "label": "French", "value": "fr" },
          { "label": "German", "value": "de" }
        ]
      },
      {
        "key": "device",
        "label": "Compute Backend",
        "type": "select",
        "defaultValue": "auto",
        "options": [
          { "label": "Auto (WebGPU with WASM Fallback)", "value": "auto" },
          { "label": "Force WASM CPU", "value": "wasm" }
        ]
      }
    ]
  },
  {
    "id": "text-to-audio",
    "studioId": "audio",
    "title": "Text & Notes to Speech",
    "description": "Turn study notes or typed scripts into spoken WAV audio offline.",
    "badge": "Local TTS",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".txt", ".md"],
    "maxRecommendedMB": 20,
    "workerId": "ai-vision-audio",
    "optionsSchema": [
      {
        "key": "textInput",
        "label": "Or Type Script Directly",
        "type": "text",
        "defaultValue": "",
        "placeholder": "Paste text here if not uploading a .txt/.md file..."
      },
      {
        "key": "engine",
        "label": "Synthesis Engine",
        "type": "select",
        "defaultValue": "neural",
        "options": [
          { "label": "SpeechT5 Neural Voice (cached locally)", "value": "neural" },
          { "label": "Offline Formant Synth (0 MB Download)", "value": "offline-synth" }
        ]
      },
      { "key": "speechRate", "label": "Speech Cadence Rate", "type": "range", "defaultValue": 1.0, "min": 0.7, "max": 1.4, "step": 0.1 }
    ]
  },
  {
    "id": "audio-compress",
    "studioId": "audio",
    "title": "Compress Audio Size",
    "description": "Shrink large recordings to fit strict WhatsApp/email limits.",
    "badge": "Bitrate Tune",
    "category": "edit",
    "wave": 1,
    "status": "live",
    "accepts": [".wav", ".flac", ".mp3", ".m4a"],
    "maxRecommendedMB": 300,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "bitrate",
        "label": "Target Bitrate",
        "type": "select",
        "defaultValue": "128k",
        "options": [
          { "label": "128 kbps (Balanced)", "value": "128k" },
          { "label": "96 kbps (Compact Voice)", "value": "96k" },
          { "label": "64 kbps (Maximum Compression)", "value": "64k" }
        ]
      },
      {
        "key": "format",
        "label": "Output Codec",
        "type": "select",
        "defaultValue": "mp3",
        "options": [
          { "label": "MP3", "value": "mp3" },
          { "label": "M4A (AAC)", "value": "m4a" }
        ]
      }
    ]
  },
  {
    "id": "audio-merge",
    "studioId": "audio",
    "title": "Join Audio Tracks",
    "description": "Combine multiple voice clips or songs with smooth crossfades.",
    "badge": "Multi-Track",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp3", ".wav", ".m4a", ".ogg"],
    "maxRecommendedMB": 300,
    "multiple": true,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      { "key": "crossfadeSec", "label": "Crossfade Overlap", "type": "range", "defaultValue": 0, "min": 0, "max": 5, "step": 0.5, "unit": "sec" }
    ]
  },
  {
    "id": "audio-normalize-lufs",
    "studioId": "audio",
    "title": "Loudness Normaliser (LUFS)",
    "description": "Hit -14 LUFS (YouTube/Spotify) or -24 LUFS broadcast targets.",
    "badge": "-14 LUFS",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp3", ".wav", ".flac", ".m4a"],
    "maxRecommendedMB": 300,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "targetLufs",
        "label": "Target Integrated Loudness",
        "type": "select",
        "defaultValue": "-14",
        "options": [
          { "label": "-14 LUFS (YouTube / Spotify / Reels)", "value": "-14" },
          { "label": "-16 LUFS (Apple Podcasts)", "value": "-16" },
          { "label": "-23 LUFS (EBU R128 Broadcast)", "value": "-23" }
        ]
      }
    ]
  },
  {
    "id": "audio-noise-remove",
    "studioId": "audio",
    "title": "Remove Background Noise",
    "description": "Filter out constant fan hum, room hiss, and ambient buzz.",
    "badge": "De-Noise",
    "category": "remove",
    "wave": 2,
    "status": "live",
    "accepts": [".mp3", ".wav", ".m4a"],
    "maxRecommendedMB": 200,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "strength",
        "label": "Noise Reduction Floor",
        "type": "select",
        "defaultValue": "25",
        "options": [
          { "label": "Gentle (-12 dB)", "value": "12" },
          { "label": "Balanced (-25 dB)", "value": "25" },
          { "label": "Strong (-40 dB)", "value": "40" }
        ]
      }
    ]
  },
  {
    "id": "audio-remove-silence",
    "studioId": "audio",
    "title": "Auto-Remove Dead Air",
    "description": "Cut long pauses out of voiceovers and lectures in one click.",
    "badge": "Silence Strip",
    "category": "remove",
    "wave": 2,
    "status": "live",
    "accepts": [".mp3", ".wav", ".m4a"],
    "maxRecommendedMB": 250,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "silenceDb",
        "label": "Silence Threshold",
        "type": "select",
        "defaultValue": "-35",
        "options": [
          { "label": "-35 dB (Standard Voice)", "value": "-35" },
          { "label": "-45 dB (Sensitive / Quiet Room)", "value": "-45" },
          { "label": "-25 dB (Aggressive / Noisy Room)", "value": "-25" }
        ]
      },
      { "key": "minPauseSec", "label": "Min Pause to Cut", "type": "number", "defaultValue": 0.7, "min": 0.2, "max": 5, "step": 0.1, "unit": "sec" }
    ]
  },
  {
    "id": "audio-vocal-split",
    "studioId": "audio",
    "title": "Split Vocals & Music",
    "description": "Separate any song into clean vocal and instrumental stems.",
    "badge": "ONNX Stems",
    "category": "extract",
    "wave": 3,
    "status": "live",
    "accepts": [".mp3", ".wav", ".flac"],
    "maxRecommendedMB": 150,
    "requiresWebGPU": true,
    "workerId": "ai-vision-audio",
    "optionsSchema": [
      { "key": "isolationStrength", "label": "Center Vocal Isolation", "type": "range", "defaultValue": 0.85, "min": 0.5, "max": 1.0, "step": 0.05 }
    ]
  },
  {
    "id": "audio-sample-rate",
    "studioId": "audio",
    "title": "44.1kHz ↔ 48kHz Resampler",
    "description": "Prep music and voiceovers for drift-free video timelines.",
    "badge": "24-bit WAV",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".wav", ".mp3", ".flac", ".m4a"],
    "maxRecommendedMB": 300,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "sampleRate",
        "label": "Target Sample Rate",
        "type": "select",
        "defaultValue": "48000",
        "options": [
          { "label": "48 kHz (Video Standard)", "value": "48000" },
          { "label": "44.1 kHz (CD / Streaming)", "value": "44100" },
          { "label": "96 kHz (Hi-Res Studio)", "value": "96000" }
        ]
      },
      {
        "key": "bitDepth",
        "label": "PCM Bit Depth",
        "type": "select",
        "defaultValue": "pcm_s24le",
        "options": [
          { "label": "24-bit WAV", "value": "pcm_s24le" },
          { "label": "16-bit WAV", "value": "pcm_s16le" }
        ]
      }
    ]
  },
  { "id": "audio-channel-split", "studioId": "audio", "title": "Split Dual-Mono Channels", "description": "Separate Left/Right lapel mics into two centred mono tracks.", "badge": "L/R Split", "category": "extract", "wave": 2, "status": "live", "accepts": [".wav", ".mp3", ".m4a"], "maxRecommendedMB": 250, "requiresCOI": true, "workerId": "ffmpeg-engine" },
  {
    "id": "audio-mono-fix",
    "studioId": "audio",
    "title": "Fix One-Ear Audio",
    "description": "Centre single-channel mic recordings to play evenly in stereo.",
    "badge": "Mono → Stereo",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".wav", ".mp3", ".m4a"],
    "maxRecommendedMB": 250,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "sourceChannel",
        "label": "Active Mic Channel",
        "type": "select",
        "defaultValue": "left",
        "options": [
          { "label": "Left Channel → Both Ears", "value": "left" },
          { "label": "Right Channel → Both Ears", "value": "right" },
          { "label": "Center Downmix (L+R Mix)", "value": "downmix" }
        ]
      }
    ]
  },
  {
    "id": "audio-eq-bass",
    "studioId": "audio",
    "title": "Equaliser & Bass Booster",
    "description": "Shape vocals or boost bass with live multi-band Web Audio EQ.",
    "badge": "Biquad EQ",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp3", ".wav", ".m4a", ".ogg"],
    "maxRecommendedMB": 200,
    "workerId": "audio-dsp",
    "optionsSchema": [
      { "key": "lowGainDb", "label": "Low Bass (100 Hz)", "type": "range", "defaultValue": 6, "min": -12, "max": 12, "step": 1, "unit": "dB" },
      { "key": "midGainDb", "label": "Mid Presence (1 kHz)", "type": "range", "defaultValue": 0, "min": -12, "max": 12, "step": 1, "unit": "dB" },
      { "key": "highGainDb", "label": "High Clarity (8 kHz)", "type": "range", "defaultValue": 3, "min": -12, "max": 12, "step": 1, "unit": "dB" }
    ]
  },
  {
    "id": "audio-fade",
    "studioId": "audio",
    "title": "Fade In & Fade Out",
    "description": "Apply smooth volume ramps to start and end of any audio clip.",
    "badge": "Gain Ramp",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp3", ".wav", ".m4a", ".ogg"],
    "maxRecommendedMB": 200,
    "workerId": "audio-dsp",
    "optionsSchema": [
      { "key": "fadeInSec", "label": "Fade-In Duration", "type": "number", "defaultValue": 2, "min": 0, "max": 30, "step": 0.5, "unit": "sec" },
      { "key": "fadeOutSec", "label": "Fade-Out Duration", "type": "number", "defaultValue": 2, "min": 0, "max": 30, "step": 0.5, "unit": "sec" }
    ]
  },
  {
    "id": "audio-speed-pitch",
    "studioId": "audio",
    "title": "Change Speed & Pitch",
    "description": "Adjust playback tempo or shift musical key independently.",
    "badge": "Tempo / Key",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp3", ".wav", ".m4a"],
    "maxRecommendedMB": 200,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "tempo",
        "label": "Playback Tempo",
        "type": "select",
        "defaultValue": "1.0",
        "options": [
          { "label": "0.75x Slower", "value": "0.75" },
          { "label": "0.9x Slightly Slower", "value": "0.9" },
          { "label": "1.0x Original Tempo", "value": "1.0" },
          { "label": "1.15x Faster", "value": "1.15" },
          { "label": "1.25x Podcast Fast", "value": "1.25" },
          { "label": "1.5x Rapid", "value": "1.5" },
          { "label": "2.0x Double Speed", "value": "2.0" }
        ]
      },
      { "key": "semitones", "label": "Pitch Shift", "type": "range", "defaultValue": 0, "min": -12, "max": 12, "step": 1, "unit": "st" }
    ]
  },
  { "id": "audio-reverse", "studioId": "audio", "title": "Reverse Audio Clip", "description": "Flip audio buffers backwards for sound design and effects.", "badge": "Reverse", "category": "edit", "wave": 2, "status": "live", "accepts": [".mp3", ".wav", ".ogg", ".m4a"], "maxRecommendedMB": 150, "workerId": "audio-dsp" },
  {
    "id": "audio-censor-bleep",
    "studioId": "audio",
    "title": "Bleep / Censor Audio",
    "description": "Highlight any section on the waveform to mute or insert a beep.",
    "badge": "Censor Tool",
    "category": "remove",
    "wave": 2,
    "status": "live",
    "accepts": [".mp3", ".wav", ".m4a", ".ogg"],
    "maxRecommendedMB": 200,
    "workerId": "audio-dsp",
    "optionsSchema": [
      {
        "key": "censorMode",
        "label": "Censor Mode",
        "type": "select",
        "defaultValue": "bleep",
        "options": [
          { "label": "Insert 1 kHz Sine Bleep", "value": "bleep" },
          { "label": "Mute / Silence Segment", "value": "mute" }
        ]
      },
      { "key": "startSec", "label": "Segment Start", "type": "number", "defaultValue": 1, "min": 0, "max": 7200, "step": 0.1, "unit": "sec" },
      { "key": "endSec", "label": "Segment End", "type": "number", "defaultValue": 2.5, "min": 0, "max": 7200, "step": 0.1, "unit": "sec" },
      { "key": "toneHz", "label": "Bleep Frequency", "type": "number", "defaultValue": 1000, "min": 200, "max": 4000, "step": 50, "unit": "Hz" }
    ]
  },
  {
    "id": "audio-ringtone",
    "studioId": "audio",
    "title": "iPhone Ringtone (.m4r)",
    "description": "Cut a 30-second segment and export ready for iOS ringtones.",
    "badge": "MP3 → M4R",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".mp3", ".wav", ".m4a"],
    "maxRecommendedMB": 150,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      { "key": "startSec", "label": "Start Offset", "type": "number", "defaultValue": 0, "min": 0, "max": 3600, "step": 1, "unit": "sec" },
      { "key": "durationSec", "label": "Ringtone Duration", "type": "range", "defaultValue": 30, "min": 5, "max": 40, "step": 1, "unit": "sec" }
    ]
  },
  {
    "id": "audio-id3-meta",
    "studioId": "audio",
    "title": "Edit or Wipe ID3 Tags",
    "description": "Update track title/album art or strip all hidden audio tags.",
    "badge": "ID3 / Meta",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".mp3", ".flac", ".m4a", ".wav"],
    "maxRecommendedMB": 150,
    "workerId": "audio-dsp",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "ID3 Action",
        "type": "select",
        "defaultValue": "inspect",
        "options": [
          { "label": "Inspect Tags → JSON Report", "value": "inspect" },
          { "label": "Write Updated ID3v2 Tags (MP3)", "value": "write" },
          { "label": "Wipe All ID3v1/ID3v2 Tags (MP3)", "value": "strip" }
        ]
      },
      { "key": "title", "label": "Track Title (Write)", "type": "text", "defaultValue": "", "placeholder": "Track title" },
      { "key": "artist", "label": "Artist Name (Write)", "type": "text", "defaultValue": "", "placeholder": "Artist" },
      { "key": "album", "label": "Album (Write)", "type": "text", "defaultValue": "", "placeholder": "Album" },
      { "key": "year", "label": "Year (Write)", "type": "text", "defaultValue": "", "placeholder": "2026" }
    ]
  },
  { "id": "audio-bpm-key", "studioId": "audio", "title": "Detect BPM & Musical Key", "description": "Find exact tempo and key for DJ sets and beat-synced edits.", "badge": "DSP Chroma", "category": "extract", "wave": 3, "status": "live", "accepts": [".mp3", ".wav", ".flac", ".m4a", ".ogg"], "maxRecommendedMB": 150, "workerId": "audio-dsp" },
  {
    "id": "audio-to-video",
    "studioId": "audio",
    "title": "Audiogram Video Maker",
    "description": "Turn a podcast or voice clip into a waveform video for Reels.",
    "badge": "MP3 → MP4",
    "category": "convert",
    "wave": 3,
    "status": "live",
    "accepts": [".mp3", ".wav", ".m4a"],
    "maxRecommendedMB": 150,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "resolution",
        "label": "Video Aspect / Size",
        "type": "select",
        "defaultValue": "1080x1920",
        "options": [
          { "label": "9:16 Vertical (1080×1920)", "value": "1080x1920" },
          { "label": "16:9 Landscape (1920×1080)", "value": "1920x1080" },
          { "label": "1:1 Square (1080×1080)", "value": "1080x1080" }
        ]
      },
      {
        "key": "waveColor",
        "label": "Waveform Color",
        "type": "select",
        "defaultValue": "#38BDF8",
        "options": [
          { "label": "Cyan Glow", "value": "#38BDF8" },
          { "label": "Violet Pulse", "value": "#A855F7" },
          { "label": "Amber Gold", "value": "#F59E0B" }
        ]
      },
      {
        "key": "bgColor",
        "label": "Backdrop Color",
        "type": "select",
        "defaultValue": "#0F172A",
        "options": [
          { "label": "Deep Slate", "value": "#0F172A" },
          { "label": "Pure Black", "value": "#000000" }
        ]
      }
    ]
  },
  { "id": "psd-extract-layers", "studioId": "design", "title": "Extract PSD Layers", "description": "Unpack every Photoshop layer into transparent PNGs in a ZIP.", "badge": ".psd → PNG ZIP", "category": "extract", "wave": 1, "status": "live", "accepts": [".psd"], "maxRecommendedMB": 300, "workerId": "psd-extract" },
  { "id": "psd-to-image", "studioId": "design", "title": "Flatten PSD to PNG / WebP", "description": "Export complex Photoshop documents without Creative Cloud.", "badge": "PSD → WebP", "category": "convert", "wave": 1, "status": "live", "accepts": [".psd"], "maxRecommendedMB": 300, "workerId": "psd-to-image" },
  { "id": "ai-to-svg", "studioId": "design", "title": "Illustrator (.ai) to SVG", "description": "Extract clean vector curves from .ai files into SVG or PDF.", "badge": "AI → SVG", "category": "convert", "wave": 1, "status": "live", "accepts": [".ai"], "maxRecommendedMB": 150, "workerId": "ai-to-svg" },
  { "id": "eps-to-svg", "studioId": "design", "title": "Convert Legacy EPS Vector", "description": "Modernise .eps files into web-ready SVG or high-res PNG.", "badge": "EPS → SVG", "category": "convert", "wave": 2, "status": "live", "accepts": [".eps"], "maxRecommendedMB": 120, "workerId": "design-font" },
  { "id": "indesign-inspect", "studioId": "design", "title": "Inspect InDesign Layouts", "description": "Extract embedded high-res previews from .indd and .idml.", "badge": "INDD / IDML", "category": "extract", "wave": 2, "status": "live", "accepts": [".indd", ".idml"], "maxRecommendedMB": 200, "workerId": "design-font" },
  { "id": "corel-sketch-preview", "studioId": "design", "title": "Preview Corel, Sketch & XCF", "description": "Open .cdr, .sketch, .xcf, .fig, and Affinity files in browser.", "badge": "Multi-Studio", "category": "extract", "wave": 2, "status": "live", "accepts": [".cdr", ".sketch", ".xcf", ".fig"], "maxRecommendedMB": 200, "workerId": "design-font" },
  {
    "id": "font-convert",
    "studioId": "design",
    "title": "Convert Web Fonts (WOFF2)",
    "description": "Convert .ttf and .otf font files to ultra-light .woff2.",
    "badge": "TTF → WOFF2",
    "category": "convert",
    "wave": 1,
    "status": "live",
    "accepts": [".ttf", ".otf", ".woff", ".woff2"],
    "maxRecommendedMB": 40,
    "multiple": true,
    "workerId": "design-font",
    "optionsSchema": [
      {
        "key": "targetFormat",
        "label": "Output Font Format",
        "type": "select",
        "defaultValue": "woff2",
        "options": [
          { "label": "WOFF2 (.woff2)", "value": "woff2" },
          { "label": "WOFF 1.0 (.woff)", "value": "woff" },
          { "label": "TrueType (.ttf)", "value": "ttf" },
          { "label": "OpenType (.otf)", "value": "otf" }
        ]
      }
    ]
  },
  {
    "id": "font-subset",
    "studioId": "design",
    "title": "Subset Font Characters",
    "description": "Strip unused glyphs to shrink web font weights by up to 90%.",
    "badge": "Glyph Trim",
    "category": "remove",
    "wave": 2,
    "status": "live",
    "accepts": [".ttf", ".otf", ".woff", ".woff2"],
    "maxRecommendedMB": 40,
    "workerId": "design-font",
    "optionsSchema": [
      {
        "key": "preset",
        "label": "Character Preset",
        "type": "select",
        "defaultValue": "latin-basic",
        "options": [
          { "label": "Basic Latin + Digits & Punctuation", "value": "latin-basic" },
          { "label": "Digits & Currency Only (0-9)", "value": "digits" }
        ]
      },
      { "key": "subsetText", "label": "Or Exact Custom Characters", "type": "text", "defaultValue": "", "placeholder": "e.g. CREATIVE TOOLS 2026" },
      {
        "key": "targetFormat",
        "label": "Output Format",
        "type": "select",
        "defaultValue": "woff2",
        "options": [
          { "label": "WOFF2 (.woff2)", "value": "woff2" },
          { "label": "TrueType (.ttf)", "value": "ttf" }
        ]
      }
    ]
  },
  {
    "id": "font-inspector",
    "studioId": "design",
    "title": "Inspect Glyphs & @font-face",
    "description": "Browse characters, test variable axes, and copy CSS snippets.",
    "badge": "Font Lab",
    "category": "extract",
    "wave": 2,
    "status": "live",
    "accepts": [".ttf", ".otf", ".woff", ".woff2"],
    "maxRecommendedMB": 40,
    "workerId": "design-font",
    "optionsSchema": [
      { "key": "sampleText", "label": "SVG Preview Sample Text", "type": "text", "defaultValue": "The quick brown fox jumps 0123456789", "placeholder": "Specimen preview text" }
    ]
  },
  { "id": "palette-extract", "studioId": "design", "title": "Extract Colour Palette", "description": "Pull dominant HEX, RGB, HSL, and Tailwind tokens from images.", "badge": "Color Tokens", "category": "extract", "wave": 1, "status": "live", "accepts": [".png", ".jpg", ".jpeg", ".webp"], "maxRecommendedMB": 80, "workerId": "palette-extract" },
  {
    "id": "swatch-convert",
    "studioId": "design",
    "title": "Convert Colour Swatches",
    "description": "Swap palettes between Adobe .ase/.aco, Procreate, and CSS.",
    "badge": "ASE ↔ CSS",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".ase", ".aco", ".gpl", ".swatches", ".css"],
    "maxRecommendedMB": 20,
    "workerId": "editor-text",
    "optionsSchema": [
      {
        "key": "targetFormat",
        "label": "Output Format",
        "type": "select",
        "defaultValue": "css",
        "options": [
          { "label": "CSS Custom Properties (.css)", "value": "css" },
          { "label": "GIMP Palette (.gpl)", "value": "gpl" },
          { "label": "Colour Tokens (.json)", "value": "json" }
        ]
      }
    ]
  },
  {
    "id": "print-cmyk-dpi",
    "studioId": "design",
    "title": "RGB ↔ CMYK & 300 DPI Prep",
    "description": "Prep designs for print with ICC profiles and bleed/crop marks.",
    "badge": "Print Ready",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".png", ".jpg", ".jpeg", ".pdf"],
    "maxRecommendedMB": 150,
    "workerId": "design-font",
    "optionsSchema": [
      {
        "key": "targetFormat",
        "label": "Print Output Format",
        "type": "select",
        "defaultValue": "png-300dpi",
        "options": [
          { "label": "300 DPI PNG (pHYs Header)", "value": "png-300dpi" },
          { "label": "300 DPI JPEG (JFIF Header)", "value": "jpg-300dpi" },
          { "label": "CMYK Press Sheet PDF", "value": "pdf-print" }
        ]
      },
      { "key": "addBleedMarks", "label": "Add 3mm bleed border + trim crop marks", "type": "toggle", "defaultValue": true }
    ]
  },
  {
    "id": "app-asset-slicer",
    "studioId": "design",
    "title": "iOS & Android Asset Slicer",
    "description": "Export @1x/@2x/@3x and Android drawable packs from one file.",
    "badge": "Mobile Pack",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".svg", ".png", ".jpg"],
    "maxRecommendedMB": 50,
    "workerId": "design-font",
    "optionsSchema": [
      { "key": "baseSizePx", "label": "Base @1x / mdpi Width", "type": "number", "defaultValue": 64, "min": 16, "max": 512, "unit": "px" }
    ]
  },
  {
    "id": "svg-recolor",
    "studioId": "design",
    "title": "Recolour & Rasterise SVG",
    "description": "Swap fill colours inside SVGs or render at exact 300 DPI.",
    "badge": "SVG Studio",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".svg"],
    "maxRecommendedMB": 30,
    "workerId": "design-font",
    "optionsSchema": [
      { "key": "targetColor", "label": "Target HEX Colour", "type": "text", "defaultValue": "#2563EB", "placeholder": "#2563EB" },
      { "key": "findColor", "label": "Only Replace Colour (blank = all)", "type": "text", "defaultValue": "", "placeholder": "Optional e.g. #000000" },
      {
        "key": "outputFormat",
        "label": "Export Format",
        "type": "select",
        "defaultValue": "svg",
        "options": [
          { "label": "Recoloured Vector SVG", "value": "svg" },
          { "label": "Rasterised 300 DPI PNG", "value": "png-300dpi" }
        ]
      }
    ]
  },
  {
    "id": "wcag-contrast-sim",
    "studioId": "design",
    "title": "Contrast & Vision Simulator",
    "description": "Check WCAG ratios and simulate colour-blindness on mockups.",
    "badge": "A11y Check",
    "category": "extract",
    "wave": 2,
    "status": "live",
    "accepts": [".png", ".jpg", ".webp"],
    "maxRecommendedMB": 60,
    "workerId": "design-font",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "Simulation / Audit Mode",
        "type": "select",
        "defaultValue": "protanopia",
        "options": [
          { "label": "Protanopia Vision Simulation → PNG", "value": "protanopia" },
          { "label": "Deuteranopia Vision Simulation → PNG", "value": "deuteranopia" },
          { "label": "Tritanopia Vision Simulation → PNG", "value": "tritanopia" },
          { "label": "WCAG AA/AAA Contrast Ratio Report → JSON", "value": "contrast-audit" }
        ]
      }
    ]
  },
  { "id": "ico-wmf-unpack", "studioId": "design", "title": "Unpack ICO & Convert WMF", "description": "Extract PNG layers from .ico/.icns or convert legacy .wmf/.emf.", "badge": "Icon / WMF", "category": "extract", "wave": 2, "status": "live", "accepts": [".ico", ".icns", ".wmf", ".emf"], "maxRecommendedMB": 30, "workerId": "design-font" },
  { "id": "subtitle-convert", "studioId": "editors", "title": "Convert Subtitle Formats", "description": "Swap between .srt, .vtt, .ass, .sbv, and editable .fcpxml.", "badge": "SRT ↔ VTT", "category": "convert", "wave": 1, "status": "live", "accepts": [".srt", ".vtt", ".ass", ".sbv"], "maxRecommendedMB": 20, "multiple": true, "workerId": "subtitle-convert" },
  { "id": "subtitle-shift", "studioId": "editors", "title": "Shift Subtitle Timestamps", "description": "Fix out-of-sync captions by shifting timecodes in milliseconds.", "badge": "+/- ms Sync", "category": "edit", "wave": 1, "status": "live", "accepts": [".srt", ".vtt", ".ass"], "maxRecommendedMB": 20, "workerId": "subtitle-shift" },
  {
    "id": "subtitle-fps-drift",
    "studioId": "editors",
    "title": "Fix Subtitle FPS & Drift",
    "description": "Convert 23.976/24/25/30fps timing or stretch progressive drift.",
    "badge": "2-Point Sync",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".srt", ".vtt", ".ass"],
    "maxRecommendedMB": 20,
    "workerId": "editor-text",
    "optionsSchema": [
      {
        "key": "sourceFps",
        "label": "Source Frame Rate",
        "type": "select",
        "defaultValue": "23.976",
        "options": [
          { "label": "23.976 fps (NTSC Film)", "value": "23.976" },
          { "label": "24 fps (Cinema)", "value": "24" },
          { "label": "25 fps (PAL)", "value": "25" },
          { "label": "29.97 fps (NTSC)", "value": "29.97" },
          { "label": "30 fps", "value": "30" }
        ]
      },
      {
        "key": "targetFps",
        "label": "Target Frame Rate",
        "type": "select",
        "defaultValue": "25",
        "options": [
          { "label": "25 fps (PAL)", "value": "25" },
          { "label": "23.976 fps (NTSC Film)", "value": "23.976" },
          { "label": "24 fps (Cinema)", "value": "24" },
          { "label": "29.97 fps (NTSC)", "value": "29.97" },
          { "label": "30 fps", "value": "30" }
        ]
      }
    ]
  },
  { "id": "subtitle-dual-merge", "studioId": "editors", "title": "Merge Dual Subtitles", "description": "Combine two languages (e.g. English + Hindi) into one track.", "badge": "Bilingual SRT", "category": "edit", "wave": 2, "status": "live", "accepts": [".srt", ".vtt", ".ass"], "maxRecommendedMB": 20, "multiple": true, "workerId": "editor-text" },
  {
    "id": "subtitle-translate",
    "studioId": "editors",
    "title": "Translate Subtitles Offline",
    "description": "Translate .srt/.vtt locally via Browser AI or Neural NMT while keeping timing.",
    "badge": "Local Translate",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".srt", ".vtt"],
    "maxRecommendedMB": 20,
    "workerId": "ai-ocr-nlp",
    "optionsSchema": [
      {
        "key": "sourceLang",
        "label": "Source Language",
        "type": "select",
        "defaultValue": "en",
        "options": [
          { "label": "English (en)", "value": "en" },
          { "label": "Spanish (es)", "value": "es" },
          { "label": "French (fr)", "value": "fr" },
          { "label": "German (de)", "value": "de" },
          { "label": "Hindi (hi)", "value": "hi" }
        ]
      },
      {
        "key": "targetLang",
        "label": "Target Language",
        "type": "select",
        "defaultValue": "es",
        "options": [
          { "label": "Spanish (es)", "value": "es" },
          { "label": "French (fr)", "value": "fr" },
          { "label": "German (de)", "value": "de" },
          { "label": "Hindi (hi)", "value": "hi" },
          { "label": "English (en)", "value": "en" },
          { "label": "Japanese (ja)", "value": "ja" },
          { "label": "Chinese (zh)", "value": "zh" },
          { "label": "Korean (ko)", "value": "ko" },
          { "label": "Portuguese (pt)", "value": "pt" },
          { "label": "Arabic (ar)", "value": "ar" }
        ]
      },
      {
        "key": "device",
        "label": "Compute Backend",
        "type": "select",
        "defaultValue": "auto",
        "options": [
          { "label": "Auto (WebGPU with WASM Fallback)", "value": "auto" },
          { "label": "Force WASM CPU", "value": "wasm" }
        ]
      }
    ]
  },
  { "id": "subtitle-clean-script", "studioId": "editors", "title": "Extract Clean Transcript", "description": "Strip timecodes, numbering, and HTML tags into a plain script.", "badge": "SRT → TXT", "category": "extract", "wave": 1, "status": "live", "accepts": [".srt", ".vtt", ".ass"], "maxRecommendedMB": 20, "workerId": "subtitle-clean-script" },
  {
    "id": "subtitle-extract-mkv",
    "studioId": "editors",
    "title": "Extract Soft Subs from MKV",
    "description": "Rip embedded .srt/.ass tracks out of MKV/MP4 instantaneously.",
    "badge": "Stream Rip",
    "category": "extract",
    "wave": 2,
    "status": "live",
    "accepts": [".mkv", ".mp4"],
    "maxRecommendedMB": 600,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      { "key": "trackIndex", "label": "Subtitle Track Index", "type": "number", "defaultValue": 0, "min": 0, "max": 10, "step": 1 },
      {
        "key": "subFormat",
        "label": "Output Subtitle Format",
        "type": "select",
        "defaultValue": "srt",
        "options": [
          { "label": "SubRip (.srt)", "value": "srt" },
          { "label": "ASS / SSA (.ass)", "value": "ass" },
          { "label": "WebVTT (.vtt)", "value": "vtt" }
        ]
      }
    ]
  },
  {
    "id": "mkv-strip-tracks",
    "studioId": "editors",
    "title": "Strip Extra Dubs & Subs",
    "description": "Drop unwanted audio/subtitle tracks losslessly to cut file size.",
    "badge": "Track Clean",
    "category": "remove",
    "wave": 2,
    "status": "live",
    "accepts": [".mkv", ".mp4"],
    "maxRecommendedMB": 600,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      { "key": "audioTrackIndex", "label": "Audio Track to Keep (0 = primary)", "type": "number", "defaultValue": 0, "min": 0, "max": 10, "step": 1 },
      { "key": "keepSubtitles", "label": "Preserve embedded subtitles", "type": "toggle", "defaultValue": false }
    ]
  },
  {
    "id": "timeline-convert",
    "studioId": "editors",
    "title": "Convert NLE Timelines",
    "description": "Interchange Premiere XML, FCPXML, EDL, and OpenTimelineIO.",
    "badge": "XML ↔ EDL",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".xml", ".fcpxml", ".edl", ".otio"],
    "maxRecommendedMB": 50,
    "workerId": "editor-text",
    "optionsSchema": [
      {
        "key": "targetFormat",
        "label": "Target Timeline Format",
        "type": "select",
        "defaultValue": "edl",
        "options": [
          { "label": "CMX 3600 EDL (.edl)", "value": "edl" },
          { "label": "Final Cut Pro XML (.fcpxml)", "value": "fcpxml" }
        ]
      }
    ]
  },
  {
    "id": "youtube-chapters",
    "studioId": "editors",
    "title": "Markers to YouTube Chapters",
    "description": "Extract timeline markers into copy-paste YouTube timestamps.",
    "badge": "EDL → Chapters",
    "category": "extract",
    "wave": 2,
    "status": "live",
    "accepts": [".edl", ".xml", ".fcpxml"],
    "maxRecommendedMB": 30,
    "workerId": "editor-text",
    "optionsSchema": [
      {
        "key": "fps",
        "label": "Timeline Frame Rate",
        "type": "select",
        "defaultValue": "24",
        "options": [
          { "label": "23.976 fps", "value": "23.976" },
          { "label": "24 fps", "value": "24" },
          { "label": "25 fps", "value": "25" },
          { "label": "29.97 fps", "value": "29.97" },
          { "label": "30 fps", "value": "30" }
        ]
      }
    ]
  },
  { "id": "shot-list-csv", "studioId": "editors", "title": "Timeline to Shot List CSV", "description": "Export clip names, timecodes, and durations into spreadsheets.", "badge": "Cue Sheet", "category": "extract", "wave": 2, "status": "live", "accepts": [".edl", ".xml", ".fcpxml"], "maxRecommendedMB": 30, "workerId": "editor-text" },
  { "id": "comments-to-markers", "studioId": "editors", "title": "Client Notes to NLE Markers", "description": "Turn review timestamp CSVs into Premiere/Resolve marker files.", "badge": "CSV → Markers", "category": "convert", "wave": 2, "status": "live", "accepts": [".csv"], "maxRecommendedMB": 20, "workerId": "editor-text" },
  {
    "id": "lut-convert",
    "studioId": "editors",
    "title": "Convert Colour LUTs",
    "description": "Swap between .cube, .3dl, .look, and HaldCLUT PNG files.",
    "badge": "CUBE ↔ 3DL",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".cube", ".3dl", ".look", ".png"],
    "maxRecommendedMB": 30,
    "workerId": "editor-text",
    "optionsSchema": [
      {
        "key": "targetFormat",
        "label": "Target LUT Format",
        "type": "select",
        "defaultValue": "cube",
        "options": [
          { "label": "Adobe / DaVinci (.cube)", "value": "cube" },
          { "label": "Autodesk 3D LUT (.3dl)", "value": "3dl" },
          { "label": "HaldCLUT Image (.png)", "value": "hald" }
        ]
      }
    ]
  },
  {
    "id": "lut-resize",
    "studioId": "editors",
    "title": "Resize LUT Grid (65→33pt)",
    "description": "Downsample heavy 65-point LUTs for camera monitors & mobile.",
    "badge": "33pt / 17pt",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".cube"],
    "maxRecommendedMB": 30,
    "workerId": "editor-text",
    "optionsSchema": [
      {
        "key": "targetSize",
        "label": "Target Grid Resolution",
        "type": "select",
        "defaultValue": "33",
        "options": [
          { "label": "33-Point Standard (33×33×33)", "value": "33" },
          { "label": "17-Point Lightweight (17×17×17)", "value": "17" }
        ]
      }
    ]
  },
  {
    "id": "lut-preview",
    "studioId": "editors",
    "title": "Before/After LUT Previewer",
    "description": "Test any .cube grade on a still frame without opening Resolve.",
    "badge": "3D LUT Split",
    "category": "extract",
    "wave": 2,
    "status": "live",
    "accepts": [".cube", ".png", ".jpg", ".jpeg", ".webp"],
    "maxRecommendedMB": 50,
    "multiple": true,
    "workerId": "image-studio",
    "optionsSchema": [
      {
        "key": "layout",
        "label": "Export Layout",
        "type": "select",
        "defaultValue": "side-by-side",
        "options": [
          { "label": "50/50 Before & After Split PNG", "value": "side-by-side" },
          { "label": "Full Graded Still PNG", "value": "graded-only" }
        ]
      },
      { "key": "intensity", "label": "LUT Grade Intensity", "type": "range", "defaultValue": 100, "min": 10, "max": 100, "step": 5, "unit": "%" }
    ]
  },
  { "id": "mediainfo-inspect", "studioId": "editors", "title": "MediaInfo Codec Inspector", "description": "Check exact bitrate, codec, HDR colour space, and VFR status.", "badge": "Container Parse", "category": "extract", "wave": 1, "status": "live", "accepts": [".mp4", ".mov", ".mkv", ".webm", ".wav", ".mp3", ".flac", ".m4a"], "maxRecommendedMB": 1000, "workerId": "audio-dsp" },
  {
    "id": "scene-cut-detect",
    "studioId": "editors",
    "title": "Auto Scene Cut Detector",
    "description": "Detect hard edits in a rendered video and export an EDL cut list.",
    "badge": "Video → EDL",
    "category": "extract",
    "wave": 3,
    "status": "live",
    "accepts": [".mp4", ".mov"],
    "maxRecommendedMB": 300,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      { "key": "threshold", "label": "Cut Detection Threshold", "type": "range", "defaultValue": 0.35, "min": 0.1, "max": 0.8, "step": 0.05 }
    ]
  },
  {
    "id": "timecode-proxy",
    "studioId": "editors",
    "title": "Burn Timecode & Proxies",
    "description": "Stamp review timecodes onto rough cuts or create 720p proxies.",
    "badge": "TC / Proxy",
    "category": "edit",
    "wave": 3,
    "status": "live",
    "accepts": [".mp4", ".mov"],
    "maxRecommendedMB": 400,
    "requiresCOI": true,
    "workerId": "ffmpeg-engine",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "Output Type",
        "type": "select",
        "defaultValue": "timecode",
        "options": [
          { "label": "720p Review Copy with Burned Timecode", "value": "timecode" },
          { "label": "720p All-Intra Edit Proxy", "value": "proxy" }
        ]
      },
      {
        "key": "fps",
        "label": "Timecode FPS",
        "type": "select",
        "defaultValue": "24",
        "options": [
          { "label": "24 fps", "value": "24" },
          { "label": "25 fps", "value": "25" },
          { "label": "30 fps", "value": "30" }
        ]
      }
    ]
  },
  {
    "id": "glb-draco-compress",
    "studioId": "3d",
    "title": "Compress 3D GLB (Draco)",
    "description": "Shrink 50 MB .glb models down to 3–5 MB for fast web loading.",
    "badge": "Meshopt / Weld",
    "category": "edit",
    "wave": 3,
    "status": "live",
    "accepts": [".glb"],
    "maxRecommendedMB": 200,
    "workerId": "three-3d",
    "optionsSchema": [
      {
        "key": "level",
        "label": "Meshopt Compression Level",
        "type": "select",
        "defaultValue": "high",
        "options": [
          { "label": "High Compression (Smallest Web GLB)", "value": "high" },
          { "label": "Medium Compression (Fast Decode)", "value": "medium" }
        ]
      }
    ]
  },
  { "id": "mesh-to-glb", "studioId": "3d", "title": "Convert OBJ / STL / FBX", "description": "Convert legacy .obj, .stl, .3mf, .fbx, or .ply to web .glb.", "badge": "3D → GLB", "category": "convert", "wave": 3, "status": "live", "accepts": [".obj", ".stl", ".3mf", ".fbx", ".dae", ".ply"], "maxRecommendedMB": 200, "workerId": "three-3d" },
  { "id": "glb-to-usdz", "studioId": "3d", "title": "GLB to Apple AR (USDZ)", "description": "Export iOS Quick Look .usdz models for mobile AR previews.", "badge": "GLB → USDZ", "category": "convert", "wave": 3, "status": "live", "accepts": [".glb", ".gltf", ".obj", ".stl"], "maxRecommendedMB": 150, "workerId": "three-3d" },
  {
    "id": "cad-step-convert",
    "studioId": "3d",
    "title": "Convert CAD STEP & DXF",
    "description": "Turn mechanical .step/.iges or 2D .dxf blueprints into GLB/SVG.",
    "badge": "CAD Parse",
    "category": "convert",
    "wave": 3,
    "status": "live",
    "accepts": [".step", ".stp", ".iges", ".dxf"],
    "maxRecommendedMB": 150,
    "workerId": "three-3d",
    "optionsSchema": [
      {
        "key": "targetFormat",
        "label": "DXF Output Format (STEP exports GLB)",
        "type": "select",
        "defaultValue": "svg",
        "options": [
          { "label": "2D Blueprint SVG (.svg)", "value": "svg" },
          { "label": "3D Line Mesh GLB (.glb)", "value": "glb" }
        ]
      }
    ]
  },
  { "id": "model-3d-inspect", "studioId": "3d", "title": "3D Scene & Wireframe Viewer", "description": "Inspect polygon counts, draw calls, textures, and wireframes.", "badge": "Three.js", "category": "extract", "wave": 3, "status": "live", "accepts": [".glb", ".gltf", ".obj", ".stl"], "maxRecommendedMB": 200, "workerId": "three-3d" },
  {
    "id": "glb-texture-opt",
    "studioId": "3d",
    "title": "Optimise GLB Textures",
    "description": "Downscale embedded 4K textures inside .glb to crisp 1K/2K WebP.",
    "badge": "glTF-Transform",
    "category": "edit",
    "wave": 3,
    "status": "live",
    "accepts": [".glb"],
    "maxRecommendedMB": 200,
    "workerId": "three-3d",
    "optionsSchema": [
      {
        "key": "maxResolution",
        "label": "Max Texture Dimension",
        "type": "select",
        "defaultValue": "1024",
        "options": [
          { "label": "1024 px (1K Web)", "value": "1024" },
          { "label": "2048 px (2K HD)", "value": "2048" },
          { "label": "512 px (Mobile)", "value": "512" }
        ]
      },
      { "key": "webpQuality", "label": "WebP Quality", "type": "range", "defaultValue": 85, "min": 40, "max": 100, "step": 5, "unit": "%" }
    ]
  },
  {
    "id": "glb-texture-extract",
    "studioId": "3d",
    "title": "Extract & Swap GLB Maps",
    "description": "Unpack albedo, normal, and roughness maps into a ZIP.",
    "badge": "PBR Extract",
    "category": "extract",
    "wave": 3,
    "status": "live",
    "accepts": [".glb", ".png", ".jpg", ".webp"],
    "maxRecommendedMB": 200,
    "multiple": true,
    "workerId": "three-3d",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "Operation",
        "type": "select",
        "defaultValue": "extract",
        "options": [
          { "label": "Extract All Embedded PBR Maps → ZIP", "value": "extract" },
          { "label": "Swap Texture Slot with Uploaded Image → GLB", "value": "swap" }
        ]
      },
      { "key": "textureIndex", "label": "Target Texture Index (Swap mode)", "type": "number", "defaultValue": 0, "min": 0, "max": 64 }
    ]
  },
  {
    "id": "mesh-decimate",
    "studioId": "3d",
    "title": "Reduce 3D Polygon Count",
    "description": "Lower triangle counts by percentage while preserving UV maps.",
    "badge": "Meshopt",
    "category": "edit",
    "wave": 3,
    "status": "live",
    "accepts": [".glb", ".obj", ".stl"],
    "maxRecommendedMB": 200,
    "workerId": "three-3d",
    "optionsSchema": [
      { "key": "keepPercent", "label": "Retain Polygon Ratio", "type": "range", "defaultValue": 50, "min": 10, "max": 95, "step": 5, "unit": "%" }
    ]
  },
  {
    "id": "print-3d-check",
    "studioId": "3d",
    "title": "3D Print Manifold & Scale",
    "description": "Check watertight meshes, swap mm/inches, and estimate weight.",
    "badge": "STL / 3MF",
    "category": "extract",
    "wave": 3,
    "status": "live",
    "accepts": [".stl", ".3mf", ".obj"],
    "maxRecommendedMB": 150,
    "workerId": "three-3d",
    "optionsSchema": [
      {
        "key": "scaleAction",
        "label": "Action / Unit Scale",
        "type": "select",
        "defaultValue": "report",
        "options": [
          { "label": "Inspect Watertightness & PLA Weight (.json)", "value": "report" },
          { "label": "Convert Inches → Millimeters (.stl)", "value": "inch-to-mm" },
          { "label": "Convert Millimeters → Inches (.stl)", "value": "mm-to-inch" }
        ]
      }
    ]
  },
  {
    "id": "mesh-axis-fix",
    "studioId": "3d",
    "title": "Fix 3D Axis & Floor Origin",
    "description": "Auto-centre off-axis models and switch Y-Up ↔ Z-Up cleanly.",
    "badge": "Origin Fix",
    "category": "edit",
    "wave": 3,
    "status": "live",
    "accepts": [".glb", ".obj", ".stl"],
    "maxRecommendedMB": 150,
    "workerId": "three-3d",
    "optionsSchema": [
      {
        "key": "axisSwap",
        "label": "Axis Rotation Preset",
        "type": "select",
        "defaultValue": "z-to-y",
        "options": [
          { "label": "Z-Up → Y-Up (Blender/CAD → Web) + Floor Center", "value": "z-to-y" },
          { "label": "Y-Up → Z-Up + Floor Center", "value": "y-to-z" },
          { "label": "Keep Orientation — Center onto Y=0 Floor", "value": "none" }
        ]
      }
    ]
  },
  {
    "id": "svg-to-3d-extrude",
    "studioId": "3d",
    "title": "Extrude 2D SVG to 3D Mesh",
    "description": "Turn flat vector logos into 3D-printable .stl or .glb meshes.",
    "badge": "SVG → STL",
    "category": "convert",
    "wave": 3,
    "status": "live",
    "accepts": [".svg"],
    "maxRecommendedMB": 30,
    "workerId": "three-3d",
    "optionsSchema": [
      {
        "key": "outputFormat",
        "label": "3D Export Format",
        "type": "select",
        "defaultValue": "stl",
        "options": [
          { "label": "3D Print STL (.stl)", "value": "stl" },
          { "label": "Web 3D GLB (.glb)", "value": "glb" }
        ]
      },
      { "key": "extrudeDepth", "label": "Extrusion Thickness", "type": "number", "defaultValue": 10, "min": 1, "max": 200, "unit": "mm" },
      { "key": "bevel", "label": "Add chamfered edge bevel", "type": "toggle", "defaultValue": true }
    ]
  },
  {
    "id": "image-to-pbr",
    "studioId": "3d",
    "title": "Image to PBR Texture Maps",
    "description": "Generate Normal, Height, Roughness, and AO maps in WebGL.",
    "badge": "PBR Studio",
    "category": "convert",
    "wave": 3,
    "status": "live",
    "accepts": [".png", ".jpg", ".webp"],
    "maxRecommendedMB": 50,
    "workerId": "three-3d",
    "optionsSchema": [
      { "key": "normalStrength", "label": "Sobel Normal Bump Strength", "type": "range", "defaultValue": 2.5, "min": 0.5, "max": 8, "step": 0.5 }
    ]
  },
  {
    "id": "hdri-convert",
    "studioId": "3d",
    "title": "HDRI (.hdr/.exr) Converter",
    "description": "Preview environment maps and export equirectangular PNG/cubemaps.",
    "badge": "HDR → PNG",
    "category": "convert",
    "wave": 3,
    "status": "live",
    "accepts": [".hdr", ".exr"],
    "maxRecommendedMB": 150,
    "workerId": "three-3d",
    "optionsSchema": [
      { "key": "exposureEV", "label": "Exposure Compensation", "type": "range", "defaultValue": 0, "min": -3, "max": 3, "step": 0.25, "unit": "EV" },
      {
        "key": "outputFormat",
        "label": "Output Image Format",
        "type": "select",
        "defaultValue": "png",
        "options": [
          { "label": "Tone-Mapped PNG (.png)", "value": "png" },
          { "label": "Tone-Mapped JPEG (.jpg)", "value": "jpeg" }
        ]
      }
    ]
  },
  {
    "id": "model-turntable",
    "studioId": "3d",
    "title": "3D to PNG / 360° Turntable",
    "description": "Render transparent product shots or rotating GIFs from 3D files.",
    "badge": "Auto Render",
    "category": "convert",
    "wave": 3,
    "status": "live",
    "accepts": [".glb", ".obj", ".stl"],
    "maxRecommendedMB": 150,
    "workerId": "client-3d",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "Render Output",
        "type": "select",
        "defaultValue": "png",
        "options": [
          { "label": "Transparent Studio Shot (.png)", "value": "png" },
          { "label": "360° Turntable Loop (.webm)", "value": "webm-360" }
        ]
      },
      {
        "key": "resolution",
        "label": "Render Resolution",
        "type": "select",
        "defaultValue": "1024",
        "options": [
          { "label": "1024 × 1024 HD", "value": "1024" },
          { "label": "1536 × 1536 Crisp", "value": "1536" },
          { "label": "720 × 720 Fast", "value": "720" }
        ]
      },
      {
        "key": "bgMode",
        "label": "Backdrop",
        "type": "select",
        "defaultValue": "transparent",
        "options": [
          { "label": "Transparent Alpha", "value": "transparent" },
          { "label": "Dark Studio Slate", "value": "studio-dark" }
        ]
      }
    ]
  },
  {
    "id": "lottie-studio",
    "studioId": "3d",
    "title": "Lottie Preview & Recolour",
    "description": "Tweak speed, swap colours, or export Lottie JSON to GIF/MP4.",
    "badge": "Lottie JSON",
    "category": "edit",
    "wave": 3,
    "status": "live",
    "accepts": [".json", ".lottie"],
    "maxRecommendedMB": 30,
    "workerId": "three-3d",
    "optionsSchema": [
      { "key": "speedMultiplier", "label": "Playback Speed Multiplier", "type": "range", "defaultValue": 1, "min": 0.25, "max": 3, "step": 0.25, "unit": "x" },
      { "key": "recolorHex", "label": "Uniform Recolour HEX (optional)", "type": "text", "defaultValue": "", "placeholder": "e.g. #38BDF8" }
    ]
  },
  {
    "id": "sprite-rive-tool",
    "studioId": "3d",
    "title": "Sprite Sheet & Rive Studio",
    "description": "Split or pack game sprite sheets and preview .riv animations.",
    "badge": "Sprites / RIV",
    "category": "edit",
    "wave": 3,
    "status": "live",
    "accepts": [".png", ".gif", ".riv"],
    "maxRecommendedMB": 60,
    "multiple": true,
    "workerId": "three-3d",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "Sprite Operation (or drop .riv to inspect)",
        "type": "select",
        "defaultValue": "",
        "options": [
          { "label": "Auto (Pack 2+ PNGs / Split 1 Sheet)", "value": "" },
          { "label": "Pack Frames → Sprite Sheet + atlas.json", "value": "pack" },
          { "label": "Split Sprite Sheet Grid → PNG ZIP", "value": "split" }
        ]
      },
      { "key": "cols", "label": "Sheet Columns (Split mode)", "type": "number", "defaultValue": 4, "min": 1, "max": 32 },
      { "key": "rows", "label": "Sheet Rows (Split mode)", "type": "number", "defaultValue": 4, "min": 1, "max": 32 }
    ]
  },
  { "id": "data-table-convert", "studioId": "data", "title": "CSV ↔ Excel ↔ JSON Table", "description": "Clean, sort, beautify, and swap tabular datasets offline.", "badge": "SheetJS", "category": "convert", "wave": 1, "status": "live", "accepts": [".csv", ".xlsx", ".json"], "maxRecommendedMB": 100, "workerId": "data-table-convert" },
  {
    "id": "config-convert",
    "studioId": "data",
    "title": "JSON ↔ YAML ↔ TOML ↔ XML",
    "description": "Convert and validate developer config files without cloud leaks.",
    "badge": "Config Swap",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".json", ".yaml", ".yml", ".toml", ".xml", ".env"],
    "maxRecommendedMB": 30,
    "workerId": "data-engine",
    "optionsSchema": [
      {
        "key": "targetFormat",
        "label": "Target Config Format",
        "type": "select",
        "defaultValue": "yaml",
        "options": [
          { "label": "YAML (.yaml)", "value": "yaml" },
          { "label": "JSON (.json)", "value": "json" },
          { "label": "TOML (.toml)", "value": "toml" },
          { "label": "XML (.xml)", "value": "xml" },
          { "label": "Dotenv (.env)", "value": "env" }
        ]
      }
    ]
  },
  { "id": "archive-unpack", "studioId": "data", "title": "Unpack ZIP, RAR, 7Z & TAR", "description": "Browse and extract compressed archives straight in browser RAM.", "badge": "libarchive", "category": "extract", "wave": 1, "status": "live", "accepts": [".zip", ".tar", ".gz", ".tgz"], "maxRecommendedMB": 400, "workerId": "archive-unpack" },
  { "id": "archive-create", "studioId": "data", "title": "Create Encrypted ZIP", "description": "Pack batches of files into password-protected ZIP or TAR.GZ.", "badge": "ZIP Encrypt", "category": "convert", "wave": 1, "status": "live", "accepts": ["*"], "maxRecommendedMB": 400, "multiple": true, "workerId": "archive-create" },
  {
    "id": "sqlite-export",
    "studioId": "data",
    "title": "SQLite & Parquet Exporter",
    "description": "Query local .db/.parquet tables and export CSV or JSON.",
    "badge": "SQL.js WASM",
    "category": "extract",
    "wave": 2,
    "status": "live",
    "accepts": [".db", ".sqlite", ".sqlite3", ".parquet"],
    "maxRecommendedMB": 250,
    "workerId": "sqlite-engine",
    "optionsSchema": [
      {
        "key": "outputFormat",
        "label": "Export Format",
        "type": "select",
        "defaultValue": "csv",
        "options": [
          { "label": "CSV Spreadsheet (.csv)", "value": "csv" },
          { "label": "JSON Records + Schema (.json)", "value": "json" }
        ]
      },
      { "key": "tableName", "label": "Table Name (optional — defaults to 1st table)", "type": "text", "defaultValue": "", "placeholder": "e.g. users" },
      { "key": "sqlQuery", "label": "Read-Only SQL Query (SQLite only, optional)", "type": "text", "defaultValue": "", "placeholder": "SELECT * FROM users LIMIT 100" }
    ]
  },
  {
    "id": "csv-clean-merge",
    "studioId": "data",
    "title": "Merge & Deduplicate CSVs",
    "description": "Combine spreadsheets, drop duplicate rows, or split huge CSVs.",
    "badge": "Data Clean",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": [".csv", ".xlsx"],
    "maxRecommendedMB": 150,
    "multiple": true,
    "workerId": "data-engine",
    "optionsSchema": [
      { "key": "dedupe", "label": "Remove duplicate rows", "type": "toggle", "defaultValue": true },
      { "key": "trimCells", "label": "Trim leading & trailing whitespace", "type": "toggle", "defaultValue": true }
    ]
  },
  {
    "id": "pii-scrubber",
    "studioId": "data",
    "title": "Scrub PII from Datasets",
    "description": "Auto-redact emails, phone numbers, and IDs before sharing.",
    "badge": "Privacy Wipe",
    "category": "remove",
    "wave": 2,
    "status": "live",
    "accepts": [".csv", ".json", ".txt"],
    "maxRecommendedMB": 100,
    "workerId": "data-engine",
    "optionsSchema": [
      { "key": "scrubEmails", "label": "Redact Emails", "type": "toggle", "defaultValue": true },
      { "key": "scrubPhones", "label": "Redact Phone Numbers", "type": "toggle", "defaultValue": true },
      { "key": "scrubIds", "label": "Redact SSN & Card Numbers", "type": "toggle", "defaultValue": true },
      { "key": "scrubTokens", "label": "Redact JWTs & IPv4s", "type": "toggle", "defaultValue": true }
    ]
  },
  {
    "id": "schema-type-gen",
    "studioId": "data",
    "title": "Generate TS / Zod / SQL",
    "description": "Turn sample JSON or CSV into TypeScript, Zod, Pydantic, or SQL.",
    "badge": "Code Gen",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".json", ".yaml", ".yml", ".csv"],
    "maxRecommendedMB": 20,
    "workerId": "data-engine",
    "optionsSchema": [
      {
        "key": "targetLang",
        "label": "Output Schema Language",
        "type": "select",
        "defaultValue": "typescript",
        "options": [
          { "label": "TypeScript Interface (.ts)", "value": "typescript" },
          { "label": "Zod Object Schema (.ts)", "value": "zod" },
          { "label": "Pydantic BaseModel (.py)", "value": "pydantic" },
          { "label": "PostgreSQL CREATE TABLE (.sql)", "value": "sql" }
        ]
      },
      {
        "key": "typeName",
        "label": "Root Type / Table Name",
        "type": "text",
        "defaultValue": "GeneratedRecord",
        "placeholder": "e.g. UserProfile"
      }
    ]
  },
  { "id": "file-encrypt-aes", "studioId": "data", "title": "Encrypt / Decrypt Any File", "description": "Lock any file type with local AES-256-GCM before emailing.", "badge": "AES-256-GCM", "category": "edit", "wave": 1, "status": "live", "accepts": ["*"], "maxRecommendedMB": 300, "workerId": "file-encrypt-aes" },
  { "id": "magic-byte-id", "studioId": "data", "title": "Identify Mystery File", "description": "Inspect raw magic-byte headers to reveal broken extensions.", "badge": "Hex Detect", "category": "extract", "wave": 2, "status": "live", "accepts": ["*"], "maxRecommendedMB": 500, "workerId": "data-engine" },
  { "id": "qr-barcode-tool", "studioId": "data", "title": "QR & Barcode Studio", "description": "Generate crisp SVG QR codes or decode QR codes from images.", "badge": "SVG / Scan", "category": "convert", "wave": 1, "status": "live", "accepts": [".png", ".jpg", ".webp"], "maxRecommendedMB": 30, "workerId": "qr-barcode-tool" },
  { "id": "vcard-to-csv", "studioId": "data", "title": "Contacts (.vcf) to Excel", "description": "Convert phone vCard contact backups into clean spreadsheets.", "badge": "VCF → CSV", "category": "convert", "wave": 2, "status": "live", "accepts": [".vcf"], "maxRecommendedMB": 40, "workerId": "data-engine" },
  { "id": "ics-to-csv", "studioId": "data", "title": "Calendar (.ics) to Excel", "description": "Export calendar invite archives into sortable CSV schedules.", "badge": "ICS → CSV", "category": "convert", "wave": 2, "status": "live", "accepts": [".ics"], "maxRecommendedMB": 40, "workerId": "data-engine" },
  {
    "id": "geo-convert",
    "studioId": "data",
    "title": "GPX / KML to GeoJSON",
    "description": "Convert Strava, Garmin, and Google Earth tracks into GeoJSON.",
    "badge": "Map Data",
    "category": "convert",
    "wave": 3,
    "status": "live",
    "accepts": [".gpx", ".kml", ".geojson"],
    "maxRecommendedMB": 50,
    "workerId": "data-engine",
    "optionsSchema": [
      {
        "key": "targetFormat",
        "label": "Output Map Format",
        "type": "select",
        "defaultValue": "geojson",
        "options": [
          { "label": "GeoJSON (.geojson)", "value": "geojson" },
          { "label": "GPS Exchange Track (.gpx)", "value": "gpx" }
        ]
      }
    ]
  },
  { "id": "chat-export-pdf", "studioId": "data", "title": "WhatsApp / Telegram to PDF", "description": "Format exported .txt or .json chat logs into readable PDFs.", "badge": "Chat Archive", "category": "convert", "wave": 2, "status": "live", "accepts": [".txt", ".json"], "maxRecommendedMB": 60, "workerId": "data-engine" },
  {
    "id": "ssl-cert-convert",
    "studioId": "data",
    "title": "SSL Certificate Converter",
    "description": "Inspect and convert .pem, .der, .crt, and .pfx certs offline.",
    "badge": "PEM ↔ PFX",
    "category": "convert",
    "wave": 2,
    "status": "live",
    "accepts": [".pem", ".der", ".crt", ".cer"],
    "maxRecommendedMB": 10,
    "workerId": "data-engine",
    "optionsSchema": [
      {
        "key": "pemLabel",
        "label": "PEM Block Label (DER → PEM)",
        "type": "text",
        "defaultValue": "CERTIFICATE",
        "placeholder": "CERTIFICATE"
      }
    ]
  },
  {
    "id": "checksum-verify",
    "studioId": "data",
    "title": "SHA-256 & MD5 Checksum",
    "description": "Compute and verify cryptographic file hashes in browser RAM.",
    "badge": "Web Crypto",
    "category": "extract",
    "wave": 2,
    "status": "live",
    "accepts": ["*"],
    "maxRecommendedMB": 1000,
    "workerId": "data-engine",
    "optionsSchema": [
      {
        "key": "expectedHash",
        "label": "Expected Hash (Optional verify)",
        "type": "text",
        "defaultValue": "",
        "placeholder": "Paste SHA-256, SHA-512, MD5, or CRC32"
      }
    ]
  },
  { "id": "jwt-har-inspector", "studioId": "data", "title": "JWT Decoder & HAR Cleaner", "description": "Decode tokens or strip auth secrets from browser HAR logs.", "badge": "Dev Privacy", "category": "remove", "wave": 2, "status": "live", "accepts": [".har", ".txt", ".json"], "maxRecommendedMB": 80, "workerId": "data-engine" },
  { "id": "pkg-inspector", "studioId": "data", "title": "Inspect APK, IPA & ISO", "description": "Browse manifests and assets inside app/disk images safely.", "badge": "Package Peek", "category": "extract", "wave": 3, "status": "live", "accepts": [".apk", ".ipa", ".iso", ".crx"], "maxRecommendedMB": 500, "workerId": "data-engine" },
  {
    "id": "file-split-rejoin",
    "studioId": "data",
    "title": "Split & Rejoin Large Files",
    "description": "Chop oversized files into fixed MB parts and recombine offline.",
    "badge": "Chunk Tool",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": ["*"],
    "maxRecommendedMB": 500,
    "multiple": true,
    "workerId": "data-engine",
    "optionsSchema": [
      {
        "key": "mode",
        "label": "Operation Mode",
        "type": "select",
        "defaultValue": "",
        "options": [
          { "label": "Auto (Split 1 file / Rejoin 2+ parts)", "value": "" },
          { "label": "Split File → .zip parts", "value": "split" },
          { "label": "Rejoin Selected Parts → Original", "value": "rejoin" }
        ]
      },
      {
        "key": "chunkSizeMB",
        "label": "Part Chunk Size (MB)",
        "type": "number",
        "defaultValue": 5,
        "min": 1,
        "max": 250,
        "step": 1,
        "unit": "MB"
      }
    ]
  },
  {
    "id": "bulk-rename-zip",
    "studioId": "data",
    "title": "Bulk File Renamer",
    "description": "Apply prefixes, numbering, or regex rules and export a ZIP.",
    "badge": "Batch Rename",
    "category": "edit",
    "wave": 2,
    "status": "live",
    "accepts": ["*"],
    "maxRecommendedMB": 400,
    "multiple": true,
    "workerId": "data-engine",
    "optionsSchema": [
      { "key": "prefix", "label": "Prefix", "type": "text", "defaultValue": "", "placeholder": "e.g. FINAL_" },
      { "key": "suffix", "label": "Suffix", "type": "text", "defaultValue": "", "placeholder": "e.g. _v2" },
      { "key": "find", "label": "Find Substring", "type": "text", "defaultValue": "", "placeholder": "Text to replace" },
      { "key": "replaceWith", "label": "Replace With", "type": "text", "defaultValue": "", "placeholder": "Replacement" },
      { "key": "addNumbers", "label": "Prepend 001_ sequence numbers", "type": "toggle", "defaultValue": true }
    ]
  },
];

export const getToolsByStudio = (studioId: StudioId): ToolDefinition[] =>
  TOOLS_REGISTRY.filter((t) => t.studioId === studioId);

export const getToolById = (id: string): ToolDefinition | undefined =>
  TOOLS_REGISTRY.find((t) => t.id === id);
