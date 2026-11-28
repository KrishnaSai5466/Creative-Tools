"use client";

import React, { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, Camera, CheckCircle2, Download, Loader2, ShieldCheck, Upload, X } from "lucide-react";
import type { ToolDefinition } from "@/config/tools-registry";
import { getStudioById } from "@/config/studios";
import type { PdfPageInfo } from "@/lib/worker-types";
import { useToolWorker, type WorkerResult } from "@/hooks/useToolWorker";
import { useStudio } from "@/context/StudioContext";
import { sfx, triggerConfetti } from "@/lib/feedback";
import { captureVideoFrameClient, recordScreenOrCameraClient } from "@/lib/audio-dsp-client";
import {
  DEFAULT_TOOL_OPTIONS,
  prepareWorkerJob,
  type ReorderGridItem,
  type ToolOptionsState,
} from "@/lib/worker-dispatch";
import { ToolOptionsPanel } from "@/components/workbench/ToolOptionsPanel";
import { MaskBrushCanvas, type PaintedMaskPayload } from "@/components/workbench/MaskBrushCanvas";
import { VideoBoxPicker } from "@/components/workbench/VideoBoxPicker";
import type { BoundingBox } from "@/lib/ai-vision-math";

const ModelViewerPreview = dynamic(() => import("@/components/workbench/ModelViewerPreview"), {
  ssr: false,
});

interface WorkbenchModalProps {
  tool: ToolDefinition | null;
  initialFiles?: File[];
  onClose: () => void;
}

export function WorkbenchModal({ tool, initialFiles = [], onClose }: WorkbenchModalProps) {
  const [files, setFiles] = useState<File[]>(initialFiles);
  const [opts, setOpts] = useState<ToolOptionsState>(DEFAULT_TOOL_OPTIONS);
  const [schemaValues, setSchemaValues] = useState<Record<string, string | number | boolean>>({});
  const [initialReorderPages, setInitialReorderPages] = useState<ReorderGridItem[]>([]);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [paintedMask, setPaintedMask] = useState<PaintedMaskPayload | null>(null);
  const [videoBox, setVideoBox] = useState<BoundingBox>({ x: 0.72, y: 0.82, w: 0.22, h: 0.11 });

  const inputRef = useRef<HTMLInputElement | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const {
    run,
    runClientTask,
    stopClientTask,
    canStopClientTask,
    setClientError,
    reset,
    status,
    progress,
    stage,
    error,
    result,
  } = useToolWorker();
  const { recordRun, pushToast } = useStudio();

  useEffect(() => {
    setFiles(initialFiles);
    setOpts({
      ...DEFAULT_TOOL_OPTIONS,
      aesMode:
        initialFiles[0]?.name.toLowerCase().endsWith(".ctenc") ? "decrypt" : "encrypt",
    });
    const nextSchema: Record<string, string | number | boolean> = {};
    for (const field of tool?.optionsSchema ?? []) {
      nextSchema[field.key] = field.defaultValue;
    }
    setSchemaValues(nextSchema);
    setInitialReorderPages([]);
    setInspectError(null);
    setInspectLoading(false);
    setPaintedMask(null);
    setVideoBox({ x: 0.72, y: 0.82, w: 0.22, h: 0.11 });
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    setCameraActive(false);
    reset();
  }, [tool?.id, tool?.optionsSchema, initialFiles, reset]);

  const stopCamera = () => {
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    setCameraActive(false);
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      cameraStreamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = stream;
          videoPreviewRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      setClientError(err instanceof Error ? err.message : "Could not open device camera.");
    }
  };

  const snapCameraFrame = async () => {
    const vid = videoPreviewRef.current;
    if (!vid) return;
    const canvas = document.createElement("canvas");
    canvas.width = vid.videoWidth || 1280;
    canvas.height = vid.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.92));
    if (blob) {
      const snapFile = new File([blob], `camera-scan-${files.length + 1}.jpg`, { type: "image/jpeg" });
      setFiles((prev) => [...prev, snapFile]);
      sfx.playPop(640);
    }
  };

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
    if (tool.workerId === "client-3d") {
      sfx.playPop(520);
      await runClientTask(
        async ({ setStage }) => {
          const { renderTurntableClient } = await import("@/lib/turntable-client");
          return renderTurntableClient(
            files[0],
            schemaValues.mode === "webm-360" ? "webm-360" : "png",
            Number(schemaValues.resolution || 1024),
            schemaValues.bgMode === "studio-dark" ? "studio-dark" : "transparent",
            setStage
          );
        },
        (res) => onWorkerDone(files.length, res)
      );
      return;
    }

    if (tool.workerId === "client-media") {
      sfx.playPop(520);
      await runClientTask(
        async ({ setStage, registerAbort }) => {
          if (tool.id === "video-frame-grab") {
            setStage("Decoding video frame in browser...", 45);
            return captureVideoFrameClient(
              files[0],
              Number(schemaValues.timeSec ?? 1),
              schemaValues.format === "jpeg" ? "jpeg" : "png"
            );
          }
          return recordScreenOrCameraClient(
            schemaValues.source === "camera" ? "camera" : "screen",
            schemaValues.includeAudio !== false,
            Number(schemaValues.durationLimitSec ?? 60),
            setStage,
            registerAbort
          );
        },
        (res) => onWorkerDone(Math.max(1, files.length), res)
      );
      return;
    }

    if (tool.workerId === "client-video-track") {
      sfx.playPop(520);
      await runClientTask(
        async ({ setStage, registerAbort }) => {
          const { runVideoWatermarkTrackClient } = await import("@/lib/ai-client-helpers");
          return runVideoWatermarkTrackClient(
            files[0],
            videoBox,
            {
              fps: Number(schemaValues.fps ?? 12),
              maxSeconds: Number(schemaValues.maxSeconds ?? 12),
              searchRadius: Number(schemaValues.searchRadius ?? 32),
            },
            setStage,
            registerAbort
          );
        },
        (res) => onWorkerDone(files.length, res)
      );
      return;
    }

    try {
      const job = await prepareWorkerJob(tool, files, opts, schemaValues, {
        maskBytes: paintedMask?.maskBytes,
        maskWidth: paintedMask?.width,
        maskHeight: paintedMask?.height,
      });
      if (!job) return;
      sfx.playPop(520);
      run(job.createWorker, job.payload, job.transferables, (res) => onWorkerDone(job.filesCount, res));
    } catch (err) {
      setClientError(err instanceof Error ? err.message : "Failed to prepare file for worker.");
    }
  };

  const allowNoFile =
    (tool.workerId === "qr-barcode-tool" && opts.qrMode === "generate") ||
    (tool.id === "img-base64" && schemaValues.mode === "decode") ||
    (tool.id === "text-to-audio" && String(schemaValues.textInput ?? "").trim().length > 0) ||
    tool.id === "video-screen-record";

  const schemaRequiredMissing = Boolean(
    tool.optionsSchema?.some(
      (f) =>
        f.type === "text" &&
        f.required &&
        String(schemaValues[f.key] ?? f.defaultValue).trim().length === 0
    )
  );

  const runBlocked =
    (!allowNoFile && files.length === 0) ||
    status === "running" ||
    schemaRequiredMissing ||
    (tool.id === "img-remove-watermark" && !paintedMask) ||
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
            {tool.accepts.length > 0 ? (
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
            ) : (
              <div className="neo-recessed rounded-2xl p-4 text-center text-xs text-[var(--text-muted)]">
                Captures directly from your local screen or webcam via MediaRecorder — zero uploads.
              </div>
            )}

            {tool.id === "scan-to-pdf" && (
              <div className="neo-recessed flex flex-col gap-3 rounded-2xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-muted)]">
                    Snap pages with your camera or drop existing photos above.
                  </span>
                  {!cameraActive ? (
                    <button
                      type="button"
                      onClick={startCamera}
                      className="neo-btn flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold"
                    >
                      <Camera className="h-3.5 w-3.5 text-[var(--accent-1)]" />
                      Open Camera Scanner
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={snapCameraFrame}
                        className="neo-btn-accent rounded-xl px-3 py-1.5 text-xs font-bold"
                      >
                        Snap Scan Photo
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="rounded-xl bg-slate-500/20 px-3 py-1.5 text-xs font-semibold"
                      >
                        Close Camera
                      </button>
                    </div>
                  )}
                </div>
                {cameraActive && (
                  <video ref={videoPreviewRef} autoPlay playsInline muted className="max-h-56 w-full rounded-xl bg-black object-contain" />
                )}
              </div>
            )}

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

            {(tool.id === "model-3d-inspect" || tool.id === "model-turntable") && files.length > 0 && (
              <ModelViewerPreview file={files[0]} />
            )}

            {tool.id === "img-remove-watermark" && files.length > 0 && (
              <MaskBrushCanvas file={files[0]} onMaskChange={setPaintedMask} />
            )}

            {tool.id === "video-remove-watermark-track" && files.length > 0 && (
              <VideoBoxPicker
                file={files[0]}
                maxSecondsLimit={Number(schemaValues.maxSeconds ?? 12)}
                box={videoBox}
                onBoxChange={setVideoBox}
              />
            )}

            <ToolOptionsPanel
              tool={tool}
              files={files}
              opts={opts}
              setOpts={setOpts}
              schemaValues={schemaValues}
              setSchemaValues={setSchemaValues}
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
              <div className="flex items-center gap-2">
                {status === "running" && canStopClientTask && (
                  <button
                    type="button"
                    onClick={stopClientTask}
                    className="rounded-2xl bg-rose-500 px-4 py-2.5 text-sm font-bold text-white shadow-md hover:bg-rose-600"
                  >
                    Stop &amp; Save
                  </button>
                )}
                <button
                  disabled={runBlocked}
                  onClick={handleRun}
                  className="neo-btn-accent rounded-2xl px-6 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {status === "running" ? "Processing..." : tool.id === "video-screen-record" ? "Start Recording" : "Run Locally"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
