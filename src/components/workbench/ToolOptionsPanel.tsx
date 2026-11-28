"use client";

import React from "react";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  RotateCcw,
  RotateCw,
  Trash2,
} from "lucide-react";
import type { ToolDefinition } from "@/config/tools-registry";
import type { ReorderGridItem, ToolOptionsState } from "@/lib/worker-dispatch";

interface ToolOptionsPanelProps {
  tool: ToolDefinition;
  files: File[];
  opts: ToolOptionsState;
  setOpts: React.Dispatch<React.SetStateAction<ToolOptionsState>>;
  schemaValues: Record<string, string | number | boolean>;
  setSchemaValues: React.Dispatch<React.SetStateAction<Record<string, string | number | boolean>>>;
  initialReorderPages: ReorderGridItem[];
  inspectLoading: boolean;
  inspectError: string | null;
  dragIndex: number | null;
  setDragIndex: React.Dispatch<React.SetStateAction<number | null>>;
}

export function ToolOptionsPanel({
  tool,
  files,
  opts,
  setOpts,
  schemaValues,
  setSchemaValues,
  initialReorderPages,
  inspectLoading,
  inspectError,
  dragIndex,
  setDragIndex,
}: ToolOptionsPanelProps) {
  const update = <K extends keyof ToolOptionsState>(key: K, value: ToolOptionsState[K]) => {
    setOpts((prev) => ({ ...prev, [key]: value }));
  };

  const moveReorderPage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= opts.reorderPages.length) return;
    setOpts((prev) => {
      const next = [...prev.reorderPages];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...prev, reorderPages: next };
    });
  };

  const rotateReorderPage = (index: number) => {
    setOpts((prev) => ({
      ...prev,
      reorderPages: prev.reorderPages.map((p, idx) =>
        idx === index ? { ...p, rotateDeg: (((p.rotateDeg + 90) % 360) as 0 | 90 | 180 | 270) } : p
      ),
    }));
  };

  const removeReorderPage = (index: number) => {
    if (opts.reorderPages.length <= 1) return;
    setOpts((prev) => ({
      ...prev,
      reorderPages: prev.reorderPages.filter((_, idx) => idx !== index),
    }));
  };

  if (tool.optionsSchema && tool.optionsSchema.length > 0) {
    return (
      <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-2">
        {tool.optionsSchema.map((field) => {
          const val = schemaValues[field.key] ?? field.defaultValue;
          if (field.type === "toggle") {
            return (
              <label
                key={field.key}
                className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-400/20 px-3 py-2 text-xs font-semibold"
              >
                <input
                  type="checkbox"
                  checked={Boolean(val)}
                  onChange={(e) =>
                    setSchemaValues((prev) => ({ ...prev, [field.key]: e.target.checked }))
                  }
                  className="accent-[var(--accent-1)]"
                />
                {field.label}
              </label>
            );
          }

          if (field.type === "select") {
            return (
              <div key={field.key}>
                <label className="text-xs font-bold">{field.label}</label>
                <select
                  value={String(val)}
                  onChange={(e) =>
                    setSchemaValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
                >
                  {field.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            );
          }

          if (field.type === "range") {
            return (
              <div key={field.key}>
                <label className="text-xs font-bold">
                  {field.label}: {String(val)}
                  {field.unit ? ` ${field.unit}` : ""}
                </label>
                <input
                  type="range"
                  min={field.min ?? 0}
                  max={field.max ?? 100}
                  step={field.step ?? 1}
                  value={Number(val)}
                  onChange={(e) =>
                    setSchemaValues((prev) => ({ ...prev, [field.key]: Number(e.target.value) }))
                  }
                  className="mt-2 w-full accent-[var(--accent-1)]"
                />
              </div>
            );
          }

          if (field.type === "number") {
            return (
              <div key={field.key}>
                <label className="text-xs font-bold">
                  {field.label}
                  {field.unit ? ` (${field.unit})` : ""}
                </label>
                <input
                  type="number"
                  min={field.min}
                  max={field.max}
                  step={field.step ?? 1}
                  value={Number(val)}
                  onChange={(e) =>
                    setSchemaValues((prev) => ({ ...prev, [field.key]: Number(e.target.value) }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
                />
              </div>
            );
          }

          if (field.type === "text") {
            return (
              <div key={field.key}>
                <label className="text-xs font-bold">
                  {field.label}
                  {field.required ? " (Required)" : ""}
                </label>
                <input
                  type="text"
                  value={String(val)}
                  placeholder={field.placeholder}
                  onChange={(e) =>
                    setSchemaValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
                />
              </div>
            );
          }

          return null;
        })}
      </div>
    );
  }

  switch (tool.workerId) {
    case "pdf-split":
      return (
        <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-bold">Split Mode</label>
            <select
              value={opts.splitMode}
              onChange={(e) => update("splitMode", e.target.value as "range" | "burst")}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            >
              <option value="range">Extract Page Range (Single PDF)</option>
              <option value="burst">Burst Every Page (ZIP Archive)</option>
            </select>
          </div>
          {opts.splitMode === "range" && (
            <div>
              <label className="text-xs font-bold">Page Range</label>
              <input
                value={opts.pageRange}
                onChange={(e) => update("pageRange", e.target.value)}
                placeholder="e.g. 1-3, 5"
                className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
              />
            </div>
          )}
        </div>
      );

    case "pdf-remove-pages":
      return (
        <div className="neo-recessed rounded-2xl p-4">
          <label className="text-xs font-bold">Pages to Delete (1-based)</label>
          <input
            value={opts.pagesToRemove}
            onChange={(e) => update("pagesToRemove", e.target.value)}
            placeholder="e.g. 1, 3-5, 9"
            className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
          />
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            Comma-separated pages or ranges to strip from the output PDF.
          </p>
        </div>
      );

    case "pdf-watermark-add":
      return (
        <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="text-xs font-bold">Watermark Text</label>
            <input
              value={opts.watermarkText}
              onChange={(e) => update("watermarkText", e.target.value)}
              placeholder="e.g. CONFIDENTIAL"
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-bold">Opacity: {opts.watermarkOpacity}%</label>
            <input
              type="range"
              min={10}
              max={80}
              value={opts.watermarkOpacity}
              onChange={(e) => update("watermarkOpacity", Number(e.target.value))}
              className="neo-range mt-2 w-full"
            />
          </div>
          <div>
            <label className="text-xs font-bold">Angle ({opts.watermarkAngle}°) / Size ({opts.watermarkSize}pt)</label>
            <div className="mt-1 flex gap-2">
              <input
                type="number"
                value={opts.watermarkAngle}
                onChange={(e) => update("watermarkAngle", Number(e.target.value))}
                className="w-1/2 rounded-xl border border-slate-400/30 bg-transparent px-2 py-1.5 text-xs"
              />
              <input
                type="number"
                min={14}
                max={96}
                value={opts.watermarkSize}
                onChange={(e) => update("watermarkSize", Number(e.target.value))}
                className="w-1/2 rounded-xl border border-slate-400/30 bg-transparent px-2 py-1.5 text-xs"
              />
            </div>
          </div>
        </div>
      );

    case "pdf-page-numbers":
      return (
        <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-3">
          <div>
            <label className="text-xs font-bold">Position</label>
            <select
              value={opts.pageNumPosition}
              onChange={(e) =>
                update("pageNumPosition", e.target.value as ToolOptionsState["pageNumPosition"])
              }
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            >
              <option value="bottom-center">Bottom Center</option>
              <option value="bottom-right">Bottom Right</option>
              <option value="top-right">Top Right</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold">Format</label>
            <select
              value={opts.pageNumFormat}
              onChange={(e) =>
                update("pageNumFormat", e.target.value as ToolOptionsState["pageNumFormat"])
              }
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            >
              <option value="x-of-n">1 / N</option>
              <option value="page-x">Page 1</option>
              <option value="number">1, 2, 3</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold">Start Number</label>
            <input
              type="number"
              min={1}
              value={opts.pageNumStart}
              onChange={(e) => update("pageNumStart", Math.max(1, Number(e.target.value)))}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            />
          </div>
        </div>
      );

    case "pdf-crop":
      return (
        <div className="neo-recessed rounded-2xl p-4">
          <label className="text-xs font-bold">Uniform Margin Trim: {opts.cropMarginPt} pt</label>
          <input
            type="range"
            min={4}
            max={120}
            value={opts.cropMarginPt}
            onChange={(e) => update("cropMarginPt", Number(e.target.value))}
            className="neo-range mt-2 w-full"
          />
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            Trims {opts.cropMarginPt} points (~{(opts.cropMarginPt * 0.353).toFixed(1)} mm) from all four edges of each page.
          </p>
        </div>
      );

    case "jpg-to-pdf":
      return (
        <div className="neo-recessed rounded-2xl p-4">
          <label className="text-xs font-bold">Page Sizing</label>
          <select
            value={opts.pdfPageMode}
            onChange={(e) => update("pdfPageMode", e.target.value as "a4" | "fit")}
            className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
          >
            <option value="a4">Fit Centered on A4 Portrait</option>
            <option value="fit">Exact Image Dimensions (1:1)</option>
          </select>
        </div>
      );

    case "text-to-pdf":
      return (
        <div className="neo-recessed rounded-2xl p-4">
          <label className="text-xs font-bold">Body Font Size: {opts.textFontSize} pt</label>
          <input
            type="range"
            min={9}
            max={16}
            value={opts.textFontSize}
            onChange={(e) => update("textFontSize", Number(e.target.value))}
            className="neo-range mt-2 w-full"
          />
        </div>
      );

    case "image-opt":
    case "psd-to-image":
      return (
        <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-3">
          <div>
            <label className="text-xs font-bold">Output Format</label>
            <select
              value={opts.imgFormat}
              onChange={(e) =>
                update("imgFormat", e.target.value as "image/webp" | "image/jpeg" | "image/png")
              }
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            >
              <option value="image/webp">WebP (Smallest)</option>
              <option value="image/jpeg">JPEG</option>
              <option value="image/png">PNG (Lossless)</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold">Quality: {opts.imgQuality}%</label>
            <input
              type="range"
              min={20}
              max={100}
              value={opts.imgQuality}
              onChange={(e) => update("imgQuality", Number(e.target.value))}
              className="neo-range mt-2 w-full"
            />
          </div>
          {tool.workerId === "image-opt" && (
            <div>
              <label className="text-xs font-bold">Max Width (px)</label>
              <input
                type="number"
                value={opts.maxWidth}
                onChange={(e) => update("maxWidth", e.target.value)}
                placeholder="Original"
                className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
              />
            </div>
          )}
        </div>
      );

    case "img-resize":
      return (
        <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-3">
          <div>
            <label className="text-xs font-bold">Scale Mode</label>
            <select
              value={opts.resizeMode}
              onChange={(e) => update("resizeMode", e.target.value as "dimensions" | "percent")}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            >
              <option value="dimensions">Target Width / Height</option>
              <option value="percent">Percentage Scale</option>
            </select>
          </div>
          {opts.resizeMode === "percent" ? (
            <div className="sm:col-span-2">
              <label className="text-xs font-bold">Scale: {opts.resizePercent}%</label>
              <input
                type="range"
                min={10}
                max={200}
                value={opts.resizePercent}
                onChange={(e) => update("resizePercent", Number(e.target.value))}
                className="neo-range mt-2 w-full"
              />
            </div>
          ) : (
            <>
              <div>
                <label className="text-xs font-bold">Width (px)</label>
                <input
                  type="number"
                  value={opts.resizeWidth}
                  onChange={(e) => update("resizeWidth", e.target.value)}
                  placeholder="Auto"
                  className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-bold">Height (px)</label>
                <input
                  type="number"
                  value={opts.resizeHeight}
                  onChange={(e) => update("resizeHeight", e.target.value)}
                  placeholder="Auto (Keep Ratio)"
                  className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
                />
              </div>
            </>
          )}
        </div>
      );

    case "img-crop-rotate":
      return (
        <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-3">
          <div>
            <label className="text-xs font-bold">Rotate</label>
            <select
              value={opts.editRotateDeg}
              onChange={(e) => update("editRotateDeg", Number(e.target.value) as 0 | 90 | 180 | 270)}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            >
              <option value={0}>0° (No Rotation)</option>
              <option value={90}>90° Clockwise</option>
              <option value={180}>180° Flip</option>
              <option value={270}>270° (90° CCW)</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold">Center Aspect Crop</label>
            <select
              value={opts.editAspect}
              onChange={(e) => update("editAspect", e.target.value as ToolOptionsState["editAspect"])}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            >
              <option value="original">Original Ratio</option>
              <option value="1:1">1:1 Square</option>
              <option value="16:9">16:9 Widescreen</option>
              <option value="9:16">9:16 Vertical Reel</option>
              <option value="4:3">4:3 Classic</option>
              <option value="4:5">4:5 Portrait</option>
            </select>
          </div>
          <div className="flex items-end gap-3 pb-1 text-xs font-semibold">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={opts.editFlipH}
                onChange={(e) => update("editFlipH", e.target.checked)}
                className="accent-[var(--accent-1)]"
              />
              Flip H
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={opts.editFlipV}
                onChange={(e) => update("editFlipV", e.target.checked)}
                className="accent-[var(--accent-1)]"
              />
              Flip V
            </label>
          </div>
        </div>
      );

    case "img-white-bg-signature":
      return (
        <div className="neo-recessed rounded-2xl p-4">
          <label className="text-xs font-bold">White Paper Cutoff Threshold: {opts.sigThreshold}</label>
          <input
            type="range"
            min={150}
            max={245}
            value={opts.sigThreshold}
            onChange={(e) => update("sigThreshold", Number(e.target.value))}
            className="neo-range mt-2 w-full"
          />
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            Lower if paper shadows remain; raise if faint pen strokes disappear. Outputs transparent PNG.
          </p>
        </div>
      );

    case "img-exif-strip":
      return (
        <div className="neo-recessed flex flex-col justify-between gap-3 rounded-2xl p-4 sm:flex-row sm:items-center">
          <div className="text-xs text-[var(--text-muted)]">
            Bakes orientation into pixels and wipes GPS, camera serial, XMP &amp; IPTC tags. PNG remains lossless.
          </div>
          <div className="shrink-0 sm:w-44">
            <label className="text-xs font-bold">JPEG/WebP Quality: {opts.exifQuality}%</label>
            <input
              type="range"
              min={70}
              max={100}
              value={opts.exifQuality}
              onChange={(e) => update("exifQuality", Number(e.target.value))}
              className="neo-range mt-1.5 w-full"
            />
          </div>
        </div>
      );

    case "pdf-protect":
      return (
        <div className="neo-recessed space-y-3 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-bold">
              <Lock className="h-3.5 w-3.5 text-[var(--accent-1)]" />
              AES-256 Encryption Credentials
            </span>
            <button
              type="button"
              onClick={() => update("showPasswords", !opts.showPasswords)}
              className="flex items-center gap-1 text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              {opts.showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {opts.showPasswords ? "Hide" : "Show"}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-bold">Open Password (Required)</label>
              <input
                type={opts.showPasswords ? "text" : "password"}
                value={opts.userPassword}
                onChange={(e) => update("userPassword", e.target.value)}
                placeholder="Enter password to lock PDF"
                className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-bold">Owner Password (Optional)</label>
              <input
                type={opts.showPasswords ? "text" : "password"}
                value={opts.ownerPassword}
                onChange={(e) => update("ownerPassword", e.target.value)}
                placeholder="Defaults to open password"
                className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-4 pt-1 text-xs">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={opts.allowPrinting}
                onChange={(e) => update("allowPrinting", e.target.checked)}
                className="accent-[var(--accent-1)]"
              />
              Allow Printing
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={opts.allowCopying}
                onChange={(e) => update("allowCopying", e.target.checked)}
                className="accent-[var(--accent-1)]"
              />
              Allow Text Copying
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={opts.allowModifying}
                onChange={(e) => update("allowModifying", e.target.checked)}
                className="accent-[var(--accent-1)]"
              />
              Allow Editing / Forms
            </label>
          </div>
        </div>
      );

    case "file-encrypt-aes":
      return (
        <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-bold">Operation</label>
            <select
              value={opts.aesMode}
              onChange={(e) => update("aesMode", e.target.value as "encrypt" | "decrypt")}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            >
              <option value="encrypt">Encrypt File (→ .ctenc)</option>
              <option value="decrypt">Decrypt .ctenc File</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold">AES-256-GCM Password (Required)</label>
            <input
              type="password"
              value={opts.aesPassword}
              onChange={(e) => update("aesPassword", e.target.value)}
              placeholder="Enter passphrase"
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            />
          </div>
        </div>
      );

    case "pdf-unlock":
      return (
        <div className="neo-recessed rounded-2xl p-4">
          <label className="text-xs font-bold">PDF Password (Required)</label>
          <input
            type="password"
            value={opts.unlockPassword}
            onChange={(e) => update("unlockPassword", e.target.value)}
            placeholder="Enter password to decrypt PDF"
            className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
          />
        </div>
      );

    case "pdf-compress":
      return (
        <div className="neo-recessed flex flex-col justify-between gap-2 rounded-2xl p-4 sm:flex-row sm:items-center">
          <span className="text-xs text-[var(--text-muted)]">
            Compacts PDF object streams &amp; drops unused incremental history losslessly in RAM.
          </span>
          <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs font-semibold">
            <input
              type="checkbox"
              checked={opts.compressStripMeta}
              onChange={(e) => update("compressStripMeta", e.target.checked)}
              className="accent-[var(--accent-1)]"
            />
            Strip Metadata
          </label>
        </div>
      );

    case "img-watermark-add":
      return (
        <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-3">
          <div>
            <label className="text-xs font-bold">Watermark Text</label>
            <input
              value={opts.imgWatermarkText}
              onChange={(e) => update("imgWatermarkText", e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-bold">Placement</label>
            <select
              value={opts.imgWatermarkMode}
              onChange={(e) => update("imgWatermarkMode", e.target.value as "corner" | "tiled")}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            >
              <option value="corner">Bottom-Right Stamp</option>
              <option value="tiled">Diagonal Tiled Grid</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold">Opacity: {opts.imgWatermarkOpacity}%</label>
            <input
              type="range"
              min={10}
              max={90}
              value={opts.imgWatermarkOpacity}
              onChange={(e) => update("imgWatermarkOpacity", Number(e.target.value))}
              className="neo-range mt-2 w-full"
            />
          </div>
        </div>
      );

    case "img-privacy-blur":
      return (
        <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-bold">Target Region</label>
            <select
              value={opts.blurRegion}
              onChange={(e) => update("blurRegion", e.target.value as ToolOptionsState["blurRegion"])}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            >
              <option value="center">Center Band</option>
              <option value="top">Top Band</option>
              <option value="bottom">Bottom Band</option>
              <option value="full">Entire Image</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold">Mosaic Block Size: {opts.blurBlockSize}px</label>
            <input
              type="range"
              min={8}
              max={40}
              value={opts.blurBlockSize}
              onChange={(e) => update("blurBlockSize", Number(e.target.value))}
              className="neo-range mt-2 w-full"
            />
          </div>
        </div>
      );

    case "img-exam-photo":
      return (
        <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-3">
          <div>
            <label className="text-xs font-bold">Width (px)</label>
            <input
              type="number"
              min={32}
              value={opts.examWidth}
              onChange={(e) => update("examWidth", Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-bold">Height (px)</label>
            <input
              type="number"
              min={32}
              value={opts.examHeight}
              onChange={(e) => update("examHeight", Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-bold">Max Size Cap (KB)</label>
            <input
              type="number"
              min={5}
              value={opts.examMaxKB}
              onChange={(e) => update("examMaxKB", Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            />
          </div>
        </div>
      );

    case "palette-extract":
      return (
        <div className="neo-recessed rounded-2xl p-4">
          <label className="text-xs font-bold">Dominant Swatches: {opts.paletteCount}</label>
          <input
            type="range"
            min={3}
            max={12}
            value={opts.paletteCount}
            onChange={(e) => update("paletteCount", Number(e.target.value))}
            className="neo-range mt-2 w-full"
          />
        </div>
      );

    case "subtitle-convert":
      return (
        <div className="neo-recessed rounded-2xl p-4">
          <label className="text-xs font-bold">Target Subtitle Format</label>
          <select
            value={opts.subTargetFormat}
            onChange={(e) =>
              update("subTargetFormat", e.target.value as ToolOptionsState["subTargetFormat"])
            }
            className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
          >
            <option value="vtt">WebVTT (.vtt)</option>
            <option value="srt">SubRip (.srt)</option>
            <option value="ass">SubStation Alpha (.ass)</option>
            <option value="sbv">YouTube (.sbv)</option>
          </select>
        </div>
      );

    case "subtitle-shift":
      return (
        <div className="neo-recessed rounded-2xl p-4">
          <label className="text-xs font-bold">Timecode Offset (ms — negative moves earlier)</label>
          <input
            type="number"
            step={100}
            value={opts.subOffsetMs}
            onChange={(e) => update("subOffsetMs", Number(e.target.value))}
            className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
          />
        </div>
      );

    case "archive-create":
      return (
        <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-bold">ZIP File Name</label>
            <input
              value={opts.archiveName}
              onChange={(e) => update("archiveName", e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-bold">AES-256 Password (Optional)</label>
            <input
              type="password"
              value={opts.archivePassword}
              onChange={(e) => update("archivePassword", e.target.value)}
              placeholder="Leave blank for unencrypted ZIP"
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            />
          </div>
        </div>
      );

    case "archive-unpack":
      return (
        <div className="neo-recessed rounded-2xl p-4">
          <label className="text-xs font-bold">ZIP Password (Only if encrypted)</label>
          <input
            type="password"
            value={opts.archivePassword}
            onChange={(e) => update("archivePassword", e.target.value)}
            placeholder="Optional — supports ZIP, TAR, TAR.GZ & GZ"
            className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
          />
        </div>
      );

    case "pdf-to-jpg":
      return (
        <div className="neo-recessed grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-bold">Image Format</label>
            <select
              value={opts.pdfImageFormat}
              onChange={(e) =>
                update("pdfImageFormat", e.target.value as "image/png" | "image/jpeg")
              }
              className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
            >
              <option value="image/png">PNG (Lossless Sharp)</option>
              <option value="image/jpeg">JPEG (Compact)</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold">Render Scale: {opts.pdfImageScale}x</label>
            <input
              type="range"
              min={1}
              max={3}
              step={0.5}
              value={opts.pdfImageScale}
              onChange={(e) => update("pdfImageScale", Number(e.target.value))}
              className="neo-range mt-2 w-full"
            />
          </div>
        </div>
      );

    case "data-table-convert":
      return (
        <div className="neo-recessed rounded-2xl p-4">
          <label className="text-xs font-bold">Convert Table To</label>
          <select
            value={opts.tableTargetFormat}
            onChange={(e) =>
              update("tableTargetFormat", e.target.value as "csv" | "xlsx" | "json")
            }
            className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
          >
            <option value="csv">CSV (.csv)</option>
            <option value="xlsx">Excel (.xlsx)</option>
            <option value="json">JSON Records (.json)</option>
          </select>
        </div>
      );

    case "qr-barcode-tool":
      return (
        <div className="neo-recessed space-y-3 rounded-2xl p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="text-xs font-bold">Mode</label>
              <select
                value={opts.qrMode}
                onChange={(e) => update("qrMode", e.target.value as "generate" | "decode")}
                className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
              >
                <option value="generate">Generate QR (No file needed)</option>
                <option value="decode">Decode QR from Image</option>
              </select>
            </div>
            {opts.qrMode === "generate" && (
              <>
                <div>
                  <label className="text-xs font-bold">Output Format</label>
                  <select
                    value={opts.qrOutputFormat}
                    onChange={(e) => update("qrOutputFormat", e.target.value as "svg" | "png")}
                    className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
                  >
                    <option value="svg">Crisp Vector SVG</option>
                    <option value="png">High-Res PNG</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold">Error Correction</label>
                  <select
                    value={opts.qrErrorLevel}
                    onChange={(e) =>
                      update("qrErrorLevel", e.target.value as "L" | "M" | "Q" | "H")
                    }
                    className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
                  >
                    <option value="M">Medium (15%)</option>
                    <option value="L">Low (7%)</option>
                    <option value="Q">Quartile (25%)</option>
                    <option value="H">High (30%)</option>
                  </select>
                </div>
              </>
            )}
          </div>
          {opts.qrMode === "generate" && (
            <div>
              <label className="text-xs font-bold">URL or Text to Encode</label>
              <input
                value={opts.qrText}
                onChange={(e) => update("qrText", e.target.value)}
                placeholder="https://..."
                className="mt-1 w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 text-xs"
              />
            </div>
          )}
        </div>
      );

    case "pdf-reorder":
      if (files.length === 0) return null;
      return (
        <div className="neo-recessed space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold">
              Visual Page Grid ({opts.reorderPages.length} page{opts.reorderPages.length === 1 ? "" : "s"})
            </span>
            {opts.reorderPages.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setOpts((prev) => ({
                      ...prev,
                      reorderPages: prev.reorderPages.map((p) => ({
                        ...p,
                        rotateDeg: (((p.rotateDeg + 90) % 360) as 0 | 90 | 180 | 270),
                      })),
                    }))
                  }
                  className="neo-btn flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                >
                  <RotateCw className="h-3 w-3" />
                  Rotate All +90°
                </button>
                <button
                  type="button"
                  onClick={() => update("reorderPages", initialReorderPages)}
                  className="neo-btn flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>
            )}
          </div>

          {inspectLoading && (
            <div className="flex items-center gap-2 py-4 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-1)]" />
              Inspecting PDF pages in Web Worker...
            </div>
          )}

          {inspectError && (
            <div className="rounded-xl bg-rose-500/15 p-3 text-xs font-medium text-rose-600 dark:text-rose-300">
              {inspectError}
            </div>
          )}

          {!inspectLoading && !inspectError && opts.reorderPages.length > 0 && (
            <div className="grid max-h-60 grid-cols-2 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-4">
              {opts.reorderPages.map((page, idx) => {
                const effectiveAngle = (page.baseRotation + page.rotateDeg) % 360;
                const isLandscape =
                  effectiveAngle === 90 || effectiveAngle === 270
                    ? page.height > page.width
                    : page.width > page.height;
                return (
                  <div
                    key={`${page.sourceIndex}-${idx}`}
                    draggable
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIndex === null || dragIndex === idx) return;
                      setOpts((prev) => {
                        const next = [...prev.reorderPages];
                        const [moved] = next.splice(dragIndex, 1);
                        next.splice(idx, 0, moved);
                        return { ...prev, reorderPages: next };
                      });
                      setDragIndex(null);
                    }}
                    className={`neo-glass-panel flex cursor-grab flex-col items-center justify-between rounded-xl p-2.5 text-center active:cursor-grabbing ${
                      dragIndex === idx ? "opacity-50" : ""
                    }`}
                  >
                    <div className="flex w-full items-center justify-between text-[10px] font-bold text-[var(--text-muted)]">
                      <span>#{idx + 1}</span>
                      <span>Src p.{page.sourceIndex + 1}</span>
                    </div>
                    <div className="my-2 flex h-12 items-center justify-center">
                      <div
                        className="flex items-center justify-center rounded border border-slate-400/50 bg-white/50 text-[10px] font-bold text-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
                        style={{
                          width: isLandscape ? "44px" : "32px",
                          height: isLandscape ? "32px" : "44px",
                        }}
                      >
                        {page.rotateDeg > 0 ? `+${page.rotateDeg}°` : "PDF"}
                      </div>
                    </div>
                    <div className="flex w-full items-center justify-between gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveReorderPage(idx, -1)}
                        title="Move earlier"
                        className="neo-recessed flex h-6 w-6 items-center justify-center rounded-md disabled:opacity-35"
                      >
                        <ArrowLeft className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => rotateReorderPage(idx)}
                        title="Rotate 90° clockwise"
                        className="neo-recessed flex h-6 w-6 items-center justify-center rounded-md"
                      >
                        <RotateCw className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={opts.reorderPages.length <= 1}
                        onClick={() => removeReorderPage(idx)}
                        title="Remove page"
                        className="neo-recessed flex h-6 w-6 items-center justify-center rounded-md text-rose-500 disabled:opacity-35"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === opts.reorderPages.length - 1}
                        onClick={() => moveReorderPage(idx, 1)}
                        title="Move later"
                        className="neo-recessed flex h-6 w-6 items-center justify-center rounded-md disabled:opacity-35"
                      >
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );

    default:
      return null;
  }
}
