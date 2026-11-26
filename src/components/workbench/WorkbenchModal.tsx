"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Loader2, ShieldCheck, Upload, X } from "lucide-react";
import type { ToolDefinition } from "@/config/tools-registry";
import { getStudioById } from "@/config/studios";
import type { PdfPageInfo } from "@/lib/worker-types";
import { useToolWorker, type WorkerResult } from "@/hooks/useToolWorker";
import { useStudio } from "@/context/StudioContext";
import { sfx, triggerConfetti } from "@/lib/feedback";
import {
  DEFAULT_TOOL_OPTIONS,
  prepareWorkerJob,
  type ReorderGridItem,
  type ToolOptionsState,
} from "@/lib/worker-dispatch";
import { ToolOptionsPanel } from "@/components/workbench/ToolOptionsPanel";

interface WorkbenchModalProps {
  tool: ToolDefinition | null;
  initialFiles?: File[];
  onClose: () => void;
}

export function WorkbenchModal({ tool, initialFiles = [], onClose }: WorkbenchModalProps) {
  const [files, setFiles] = useState<File[]>(initialFiles);
  const [opts, setOpts] = useState<ToolOptionsState>(DEFAULT_TOOL_OPTIONS);
  const [initialReorderPages, setInitialReorderPages] = useState<ReorderGridItem[]>([]);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const { run, reset, status, progress, stage, error, result } = useToolWorker();
  const { recordRun, pushToast } = useStudio();

  useEffect(() => {
    setFiles(initialFiles);
    setOpts({
      ...DEFAULT_TOOL_OPTIONS,
      aesMode:
        initialFiles[0]?.name.toLowerCase().endsWith(".ctenc") ? "decrypt" : "encrypt",
    });
    setInitialReorderPages([]);
    setInspectError(null);
    setInspectLoading(false);
    reset();
  }, [tool?.id, initialFiles, reset]);

  useEffect(() => {
    if (!tool) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tool, onClose]);

  const firstFile = files[0];
  useEffect(() => {
    if (tool?.workerId !== "pdf-reorder" || !firstFile) {
      setOpts((prev) => ({ ...prev, reorderPages: [] }));
      setInitialReorderPages([]);
      setInspectError(null);
      setInspectLoading(false);
      return;
    }

    let cancelled = false;
    let worker: Worker | null = null;
    setInspectLoading(true);
    setInspectError(null);

    (async () => {
      try {
        const buf = await firstFile.arrayBuffer();
        if (cancelled) return;
        worker = new Worker(new URL("@/workers/pdf-reorder.worker.ts", import.meta.url));
        worker.onmessage = (
          ev: MessageEvent<{ type: "inspected"; pages: PdfPageInfo[] } | { type: "error"; message: string }>
        ) => {
          if (cancelled) return;
          if (ev.data.type === "inspected") {
            const items: ReorderGridItem[] = ev.data.pages.map((p) => ({ ...p, rotateDeg: 0 }));
            setOpts((prev) => ({ ...prev, reorderPages: items }));
            setInitialReorderPages(items);
            setInspectLoading(false);
          } else if (ev.data.type === "error") {
            setInspectError(ev.data.message);
            setInspectLoading(false);
          }
          worker?.terminate();
          worker = null;
        };
        worker.onerror = (err) => {
          if (cancelled) return;
          setInspectError(err.message || "Could not inspect PDF pages.");
          setInspectLoading(false);
          worker?.terminate();
          worker = null;
        };
        worker.postMessage({ action: "inspect", buffer: buf }, [buf]);
      } catch (err) {
        if (!cancelled) {
          setInspectError(err instanceof Error ? err.message : "Could not read PDF file.");
          setInspectLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      worker?.terminate();
    };
  }, [tool?.workerId, firstFile]);

  if (!tool) return null;

  const studio = getStudioById(tool.studioId);
  const totalMB = files.reduce((acc, f) => acc + f.size, 0) / (1024 * 1024);
  const exceedsRamGuard = totalMB > tool.maxRecommendedMB;

  const onWorkerDone = (count: number, res: WorkerResult) => {
    recordRun(count, Number(res.meta?.savedKB ?? 0));
    sfx.playChime();
    triggerConfetti(studio?.accentHex, studio?.secondaryHex);
    pushToast("0 KB Uploaded • Local RAM Verified", res.fileName, "🛡️");
  };

  const handleRun = async () => {
    const job = await prepareWorkerJob(tool, files, opts);
    if (!job) return;
    sfx.playPop(520);
    run(job.createWorker, job.payload, job.transferables, (res) => onWorkerDone(job.filesCount, res));
  };

  const allowNoFile = tool.workerId === "qr-barcode-tool" && opts.qrMode === "generate";

  const runBlocked =
    (!allowNoFile && files.length === 0) ||
    status === "running" ||
    (tool.workerId === "qr-barcode-tool" &&
      opts.qrMode === "generate" &&
      opts.qrText.trim().length === 0) ||
    (tool.workerId === "pdf-protect" && opts.userPassword.trim().length === 0) ||
    (tool.workerId === "pdf-unlock" && opts.unlockPassword.length === 0) ||
    (tool.workerId === "file-encrypt-aes" && opts.aesPassword.length === 0) ||
    (tool.workerId === "pdf-reorder" &&
      (inspectLoading || Boolean(inspectError) || opts.reorderPages.length === 0));

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/45 p-3 backdrop-blur-md sm:p-6"
      onClick={onClose}
    >
      <div
        className="neo-glass-dock pop-in max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-[2rem] p-5 sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white"
                style={{ background: "linear-gradient(135deg, var(--accent-1), var(--accent-2))" }}
              >
                {tool.badge}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  tool.status === "live"
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                }`}
              >
                {tool.status === "live" ? "Live Local Engine" : `Wave ${tool.wave} Planned`}
              </span>
            </div>
            <h2 className="font-display mt-2 text-2xl font-extrabold">{tool.title}</h2>
            <p className="text-sm text-[var(--text-muted)]">{tool.description}</p>
          </div>
          <button
            onClick={() => {
              sfx.playClick();
              onClose();
            }}
            className="neo-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {tool.status === "planned" ? (
          <div className="neo-recessed rounded-2xl p-6 text-center">
            <ShieldCheck className="mx-auto mb-3 h-10 w-10 text-[var(--accent-1)]" />
            <h3 className="text-base font-bold">Engine Ready for Wave {tool.wave} Wiring</h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-[var(--text-muted)]">
              This tool is registered in <code className="font-mono">src/config/tools-registry.ts</code> and queued for
              its dedicated client-side Web Worker in <code className="font-mono">src/workers/</code>.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2 text-[11px] text-[var(--text-muted)]">
              <span className="neo-glass-panel rounded-full px-3 py-1">
                Accepts: {tool.accepts.join(", ") || "Live Stream"}
              </span>
              <span className="neo-glass-panel rounded-full px-3 py-1">
                RAM Cap: {tool.maxRecommendedMB} MB
              </span>
              {tool.requiresCOI && (
                <span className="neo-glass-panel rounded-full px-3 py-1">Needs SharedArrayBuffer</span>
              )}
              {tool.requiresWebGPU && (
                <span className="neo-glass-panel rounded-full px-3 py-1">Uses WebGPU</span>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const dropped = Array.from(e.dataTransfer.files);
                if (dropped.length) setFiles(tool.multiple ? [...files, ...dropped] : [dropped[0]]);
              }}
              className="neo-recessed flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-400/40 p-6 text-center transition hover:border-[var(--accent-1)]"
            >
              <Upload className="mb-2 h-8 w-8 text-[var(--accent-1)]" />
              <p className="text-sm font-semibold">
                Drop {tool.multiple ? "one or more files" : "your file"} here, or click to browse
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Accepted: {tool.accepts.join(", ")} • Max recommended: {tool.maxRecommendedMB} MB
              </p>
              <input
                ref={inputRef}
                type="file"
                accept={tool.accepts.join(",")}
                multiple={Boolean(tool.multiple)}
                className="hidden"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  if (picked.length) setFiles(tool.multiple ? [...files, ...picked] : [picked[0]]);
                }}
              />
            </div>

            {files.length > 0 && (
              <div className="neo-recessed rounded-2xl p-3">
                <div className="mb-2 flex items-center justify-between text-xs font-bold">
                  <span>Selected Files ({files.length})</span>
                  <button onClick={() => setFiles([])} className="text-rose-500 hover:underline">
                    Clear
                  </button>
                </div>
                <ul className="max-h-32 space-y-1 overflow-y-auto text-xs">
                  {files.map((f, idx) => (
                    <li key={`${f.name}-${idx}`} className="flex justify-between gap-2 text-[var(--text-muted)]">
                      <span className="truncate font-medium text-[var(--text-primary)]">{f.name}</span>
                      <span className="shrink-0">{(f.size / 1024).toFixed(1)} KB</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {exceedsRamGuard && (
              <div className="flex items-center gap-2 rounded-2xl bg-amber-500/15 p-3 text-xs text-amber-600 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Selected files ({totalMB.toFixed(1)} MB) exceed the {tool.maxRecommendedMB} MB browser-tab recommendation.
                </span>
              </div>
            )}

            <ToolOptionsPanel
              tool={tool}
              files={files}
              opts={opts}
              setOpts={setOpts}
              initialReorderPages={initialReorderPages}
              inspectLoading={inspectLoading}
              inspectError={inspectError}
              dragIndex={dragIndex}
              setDragIndex={setDragIndex}
            />

            {status === "running" && (
              <div className="neo-recessed rounded-2xl p-4">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-1)]" />
                    {stage}
                  </span>
                  <span>{progress}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-300/40 dark:bg-slate-700/60">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${progress}%`,
                      background: "linear-gradient(90deg, var(--accent-1), var(--accent-2))",
                    }}
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-2xl bg-rose-500/15 p-3 text-xs font-medium text-rose-600 dark:text-rose-300">
                {error}
              </div>
            )}

            {result && status === "done" && (
              <div className="neo-recessed flex flex-col items-start justify-between gap-3 rounded-2xl border-emerald-400/50 p-4 sm:flex-row sm:items-center">
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="h-7 w-7 text-emerald-500" />
                  <div>
                    <div className="text-sm font-bold">{result.fileName}</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {(result.blob.size / 1024).toFixed(1)} KB • Processed 100% locally
                      {result.meta &&
                        ` • ${Object.entries(result.meta)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(", ")}`}
                    </div>
                  </div>
                </div>
                <a
                  href={result.url}
                  download={result.fileName}
                  className="flex shrink-0 items-center gap-2 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold text-white shadow-md hover:bg-emerald-600"
                >
                  <Download className="h-4 w-4" />
                  Download
                </a>
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                Zero server uploads • Runs in Web Worker RAM
              </span>
              <button
                disabled={runBlocked}
                onClick={handleRun}
                className="neo-btn-accent rounded-2xl px-6 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-45"
              >
                {status === "running" ? "Processing..." : "Run Locally"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
